import { setTimeout as wait } from 'node:timers/promises';
import { availableParallelism, cpus, freemem, platform, release, totalmem, uptime } from 'node:os';
import { volumeUsage } from './storage.js';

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

export async function diagnostics() {
  return {
    cpuPercent: await cpuPercent(),
    platform: platform() === 'win32' ? 'Windows' : platform(),
    build: release(),
    threads: availableParallelism(),
    memoryTotalBytes: totalmem(),
    memoryFreeBytes: freemem(),
    uptimeSeconds: uptime(),
    volume: await volumeUsage(),
    collectedAt: new Date().toISOString(),
  };
}
