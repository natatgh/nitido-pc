import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, toNamespacedPath } from 'node:path';
import { test } from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { cleanupRules } from '../src/rules.js';

const later = () => Date.now() + 8 * 24 * 60 * 60 * 1000;

async function fixture(context) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-clean-test-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'area');
  const bin = join(base, 'lixeira');
  const outside = join(base, 'fora');
  await Promise.all([root, bin, outside].map((path) => mkdir(path)));
  return { base, root, bin, outside };
}

/** Test double: "recycles" by renaming into a folder inside the fixture. */
function fakeBin(folder, calls = []) {
  return {
    async move(entries) {
      calls.push(...entries);
      return Promise.all(entries.map(async (entry) => {
        const binPath = join(folder, entry.id);
        await rename(entry.path, binPath);
        return { id: entry.id, ok: true, binPath };
      }));
    },
    async restore({ binPath, originalPath }) {
      await rename(binPath, originalPath);
      return { ok: true };
    },
  };
}

function service(root, bin, extra = {}) {
  return createCleanup({
    rules: [{ id: 'temp', label: 'Temporários', root: () => root }],
    bin,
    now: later,
    ...extra,
  });
}

const items = (plan) => plan.categories.flatMap((category) => category.items);
const find = (plan, relative) => items(plan).find((item) => item.relative === relative);

test('só oferece arquivos sem alterações há sete dias', async (context) => {
  const { root, bin } = await fixture(context);
  await writeFile(join(root, 'novo.tmp'), 'abc');
  const recent = await service(root, fakeBin(bin), { now: () => Date.now() }).preview();
  assert.equal(items(recent).length, 0);
  const aged = await service(root, fakeBin(bin)).preview();
  assert.deepEqual(items(aged).map((item) => [item.relative, item.bytes]), [['novo.tmp', 3]]);
});

test('move apenas o que foi selecionado e permite restaurar', async (context) => {
  const { root, bin } = await fixture(context);
  await writeFile(join(root, 'sai.tmp'), 'sair');
  await writeFile(join(root, 'fica.tmp'), 'ficar');
  const cleanup = service(root, fakeBin(bin));
  const plan = await cleanup.preview();
  const chosen = find(plan, 'sai.tmp');

  const result = await cleanup.execute({ planId: plan.planId, itemIds: [chosen.id] });
  assert.deepEqual(result.moved.map((item) => item.relative), ['sai.tmp']);
  assert.equal(result.movedBytes, 4);
  assert.equal(result.selected.bytes, 4);
  assert.ok('freedBytes' in result.volume);
  await assert.rejects(readFile(join(root, 'sai.tmp')));
  assert.equal(await readFile(join(root, 'fica.tmp'), 'utf8'), 'ficar');

  await cleanup.restore({ itemId: chosen.id });
  assert.equal(await readFile(join(root, 'sai.tmp'), 'utf8'), 'sair');
  await assert.rejects(cleanup.restore({ itemId: chosen.id }), /não está disponível/);
});

test('recusa plano desconhecido, reutilizado e identificadores inventados', async (context) => {
  const { root, bin, outside } = await fixture(context);
  await writeFile(join(root, 'a.tmp'), 'a');
  const calls = [];
  const cleanup = service(root, fakeBin(bin, calls));
  const plan = await cleanup.preview();
  const id = items(plan)[0].id;
  await assert.rejects(cleanup.execute({ planId: 'x', itemIds: [id] }), /Analise novamente/);
  await assert.rejects(cleanup.execute({ planId: plan.planId, itemIds: [join(outside, 'z')] }), /seleção/);
  await assert.rejects(cleanup.execute({ planId: plan.planId, itemIds: [] }), /seleção/);
  assert.equal(calls.length, 0);
  await cleanup.execute({ planId: plan.planId, itemIds: [id] });
  await assert.rejects(cleanup.execute({ planId: plan.planId, itemIds: [id] }), /Analise novamente/);
});

test('pula arquivo alterado depois da análise e pasta trocada por redirecionamento', async (context) => {
  const { root, bin, outside } = await fixture(context);
  await mkdir(join(root, 'sub'));
  await writeFile(join(root, 'muda.tmp'), 'antes');
  await writeFile(join(root, 'sub', 'dado.tmp'), 'igual');
  await writeFile(join(outside, 'dado.tmp'), 'igual');
  const calls = [];
  const cleanup = service(root, fakeBin(bin, calls));
  const plan = await cleanup.preview();
  await writeFile(join(root, 'muda.tmp'), 'depois, maior');
  await rm(join(root, 'sub'), { recursive: true });
  await symlink(outside, join(root, 'sub'), 'junction');

  const result = await cleanup.execute({ planId: plan.planId, itemIds: items(plan).map((item) => item.id) });
  assert.equal(result.moved.length, 0);
  assert.equal(result.skipped.length, 2);
  assert.equal(calls.length, 0);
  assert.equal(await readFile(join(outside, 'dado.tmp'), 'utf8'), 'igual');
});

