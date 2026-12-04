import { readFile } from 'node:fs/promises';
import { RequestError } from './errors.js';
import { runPowerShell } from './powershell.js';

async function run(request) {
  const script = await readFile(new URL('./registry.ps1', import.meta.url), 'utf8');
  const answers = await runPowerShell(script, request);
  // Without the closing line the answer is incomplete and cannot be trusted.
  if (!answers.some((answer) => answer.done)) throw new RequestError('O Windows não respondeu sobre o registro.', 422);
  return answers.filter((answer) => !answer.done);
}

/**
 * Values of the current user only (HKEY_CURRENT_USER). `prefix` moves every key under an
 * isolated one, so that tests never touch real settings.
 */
export function createRegistry({ prefix = '' } = {}) {
  async function read(values) {
    const answers = await run({ action: 'read', prefix, values: values.map(({ key, name }) => ({ key, name })) });
    if (answers.length !== values.length || answers.some((answer) => answer.error)) {
      throw new RequestError('Não foi possível ler o registro do Windows.', 422);
    }
    return answers.map(({ exists, type, data }) => (exists ? { exists, type, data } : { exists: false }));
  }

  async function write(changes) {
    const answers = await run({ action: 'write', prefix, values: changes });
    if (answers.length !== changes.length || answers.some((answer) => !answer.ok)) {
      throw new RequestError('Não foi possível gravar no registro do Windows.', 422);
    }
  }

  return { read, write };
}
