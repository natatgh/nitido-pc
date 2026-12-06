import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { actions, cancellable, changing, isOwnRequest, readBody, runAction } from './api.js';
import { createCleanup } from './cleanup.js';
import { diagnostics } from './diagnostics.js';
import { createDiskMap } from './diskmap.js';
import { windowsBin } from './recycle.js';
import { createLeftovers } from './leftovers.js';
import { createPrograms } from './programs.js';
import { createReport } from './report.js';
import { createReleases } from './releases.js';
import { begin, progressReader } from './progress.js';
import { createUpdates } from './updates.js';
import { createMaintenance } from './maintenance.js';
import { createStartup } from './startup.js';
import { createTrash, fileStore } from './trash.js';
import { createTweaks, jsonStore } from './tweaks.js';
import { RequestError } from './errors.js';
import { areas, scanArea } from './storage.js';

const templates = new Map([
  ['/', ['index.html', 'text/html']],
  ...['app', 'api-client', 'home', 'cleanup', 'diskmap', 'copies', 'large', 'trash', 'restore', 'startup', 'tweaks', 'tools', 'updates', 'programs', 'leftovers', 'terminal', 'app-icons', 'report', 'hold', 'pixel', 'window', 'version']
    .map((name) => ['/' + name + '.js', [name + '.js', 'application/javascript']]),
  ['/styles.css', ['styles.css', 'text/css']],
]);

const securityHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const dataFolder = join(homedir(), 'AppData', 'Local', 'NitidoPC');
const historyFile = join(dataFolder, 'historico.json');
const backupFile = join(dataFolder, 'ajustes.json');
const reportFile = join(dataFolder, 'atendimento.json');
const versionFile = join(dataFolder, 'atualizacao.json');

