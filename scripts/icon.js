/** Builds the program icon from the mascot drawn in the interface, so no image file is shipped. */
import { mascot } from '../public/pixel.js';

const colors = { k: '5a4ca6', v: 'b49cff', d: '1a1633', e: '7ef0c0', m: '7ef0c0', y: 'ffd166' };

function bitmap(rows, scale) {
  const side = Math.max(rows.length, rows[0].length);
  const size = side * scale;
  const top = Math.floor((side - rows.length) / 2);
  const left = Math.floor((side - rows[0].length) / 2);
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  // The height counts the picture and its transparency mask.
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const color = colors[rows[Math.floor(y / scale) - top]?.[Math.floor(x / scale) - left]];
      if (!color) continue;
      // Bitmaps are stored bottom up, blue first.
      const at = ((size - 1 - y) * size + x) * 4;
      pixels.set([...Buffer.from(color, 'hex').reverse(), 255], at);
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return { size, data: Buffer.concat([header, pixels, mask]) };
}

export function iconFile(rows = mascot('pronto'), scales = [1, 2, 3, 4]) {
  const images = scales.map((scale) => bitmap(rows, scale));
  const directory = Buffer.alloc(6 + images.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);
  let offset = directory.length;
  images.forEach(({ size, data }, index) => {
    const at = 6 + index * 16;
    directory.writeUInt8(size, at);
    directory.writeUInt8(size, at + 1);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(data.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([directory, ...images.map((image) => image.data)]);
}
