import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { ambiguousPath, hasPlainParents, resolveRoot, samePath } from './eligibility.js';
import { RequestError } from './errors.js';
import { count, note } from './progress.js';

// The oldest entries leave the history past this; the files stay in the Windows Recycle Bin.
const maxRecords = 10000;
// Restoring a whole cleanup goes in turns, so each answer arrives in time and shows progress.
const restoreTurn = 100;
const notRestored = 'Não foi possível restaurar. Abra a Lixeira do Windows.';

export const skipReasons = Object.freeze({
  'in-use': 'Arquivo em uso por outro programa.',
  changed: 'Mudou depois da análise.',
  missing: 'Não está mais na pasta.',
  redirected: 'O caminho passou a apontar para outro local.',
  outside: 'Caminho fora da área permitida.',
  'no-recycle': 'O Windows não pôde garantir o envio à Lixeira.',
  'bin-full': 'Não cabe no limite da Lixeira. Esvazie-a ou aumente o limite.',
  unavailable: 'O disco ou a pasta não está mais disponível.',
  'no-twin': 'Não foi possível confirmar outra cópia idêntica que continue no lugar.',
  unknown: 'Resultado não confirmado. Confira a pasta e a Lixeira.',
  vanished: 'Saiu da pasta sem confirmação da Lixeira. Confira a Lixeira.',
  failed: 'O Windows não conseguiu mover o arquivo.',
});

export function memoryStore() {
  let records = [];
  return { load: async () => records, save: async (next) => { records = next; } };
}

const isLocalPath = (path) => !/^[\\/]{2}/.test(path);

const isRecord = (record) => Boolean(record) && ['id', 'key', 'root', 'originalPath', 'binPath', 'movedAt']
  .every((field) => typeof record[field] === 'string') && Number.isFinite(record.bytes) &&
  Number.isFinite(Date.parse(record.movedAt)) && ['string', 'undefined'].includes(typeof record.batchId) &&
  [record.root, record.originalPath, record.binPath].every(isLocalPath);

/** Records saved before cleanups were identified are grouped by the moment they were sent. */
const batchOf = (record) => record.batchId || record.key + '@' + record.movedAt.slice(0, 19);

const onDisk = async (path) => Boolean(await lstat(path).catch(() => null));

