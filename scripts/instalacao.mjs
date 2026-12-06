/**
 * Installs the built package, opens it, updates it, runs the main flow and removes it.
 * By default everything goes to a throwaway folder and a test registry key. With
 * --maquina-descartavel the real per-user locations are used: only for Windows Sandbox or a VM.
 * The main flow always runs on a made-up profile, so only files created here are moved.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    setup: { type: 'string' }, zip: { type: 'string' }, relatorio: { type: 'string' },
    'previous-setup': { type: 'string' },
    'self-update': { type: 'boolean', default: false },
    'maquina-descartavel': { type: 'boolean', default: false },
  },
});
if (!values.setup || !values.zip) {
  console.error('Uso: node scripts/instalacao.mjs --setup <NitidoPC-Setup.exe> --zip <pacote.zip> [--relatorio <arquivo>]');
  process.exit(2);
}
const real = values['maquina-descartavel'];

const base = await mkdtemp(join(tmpdir(), 'nitido-instalacao-'));
// An accent in the profile name is common here.
const profile = join(base, 'perfil João');
// A real profile always has these folders; without them the inspector of the window does not start.
await mkdir(join(profile, 'AppData', 'Local', 'Temp'), { recursive: true });
await mkdir(join(profile, 'Downloads'), { recursive: true });
const testKey = 'Software\\NitidoPC-Teste-instalacao-' + process.pid;
const target = real ? join(process.env.LOCALAPPDATA, 'Programs', 'NitidoPC') : join(base, 'instalado');
const shortcuts = real ? join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : join(base, 'atalhos');
const registry = 'HKCU\\' + (real ? 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' : testKey) + '\\NitidoPC';
const environment = {
  ...process.env, NITIDO_SEM_NAVEGADOR: '1', NITIDO_ENSAIO: '1', NITIDO_SEM_PAUSA: '1',
  ...(real ? {} : { NITIDO_DESTINO: target, NITIDO_ATALHOS: shortcuts, NITIDO_CHAVE_APPS: registry.replace('HKCU', 'HKCU:') }),
};
const windowData = real ? join(process.env.LOCALAPPDATA, 'NitidoPC', 'janela') : join(base, 'janela');
if (!real) environment.NITIDO_DADOS_JANELA = windowData;
// Lets the test look inside the window: the component of Windows reads this variable by itself.
const inspector = await freePort();
const profileEnvironment = {
  ...environment, USERPROFILE: profile, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + inspector,
};
const program = join(target, 'NitidoPC.exe');
const shortcut = join(shortcuts, 'Nitido PC.lnk');

const lines = [];
let failures = 0;
function report(line) {
  lines.push(line);
  console.log(line);
}
function check(name, passed, detail = '') {
  if (!passed) failures += 1;
  report((passed ? 'OK    ' : 'FALHA ') + name + (detail ? ' — ' + detail : ''));
}

const run = (file, args, env = environment) => new Promise((done) => {
  const child = spawn(file, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const limit = setTimeout(() => child.kill(), 240000);
  child.on('error', (error) => done({ code: -1, output: error.message }));
  child.on('exit', (code) => { clearTimeout(limit); done({ code, output }); });
});

const powershell = (command, env = environment) => spawnSync('powershell.exe',
  ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' + command],
  { encoding: 'utf8', env }).stdout.trim();

const panelOf = (pid) => Number(powershell(
  "(Get-CimInstance Win32_Process -Filter \"ParentProcessId=" + pid + " AND Name='node.exe'\" | Select-Object -First 1).ProcessId")) || 0;
const panels = (pid) => Number(powershell(
  "@(Get-CimInstance Win32_Process -Filter \"ParentProcessId=" + pid + " AND Name='node.exe'\").Count"));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(condition, seconds = 30) {
  for (let attempt = 0; attempt < seconds * 4; attempt += 1) {
    if (await condition()) return true;
    await wait(250);
  }
  return false;
}

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

const windowProcesses = (pid) => Number(powershell(
  "@(Get-CimInstance Win32_Process -Filter \"ParentProcessId=" + pid + " AND Name='msedgewebview2.exe'\").Count"));

/** The page open inside the window of the program, when it shows the panel of this port. */
async function shown(port) {
  const targets = await fetch('http://127.0.0.1:' + inspector + '/json/list').then((answer) => answer.json(), () => []);
  return targets.find((target) => target.type === 'page' && target.url.startsWith('http://127.0.0.1:' + port + '/'));
}

