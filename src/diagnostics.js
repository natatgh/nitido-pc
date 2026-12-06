import { setTimeout as wait } from 'node:timers/promises';
import { availableParallelism, cpus, freemem, platform, release, totalmem, uptime } from 'node:os';
import { volumeUsage } from './storage.js';
import { createDiskActivity } from './disk-activity.js';

const cpuTimes = () => cpus().reduce((total, { times }) => ({
  idle: total.idle + times.idle,
  all: total.all + times.user + times.nice + times.sys + times.idle + times.irq,
}), { idle: 0, all: 0 });

async function cpuPercent() {
  const start = cpuTimes();
  await wait(300);
  const end = cpuTimes();
  const elapsed = end.all - start.all;
  return elapsed > 0 ? Math.round((1 - (end.idle - start.idle) / elapsed) * 100) : null;
}

export function createDiagnostics({ disk = createDiskActivity() } = {}) {
  let pending = null;
  const collect = async () => {
    const [cpu, diskActivityPercent, volume] = await Promise.all([cpuPercent(), disk.read(), volumeUsage()]);
    return {
      cpuPercent: cpu,
      diskActivityPercent,
      platform: platform() === 'win32' ? 'Windows' : platform(),
      build: release(),
      threads: availableParallelism(),
      memoryTotalBytes: totalmem(),
      memoryFreeBytes: freemem(),
      uptimeSeconds: uptime(),
      volume,
      collectedAt: new Date().toISOString(),
    };
  };
  const read = () => {
    if (!pending) pending = collect().finally(() => { pending = null; });
    return pending;
  };
  read.close = () => disk.close();
  return read;
}

export const diagnostics = createDiagnostics();
