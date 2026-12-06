// Runs from a temporary folder, with a temporary copy of Node, after download verification.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, readFile, rm, writeFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const run = (file, args, options) => new Promise((resolve, reject) => {
  const child = spawn(file, args, { windowsHide: true, stdio: 'ignore', ...options });
  const timeout = setTimeout(() => { child.kill(); reject(new Error('O instalador excedeu o tempo de espera.')); }, 300000);
  child.once('close', () => clearTimeout(timeout));
  child.once('error', reject);
  child.once('exit', (code) => code === 0 ? resolve() : reject(new Error('Instalador encerrou com código ' + code + '.')));
});

async function openApp(target) {
  await new Promise((resolve, reject) => {
    const launched = spawn(join(target, 'NitidoPC.exe'), [], { detached: true, stdio: 'ignore', windowsHide: true, cwd: target });
    launched.once('error', reject);
    launched.once('spawn', () => { launched.unref(); resolve(); });
  });
}

export async function applyUpdate({ target, setup, digest, version }, { execute = run, delay = wait, reopen = openApp } = {}) {
  const actual = createHash('sha256').update(await readFile(setup)).digest('hex');
  if (actual !== digest) throw new Error('O instalador mudou antes de executar. Nada foi instalado.');
  const backup = join(dirname(setup), 'backup');
  await lstat(join(backup, '.nitido-instalado'));
  // Lets the local API send its answer and release the work lock before the installer closes it.
  await delay(2000);
  try {
    await execute(setup, ['/silencioso'], { env: { ...process.env, NITIDO_DESTINO: target } });
    await writeFile(join(target, 'atualizacao-resultado.json'), JSON.stringify({ version, status: 'complete' }));
  } catch (error) {
    // The installer may have closed the window before failing. Restore the saved app files.
    await execute(join(target, 'NitidoPC.exe'), ['/encerrar']).catch(() => {});
    await cp(backup, target, { recursive: true, force: true });
    await writeFile(join(target, 'atualizacao-resultado.json'), JSON.stringify({ version, status: 'failed', error: error.message }));
    await reopen(target).catch(() => {});
    throw error;
  }
  // Only the backup created above, beside the staged setup, is removed.
  await rm(backup, { recursive: true, force: true }).catch(() => {});
  await reopen(target);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  let options;
  try {
    options = JSON.parse(await readFile(file, 'utf8'));
    await applyUpdate(options);
    await unlink(options.setup).catch(() => {});
    await unlink(file).catch(() => {});
  } catch (error) {
    // A failed update leaves the existing installation in place. Keep the diagnosis beside it.
    if (options?.target) {
      await writeFile(join(options.target, 'atualizacao-resultado.json'), JSON.stringify({ version: options.version, status: 'failed', error: error.message })).catch(() => {});
    }
  }
}
