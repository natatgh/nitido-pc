/**
 * Prepares a Windows Sandbox session that runs the install test on a clean Windows.
 * It only writes files under dist/sandbox; turning the Sandbox on is up to the owner of the PC.
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const dist = join(repo, 'dist');
const folder = join(dist, 'sandbox');
const input = join(folder, 'entrada');
const output = join(folder, 'saida');

const { version } = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'));
const built = await readdir(dist).catch(() => []);
const archive = built.find((name) => name.startsWith('NitidoPC-' + version + '-') && name.endsWith('.zip'));
const setup = built.find((name) => name.startsWith('NitidoPC-Setup-' + version + '-') && name.endsWith('.exe'));
if (!archive || !setup) {
  console.error('Monte o pacote antes: npm.cmd run build:beta');
  process.exit(1);
}

await rm(folder, { recursive: true, force: true });
await mkdir(input, { recursive: true });
await mkdir(output, { recursive: true });
await copyFile(join(dist, setup), join(input, 'setup.exe'));
await copyFile(join(dist, archive), join(input, 'pacote.zip'));
await copyFile(join(repo, 'scripts', 'instalacao.mjs'), join(input, 'instalacao.mjs'));

const name = archive.slice(0, -'.zip'.length);
// The test runs with the Node.js that comes inside the package: the Sandbox has none.
const commands = [
  '@echo off',
  'mkdir C:\\teste',
  '%SystemRoot%\\System32\\tar.exe -x -f C:\\entrada\\pacote.zip -C C:\\teste',
  'copy C:\\entrada\\instalacao.mjs C:\\teste\\ >nul',
  'C:\\teste\\' + name + '\\runtime\\node.exe C:\\teste\\instalacao.mjs --setup C:\\entrada\\setup.exe --zip C:\\entrada\\pacote.zip --maquina-descartavel --relatorio C:\\saida\\relatorio.txt',
  'type C:\\saida\\relatorio.txt',
  'pause',
];
await writeFile(join(input, 'rodar.cmd'), commands.join('\r\n') + '\r\n');

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const mapped = (host, guest, readOnly) => '    <MappedFolder><HostFolder>' + escape(host) + '</HostFolder><SandboxFolder>' + guest +
  '</SandboxFolder><ReadOnly>' + readOnly + '</ReadOnly></MappedFolder>';
const configuration = [
  '<Configuration>',
  '  <Networking>Disable</Networking>',
  '  <MappedFolders>',
  mapped(input, 'C:\\entrada', true),
  mapped(output, 'C:\\saida', false),
  '  </MappedFolders>',
  '  <LogonCommand><Command>cmd.exe /c start "" C:\\entrada\\rodar.cmd</Command></LogonCommand>',
  '</Configuration>',
];
const file = join(folder, 'nitido-teste.wsb');
await writeFile(file, configuration.join('\r\n') + '\r\n');
console.log('Abra ' + file + ' (exige o recurso Área Restrita do Windows).');
console.log('O relatório sai em ' + join(output, 'relatorio.txt'));
