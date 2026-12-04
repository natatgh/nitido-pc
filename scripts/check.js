import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Syntax check for every interface script, which the tests never import.
const folder = new URL('../public/', import.meta.url);
for (const name of readdirSync(folder).filter((file) => file.endsWith('.js'))) {
  const result = spawnSync(process.execPath, ['--check', fileURLToPath(new URL(name, folder))], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(1);
}