export function localServer({
  registeredAreas = areas, overview = diagnostics, bin = windowsBin(), trash = createTrash({ bin, store: fileStore(historyFile) }),
  cleanup = createCleanup({ bin, trash }), diskMap = createDiskMap({ bin, trash }),
  startup = createStartup(), tweaks = createTweaks({ store: jsonStore(backupFile) }), tools = createMaintenance(), updates = createUpdates(), programs = createPrograms(), leftovers = createLeftovers({ bin, trash }),
  report = createReport({ store: jsonStore(reportFile), trash }),
  releases = createReleases({ store: jsonStore(versionFile) }),
  token = randomBytes(24).toString('hex'),
} = {}) {
  let busy = false;
  let updating = false;
  let analysis = null;
  const cancel = async () => {
    const running = Boolean(analysis);
    analysis?.abort();
    return { cancelled: running };
  };
  const services = { cleanup, map: diskMap, trash, startup, tweaks, tools, updates, programs, leftovers, report, version: releases, progress: { ...progressReader, cancel } };

  // Changes still being made, whether or not anyone is waiting for the answer.
  const pending = new Set();
  let server = null;
  function hold(work) {
    if (!pending.size) server.emit('working', true);
    const tracked = work.catch(() => {}).then(() => {
      pending.delete(tracked);
      if (!pending.size) server.emit('working', false);
    });
    pending.add(tracked);
  }

  function respond(response, status, type, body) {
    response.writeHead(status, { ...securityHeaders, 'Content-Type': type + '; charset=utf-8' });
    response.end(body);
  }

  function json(response, status, object) {
    respond(response, status, 'application/json', JSON.stringify(object));
  }

  async function exclusive(response, work) {
    if (busy) {
      json(response, 409, { error: 'Já existe uma análise ou limpeza em andamento.' });
      return;
    }
    busy = true;
    begin('work');
    try {
      await work();
    } finally {
      busy = false;
    }
  }

  async function handleAction(request, response, [name, action], origin) {
    if (!actions[name].includes(action)) {
      json(response, 404, { error: 'Ação indisponível.' });
    } else if (request.method !== 'POST') {
      json(response, 405, { error: 'Método indisponível.' });
    } else if (!isOwnRequest(request, origin, token)) {
      json(response, 403, { error: 'Abra o painel pelo endereço completo mostrado no terminal.' });
    } else {
      try {
        const body = await readBody(request);
        const actionKey = name + '/' + action;
        if (updating && changing.has(actionKey)) throw new RequestError('O app está reiniciando para atualizar.', 409);
        if (actionKey === 'version/install' && pending.size) {
          throw new RequestError('Aguarde a tarefa em andamento terminar antes de atualizar.', 409);
        }
        const perform = async () => {
          const controller = cancellable.has(name + '/' + action) ? new AbortController() : null;
          if (controller) analysis = controller;
          try {
            const result = await runAction(services[name], action, body, controller ? { signal: controller.signal } : undefined);
            if (actionKey === 'version/install' && result.started) updating = true;
            if (name === 'version' && result.updateError) updating = false;
            // Added to the open service visit, if there is one, before the screen asks for it.
            await report.observe(name + '/' + action, result);
            json(response, 200, result);
          } finally {
            if (controller) analysis = null;
          }
        };
        const work = () => {
          const done = perform();
          const key = name + '/' + action;
          // Some actions only start a job: it counts until it settles.
          if (changing.has(key)) hold(done.then(() => services[name].settled?.()));
          return done;
        };
        // Listing the history changes no files, so it does not wait for a running scan.
        // The same holds for tweaks and startup items: listing them only reads.
        const reading = (action === 'list' && ['trash', 'tweaks', 'startup'].includes(name)) ||
          (action === 'info' && name === 'trash') || (action === 'areas' && name === 'map') || name === 'progress' || name === 'report' || (name === 'version' && action !== 'install');
        // Maintenance runs in the background and keeps its own turn.
        if (reading || ['tools', 'updates', 'programs'].includes(name)) await work();
        else await exclusive(response, work);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        json(response, error.status, { error: error.message });
      }
    }
  }

  server = createServer(async (request, response) => {
    const allowedHost = '127.0.0.1:' + request.socket.localPort;
    if (request.headers.host !== allowedHost || request.headers['sec-fetch-site'] === 'cross-site') {
      json(response, 403, { error: 'Acesso restrito a este computador.' });
      return;
    }
    try {
      const origin = 'http://' + allowedHost;
      const path = new URL(request.url, origin).pathname;
      const post = /^\/api\/(cleanup|map|trash|startup|tweaks|tools|updates|programs|leftovers|report|progress|version)\/(.*)$/.exec(path);
      if (post) {
        await handleAction(request, response, post.slice(1), origin);
        return;
      }
      if (request.method !== 'GET') {
        json(response, 405, { error: 'Método indisponível.' });
        return;
      }
      if (templates.has(path)) {
        const [file, type] = templates.get(path);
        const asset = await readFile(new URL('../public/' + file, import.meta.url));
        respond(response, 200, type, asset);
      } else if (path === '/api/diagnostics') {
        json(response, 200, await overview());
      } else if (path.startsWith('/api/scan/')) {
        const area = path.slice('/api/scan/'.length);
        if (!Object.hasOwn(registeredAreas, area)) {
          json(response, 404, { error: 'Área indisponível.' });
        } else {
          await exclusive(response, async () => {
            try {
              json(response, 200, await scanArea(registeredAreas[area]));
            } catch {
              json(response, 422, { error: 'A pasta padrão não está disponível para análise.' });
            }
          });
        }
      } else {
        json(response, 404, { error: 'Página não encontrada.' });
      }
    } catch {
      json(response, 500, { error: 'Não foi possível concluir a leitura.' });
    }
  });

  server.once('close', () => overview.close?.());
  server.panelUrl = () => 'http://127.0.0.1:' + server.address().port + '/#chave=' + token;
  /** Stops the running analysis, takes no new connection and resolves once every change is done. */
  server.shutdown = async () => {
    analysis?.abort();
    server.close();
    while (pending.size) await Promise.all(pending);
  };
  return server;
}
