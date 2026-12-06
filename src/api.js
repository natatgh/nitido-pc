import { RequestError } from './errors.js';

const maxBodyBytes = 64 * 1024;
export const actions = Object.freeze({
  cleanup: ['preview', 'execute', 'restore'],
  map: ['areas', 'scan', 'view', 'duplicates', 'reveal', 'remove', 'large', 'removeLarge'],
  trash: ['list', 'restore', 'restoreBatch', 'info', 'purge', 'empty'],
  startup: ['list', 'toggle'],
  tweaks: ['list', 'apply', 'undo'],
  tools: ['list', 'start'],
  updates: ['list', 'check', 'update', 'icons'],
  programs: ['list', 'uninstall', 'icons'],
  leftovers: ['find', 'remove'],
  report: ['read', 'start', 'finish'],
  progress: ['read', 'cancel'],
  version: ['read', 'choose', 'check', 'install', 'notes', 'seen', 'open', 'changes'],
});

export async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    // Keep draining so the client can receive the answer.
    if (size <= maxBodyBytes) chunks.push(chunk);
  }
  if (size > maxBodyBytes) throw new RequestError('Pedido grande demais.', 413);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new RequestError('Pedido inválido.');
  }
}

/** Changes are only accepted from the panel itself: same origin and a JSON body. */
export function isOwnRequest(request, origin, token) {
  const site = request.headers['sec-fetch-site'];
  return request.headers.origin === origin &&
    request.headers['content-type'] === 'application/json' &&
    request.headers['x-nitido-token'] === token &&
    (site === undefined || site === 'same-origin');
}

/** Analyses only read, so they can be stopped halfway; nothing that moves or changes files can. */
export const cancellable = new Set(['cleanup/preview', 'map/scan', 'map/duplicates', 'leftovers/find']);

/** Actions that change something. Closing the app waits for them, and for what they leave running. */
export const changing = new Set([
  'cleanup/execute', 'cleanup/restore', 'map/remove', 'map/removeLarge', 'leftovers/remove',
  'trash/restore', 'trash/restoreBatch', 'trash/purge', 'trash/empty', 'startup/toggle', 'tweaks/apply', 'tweaks/undo',
  'tools/start', 'updates/update', 'programs/uninstall', 'report/start', 'report/finish',
  'version/choose', 'version/seen', 'version/install',
]);

export function runAction(service, action, body, context) {
  return service[action](body ?? {}, context);
}
