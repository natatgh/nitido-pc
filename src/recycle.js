import { readFile } from 'node:fs/promises';
import { runPowerShell } from './powershell.js';
import { rehearsing } from './rehearsal.js';

const restoreTimeout = 180000;
const emptyTimeout = 600000;

async function run(request, options) {
  const script = await readFile(new URL('./recycle.ps1', import.meta.url), 'utf8');
  return runPowerShell(script, request, options);
}

/** quotaLimit can only lower the Recycle Bin limit read from Windows. */
export function windowsBin({ quotaLimit } = {}) {
  const restoreMany = (items) => run({ action: 'restore', items }, { timeout: restoreTimeout });
  return {
    move: (entries) => run({ action: 'move', entries, quotaLimit }),
    restoreMany,
    purge: (items) => run({ action: 'purge', items }, { timeout: restoreTimeout }),
    async info() {
      const [answer] = await run({ action: 'info' });
      if (!answer) throw new Error('Lixeira não medida.');
      return { bytes: answer.bytes, items: answer.items };
    },
    async empty() {
      if (rehearsing()) return { ok: false };
      const [answer] = await run({ action: 'empty' }, { timeout: emptyTimeout });
      return answer || { ok: false };
    },
    async restore(item) {
      const [answer] = await restoreMany([{ id: 'item', ...item }]);
      return answer || { ok: false };
    },
  };
}
