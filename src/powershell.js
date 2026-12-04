import { spawn } from 'node:child_process';
import { join } from 'node:path';

const defaultTimeout = 60000;
const bootstrap = '& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))))';

const asciiJson = (value) => JSON.stringify(value)
  .replace(/[^\x00-\x7e]/g, (char) => '\\' + 'u' + char.charCodeAt(0).toString(16).padStart(4, '0'));

/**
 * Runs a script shipped with the app. Data travels as JSON on stdin, never inside the
 * command line. Returns one object per JSON line, so partial results survive.
 */
export async function runPowerShell(script, input, { timeout = defaultTimeout } = {}) {
  if (process.platform !== 'win32') throw new Error('Disponível apenas no Windows.');
  const executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // The script is the first line of stdin: on the command line it would not fit.
  const encoded = Buffer.from(bootstrap, 'utf16le').toString('base64');
  const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-Sta', '-EncodedCommand', encoded], {
    stdio: ['pipe', 'pipe', 'ignore'], timeout, windowsHide: true,
  });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.stdin.on('error', () => {});
  child.stdin.end(Buffer.from(script, 'utf8').toString('base64') + '\n' + asciiJson(input));
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/).flatMap((line) => {
    try {
      return line.startsWith('{') ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}
