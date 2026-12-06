import { spawn } from 'node:child_process';

// Read-only Windows counters. Use the busiest physical disk, rather than its occupied space.
const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
while (Get-Process -Id $env:NITIDO_METRICS_PARENT -ErrorAction SilentlyContinue) {
  $percent = $null
  try {
    $values = @(Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -OperationTimeoutSec 3 |
      Where-Object { $_.Name -ne '_Total' -and $null -ne $_.PercentIdleTime } |
      ForEach-Object { [Math]::Max(0, [Math]::Min(100, 100 - [double]$_.PercentIdleTime)) })
    if ($values.Count) { $percent = [int][Math]::Round(($values | Measure-Object -Maximum).Maximum) }
  } catch { }
  [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ percent = $percent }))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 2000
}
`;

export function createDiskActivity({ platform = process.platform, launch = spawn, now = Date.now, idleMilliseconds = 10000 } = {}) {
  let child = null;
  let sample = null;
  let sampledAt = 0;
  let idle = null;
  let retryAt = 0;
  let first = null;
  let finishFirst = null;

  function close() {
    clearTimeout(idle);
    const old = child;
    child = null;
    sample = null;
    finishFirst?.();
    old?.kill();
  }

  function start() {
    let buffer = '';
    sampledAt = 0;
    first = new Promise((resolve) => { finishFirst = resolve; });
    const launched = launch('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, NITIDO_METRICS_PARENT: String(process.pid) },
    });
    child = launched;
    launched.unref?.();
    launched.stdout.unref?.();
    launched.stdout.on('data', (chunk) => {
      if (child !== launched) return;
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      if (buffer.length > 8192) buffer = '';
      for (const line of lines) {
        try {
          const { percent } = JSON.parse(line.trim());
          sample = Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : null;
          sampledAt = now();
          finishFirst?.();
        } catch { /* Ignore anything except complete counter samples. */ }
      }
    });
    const ended = () => {
      if (child !== launched) return;
      child = null;
      sample = null;
      retryAt = now() + 10000;
      finishFirst?.();
    };
    launched.once('error', ended);
    launched.once('exit', ended);
  }

  async function read() {
    if (platform !== 'win32') return null;
    clearTimeout(idle);
    if (!child && now() >= retryAt) start();
    if (child && !sampledAt) {
      let timer;
      await Promise.race([first, new Promise((resolve) => { timer = setTimeout(resolve, 3500); })]);
      clearTimeout(timer);
    }
    idle = setTimeout(close, idleMilliseconds);
    idle.unref?.();
    return child && now() - sampledAt < 7000 ? sample : null;
  }
  return { read, close };
}
