import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { icons, mascot, textCells } from '../public/pixel.js';

test('desenha todas as letras usadas nos títulos e nos números', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const titles = [...page.matchAll(/data-pixel>([^<]+)</g)].map((match) => match[1]);
  assert.ok(titles.length >= 7);
  for (const title of [...titles, '0123456789,.% B KB MB GB TB —', 'Varrer', 'Revisar']) {
    for (const char of title) {
      if (char !== ' ') assert.ok(textCells(char).cells.length > 0, 'sem desenho: ' + char);
    }
  }
});

test('acentos ficam acima da letra e a largura acompanha o texto', () => {
  const plain = textCells('I');
  const accented = textCells('Í');
  assert.ok(accented.cells.length > plain.cells.length);
  assert.ok(Math.min(...accented.cells.map(([, y]) => y)) < Math.min(...plain.cells.map(([, y]) => y)));
  assert.equal(textCells('II').width, plain.width * 2 + 1);
});

test('os desenhos têm linhas do mesmo tamanho', () => {
  const drawings = [...Object.values(icons), ...['pronto', 'procurando', 'achou', 'limpo'].map(mascot)];
  for (const rows of drawings) assert.equal(new Set(rows.map((row) => row.length)).size, 1);
});
