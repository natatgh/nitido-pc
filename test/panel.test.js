import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const folder = new URL('../public/', import.meta.url);

test('cada módulo do painel importa só o que o outro exporta', async () => {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.js'));
  const sources = new Map(await Promise.all(names.map(async (name) => [name, await readFile(new URL(name, folder), 'utf8')])));
  for (const [name, source] of sources) {
    for (const [, list, target] of source.matchAll(/^import \{([^}]+)\} from '\.\/([^']+)';/gm)) {
      const exported = new Set([...sources.get(target).matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map((match) => match[1]));
      for (const wanted of list.split(',').map((item) => item.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        assert.ok(exported.has(wanted), name + ' importa ' + wanted + ' de ' + target);
      }
    }
  }
});
