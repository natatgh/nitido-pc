import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cp, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { RequestError } from './errors.js';
import { samePath } from './eligibility.js';
import { note } from './progress.js';
import { rehearsing } from './rehearsal.js';

const repository = 'https://github.com/natatgh/nitido-pc/releases/download/';
const maximumBytes = 250 * 1024 ** 2;
const versionShape = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-beta\.\d{1,4})?$/;

/** Each redirect is checked before following it; release data cannot choose an arbitrary host. */
async function download(fetcher, address, limit, signal) {
  let url = new URL(address);
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(url.hostname)) {
      throw new Error('Endereço de download inesperado.');
    }
    const response = await fetcher(url.href, { redirect: 'manual', signal, headers: { 'User-Agent': 'nitido-pc' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Download sem destino.');
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw new Error('Download indisponível ou maior que o limite.');
    }
    const chunks = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw new Error('Download maior que o limite.');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (!size) throw new Error('Download vazio.');
    return Buffer.concat(chunks);
  }
  throw new Error('Redirecionamentos demais no download.');
}

/** A copy of Node outside the installation survives the replacement of the running version. */
async function launchUpdater({ folder, target, setup, digest, version, environment }) {
  const runtime = join(folder, 'node.exe');
  await cp(join(target, 'runtime', 'node.exe'), runtime);
  const runner = join(folder, 'update-runner.mjs');
  await cp(new URL('./update-runner.mjs', import.meta.url), runner);
  const config = join(folder, 'update.json');
  await writeFile(config, JSON.stringify({ target, setup, digest, version }));
  const child = spawn(runtime, [runner, config], {
    detached: true, stdio: 'ignore', windowsHide: true, cwd: folder,
    env: { ...environment, NITIDO_DESTINO: target },
  });
  await once(child, 'spawn');
  child.unref();
}

export function createSelfUpdater({
  target = resolve(import.meta.dirname, '..', '..'), platform = process.platform, arch = process.arch,
  fetcher = fetch, launch = launchUpdater, isRehearsing = rehearsing, temp = tmpdir(), environment = process.env,
} = {}) {
  let running = false;
  async function available() {
    if (platform !== 'win32') return false;
    try {
      for (const path of ['.nitido-instalado', 'NitidoPC.exe', join('runtime', 'node.exe')]) {
        const file = join(target, path);
        const stat = await lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || !samePath(await realpath(file), resolve(file))) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async function install(release, version) {
    if (running) throw new RequestError('A atualização já está em andamento.', 409);
    running = true;
    let folder;
    try {
      if (isRehearsing()) throw new RequestError('Atualização desativada no modo de ensaio.', 403);
      if (!await available()) throw new RequestError('Use o instalador para receber atualizações automáticas. A versão sem instalar continua com download manual.', 422);
      if (!versionShape.test(version)) throw new RequestError('Versão de atualização inválida.', 422);
      const name = 'NitidoPC-Setup-' + version + '-' + arch + '.exe';
      const url = repository + 'v' + version + '/' + name;
      const asset = release?.assets?.find((item) => item.name === name && item.browser_download_url === url && item.state === 'uploaded');
      const checksum = release?.assets?.find((item) => item.name === name + '.sha256' && item.browser_download_url === url + '.sha256' && item.state === 'uploaded');
      const digest = /^sha256:([a-f0-9]{64})$/.exec(asset?.digest)?.[1];
      if (!asset || !checksum || !digest || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maximumBytes) {
        throw new Error('O instalador e seu SHA-256 não estão disponíveis para este computador.');
      }
      note('update', 'baixando o SHA-256 publicado');
      const signal = AbortSignal.timeout(180000);
      const published = (await download(fetcher, url + '.sha256', 4096, signal)).toString('utf8').trim();
      if (published !== digest + '  ' + name) throw new Error('O SHA-256 publicado não confere com o GitHub.');
      note('update', 'baixando a versão ' + version);
      const bytes = await download(fetcher, url, maximumBytes, signal);
      if (bytes.length !== asset.size || createHash('sha256').update(bytes).digest('hex') !== digest) {
        throw new Error('O instalador baixado não confere com o SHA-256 publicado.');
      }
      folder = await mkdtemp(join(temp, 'NitidoPC-atualizar-'));
      const setup = join(folder, name);
      await writeFile(setup, bytes, { flag: 'wx' });
      note('update', 'guardando uma cópia da instalação anterior');
      await cp(target, join(folder, 'backup'), { recursive: true });
      await rm(join(target, 'atualizacao-resultado.json'), { force: true });
      note('update', 'download conferido; preparando instalação e reabertura');
      await launch({ folder, target, setup, digest, version, environment });
      return { started: true, version };
    } catch (error) {
      running = false;
      // This folder was created above, directly inside the chosen temporary directory.
      if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
      if (error instanceof RequestError) throw error;
      throw new RequestError(error.message || 'Não foi possível preparar a atualização.', 502);
    }
  }
  async function failure(version) {
    try {
      const last = JSON.parse(await readFile(join(target, 'atualizacao-resultado.json'), 'utf8'));
      if (last.version === version && last.status === 'failed') {
        running = false;
        return last.error;
      }
      return null;
    } catch {
      return null;
    }
  }
  return { available, install, failure };
}