/** Keeps the history in a JSON file. Its content is treated as untrusted when read back. */
export function fileStore(path) {
  /** One copy per distinct content, taken before records that do not pass are dropped. */
  async function keepOriginal(content) {
    const mark = createHash('sha256').update(content).digest('hex').slice(0, 12);
    await writeFile(path + '.descartados-' + mark, content, { flag: 'wx' }).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
  }

  async function load() {
    let content;
    try {
      content = await readFile(path, 'utf8');
    } catch (error) {
      // Only a missing file means an empty history; anything else must not be overwritten.
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    try {
      const saved = JSON.parse(content);
      if (Array.isArray(saved)) {
        const valid = saved.filter(isRecord);
        if (valid.length < saved.length) await keepOriginal(content);
        return valid;
      }
    } catch {
      // Falls through: the unreadable file is set aside below.
    }
    await rename(path, path + '.corrompido-' + Date.now()).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    return [];
  }

  async function save(records) {
    const draft = path + '.' + randomUUID() + '.novo';
    await mkdir(dirname(path), { recursive: true });
    await writeFile(draft, JSON.stringify(records));
    await rename(draft, path);
  }

  return { load, save };
}

/** History of what this app sent to the Recycle Bin, and the only way it restores. */
export function createTrash({ bin, store = memoryStore(), restorePerRequest = restoreTurn, purgePerRequest = restoreTurn }) {
  const rules = new Map();
  let queue = Promise.resolve();

  // Writes are serialised so that concurrent changes do not overwrite each other.
  function change(update) {
    const next = queue.then(async () => store.save(update(await store.load()).slice(-maxRecords)));
    queue = next.catch(() => {});
    return next;
  }

  const register = (key, rule) => rules.set(key, rule);

  const record = (items) => change((records) => [...records, ...items.map((item) => ({
    ...item, movedAt: new Date().toISOString(),
  }))]);

  /** Used right after a move: the files are already in the bin, so a failure is only reported. */
  const tryRecord = (items) => (items.length ? record(items).then(() => true, () => false) : Promise.resolve(true));

  async function list() {
    const records = await store.load();
    const items = await Promise.all(records.map(async (item) => ({
      id: item.id,
      batchId: batchOf(item),
      name: basename(item.originalPath),
      path: item.originalPath,
      label: item.label,
      bytes: item.bytes,
      movedAt: item.movedAt,
      available: await onDisk(item.binPath),
    })));
    return { items: items.reverse() };
  }

  /** Throws unless the item may still go back to where it was; returns the allowed root. */
  async function destination(item) {
    const changed = () => new RequestError('A pasta original mudou. Restaure pela Lixeira do Windows.', 409);
    const rule = rules.get(item.key);
    const root = rule && await resolveRoot(rule);
    if (!root || !samePath(root, item.root) || ambiguousPath(item.originalPath)) throw changed();
    if (await onDisk(item.originalPath)) {
      throw new RequestError('Já existe um arquivo no local original. Nada foi sobrescrito.', 409);
    }
    if (!await hasPlainParents(root, item.originalPath)) throw changed();
    return root;
  }

  // The files are already back: a history failure must not be reported as a failed restore.
  const forget = (ids) => (ids.size
    ? change((records) => records.filter((candidate) => !ids.has(candidate.id))).then(() => true, () => false)
    : Promise.resolve(true));

  async function restore({ itemId } = {}) {
    const item = (await store.load()).find((candidate) => candidate.id === itemId);
    if (!item) throw new RequestError('Este item não está disponível para restauração.', 404);
    const root = await destination(item);
    const answer = await bin.restore({ binPath: item.binPath, originalPath: item.originalPath, root });
    if (!answer.ok) throw new RequestError(notRestored, 422);
    const historySaved = await forget(new Set([itemId]));
    return { restored: true, name: basename(item.originalPath), historySaved };
  }

  async function check(item) {
    try {
      if (!await onDisk(item.binPath)) return { item, reason: 'Não está mais na Lixeira.' };
      return { item, root: await destination(item) };
    } catch (error) {
      return { item, reason: error instanceof RequestError ? error.message : notRestored };
    }
  }

  /** Without an answer (time out, for instance) the disk tells whether the file came back. */
  async function sendBack(ready) {
    if (!ready.length) return [];
    const answers = await bin.restoreMany(ready.map(({ item, root }) => ({
      id: item.id, binPath: item.binPath, originalPath: item.originalPath, root,
    }))).catch(() => []);
    const byId = new Map(answers.map((answer) => [answer.id, answer]));
    return Promise.all(ready.map(async ({ item }) => {
      const answer = byId.get(item.id);
      if (answer) return answer.ok ? { item } : { item, reason: notRestored };
      const back = await onDisk(item.originalPath) && !await onDisk(item.binPath);
      return back ? { item } : { item, stalled: true };
    }));
  }

  /** Restores one cleanup. `skip` passes over the items earlier turns could not restore. */
  async function restoreBatch({ batchId, skip = 0 } = {}) {
    const offset = Number.isSafeInteger(skip) && skip > 0 ? skip : 0;
    const pending = (await store.load()).filter((item) => batchOf(item) === batchId).slice(offset);
    if (!pending.length) throw new RequestError('Não há mais nada desta limpeza para restaurar.', 404);
    const turn = pending.slice(0, restorePerRequest);
    note('work', 'conferindo ' + count(turn.length) + ' na Lixeira');
    const checked = [];
    for (const item of turn) checked.push(await check(item));
    const sent = await sendBack(checked.filter((result) => !result.reason));
    const back = new Set(sent.filter((result) => !result.reason && !result.stalled).map(({ item }) => item.id));
    // Not tried in time is not a failure: these stay in the history for a new attempt.
    const stalled = sent.filter((result) => result.stalled).length;
    const skipped = [...checked, ...sent].filter((result) => result.reason)
      .map(({ item, reason }) => ({ id: item.id, name: basename(item.originalPath), reason }));
    note('work', 'restaurados: ' + back.size + ' de ' + turn.length + ' · ainda na fila: ' + (pending.length - turn.length));
    const historySaved = await forget(back);
    return { restored: back.size, skipped, stalled, remaining: pending.length - turn.length, historySaved };
  }

  function confirmed(value) {
    if (value !== 'definitivo') throw new RequestError('Confirme que quer apagar em definitivo.');
  }

  /** Deletes for good what this app sent and is still in the bin, in turns. Nothing else is touched. */
  async function purge({ confirm, skip = 0 } = {}) {
    confirmed(confirm);
    const offset = Number.isSafeInteger(skip) && skip > 0 ? skip : 0;
    const present = [];
    for (const item of await store.load()) if (await onDisk(item.binPath)) present.push(item);
    const pending = present.slice(offset);
    if (!pending.length) throw new RequestError('Nada do Nítido PC para apagar na Lixeira.', 404);
    const turn = pending.slice(0, purgePerRequest);
    note('work', 'apagando em definitivo ' + count(turn.length));
    const answers = await bin.purge(turn.map(({ id, binPath, originalPath, bytes }) => ({ id, binPath, originalPath, bytes })))
      .catch(() => []);
    const done = new Set(answers.filter((answer) => answer.ok).map((answer) => answer.id));
    // Without an answer, the disk tells whether the item is gone.
    for (const item of turn) if (!done.has(item.id) && !await onDisk(item.binPath)) done.add(item.id);
    const deleted = turn.filter((item) => done.has(item.id));
    note('work', 'apagados: ' + deleted.length + ' · ainda na fila: ' + (pending.length - turn.length));
    return {
      deleted: deleted.length,
      bytes: deleted.reduce((total, item) => total + item.bytes, 0),
      failed: turn.length - deleted.length,
      remaining: pending.length - turn.length,
      historySaved: await forget(done),
    };
  }

  const info = () => bin.info();

  /** Empties the whole Windows Recycle Bin, including what did not come from this app. */
  async function empty({ confirm } = {}) {
    confirmed(confirm);
    const before = await bin.info();
    const records = await store.load();
    const present = [];
    for (const item of records) if (await onDisk(item.binPath)) present.push(item);
    note('work', 'pedindo ao Windows para esvaziar a Lixeira (' + before.items + ' itens)');
    const answer = await bin.empty().catch(() => ({ ok: false }));
    if (!answer.ok) throw new RequestError('O Windows não confirmou o esvaziamento. Confira a Lixeira.', 422);
    // Only what was there and is gone leaves the history.
    const gone = new Set();
    for (const item of present) if (!await onDisk(item.binPath)) gone.add(item.id);
    return { items: before.items, bytes: before.bytes, historySaved: await forget(gone) };
  }

  return { register, record, tryRecord, list, restore, restoreBatch, purge, info, empty };
}
