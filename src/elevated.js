import { runPowerShell } from './powershell.js';
import { rehearsing } from './rehearsal.js';

// Asks Windows for administrator rights for one fixed script. The panel itself stays unprivileged.
const launcher = `
$ErrorActionPreference = 'Stop'
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
try {
  $shell = [IO.Path]::Combine($env:SystemRoot, 'System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  $process = Start-Process -FilePath $shell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', $request.command)
  [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ code = $process.ExitCode }))
} catch {
  [Console]::Out.WriteLine('{"cancelled":true}')
}
`;

/** Values for a script travel inside it as base64, so no text of theirs is ever read as code. */
export const embedded = (value) =>
  "([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + Buffer.from(JSON.stringify(value), 'utf8').toString('base64') +
  "')) | ConvertFrom-Json)";

/** Returns { code } of the elevated script, { cancelled } or { unknown } when nothing came back. */
export function elevator(run = runPowerShell) {
  return async (script, { timeout } = {}) => {
    if (run === runPowerShell && rehearsing()) return { cancelled: true };
    const command = Buffer.from(script, 'utf16le').toString('base64');
    const [answer] = await run(launcher, { command }, { timeout });
    return answer || { unknown: true };
  };
}
