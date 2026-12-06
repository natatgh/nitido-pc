import { spawn } from 'node:child_process';
import { cp, mkdir, readdir, readFile, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { samePath } from './eligibility.js';
import { runPowerShell } from './powershell.js';

export const marker = '.nitido-instalado';
export const program = 'NitidoPC.exe';
const launcher = 'Abrir Nitido PC.cmd';
const shortcutName = 'Nitido PC.lnk';
// The window of the program is drawn by the WebView2 component; these connect to it.
const libraries = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'];
const loose = [program, ...libraries, launcher, 'LEIA-ME.txt', 'LICENSE.txt'];
const required = [join('runtime', 'node.exe'), join('app', 'Desinstalar.cmd'), ...loose];
// The list Windows shows under installed apps, for the current user only.
export const appKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NitidoPC';

const shortcutScript = `
$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($data.path)
$link.TargetPath = $data.target
$link.WorkingDirectory = $data.folder
$link.Save()
[Console]::Out.WriteLine('{"ok":true}')
`;

async function windowsShortcut(shortcut) {
  const answers = await runPowerShell(shortcutScript, shortcut);
  if (!answers[0]?.ok) throw new Error('O programa foi copiado, mas o atalho não pôde ser criado.');
}

// Removes the shortcut only when it opens the install being removed.
const unlinkScript = `
$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
if (Test-Path -LiteralPath $data.path) {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut($data.path)
  if ($data.targets -contains $link.TargetPath) { Remove-Item -LiteralPath $data.path }
}
[Console]::Out.WriteLine('{"ok":true}')
`;

export async function removeShortcut({ target, shortcutDir }) {
  // Earlier versions pointed the shortcut at the command file.
  const targets = [join(target, program), join(target, launcher)];
  const answers = await runPowerShell(unlinkScript, { path: join(shortcutDir, shortcutName), targets });
  if (!answers[0]?.ok) throw new Error('O atalho não pôde ser removido. Apague-o pelo menu Iniciar.');
}

const registerScript = `
$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
if (-not (Test-Path -LiteralPath $data.key)) { New-Item -Path $data.key -Force | Out-Null }
foreach ($value in $data.text.PSObject.Properties) {
  New-ItemProperty -LiteralPath $data.key -Name $value.Name -Value ([string]$value.Value) -PropertyType String -Force | Out-Null
}
foreach ($value in $data.numbers.PSObject.Properties) {
  New-ItemProperty -LiteralPath $data.key -Name $value.Name -Value ([int]$value.Value) -PropertyType DWord -Force | Out-Null
}
[Console]::Out.WriteLine('{"ok":true}')
`;

// Removes the entry only when it describes the install being removed.
const unregisterScript = `
$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
if (Test-Path -LiteralPath $data.key) {
  if ((Get-ItemProperty -LiteralPath $data.key).InstallLocation -eq $data.target) { Remove-Item -LiteralPath $data.key -Recurse }
}
[Console]::Out.WriteLine('{"ok":true}')
`;

async function folderBytes(folder) {
  let total = 0;
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await stat(join(entry.parentPath, entry.name))).size;
  }
  return total;
}

export async function registerApp({ target, key = appKey }) {
  const { version } = JSON.parse(await readFile(join(target, 'app', 'package.json'), 'utf8'));
  const executable = join(target, program);
  const answers = await runPowerShell(registerScript, {
    key,
    text: {
      DisplayName: 'Nítido PC', DisplayVersion: version, Publisher: 'Nítido PC', InstallLocation: target,
      DisplayIcon: executable, UninstallString: '"' + executable + '" /desinstalar',
      QuietUninstallString: '"' + executable + '" /desinstalar /silencioso',
    },
    numbers: { NoModify: 1, NoRepair: 1, EstimatedSize: Math.ceil(await folderBytes(target) / 1024) },
  });
  if (!answers[0]?.ok) throw new Error('O programa foi copiado, mas não entrou na lista de aplicativos do Windows.');
}

export async function unregisterApp({ target, key = appKey }) {
  const answers = await runPowerShell(unregisterScript, { key, target });
  if (!answers[0]?.ok) throw new Error('A entrada em aplicativos do Windows não pôde ser removida.');
}

/**
 * Removes what the window of the program kept on disk: cache and settings of its component, not
 * the history. Only its own subfolder is touched, and the folder around it goes only if empty.
 */
