import assert from 'node:assert/strict';
import test from 'node:test';
import { createReport, memoryReportStore } from '../src/report.js';

const disk = (freeBytes) => ({ drive: 'C:\\', totalBytes: 1000, freeBytes });

function setup(items = []) {
  let free = 100;
  const trash = { list: async () => ({ items }) };
  const report = createReport({ store: memoryReportStore(), trash, volume: async () => disk(free), now: () => Date.parse('2026-12-04T10:00:00Z') });
  return { report, free: (value) => { free = value; } };
}

test('sem atendimento aberto não guarda nada', async () => {
  const { report } = setup();

  await report.observe('cleanup/execute', { moved: [{ category: 'Temporários', bytes: 5 }], skipped: [] });

  assert.deepEqual(await report.read(), { active: false });
});

test('soma só o que foi medido depois de marcar o antes', async () => {
  const items = [
    { bytes: 7, movedAt: '2026-12-04T10:05:00Z', available: true },
    { bytes: 90, movedAt: '2026-12-01T10:00:00Z', available: true },
    { bytes: 30, movedAt: '2026-12-04T10:06:00Z', available: false },
  ];
  const { report, free } = setup(items);
  await report.start();

  await report.observe('cleanup/execute', { moved: [{ category: 'Temporários', bytes: 5 }, { category: 'Temporários', bytes: 2 }], skipped: [{}] });
  await report.observe('map/removeLarge', { moved: [{ bytes: 30 }], movedBytes: 30, skipped: [] });
  await report.observe('leftovers/remove', { moved: 4, movedBytes: 40, skippedCount: 2 });
  await report.observe('trash/restoreBatch', { restored: 1 });
  await report.observe('trash/restore', { restored: true });
  await report.observe('trash/purge', { deleted: 2, bytes: 9 });
  await report.observe('trash/empty', { items: 12, bytes: 400 });
  await report.observe('cleanup/preview', { categories: [] });
  free(160);
  const result = await report.read();

  assert.deepEqual(result.moved, [
    { area: 'Temporários', files: 2, bytes: 7 },
    { area: 'Arquivos grandes e antigos', files: 1, bytes: 30 },
    { area: 'Restos no AppData', files: 4, bytes: 40 },
  ]);
  assert.equal(result.skipped, 3);
  assert.equal(result.restored, 2);
  assert.deepEqual(result.deleted, { files: 2, bytes: 9 });
  assert.deepEqual(result.emptied, { times: 1, items: 12, bytes: 400 });
  assert.deepEqual(result.stillInBin, { files: 1, bytes: 7 });
  assert.equal(result.before.freeBytes, 100);
  assert.equal(result.current.freeBytes, 160);
});

test('não troca o antes sem encerrar, e encerrar limpa', async () => {
  const { report } = setup();
  await report.start();

  await assert.rejects(report.start(), /já está aberto/);
  await report.finish();

  assert.deepEqual(await report.read(), { active: false });
});

test('uma falha ao anotar não derruba a ação e fica avisada', async () => {
  let broken = false;
  const memory = memoryReportStore();
  const store = { load: memory.load, save: async (next) => { if (broken) throw new Error('disco'); await memory.save(next); } };
  const report = createReport({ store, trash: { list: async () => ({ items: [] }) }, volume: async () => disk(1) });
  await report.start();
  broken = true;

  await report.observe('trash/purge', { deleted: 1, bytes: 1 });

  assert.equal((await report.read()).incomplete, true);
});

test('anotações ilegíveis são avisadas e dá para começar de novo', async () => {
  let damaged = true;
  const memory = memoryReportStore();
  const store = {
    load: async () => { if (damaged) throw new Error('ilegível'); return memory.load(); },
    save: async (next) => { damaged = false; await memory.save(next); },
  };
  const report = createReport({ store, trash: { list: async () => ({ items: [] }) }, volume: async () => disk(1) });

  const before = await report.read();
  await report.start();

  assert.deepEqual(before, { active: false, damaged: true });
  assert.equal((await report.read()).active, true);
});
