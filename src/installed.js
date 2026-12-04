import { runPowerShell } from './powershell.js';
import { rehearsing } from './rehearsal.js';

export const uninstallKeys = [
  { hive: 'LocalMachine', path: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
  { hive: 'LocalMachine', path: 'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
  { hive: 'CurrentUser', path: 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
];

// Read only: the same registry list Windows shows under installed programs.
const readScript = `
$ErrorActionPreference = 'SilentlyContinue'
$ask = [Console]::In.ReadLine() | ConvertFrom-Json
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
foreach ($root in $ask.keys) {
  $list = [Microsoft.Win32.Registry]::($root.hive).OpenSubKey($root.path)
  if (-not $list) { continue }
  foreach ($id in $list.GetSubKeyNames()) {
    $key = $list.OpenSubKey($id)
    if (-not $key) { continue }
    $name = [string]$key.GetValue('DisplayName')
    if (-not $name) { continue }
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{
      key = $root.hive + '\' + $root.path + '\' + $id; id = $id; name = $name
      publisher = [string]$key.GetValue('Publisher'); version = [string]$key.GetValue('DisplayVersion')
      sizeKb = [string]$key.GetValue('EstimatedSize'); date = [string]$key.GetValue('InstallDate')
      location = [string]$key.GetValue('InstallLocation'); command = [string]$key.GetValue('UninstallString')
      installer = [string]$key.GetValue('WindowsInstaller'); system = [string]$key.GetValue('SystemComponent')
      locked = [string]$key.GetValue('NoRemove'); parent = [string]$key.GetValue('ParentKeyName')
      release = [string]$key.GetValue('ReleaseType'); icon = [string]$key.GetValue('DisplayIcon')
    }))
  }
}
[Console]::Out.WriteLine('{"done":true}')
`;

// Opens the uninstaller and waits for it, including the copies it starts. Windows itself
// asks for administrator rights when the uninstaller needs them.
const launchScript = `
$ErrorActionPreference = 'Stop'
$ask = [Console]::In.ReadLine() | ConvertFrom-Json
try {
  $start = @{ FilePath = [string]$ask.file; Wait = $true; PassThru = $true }
  if ($ask.args) { $start.ArgumentList = [string]$ask.args }
  $process = Start-Process @start
  [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ code = [int]$process.ExitCode }))
} catch {
  [Console]::Out.WriteLine('{"refused":true}')
}
`;

export async function readInstalled(keys = uninstallKeys) {
  const lines = await runPowerShell(readScript, { keys });
  // Without the closing line the reading failed: an empty list would be misleading.
  if (!lines.some((line) => line.done)) throw new Error('Leitura dos programas incompleta.');
  return lines.filter((line) => !line.done);
}

export async function launchUninstaller({ file, args }, { timeout } = {}) {
  if (rehearsing()) return { refused: true };
  const [answer] = await runPowerShell(launchScript, { file, args }, { timeout });
  return answer || { unknown: true };
}