/** Runs one expression in that page. */
function evaluate(target, expression) {
  return new Promise((done) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    const finish = (value) => { clearTimeout(limit); socket.close(); done(value); };
    const limit = setTimeout(() => finish(undefined), 15000);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    socket.onerror = () => finish(undefined);
    socket.onmessage = (message) => {
      const answer = JSON.parse(message.data);
      if (answer.id === 1) finish(answer.result?.result?.value);
    };
  });
}

/** The window loaded the panel, the interface ran and it cannot be taken elsewhere. */
async function inspectWindow(port) {
  let target;
  await until(async () => Boolean(target = await shown(port)));
  check('abre na própria janela, com o painel dentro', Boolean(target));
  if (!target) return;
  const drawn = () => evaluate(target, "document.title + '|' + document.querySelectorAll('nav [data-icon] svg').length");
  let seen = '';
  await until(async () => /Nítido PC|[1-9]/.test(seen = String(await drawn())));
  check('a interface com o estilo do app roda na janela', /Nítido PC|[1-9]/.test(seen), seen);
  // The same way the report is saved, into the Downloads of the made-up profile.
  const saved = join(profile, 'Downloads');
  const name = 'nitido-teste-' + process.pid + '.html';
  const file = join(saved, name);
  await evaluate(target, "Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['relatorio'])), download: '" + name + "' }).click()");
  check('salva um arquivo gerado pelo painel, como o relatório', await until(() => existsSync(file), 15));
  const frame = String(await evaluate(target,
    "document.documentElement.classList.contains('own-window') + '|' + document.querySelectorAll('.window-button').length + '|' + getComputedStyle(document.body).paddingTop"));
  check('o console é a própria janela, com os três botões', frame === 'true|3|0px', frame);
  await evaluate(target, "location.href = 'http://127.0.0.1:9/fora'");
  await wait(1500);
  check('a janela não sai do painel', Boolean(await shown(port)));
}

/** Starts the installed program and finds the page its panel serves. */
async function open(env = profileEnvironment) {
  const child = spawn(program, [], { env, stdio: 'ignore' });
  let node = 0;
  let port = 0;
  await until(() => {
    node ||= panelOf(child.pid);
    if (node) port = Number(powershell('(Get-NetTCPConnection -OwningProcess ' + node + ' -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).LocalPort'));
    return port > 0;
  });
  const page = port ? await fetch('http://127.0.0.1:' + port + '/').then((answer) => answer.text(), () => '') : '';
  return { child, node, port, page };
}

async function install(label, setup = values.setup) {
  const result = await run(resolve(setup), ['/silencioso']);
  check(label, result.code === 0 && existsSync(program), 'código ' + result.code + (result.output ? ' · ' + result.output.trim() : ''));
}

/** Real detached updater and installer, using the local package as a controlled download. */
async function selfUpdate() {
  if (real) throw new Error('O teste do atualizador automático usa apenas destino isolado.');
  const { createSelfUpdater } = await import('../src/self-update.js');
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const name = basename(values.setup);
  const bytes = await readFile(resolve(values.setup));
  const digest = createHash('sha256').update(bytes).digest('hex');
  const url = 'https://github.com/natatgh/nitido-pc/releases/download/v' + version + '/' + name;
  const updater = createSelfUpdater({
    target, temp: base, environment: profileEnvironment, isRehearsing: () => false,
    fetcher: async (address) => new Response(address.endsWith('.sha256') ? digest + '  ' + name + '\n' : bytes),
  });
  const result = await updater.install({ assets: [
    { name, digest: 'sha256:' + digest, size: bytes.length, state: 'uploaded', browser_download_url: url },
    { name: name + '.sha256', state: 'uploaded', browser_download_url: url + '.sha256' },
  ] }, version);
  check('o atualizador verifica o download e inicia o processo separado', result.started === true);
  check('o processo separado instala a versão esperada', await until(async () => {
    try {
      const installed = JSON.parse(await readFile(join(target, 'app', 'package.json'), 'utf8'));
      const state = JSON.parse(await readFile(join(target, 'atualizacao-resultado.json'), 'utf8'));
      return installed.version === version && state.status === 'complete';
    } catch { return false; }
  }, 90));
  let pid = 0;
  check('o atualizador reabre o programa instalado', await until(() => {
    pid = Number(powershell("(Get-CimInstance Win32_Process -Filter \"Name='NitidoPC.exe'\" | Where-Object { $_.ExecutablePath -eq '" + program + "' } | Select-Object -First 1).ProcessId"));
    return pid > 0 && panelOf(pid) > 0;
  }));
  await run(program, ['/encerrar'], profileEnvironment);
  await until(() => !alive(pid));
}

