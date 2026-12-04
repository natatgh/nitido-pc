import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { iconFile } from './icon.js';

const repo = resolve(import.meta.dirname, '..');
const installer = join(repo, 'installer');

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: join(repo, 'dist') },
    node: { type: 'string', default: process.execPath },
    // The WebView2 package of Microsoft, kept outside git. Its hash is checked before use.
    webview2: { type: 'string' },
    // Signing is optional: the thumbprint of a code signing certificate already in the user store.
    assinar: { type: 'string' },
    carimbo: { type: 'string' },
  },
});

const webview = {
  version: '1.0.4370.26',
  sha256: '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4',
};
webview.file = 'microsoft.web.webview2.' + webview.version + '.nupkg';
webview.url = 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' + webview.version + '/' + webview.file;
// What the program needs from the package, by architecture of the bundled Node.js.
const libraries = (arch) => [
  'lib/net462/Microsoft.Web.WebView2.Core.dll',
  'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
  'runtimes/win-' + arch + '/native/WebView2Loader.dll',
];

/** cmd.exe and Notepad expect Windows line endings; Notepad also reads the BOM. */
async function copyText(from, to, prefix = '') {
  const content = (await readFile(from, 'utf8')).replace(/\r?\n/g, '\r\n');
  await writeFile(to, prefix + content);
}

/** Version and architecture of the executable that will be packaged. */
function describe(node) {
  const { stdout, status } = spawnSync(node, ['-p', 'process.version + " " + process.arch'], { encoding: 'utf8' });
  if (status !== 0) throw new Error('Não foi possível ler o Node.js informado.');
  const [version, arch] = stdout.trim().split(' ');
  return { version, arch };
}

const tar = () => join(process.env.SystemRoot, 'System32', 'tar.exe');

/** Nothing is downloaded here: the package must already be on this computer, byte for byte. */
async function unpackWebview(into, arch) {
  const file = resolve(values.webview2 || join(repo, 'vendor', 'webview2', webview.file));
  const found = await sha256(file).catch(() => null);
  if (!found) throw new Error('Falta o pacote WebView2. Baixe ' + webview.url + ' para ' + file + '.');
  if (found !== webview.sha256) throw new Error('O pacote WebView2 não confere com o esperado: ' + file);
  await mkdir(into, { recursive: true });
  const result = spawnSync(tar(), ['-x', '-f', file, '-C', into, ...libraries(arch)], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Não foi possível extrair o pacote WebView2.');
  return libraries(arch).map((member) => join(into, member));
}

/** The C# compiler that is part of Windows. */
function compile(out, sources, extra, platform = 'anycpu') {
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const result = spawnSync(compiler, [
    '/nologo', '/target:winexe', '/platform:' + platform, '/optimize+', '/warnaserror+', '/codepage:65001', '/out:' + out,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', ...extra, ...sources,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('A compilação falhou.\n' + (result.stdout || result.error?.message || ''));
}

const signScript = `
$ErrorActionPreference = 'Stop'
$certificate = Get-Item -LiteralPath ('Cert:\\CurrentUser\\My\\' + $env:NITIDO_CERTIFICADO)
$options = @{ FilePath = $env:NITIDO_ARQUIVO; Certificate = $certificate; HashAlgorithm = 'SHA256' }
if ($env:NITIDO_CARIMBO) { $options.TimestampServer = $env:NITIDO_CARIMBO }
$result = Set-AuthenticodeSignature @options
if ($result.Status -ne 'Valid') { throw $result.StatusMessage }
`;

function sign(file) {
  if (!values.assinar) return;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', signScript], {
    encoding: 'utf8',
    env: { ...process.env, NITIDO_CERTIFICADO: values.assinar, NITIDO_ARQUIVO: file, NITIDO_CARIMBO: values.carimbo || '' },
  });
  if (result.status !== 0) throw new Error('Não foi possível assinar ' + file + '.\n' + result.stderr);
}

const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');

async function publishDigest(file, name) {
  const digest = await sha256(file);
  await writeFile(file + '.sha256', digest + '  ' + name + '\n');
  console.log(file + '\n  SHA-256: ' + digest);
}

/** Hash of every file that goes inside, to compare two builds of the same source. */
async function manifest(folder) {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  const lines = [];
  for (const file of files) lines.push(await sha256(file) + '  ' + relative(folder, file).replaceAll('\\', '/'));
  return lines.join('\n') + '\n';
}

/** Windows file properties of the two programs. */
async function assemblyInfo(file, title, version) {
  const [numbers, build = '0'] = version.split(/-[a-z]+\.?/i);
  const lines = [
    'using System.Reflection;',
    '[assembly: AssemblyTitle("' + title + '")]',
    '[assembly: AssemblyProduct("Nítido PC")]',
    '[assembly: AssemblyVersion("' + numbers + '.' + (build || '0') + '")]',
    '[assembly: AssemblyFileVersion("' + numbers + '.' + (build || '0') + '")]',
    '[assembly: AssemblyInformationalVersion("' + version + '")]',
  ];
  await writeFile(file, lines.join('\r\n') + '\r\n');
  return file;
}

async function assemble(folder, version, license, dependencies) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(join(folder, 'runtime'), { recursive: true });
  await mkdir(join(folder, 'app'), { recursive: true });
  await cp(values.node, join(folder, 'runtime', 'node.exe'));
  if (license) await cp(license, join(folder, 'runtime', 'LICENSE-Node.txt'));
  for (const file of dependencies) await cp(file, join(folder, basename(file)));
  for (const [kind, name] of [['LICENSE', 'LICENSE-WebView2.txt'], ['NOTICE', 'NOTICE-WebView2.txt']]) {
    await cp(join(installer, 'licencas', 'webview2-' + webview.version + '-' + kind + '.txt'), join(folder, 'runtime', name));
  }
  for (const part of ['src', 'public']) await cp(join(repo, part), join(folder, 'app', part), { recursive: true });
  await writeFile(join(folder, 'app', 'package.json'),
    JSON.stringify({ name: 'nitido-pc', version, license: 'MIT', private: true, type: 'module' }, null, 2));
  for (const file of ['Abrir Nitido PC.cmd', 'Instalar.cmd']) await copyText(join(installer, file), join(folder, file));
  await copyText(join(installer, 'Desinstalar.cmd'), join(folder, 'app', 'Desinstalar.cmd'));
  await copyText(join(installer, 'LEIA-ME.txt'), join(folder, 'LEIA-ME.txt'), '﻿');
  await copyText(join(repo, 'LICENSE'), join(folder, 'LICENSE.txt'));
}

