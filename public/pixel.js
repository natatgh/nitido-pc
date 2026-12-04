/** Own 5×7 bitmap font and drawings. Everything is SVG built here: no fonts or images are loaded. */
const font = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
  ',': '00 00 00 00 00 01 10', '.': '0 0 0 0 0 0 1', '%': '11001 11010 00010 00100 01000 01011 10011',
  '-': '000 000 000 111 000 000 000', '—': '00000 00000 00000 11111 00000 00000 00000',
  '?': '01110 10001 00001 00010 00100 00000 00100', '!': '1 1 1 1 1 0 1',
};

const marks = {
  '́': [[3, 0], [2, 1]],
  '̂': [[2, 0], [1, 1], [3, 1]],
  '̃': [[1, 1], [2, 0], [3, 1], [4, 0]],
  '̧': [[2, 9], [1, 10]],
};

/** Lit cells of a line of text. Rows 0–1 are for accents and 9–10 for the cedilla. */
export function textCells(content) {
  const cells = [];
  let left = 0;
  for (const char of String(content).toUpperCase()) {
    if (/\s/.test(char)) {
      left += 4;
      continue;
    }
    const [base, mark] = char.normalize('NFD');
    const rows = font[base]?.split(' ');
    if (!rows) continue;
    rows.forEach((row, y) => [...row].forEach((bit, x) => { if (bit === '1') cells.push([left + x, y + 2]); }));
    (marks[mark] || []).forEach(([x, y]) => cells.push([left + x, y]));
    left += rows[0].length + 1;
  }
  return { cells, width: Math.max(0, left - 1), height: 11 };
}

export const icons = Object.freeze({
  inicio: ['...##...', '..####..', '.######.', '########', '.##..##.', '.##..##.', '.##..##.', '........'],
  limpeza: ['......##', '.....##.', '....##..', '..###...', '.#####..', '######..', '#.#.#...', '#.#.#...'],
  mapa: ['##......', '##..##..', '##..##..', '##..##.#', '##.###.#', '##.###.#', '########', '........'],
  copias: ['#####...', '#...#...', '#.#####.', '#.#...#.', '###...#.', '..#...#.', '..#####.', '........'],
  atualizacoes: ['...##...', '..####..', '.######.', '...##...', '...##...', '...##...', '........', '########'],
  programas: ['########', '#......#', '#.#..#.#', '#..##..#', '#..##..#', '#.#..#.#', '#......#', '########'],
  restos: ['........', '.##.....', '####..#.', '.##..###', '......#.', '..#.....', '.###..##', '########'],
  grandes: ['########', '#......#', '#.####.#', '#.####.#', '#.####.#', '#......#', '########', '........'],
  lixeira: ['..####..', '########', '........', '.######.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.######.'],
  'ao-ligar': ['...##...', '.#.##.#.', '##.##.##', '#..##..#', '#......#', '##....##', '.######.', '........'],
  ajustes: ['.#...##.', '###..##.', '.#...##.', '.#..####', '.#...##.', '####.##.', '.#...##.', '........'],
  ferramentas: ['.##.....', '###..#..', '#####...', '.####...', '...###..', '....###.', '.....##.', '........'],
  relatorio: ['######..', '#....##.', '#.##..#.', '#.....#.', '#.#####.', '#.....#.', '#.##..#.', '#######.'],
  trofeu: ['########', '#.####.#', '#.####.#', '.######.', '..####..', '...##...', '...##...', '.######.'],
});

const face = {
  pronto: ['..kvddddddddvk..', '..kvdeeddeedvk..', '..kvddddddddvk..', '..kvdddmmdddvk..'],
  procurando: ['..kvdddeedeevk..', '..kvdddeedeevk..', '..kvddddddddvk..', '..kvdddmmdddvk..'],
  achou: ['..kvdeeddeedvk..', '..kvdeeddeedvk..', '..kvddmmmmddvk..', '..kvdddmmdddvk..'],
  limpo: ['..kvdeeddeedvk..', '..kveddeeddevk..', '..kvdmddddmdvk..', '..kvddmmmmddvk..'],
};

/** The mascot in one of its moods. */
export function mascot(mood) {
  return [
    '.......yy.......', '.......kk.......', '....kkkkkkkk....', '...kvvvvvvvvk...', '..kvddddddddvk..',
    ...(face[mood] || face.pronto),
    '...kvvvvvvvvk...', '....kkkkkkkk....', '..kkvvvyyvvvkk..', '..kk.kvvvvk.kk..', '.....kk..kk.....', '....kkk..kkk....',
  ];
}

const svg = (tag, attributes = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
};

/** Solid cells overlap a little to avoid seams; blocky ones keep a visible gap, like an LED panel. */
const squares = (cells, size = 0.9) => cells
  .map(([x, y]) => 'M' + x + ' ' + y + 'h' + size + 'v' + size + 'h-' + size + 'z').join('');

/** A drawing from rows of characters; each character becomes a CSS class "c-x". */
export function sprite(rows, className) {
  const root = svg('svg', { viewBox: '0 0 ' + rows[0].length + ' ' + rows.length, class: className, 'aria-hidden': 'true' });
  const layers = new Map();
  rows.forEach((row, y) => [...row].forEach((char, x) => {
    if (char === '.') return;
    if (!layers.has(char)) layers.set(char, []);
    layers.get(char).push([x, y]);
  }));
  for (const [char, cells] of layers) {
    root.append(svg('path', { d: squares(cells), class: 'c-' + (char === '#' ? 'v' : char) }));
  }
  return root;
}

/** Replaces the content with pixel lettering, keeping the words available to screen readers. */
export function pixelText(target, content, { led = false } = {}) {
  const { cells, width, height } = textCells(content);
  const words = document.createElement('span');
  words.className = 'sr';
  words.textContent = content;
  const drawing = svg('svg', { viewBox: '0 0 ' + Math.max(1, width) + ' ' + height, class: 'px', 'aria-hidden': 'true' });
  drawing.append(svg('path', { d: squares(cells, led ? 0.86 : 1.04), fill: 'currentColor' }));
  target.replaceChildren(words, drawing);
}

/** A ring of ticks, like a dial. kindAt receives the tick position and names its class. */
export function ring(target, count, kindAt) {
  target.setAttribute('viewBox', '-50 -50 100 100');
  target.replaceChildren(...Array.from({ length: count }, (_, index) => svg('rect', {
    x: -0.8, y: -49, width: 1.6, height: 15, class: kindAt(index), transform: 'rotate(' + (index * 360) / count + ')',
  })));
}

/** A row or column of blocks. kindAt receives the block position and names its class. */
export function blocks(target, count, kindAt, vertical = false) {
  const size = vertical ? '0 0 10 ' + count * 4 : '0 0 ' + count * 4 + ' 10';
  target.setAttribute('viewBox', size);
  target.setAttribute('preserveAspectRatio', 'none');
  target.replaceChildren(...Array.from({ length: count }, (_, index) => svg('rect', vertical ?
    { x: 0, y: (count - 1 - index) * 4, width: 10, height: 3, class: kindAt(index) } :
    { x: index * 4, y: 0, width: 3, height: 10, class: kindAt(index) })));
}
