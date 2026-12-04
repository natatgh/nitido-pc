import { createHash } from 'node:crypto';
import { elevator, embedded } from './elevated.js';
import { statSync } from 'node:fs';
import { RequestError } from './errors.js';
import { runPowerShell } from './powershell.js';
import { createRegistry } from './registry.js';

const approvedKey = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\';
const switchable = { user: ['Run', 'StartupFolder'], machine: ['Run', 'Run32', 'StartupFolder'] };
// Difference between 1601, where Windows file times start, and 1970.
const epochGap = 11644473600000n;

// Read only: Run keys, Startup folders and the on/off flags kept by Task Manager.
const script = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$approved = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved'
function Get-Flag($hive, $kind, $name) {
  $value = (Get-ItemProperty -LiteralPath "$($hive):\\$approved\\$kind").$name
  if ($value) { [int]$value[0] } else { $null }
}
function Out-Item($name, $command, $source, $state, $file, $kind, $key) {
  [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ name = $name; command = $command; source = $source; state = $state; file = [bool]$file; approved = $kind; key = $key }))
}
$keys = @(
  @('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Run', 'user'),
  @('HKLM', 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Run', 'machine'),
  @('HKLM', 'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run', 'Run32', 'machine'))
foreach ($entry in $keys) {
  $key = Get-Item -LiteralPath "$($entry[0]):\\$($entry[1])"
  foreach ($name in $key.GetValueNames()) {
    if ($name) { Out-Item $name ([string]$key.GetValue($name, '', 'DoNotExpandEnvironmentNames')) $entry[3] (Get-Flag $entry[0] $entry[2] $name) $false $entry[2] $name }
  }
}
$folders = @(@([Environment]::GetFolderPath('Startup'), 'HKCU', 'user'), @([Environment]::GetFolderPath('CommonStartup'), 'HKLM', 'machine'))
foreach ($entry in $folders) {
  foreach ($file in Get-ChildItem -LiteralPath $entry[0] -File) {
    if ($file.Name -ne 'desktop.ini') { Out-Item $file.BaseName $file.FullName $entry[2] (Get-Flag $entry[1] 'StartupFolder' $file.Name) $true 'StartupFolder' $file.Name }
  }
}
[Console]::Out.WriteLine('{"done":true}')
`;

/** True for an existing local file. Network paths are never touched. */
function onDisk(path) {
  const expanded = path.replace(/%([^%]+)%/g, (whole, name) => process.env[name] ?? whole);
  if (!/^[a-z]:\\/i.test(expanded)) return false;
  try {
    return statSync(expanded).isFile();
  } catch {
    return false;
  }
}

/**
 * Keeps the program path only: arguments can carry tokens or passwords. An unquoted path
 * with spaces is only accepted up to a file that really exists, as Windows resolves it.
 * Otherwise nothing past the first space is shown.
 */
export function executableOf(command = '', exists = onDisk) {
  const text = command.trim();
  const quoted = /^"([^"]*)"/.exec(text);
  if (quoted) return quoted[1];
  const parts = text.replace(/^"/, '').split(/(\s+)/);
  for (let end = 1; end <= parts.length; end += 2) {
    const prefix = parts.slice(0, end).join('');
    const found = [prefix, prefix + '.exe'].find((candidate) => exists(candidate));
    if (found) return found;
  }
  return /^.*?\.exe(?=\/)/i.exec(parts[0])?.[0] ?? parts[0];
}

async function readWindows() {
  const lines = await runPowerShell(script, {});
  // Without the closing line the reading failed: an empty list would be misleading.
  if (!lines.some((line) => line.done)) throw new Error('Leitura da inicialização incompleta.');
  return lines.filter((line) => !line.done);
}

const identify = (entry) => createHash('sha256')
  .update(JSON.stringify([entry.source, entry.approved, entry.key, entry.name])).digest('hex').slice(0, 16);

const canToggle = (entry) => switchable[entry.source]?.includes(entry.approved) === true && Boolean(entry.key);

/** Writes one flag with administrator rights. Names travel encoded, never as code. */
export const machineFlagScript = (target) => `
$ErrorActionPreference = 'Stop'
$target = ${embedded(target)}
try {
  [Microsoft.Win32.Registry]::SetValue($target.key, $target.name, [Convert]::FromBase64String($target.data), [Microsoft.Win32.RegistryValueKind]::Binary)
  exit 0
} catch { exit 1 }
`;

const isEnabled = (entry) => !(Number.isInteger(entry.state) && entry.state % 2 === 1);

/** The 12 bytes Task Manager writes: a flag, then when the item was turned off. */
function flag(enabled, now) {
  const data = Buffer.alloc(12);
  data[0] = enabled ? 2 : 3;
  if (!enabled) data.writeBigUInt64LE((BigInt(now) + epochGap) * 10000n, 4);
  return data.toString('base64');
}

export function createStartup({ read = readWindows, registry = createRegistry(), now = Date.now, elevate = elevator() } = {}) {
  async function list() {
    const items = (await read()).map((entry) => ({
      id: identify(entry),
      canToggle: canToggle(entry),
      admin: entry.source !== 'user',
      name: String(entry.name),
      // Startup folder entries are the file itself, with no arguments.
      program: entry.file ? String(entry.command) : executableOf(String(entry.command ?? '')),
      source: entry.source === 'user' ? 'Seu usuário' : 'Todos os usuários',
      // Task Manager stores an odd first byte for disabled entries.
      enabled: isEnabled(entry),
    }));
    return { items: items.sort((first, second) => first.name.localeCompare(second.name, 'pt-BR')) };
  }
  /** For everyone's items Windows asks for administrator rights, then the list is read again. */
  async function toggleForAll(entry, id, enabled) {
    const answer = await elevate(machineFlagScript({
      key: 'HKEY_LOCAL_MACHINE\\' + approvedKey + entry.approved, name: String(entry.key), data: flag(enabled, now()),
    }), { timeout: 5 * 60 * 1000 });
    if (answer.cancelled) throw new RequestError('O pedido de administrador não foi aceito. Nada mudou.', 403);
    const after = (await read()).find((candidate) => identify(candidate) === id);
    if (answer.code !== 0 || !after || isEnabled(after) !== enabled) {
      throw new RequestError('O Windows não confirmou a mudança. Atualize a lista e confira.', 422);
    }
    return { name: String(entry.name), enabled };
  }

  /** Turns one item on or off, in the same place Task Manager uses. */
  async function toggle({ id, enabled } = {}) {
    if (typeof enabled !== 'boolean') throw new RequestError('Pedido inválido.');
    const entry = (await read()).find((candidate) => identify(candidate) === id);
    if (!entry) throw new RequestError('Este item não está mais na inicialização. Atualize a lista.', 404);
    if (!canToggle(entry)) throw new RequestError('Este item não pode ser mudado.', 403);
    if (entry.source !== 'user') return toggleForAll(entry, id, enabled);
    const target = { key: approvedKey + entry.approved, name: String(entry.key), type: 'Binary', data: flag(enabled, now()) };
    await registry.write([target]);
    const [saved] = await registry.read([target]).catch(() => {
      throw new RequestError('Não foi possível confirmar; a mudança pode ter sido feita. Confira no Gerenciador de Tarefas.', 422);
    });
    if (!saved.exists || saved.data !== target.data) {
      throw new RequestError('O Windows não confirmou a mudança. Confira no Gerenciador de Tarefas.', 422);
    }
    return { name: String(entry.name), enabled };
  }

  return { list, toggle };
}