export async function removeWindowData(folder) {
  await rm(join(folder, 'EBWebView'), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  await rmdir(folder).catch(() => {});
}

/** Asks an installed copy that is open to close. Resolves false when it stayed open. */
export function closeRunning(target) {
  return new Promise((done) => {
    const child = spawn(join(target, program), ['/encerrar'], { stdio: 'ignore' });
    child.on('error', () => done(true));
    child.on('exit', (code) => done(code === 0));
  });
}

const real = (path) => realpath(path).catch(() => resolve(path));

function overlaps(first, second) {
  const path = relative(first, second);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

async function entries(folder) {
  try {
    return await readdir(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** Copies the unpacked package for the current user. Only ever replaces a previous install. */
async function versionIn(file) {
  try {
    const { version } = JSON.parse(await readFile(file, 'utf8'));
    return typeof version === 'string' ? version : null;
  } catch {
    // No earlier install, or one without this note: there is nothing to compare with.
    return null;
  }
}

/** The version this install replaces. Installing the same one again keeps the earlier note. */
async function replacedBy(source, target) {
  const installed = await versionIn(join(target, 'app', 'package.json'));
  const coming = await versionIn(join(source, 'app', 'package.json'));
  return installed === coming ? versionIn(join(target, 'app', 'anterior.json')) : installed;
}

export async function install({
  source, target, shortcutDir, createShortcut = windowsShortcut, register = async () => {}, close = async () => true,
}) {
  const [from, to] = await Promise.all([real(source), real(target)]);
  if (samePath(from, to) || overlaps(from, to) || overlaps(to, from)) {
    throw new Error('Execute o instalador a partir do pacote extraído, não da instalação.');
  }
  const present = await entries(target);
  if (present.length && !present.includes(marker)) {
    throw new Error('A pasta de destino já contém outros arquivos. Nada foi alterado.');
  }
  for (const part of required) {
    await stat(join(source, part)).catch(() => { throw new Error('O pacote está incompleto. Extraia o zip de novo.'); });
  }
  const stillOpen = () => new Error('Feche o Nítido PC antes de instalar de novo.');
  if (present.includes(program) && !await close(target)) throw stillOpen();
  await mkdir(target, { recursive: true });
  await writeFile(join(target, marker), '');
  const before = await replacedBy(source, target);
  // Everything is copied aside first, so a failed copy leaves the previous install working.
  const staged = join(target, '.novo');
  await rm(staged, { recursive: true, force: true });
  for (const name of ['runtime', 'app']) await cp(join(source, name), join(staged, name), { recursive: true });
  try {
    // The runtime goes first: it is locked while the app runs, so nothing else changes then.
    await rm(join(target, 'runtime'), { recursive: true, force: true });
  } catch {
    await rm(staged, { recursive: true, force: true });
    throw stillOpen();
  }
  await rm(join(target, 'app'), { recursive: true, force: true });
  for (const name of ['runtime', 'app']) await rename(join(staged, name), join(target, name));
  await rm(staged, { recursive: true, force: true });
  // Lets the new version tell what changed since the one it replaced.
  if (before) await writeFile(join(target, 'app', 'anterior.json'), JSON.stringify({ version: before }));
  for (const name of loose) await cp(join(source, name), join(target, name));
  await cp(join(source, 'app', 'Desinstalar.cmd'), join(target, 'Desinstalar.cmd'));
  await mkdir(shortcutDir, { recursive: true });
  await createShortcut({ path: join(shortcutDir, shortcutName), target: join(target, program), folder: target });
  await register({ target });
  return { target };
}

async function main() {
  const { env } = process;
  const shortcutDir = env.NITIDO_ATALHOS || join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const root = resolve(import.meta.dirname, '..', '..');
  // Another key is only used by the install test.
  const key = env.NITIDO_CHAVE_APPS || appKey;
  if (process.argv.includes('--desinstalar')) {
    await rm(join(root, 'atualizacao-resultado.json'), { force: true });
    await removeShortcut({ target: root, shortcutDir });
    await unregisterApp({ target: root, key });
    await removeWindowData(env.NITIDO_DADOS_JANELA || join(env.LOCALAPPDATA, 'NitidoPC', 'janela'))
      .catch(() => console.error('Os arquivos temporários da janela ficaram em %LOCALAPPDATA%\\NitidoPC\\janela.'));
    return;
  }
  const { target } = await install({
    source: root, target: env.NITIDO_DESTINO || join(env.LOCALAPPDATA, 'Programs', 'NitidoPC'), shortcutDir,
    register: (options) => registerApp({ ...options, key }), close: closeRunning,
  });
  console.log('Instalado em ' + target);
  console.log('Abra pelo atalho "Nitido PC" no menu Iniciar.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error('Não foi possível concluir: ' + error.message);
    process.exitCode = 1;
  });
}
