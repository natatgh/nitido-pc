import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { listEligible, minimumAgeDays, resolveRoot, revalidate } from './eligibility.js';
import { RequestError } from './errors.js';
import { count, note, size, totals } from './progress.js';
import { windowsBin } from './recycle.js';
import { cleanupRules } from './rules.js';
import { volumeUsage } from './storage.js';
import { createTrash, skipReasons } from './trash.js';

const planLifetime = 15 * 60 * 1000;
const batchSize = 100;
// One round stays within a few minutes; the rest is reported and goes in the next one.
const roundLimit = 2000;

const sum = (items) => items.reduce((total, item) => total + item.bytes, 0);

async function describe(rule, options) {
  const { id, label, description = '', source = '' } = rule;
  const root = await resolveRoot(rule);
  const scan = root ? await listEligible(root, options) : { found: [], partial: false };
  const sorted = scan.found.sort((first, second) => second.bytes - first.bytes);
  // Every eligible file gets a record, so the whole category can be chosen; only the largest are listed.
  const records = sorted.map((file) => ({ ...file, id: randomUUID(), rule, root }));
  const listed = records.slice(0, options.maxItems);
  return {
    records,
    category: {
      id, label, description, source,
      available: Boolean(root),
      partial: scan.partial,
      left: scan.left || null,
      files: sorted.length,
      bytes: sum(sorted),
      truncated: records.length > listed.length,
      items: listed.map((record) => ({
        id: record.id,
        relative: record.relative,
        bytes: record.bytes,
        modifiedAt: new Date(record.mtimeMs).toISOString(),
      })),
    },
  };
}

const historyEntry = (batchId) => ({ record, binPath }) => ({
  batchId, id: record.id, key: 'cleanup:' + record.rule.id, label: record.rule.label, root: record.root,
  bytes: record.bytes, originalPath: join(record.root, record.relative), binPath,
});

export function createCleanup({
  rules = cleanupRules(), bin = windowsBin(), volume = volumeUsage, now = Date.now,
  maxEntries = 20000, maxMilliseconds = 8000, maxItems = 300, maxSelection = roundLimit,
  trash = createTrash({ bin }),
} = {}) {
  let plan = null;
  for (const rule of rules) trash.register('cleanup:' + rule.id, rule);

  async function preview(request, { signal } = {}) {
    const categories = [];
    const records = new Map();
    const areas = new Map();
    for (const rule of rules) {
      const options = { now: now(), maxEntries, maxItems, deadline: Date.now() + maxMilliseconds, signal };
      note('work', 'área: ' + rule.label);
      const described = await describe(rule, options);
      note('work', described.category.available ?
        rule.label + ': ' + count(described.category.files) + ' · ' + size(described.category.bytes) : rule.label + ': não encontrada');
      totals('work', '');
      categories.push(described.category);
      areas.set(rule.id, described.records.map((record) => record.id));
      for (const record of described.records) records.set(record.id, record);
    }
    plan = { id: randomUUID(), createdAt: Date.now(), records, areas };
    return { planId: plan.id, minimumAgeDays, maxSelection, categories, cancelled: Boolean(signal?.aborted) };
  }

  function takeSelection(planId, itemIds, categoryIds) {
    if (!plan || plan.id !== planId || Date.now() - plan.createdAt > planLifetime) {
      throw new RequestError('A prévia expirou. Analise novamente.', 409);
    }
    const known = (list, map) => Array.isArray(list) && new Set(list).size === list.length && list.every((id) => map.has(id));
    const valid = known(itemIds, plan.records) && known(categoryIds, plan.areas);
    const ids = valid ? new Set([...itemIds, ...categoryIds.flatMap((id) => plan.areas.get(id))]) : new Set();
    if (!ids.size) throw new RequestError('A seleção não corresponde à prévia.');
    const selection = [...ids].map((id) => plan.records.get(id));
    plan = null;
    return selection;
  }

  async function moveBatch(records) {
    const checked = await Promise.all(records.map(async (record) => ({
      record, reason: await revalidate(record.rule, record.root, record, now()),
    })));
    const entries = checked.filter((check) => !check.reason).map(({ record }) => ({
      id: record.id, root: record.root, path: join(record.root, record.relative), bytes: record.bytes, mtimeMs: record.mtimeMs,
    }));
    let answers = [];
    try {
      if (entries.length) answers = await bin.move(entries);
    } catch {
      answers = entries.map(({ id }) => ({ id, ok: false, reason: 'unknown' }));
    }
    const byId = new Map(answers.map((answer) => [answer.id, answer]));
    return checked.map(({ record, reason }) => {
      const answer = byId.get(record.id);
      if (!reason && answer?.ok) return { record, binPath: answer.binPath };
      return { record, reason: reason || answer?.reason || 'unknown' };
    });
  }

  async function execute({ planId, itemIds = [], categoryIds = [] } = {}) {
    const chosen = takeSelection(planId, itemIds, categoryIds);
    const selection = chosen.slice(0, maxSelection);
    const batchId = randomUUID();
    note('work', 'conferindo ' + count(selection.length) + ' antes de mover');
    const before = await volume();
    const outcomes = [];
    let historySaved = true;
    for (let start = 0; start < selection.length; start += batchSize) {
      const batch = await moveBatch(selection.slice(start, start + batchSize));
      historySaved = await trash.tryRecord(batch.filter((outcome) => !outcome.reason).map(historyEntry(batchId))) && historySaved;
      outcomes.push(...batch);
      const stayed = outcomes.filter((outcome) => outcome.reason).length;
      note('work', 'enviados à Lixeira: ' + (outcomes.length - stayed) + ' de ' + selection.length + (stayed ? ' · ficaram no lugar: ' + stayed : ''));
    }
    const after = await volume();
    const moved = [];
    const skipped = [];
    for (const { record, reason } of outcomes) {
      const summary = { id: record.id, relative: record.relative, category: record.rule.label, bytes: record.bytes };
      if (reason) skipped.push({ ...summary, reason: skipReasons[reason] || skipReasons.failed });
      else moved.push(summary);
    }
    return {
      batchId,
      remaining: chosen.length - selection.length,
      selected: { files: selection.length, bytes: sum(selection) },
      moved,
      movedBytes: sum(moved),
      skipped,
      historySaved,
      volume: { before, after, freedBytes: before && after ? after.freeBytes - before.freeBytes : null },
    };
  }

  return { preview, execute, restore: (request) => trash.restore(request) };
}