async function installAndInspect() {
  await install('instala com um único arquivo, sem janela', values['previous-setup'] || values.setup);
  check('o Node.js e a licença vão junto', existsSync(join(target, 'runtime', 'node.exe')) && existsSync(join(target, 'runtime', 'LICENSE-Node.txt')) && existsSync(join(target, 'LICENSE.txt')));
  const opens = powershell("(New-Object -ComObject WScript.Shell).CreateShortcut('" + shortcut + "').TargetPath");
  check('o atalho abre o programa instalado', existsSync(shortcut) && opens.toLowerCase().endsWith('nitidopc.exe'), opens);
  const entry = spawnSync('reg', ['query', registry], { encoding: 'utf8' });
  check('entra na lista de aplicativos', entry.status === 0 && entry.stdout.includes('UninstallString'));
}

async function openAndUpdate() {
  const before = JSON.parse(await readFile(join(target, 'app', 'package.json'), 'utf8')).version;
  const historyPath = join(profile, 'AppData', 'Local', 'NitidoPC', 'historico.json');
  const history = values['previous-setup'] ? await readFile(historyPath, 'utf8') : null;
  const first = await open();
  check('abre sem console e serve o painel', first.page.includes('Nítido PC'), 'porta ' + first.port);
  await inspectWindow(first.port);
  const second = await run(program, [], profileEnvironment);
  check('abrir de novo reaproveita o que está aberto', second.code === 0 && panels(first.child.pid) === 1);

  await writeFile(join(target, 'app', 'sobra-antiga.js'), '// versão anterior');
  if (values['self-update']) await selfUpdate();
  else await install('atualiza por cima com o app aberto');
  check('a atualização fechou o app e o painel', await until(() => !alive(first.child.pid) && !alive(first.node)));
  check('a atualização não deixa arquivos antigos', !existsSync(join(target, 'app', 'sobra-antiga.js')));
  if (values['previous-setup']) {
    const after = JSON.parse(await readFile(join(target, 'app', 'package.json'), 'utf8')).version;
    const previous = JSON.parse(await readFile(join(target, 'app', 'anterior.json'), 'utf8')).version;
    check('substitui a versão anterior e guarda qual era', after !== before && previous === before, before + ' → ' + after);
    check('a atualização preserva o histórico da Lixeira', await readFile(historyPath, 'utf8') === history);
    const { createReleases } = await import(pathToFileURL(join(target, 'app', 'src', 'releases.js')));
    const releases = createReleases({ store: { load: async () => ({}), save: async () => {} } });
    const { news } = await releases.read();
    check('as notas da versão nova estão disponíveis depois da atualização', news?.from === before && news.entries[0]?.version === after);
  }

  const third = await open();
  third.child.kill();
  check('se o programa for morto, o painel fecha sozinho', third.node > 0 && await until(() => !alive(third.node)));

  const byButton = await open();
  let page;
  await until(async () => Boolean(page = await shown(byButton.port)));
  await until(async () => await evaluate(page, "document.querySelectorAll('.window-button').length") === 3);
  await evaluate(page, "document.querySelector('.window-button.fechar').click()");
  check('o botão de fechar da janela encerra tudo', await until(() => !alive(byButton.child.pid) && !alive(byButton.node)));

  const fourth = await open();
  const closed = await run(program, ['/encerrar']);
  check('o pedido de encerrar fecha tudo', closed.code === 0 && await until(() => !alive(fourth.child.pid) && !alive(fourth.node)));
}

/** A Windows without the component keeps the earlier way: browser and icon near the clock. */
async function withoutComponent() {
  const empty = join(base, 'sem componente');
  await mkdir(empty, { recursive: true });
  const running = await open({ ...profileEnvironment, WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: empty });
  await wait(3000);
  check('sem o componente WebView2 o painel continua servindo, para o navegador',
    running.page.includes('Nítido PC') && alive(running.child.pid) && windowProcesses(running.child.pid) === 0);
  const closed = await run(program, ['/encerrar']);
  check('e também encerra', closed.code === 0 && await until(() => !alive(running.child.pid) && !alive(running.node)));
}