test('não lista links, arquivos com vários vínculos nem uma raiz redirecionada', async (context) => {
  const { base, root, bin, outside } = await fixture(context);
  await writeFile(join(outside, 'externo.tmp'), 'x');
  await symlink(outside, join(root, 'atalho'), 'junction');
  await link(join(outside, 'externo.tmp'), join(root, 'vinculo.tmp'));
  assert.equal(items(await service(root, fakeBin(bin)).preview()).length, 0);

  const alias = join(base, 'alias');
  await symlink(outside, alias, 'junction');
  const redirected = await service(alias, fakeBin(bin)).preview();
  assert.equal(redirected.categories[0].available, false);

  const escaped = await createCleanup({
    rules: [{ id: 'temp', label: 'T', root: () => outside, within: () => root }],
    bin: fakeBin(bin), now: later,
  }).preview();
  assert.equal(escaped.categories[0].available, false);
});

test('mantém o item quando a Lixeira recusa ou falha', async (context) => {
  const { root } = await fixture(context);
  await writeFile(join(root, 'a.tmp'), 'a');
  for (const move of [
    async (entries) => entries.map(({ id }) => ({ id, ok: false, reason: 'in-use' })),
    async () => { throw new Error('falhou'); },
  ]) {
    const cleanup = service(root, { move });
    const plan = await cleanup.preview();
    const result = await cleanup.execute({ planId: plan.planId, itemIds: [items(plan)[0].id] });
    assert.equal(result.moved.length, 0);
    assert.equal(result.skipped.length, 1);
    assert.ok(result.skipped[0].reason);
    assert.equal(await readFile(join(root, 'a.tmp'), 'utf8'), 'a');
  }
});

test('não sobrescreve um arquivo novo ao restaurar', async (context) => {
  const { root, bin } = await fixture(context);
  await writeFile(join(root, 'a.tmp'), 'velho');
  const cleanup = service(root, fakeBin(bin));
  const plan = await cleanup.preview();
  const { id } = items(plan)[0];
  await cleanup.execute({ planId: plan.planId, itemIds: [id] });
  await writeFile(join(root, 'a.tmp'), 'novo');
  await assert.rejects(cleanup.restore({ itemId: id }), /Já existe/);
  assert.equal(await readFile(join(root, 'a.tmp'), 'utf8'), 'novo');
});

test('as regras de produção ficam dentro do perfil', () => {
  const home = join(tmpdir(), 'perfil-ficticio');
  const rules = cleanupRules(home);
  assert.deepEqual(rules.map((rule) => rule.id), ['temp', 'nvidia-dx', 'nvidia-gl']);
  for (const rule of rules) {
    assert.ok(rule.root().startsWith(join(home, 'AppData', 'Local')));
    assert.equal(rule.within(), home);
  }
});

test('não restaura através de um redirecionamento acima da pasta original', async (context) => {
  const { root, bin, outside } = await fixture(context);
  await mkdir(join(root, 'a', 'b'), { recursive: true });
  await writeFile(join(root, 'a', 'b', 'x.tmp'), 'x');
  const cleanup = service(root, fakeBin(bin));
  const plan = await cleanup.preview();
  const { id } = items(plan)[0];
  await cleanup.execute({ planId: plan.planId, itemIds: [id] });
  await rm(join(root, 'a'), { recursive: true });
  await mkdir(join(outside, 'b'));
  await symlink(outside, join(root, 'a'), 'junction');
  await assert.rejects(cleanup.restore({ itemId: id }), /mudou/);
  await assert.rejects(readFile(join(outside, 'b', 'x.tmp')));
});

test('ignora nomes terminados em ponto ou espaço, que o Windows confunde', async (context) => {
  const { root, bin } = await fixture(context);
  const dotted = toNamespacedPath(join(root, 'x.tmp')) + '.';
  await writeFile(dotted, 'a');
  context.after(() => rm(dotted, { force: true }));
  assert.equal(items(await service(root, fakeBin(bin)).preview()).length, 0);
});
