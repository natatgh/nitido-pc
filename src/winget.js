import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { rehearsing } from './rehearsal.js';

const outputLimit = 2 * 1024 * 1024;

/** Runs the Windows package manager of this user. Arguments are passed as a list, never as a command line. */
export function runWinget(args, { timeout, onText }) {
  if (process.platform !== 'win32' || (rehearsing() && args.includes('--id'))) return Promise.resolve({ code: null, output: '' });
  const executable = join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe');
  return new Promise((resolve) => {
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout, windowsHide: true });
    const chunks = [];
    let size = 0;
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size <= outputLimit) chunks.push(chunk);
      onText?.(chunk.toString('utf8'));
    });
    child.once('error', () => resolve({ code: null, output: '' }));
    child.once('close', (code) => resolve({ code, output: Buffer.concat(chunks).toString('utf8') }));
  });
}

const bar = /[\u2580-\u259f]/g;

/** What winget printed, ready to show: its progress bar apart, spinners and rules left out. */
export function readable(text) {
  const lines = [];
  let progress = '';
  for (const raw of text.split(/[\r\n]+/)) {
    const line = raw.replace(bar, '').trim();
    if (raw.search(bar) >= 0) progress = line;
    else if (/\p{L}{2}/u.test(line)) lines.push(line.replace(/\s{2,}/g, '  '));
  }
  return { lines, progress };
}

const packageId = /^[A-Za-z0-9][\w.+-]*$/;

/**
 * Reads the table of "winget upgrade". Its titles are translated, so columns are found by
 * position: name, id, installed version, available version and, usually, source.
 * Rows that do not line up (cut or wide characters) are left out rather than guessed.
 */
export function parseUpgrades(output) {
  const lines = output.split('\n').map((line) => line.replace(/\r+$/, '').split('\r').pop());
  const rule = lines.findIndex((line) => /^-{20,}\s*$/.test(line));
  if (rule < 1) return [];
  const starts = [...lines[rule - 1].matchAll(/\S+/g)].map((match) => match.index);
  if (starts.length < 4) return [];
  const [, idAt, currentAt, availableAt, sourceAt = Infinity] = starts;
  const found = new Map();
  for (const line of lines.slice(rule + 1)) {
    const cell = (from, to) => line.slice(from, to).trim();
    const item = {
      name: cell(0, idAt), id: cell(idAt, currentAt), current: cell(currentAt, availableAt), available: cell(availableAt, sourceAt),
    };
    const aligned = [idAt, currentAt, availableAt].every((at) => line[at - 1] === ' ');
    if (aligned && item.name && packageId.test(item.id) && /\d/.test(item.available) && !/\s/.test(item.available)) {
      found.set(item.id, item);
    }
  }
  return [...found.values()];
}