async function build() {
  if (process.platform !== 'win32') throw new Error('O pacote só pode ser montado no Windows.');
  const { version } = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'));
  const runtime = describe(values.node);
  // Only a license kept in the repository for this exact version makes the package distributable.
  const bundled = join(installer, 'licencas', 'node-' + runtime.version + '-LICENSE.txt');
  const license = await stat(bundled).then(() => bundled, () => undefined);
  // Without the runtime's license the package is for local testing only.
  const suffix = runtime.arch + (license ? '' : '-interno');
  const name = 'NitidoPC-' + version + '-win-' + suffix;
  const out = resolve(values.out);
  const folder = join(out, name);
  const work = join(out, '.compilacao');
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const dependencies = await unpackWebview(join(work, 'webview2'), runtime.arch);
  await assemble(folder, version, license, dependencies);
  const icon = join(work, 'nitido.ico');
  await writeFile(icon, iconFile());
  const sources = join(installer, 'windows');
  const executable = join(folder, 'NitidoPC.exe');
  const parts = ['NitidoPC.cs', 'Painel.cs', 'Pedidos.cs', 'Janela.cs', 'Bandeja.cs'].map((name) => join(sources, name));
  compile(executable, [...parts, await assemblyInfo(join(work, 'app.cs'), 'Nítido PC', version)], [
    '/win32icon:' + icon, '/win32manifest:' + join(sources, 'NitidoPC.manifest'),
    ...dependencies.filter((file) => !file.endsWith('Loader.dll')).map((file) => '/reference:' + file),
  ], runtime.arch);
  sign(executable);
  await writeFile(join(out, name + '.manifesto.txt'), await manifest(folder));

  const archive = join(out, name + '.zip');
  await rm(archive, { force: true });
  const packed = spawnSync(tar(), ['-a', '-c', '-f', name + '.zip', name], { cwd: out, stdio: 'inherit' });
  if (packed.status !== 0) throw new Error('Não foi possível compactar o pacote.');

  const setupName = 'NitidoPC-Setup-' + version + '-' + suffix + '.exe';
  const setup = join(out, setupName);
  compile(setup, [join(sources, 'Instalador.cs'), await assemblyInfo(join(work, 'setup.cs'), 'Instalar o Nítido PC', version)], [
    '/win32icon:' + icon, '/resource:' + archive + ',pacote.zip',
    '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll',
  ]);
  sign(setup);
  await rm(work, { recursive: true, force: true });

  await publishDigest(archive, name + '.zip');
  await publishDigest(setup, setupName);
  if (!values.assinar) console.log('Sem assinatura digital: o Windows vai avisar quem baixar.');
  if (!license) console.log('Uso interno: falta a licença desta versão do Node.js em installer/licencas. Não distribua este pacote.');
}

build().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
