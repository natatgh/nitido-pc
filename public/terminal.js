import { element, request } from './api-client.js';

const pollEvery = 400;
const visible = 6;
const logged = 200;

const clock = (milliseconds) => {
  const seconds = Math.floor(milliseconds / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
};

const rows = (lines) => lines.map((line) => element('li', { textContent: line }));

/**
 * A read only console shown under a status line while a task runs. It only prints what the
 * app reports. When the task ends, what was printed stays folded under "Ver registro".
 */
export function openTerminal(anchorId, title, channel = 'work', cancellable = false) {
  const anchor = document.getElementById(anchorId);
  anchor.parentElement.querySelectorAll(':scope > .terminal[data-channel="' + channel + '"]').forEach((old) => old.remove());
  const startedAt = Date.now();
  const lines = [];
  let last = 0;
  let live = '';
  let closed = false;
  let timer = null;
  const time = element('span', { textContent: '00:00' });
  const list = element('ul', { ariaHidden: 'true' });
  const totals = element('p', { className: 'terminal-live' });
  const stop = cancellable ? element('button', { type: 'button', className: 'terminal-stop', textContent: 'Cancelar' }) : '';
  let cancelled = false;
  if (stop) {
    // Screens lock their buttons while they work; this one has to stay usable.
    stop.dataset.keep = 'true';
    stop.addEventListener('click', async () => {
      cancelled = true;
      stop.disabled = true;
      stop.textContent = 'Cancelando…';
      await request('/api/progress/cancel', {}).catch(() => {
        stop.disabled = false;
        stop.textContent = 'Cancelar';
      });
    });
  }
  const box = element('div', { className: 'terminal' },
    element('div', { className: 'terminal-bar' }, element('strong', { textContent: 'NT-01 · ' + title }), element('span', {}, stop, ' ', time)),
    list, totals);
  box.dataset.channel = channel;
  anchor.after(box);

  function draw() {
    time.textContent = clock(Date.now() - startedAt);
    list.replaceChildren(...rows(lines.slice(-visible)));
    totals.textContent = live;
  }

  async function pull() {
    try {
      const result = await request('/api/progress/read', { channel, after: last });
      for (const line of result.lines) {
        last = line.n;
        lines.push(line.text);
      }
      lines.splice(0, Math.max(0, lines.length - logged));
      live = result.live;
    } catch {
      // A missed reading only delays the lines; the task itself reports its own errors.
    }
    draw();
  }

  async function follow() {
    await pull();
    if (!closed) timer = setTimeout(follow, pollEvery);
  }
  timer = setTimeout(follow, pollEvery / 2);

  return {
    get cancelled() { return cancelled; },
    async close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      await pull();
      if (!lines.length) {
        box.remove();
        return;
      }
      const all = [...lines, ...(live ? [live] : [])];
      const log = element('details', { className: 'terminal done' },
        element('summary', { textContent: 'Ver registro (' + clock(Date.now() - startedAt) + ')' }),
        element('ul', {}, ...rows(all)));
      log.dataset.channel = channel;
      box.replaceWith(log);
    },
  };
}

/** Runs a task with the console open. */
export async function withTerminal(anchorId, title, task, channel, cancellable) {
  const terminal = openTerminal(anchorId, title, channel, cancellable);
  try {
    return await task(terminal);
  } finally {
    await terminal.close();
  }
}
