/**
 * Before and after of one service visit, for a technician to hand to a client. Only measured
 * numbers: what the panel actually moved, restored or deleted, and the free space of the disk.
 * No file names or paths are kept.
 */
import { RequestError } from './errors.js';
import { volumeUsage } from './storage.js';

export function memoryReportStore() {
  let saved = {};
  return { load: async () => saved, save: async (next) => { saved = next; } };
}

const sum = (items) => items.reduce((total, item) => total + item.bytes, 0);
const event = (kind, extra) => ({ kind, files: 0, bytes: 0, skipped: 0, ...extra });
const moved = (area, files, bytes, skipped) => event('moved', { area, files, bytes, skipped });

function byCategory(result) {
  const areas = new Map();
  for (const item of result.moved) areas.set(item.category, [...(areas.get(item.category) || []), item]);
  const events = [...areas].map(([area, items]) => moved(area, items.length, sum(items), 0));
  return [...events, event('left', { skipped: result.skipped.length })];
}

const list = (area) => (result) => [moved(area, result.moved.length, result.movedBytes, result.skipped.length)];

/** What each action that changes files adds to the visit. */
const readers = {
  'cleanup/execute': byCategory,
  'map/remove': list('Cópias idênticas'),
  'map/removeLarge': list('Arquivos grandes e antigos'),
  'leftovers/remove': (result) => [moved('Restos no AppData', result.moved, result.movedBytes, result.skippedCount)],
  'trash/restore': () => [event('restored', { files: 1 })],
  'trash/restoreBatch': (result) => [event('restored', { files: result.restored })],
  'trash/purge': (result) => [event('deleted', { files: result.deleted, bytes: result.bytes })],
  'trash/empty': (result) => [event('emptied', { files: result.items, bytes: result.bytes })],
};

const totals = (events) => ({ files: events.reduce((total, item) => total + item.files, 0), bytes: sum(events) });

function summarize(events) {
  const areas = new Map();
  for (const item of events.filter((entry) => entry.kind === 'moved' && entry.files > 0)) {
    const known = areas.get(item.area) || { area: item.area, files: 0, bytes: 0 };
    areas.set(item.area, { area: item.area, files: known.files + item.files, bytes: known.bytes + item.bytes });
  }
  const of = (kind) => events.filter((entry) => entry.kind === kind);
  return {
    moved: [...areas.values()],
    skipped: events.reduce((total, entry) => total + entry.skipped, 0),
    restored: totals(of('restored')).files,
    deleted: totals(of('deleted')),
    emptied: { times: of('emptied').length, items: totals(of('emptied')).files, bytes: totals(of('emptied')).bytes },
  };
}

export function createReport({ store = memoryReportStore(), trash, volume = volumeUsage, now = Date.now } = {}) {
  let lost = false;
  let queue = Promise.resolve();
  const inTurn = (work) => {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  };

  const valid = (saved) => (typeof saved.startedAt === 'string' && Array.isArray(saved.events) ? saved : null);
  const open = async () => valid(await store.load());

  /** Called after an action succeeded. It never fails the action: a lost note is only flagged. */
  function observe(action, result) {
    const reader = readers[action];
    if (!reader) return Promise.resolve();
    return inTurn(async () => {
      const visit = await open();
      if (visit) await store.save({ ...visit, events: [...visit.events, ...reader(result)] });
    }).catch(() => { lost = true; });
  }

  const start = () => inTurn(async () => {
    // Notes that cannot be read are replaced by the new visit.
    if (await open().catch(() => null)) throw new RequestError('Um atendimento já está aberto. Encerre-o antes de marcar outro antes.', 409);
    const before = await volume();
    if (!before) throw new RequestError('Não foi possível medir o disco. Tente de novo.', 422);
    lost = false;
    await store.save({ startedAt: new Date(now()).toISOString(), before, events: [] });
    return { started: true };
  });

  async function read() {
    await queue;
    let visit;
    try {
      visit = await open();
    } catch {
      return { active: false, damaged: true };
    }
    if (!visit) return { active: false };
    const since = Date.parse(visit.startedAt);
    const items = await trash.list().then((answer) => answer.items, () => null);
    const mine = items?.filter((item) => item.available && Date.parse(item.movedAt) >= since);
    return {
      active: true,
      startedAt: visit.startedAt,
      measuredAt: new Date(now()).toISOString(),
      before: visit.before,
      current: await volume(),
      ...summarize(visit.events),
      stillInBin: mine ? { files: mine.length, bytes: sum(mine) } : null,
      incomplete: lost,
    };
  }

  const finish = () => inTurn(async () => {
    await store.save({});
    return { finished: true };
  });

  return { start, read, finish, observe };
}