/** Preview, review, move to the real Recycle Bin and restore, with the installed code. */
async function mainFlow() {
  const temp = join(profile, 'AppData', 'Local', 'Temp');
  await mkdir(temp, { recursive: true });
  const files = { 'sobra de instalador.tmp': 'a'.repeat(5000), 'registro antigo.log': 'b'.repeat(3000) };
  for (const [name, content] of Object.entries(files)) await writeFile(join(temp, name), content);
  powershell("Get-ChildItem -LiteralPath '" + temp + "' | ForEach-Object { $_.CreationTime = (Get-Date).AddDays(-30); $_.LastWriteTime = (Get-Date).AddDays(-30) }");
  await writeFile(join(temp, 'de hoje.tmp'), 'novo');

  const panel = spawn(join(target, 'runtime', 'node.exe'), [join(target, 'app', 'src', 'start.js'), '--no-open'], { env: profileEnvironment });
  let output = '';
  panel.stdout.on('data', (data) => { output += data; });
  await until(() => output.includes('#chave='));
  const [, origin, token] = /(http:\/\/127\.0\.0\.1:\d+)\/#chave=([0-9a-f]+)/.exec(output) || [];
  const call = async (path, body) => {
    const answer = await fetch(origin + path, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Nitido-Token': token }, body: JSON.stringify(body),
    });
    const payload = await answer.json();
    if (!answer.ok) throw new Error(payload.error);
    return payload;
  };
  try {
    const plan = await call('/api/cleanup/preview', {});
    const listed = plan.categories.flatMap((category) => category.items.map((item) => item.relative)).sort();
    const onlyTest = listed.join('|') === Object.keys(files).sort().join('|');
    check('a análise vê só os temporários antigos do perfil de teste', onlyTest, listed.join(', '));
    // Nothing is moved unless the preview holds exactly the files made here.
    if (!onlyTest) return;
    const result = await call('/api/cleanup/execute', { planId: plan.planId, categoryIds: ['temp'] });
    check('envia à Lixeira do Windows', result.moved.length === 2 && !existsSync(join(temp, 'sobra de instalador.tmp')),
      result.skipped.map((item) => item.reason).join(' '));
    check('o arquivo de hoje fica', existsSync(join(temp, 'de hoje.tmp')));
    const restored = await call('/api/trash/restoreBatch', { batchId: result.batchId });
    const same = await Promise.all(Object.entries(files).map(([name, content]) => readFile(join(temp, name), 'utf8').then((read) => read === content, () => false)));
    check('restaura tudo com o mesmo conteúdo', restored.restored === 2 && same.every(Boolean));
  } finally {
    panel.kill();
    await wait(500);
  }
}

async function portable() {
  const folder = join(base, 'portátil');
  await mkdir(folder, { recursive: true });
  const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
  spawnSync(tar, ['-x', '-f', resolve(values.zip), '-C', folder]);
  const [name] = await readdir(folder);
  // The full path, as a double click gives it: some shells do not search the current folder.
  const child = spawn('cmd.exe', ['/d', '/c', join(folder, name, 'Abrir Nitido PC.cmd'), '--no-open'], { env: profileEnvironment });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  check('a versão sem instalar também abre', await until(() => output.includes('#chave=')));
  spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
}

async function remove() {
  const running = await open();
  const result = await run(program, ['/desinstalar', '/silencioso'], profileEnvironment);
  const gone = await until(() => !existsSync(target), 60);
  check('desinstala com o app aberto', result.code === 0 && gone, gone ? '' : (await readdir(target).catch(() => [])).join(', '));
  check('o app e o painel foram fechados', await until(() => !alive(running.child.pid) && !alive(running.node)));
  check('o atalho foi removido', !existsSync(shortcut));
  check('saiu da lista de aplicativos', spawnSync('reg', ['query', registry]).status !== 0);
  check('os arquivos temporários da janela saem junto', await until(() => !existsSync(join(windowData, 'EBWebView'))));
  check('o histórico da Lixeira é mantido', existsSync(join(profile, 'AppData', 'Local', 'NitidoPC', 'historico.json')));
}

const system = powershell("(Get-CimInstance Win32_OperatingSystem).Caption + ' ' + [Environment]::OSVersion.Version");
const elevated = powershell("([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators')");
report('Teste de instalação · ' + new Date().toISOString());
report(system + ' · processo com privilégio de administrador: ' + (elevated === 'True' ? 'sim' : 'não'));
report(real ? 'Locais reais do usuário (máquina descartável).' : 'Pasta, atalho e chave de registro isolados.');
try {
  if (real && existsSync(target)) throw new Error('Já há uma instalação neste usuário. Use uma máquina limpa.');
  await installAndInspect();
  if (!existsSync(program)) throw new Error('Sem instalação não há o que testar.');
  if (values['previous-setup']) await mainFlow();
  await openAndUpdate();
  await withoutComponent();
  await mainFlow();
  await portable();
  await remove();
} catch (error) {
  failures += 1;
  report('FALHA o teste parou: ' + error.message);
} finally {
  if (!real) spawnSync('reg', ['delete', 'HKCU\\' + testKey, '/f']);
  await rm(base, { recursive: true, force: true }).catch(() => {});
}
report('falhas: ' + failures);
if (values.relatorio) await writeFile(values.relatorio, lines.join('\r\n') + '\r\n');
process.exit(failures ? 1 : 0);
