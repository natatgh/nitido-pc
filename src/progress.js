/**
 * What the long tasks are doing right now, in plain words, for the panel to show. Only real
 * steps are noted. Each channel keeps the latest lines of its current task, in memory.
 */
const kept = 60;
const sampleEvery = 250;
const longest = 160;

const channels = new Map();
let counter = 0;

function channelOf(name) {
  if (!channels.has(name)) channels.set(name, { lines: [], live: '', sampledAt: 0 });
  return channels.get(name);
}

/** A new task starts clean; the line numbers keep growing. */
export function begin(name) {
  channels.set(name, { lines: [], live: '', sampledAt: 0 });
}

export function note(name, text) {
  const channel = channelOf(name);
  counter += 1;
  channel.lines = [...channel.lines, { n: counter, text: String(text).slice(0, longest) }].slice(-kept);
}

/**
 * For steps too fast to list one by one: keeps the running totals up to date and adds a line
 * for the current step only now and then. Both are given as functions, built only when used.
 */
export function sample(name, step, totals) {
  const channel = channelOf(name);
  if (totals) channel.live = totals;
  if (Date.now() - channel.sampledAt < sampleEvery) return;
  note(name, step());
  channel.sampledAt = Date.now();
}

export function totals(name, text) {
  channelOf(name).live = text;
}

export function read(name, after = 0) {
  const channel = channelOf(name);
  const live = typeof channel.live === 'function' ? channel.live() : channel.live;
  return { lines: channel.lines.filter((line) => line.n > after), live };
}

const published = ['work', 'updates', 'programs', 'tools'];

/** The only door the panel has to this module. */
export const progressReader = Object.freeze({
  read: async ({ channel, after } = {}) => (published.includes(channel) ?
    read(channel, Number.isSafeInteger(after) ? after : 0) : { lines: [], live: '' }),
});

export function size(value) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  let amount = value;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return amount.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' ' + units[unit];
}

export const count = (value) => value.toLocaleString('pt-BR') + (value === 1 ? ' arquivo' : ' arquivos');
