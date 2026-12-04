import { runPowerShell } from './powershell.js';

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
// Left out of any drive map: Windows keeps these closed.
export const closedFolders = Object.freeze(['$recycle.bin', 'system volume information']);

/** Every drive letter but the Windows one can be mapped; only those present are offered. */
export function driveRoots(system = process.env.SystemDrive || 'C:') {
  return letters.filter((letter) => letter !== system[0].toUpperCase()).map((letter) => ({
    id: 'drive-' + letter.toLowerCase(), label: 'Disco ' + letter + ':', path: () => letter + ':\\', drive: true,
  }));
}

// Read only. Network drives and discs are left out.
const script = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
foreach ($drive in [IO.DriveInfo]::GetDrives()) {
  if (($drive.DriveType -eq 'Fixed' -or $drive.DriveType -eq 'Removable') -and $drive.IsReady -and
      $drive.Name.Substring(0, 2) -ne $env:SystemDrive) {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ letter = $drive.Name.Substring(0, 1); removable = $drive.DriveType -eq 'Removable'
      total = $drive.TotalSize; free = $drive.AvailableFreeSpace }))
  }
}
`;

export async function listDrives() {
  if (process.platform !== 'win32') return [];
  const found = await runPowerShell(script, {});
  return found.map((drive) => ({ ...drive, id: 'drive-' + drive.letter.toLowerCase() }));
}
