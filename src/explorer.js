import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { ambiguousPath } from './eligibility.js';

/**
 * Always selects the item inside its parent, so Explorer never launches the target.
 * Windows names cannot contain quotes, so a quoted path is a single argument.
 */
export async function openInExplorer({ path }) {
  if (process.platform !== 'win32' || path.includes('"') || ambiguousPath(path)) throw new Error('Explorador indisponível.');
  const quoted = '"' + path + '"';
  const child = spawn(join(process.env.SystemRoot, 'explorer.exe'), ['/select,' + quoted], {
    windowsVerbatimArguments: true, detached: true, stdio: 'ignore',
  });
  await once(child, 'spawn');
  child.unref();
}
