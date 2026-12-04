import { spawn } from 'node:child_process';
import { localServer } from './server.js';

const server = localServer();
server.on('error', (error) => {
  console.error('Não foi possível iniciar o Nítido PC: ' + error.message);
  process.exitCode = 1;
});
/**
 * Under the program window, closing its side of the input pipe means "quit". Work in progress,
 * such as a move to the Recycle Bin, finishes first. The window is told when there is some, so
 * that it can ask before closing.
 */
function closeWithParent() {
  server.on('working', (value) => console.log('nitido:ocupado ' + (value ? 1 : 0)));
  process.stdin.on('error', () => {});
  process.stdin.on('end', () => {
    setTimeout(() => process.exit(0), 110000);
    server.shutdown().then(() => process.exit(0));
  });
  process.stdin.resume();
}

if (process.env.NITIDO_ATADO === '1') closeWithParent();

server.listen(0, '127.0.0.1', () => {
  console.log('Nítido PC está aberto neste computador.');
  const url = server.panelUrl();
  console.log('Abra ' + url + ' no navegador.');
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    // Opens the default browser. The printed address remains the fallback.
    spawn('cmd.exe', ['/d', '/c', 'start', '', url], { stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
  }
  console.log('Pressione Ctrl+C para encerrar.');
});
