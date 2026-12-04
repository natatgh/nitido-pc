import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { elevator } from './elevated.js';
import { RequestError } from './errors.js';
import { begin, note } from './progress.js';

const minute = 60 * 1000;

// Exit codes of the elevated repair script.
const repairResults = {
  0: [true, 'Verificação concluída. Se algo estava corrompido, o Windows reparou.'],
  3010: [true, 'Reparo concluído. Reinicie o computador para terminar.'],
  10: [false, 'O DISM não conseguiu reparar a imagem do Windows. Confira a conexão com a internet e tente de novo.'],
  11: [false, 'A verificação de arquivos (SFC) não terminou bem. Detalhes em C:\\Windows\\Logs\\CBS\\CBS.log.'],
};

const repairScript = `
& "$env:SystemRoot\\System32\\Dism.exe" /Online /Cleanup-Image /RestoreHealth | Out-Null
$image = $LASTEXITCODE
if ($image -ne 0 -and $image -ne 3010) { exit 10 }
& "$env:SystemRoot\\System32\\sfc.exe" /scannow | Out-Null
if ($LASTEXITCODE -ne 0) { exit 11 }
exit $image
`;

const optimizeScript = `
& "$env:SystemRoot\\System32\\defrag.exe" $env:SystemDrive /O | Out-Null
exit $LASTEXITCODE
`;

function flushDns() {
  return new Promise((resolve) => {
    const child = spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ipconfig.exe'), ['/flushdns'], {
      stdio: 'ignore', windowsHide: true, timeout: minute,
    });
    child.once('error', () => resolve({ code: 1 }));
    child.once('close', (code) => resolve({ code }));
  });
}

const simple = (done, failed) => (code) => (code === 0 ? [true, done] : [false, failed]);

function tasks({ elevate, flush }) {
  return [
    {
      id: 'dns',
      label: 'Limpar o cache de DNS',
      purpose: 'Faz o Windows consultar de novo os endereços dos sites. Ajuda quando um site mudou de servidor e não abre.',
      expect: 'Leva segundos. Não acelera a internet.',
      admin: false,
      run: () => flush(),
      result: simple('Cache de DNS limpo.', 'O Windows não conseguiu limpar o cache de DNS.'),
    },
    {
      id: 'repair',
      label: 'Verificar e reparar arquivos do Windows',
      purpose: 'Roda as ferramentas oficiais DISM e SFC, para telas de erro e recursos do Windows que pararam.',
      expect: 'Pode levar de 10 a 40 minutos e usa a internet. Não desligue o computador durante a verificação.',
      admin: true,
      run: () => elevate(repairScript, { timeout: 90 * minute }),
      result: (code) => repairResults[code] || [false, 'O reparo terminou com um erro (código ' + code + ').'],
    },
    {
      id: 'optimize',
      label: 'Otimizar o disco do Windows',
      purpose: 'Usa a otimização do próprio Windows: TRIM em SSD, desfragmentação em HD.',
      expect: 'Leva de segundos a mais de uma hora em HD cheio.',
      admin: true,
      run: () => elevate(optimizeScript, { timeout: 180 * minute }),
      result: simple('Disco otimizado.', 'O Windows não conseguiu otimizar o disco.'),
    },
  ];
}

function outcome(task, answer) {
  if (answer.cancelled) return { state: 'cancelled', message: 'O pedido de administrador não foi aceito. Nada foi feito.' };
  if (answer.unknown || !Number.isInteger(answer.code)) {
    return { state: 'failed', message: 'Sem resposta do Windows. A tarefa pode ainda estar em andamento.' };
  }
  const [good, message] = task.result(answer.code);
  return { state: good ? 'done' : 'failed', message };
}

/** Maintenance with the tools of Windows itself. One task runs at a time, without holding the panel. */
export function createMaintenance({ elevate = elevator(), flush = flushDns, now = Date.now } = {}) {
  const available = tasks({ elevate, flush });
  let jobs = {};
  let running = null;

  async function list() {
    return {
      items: available.map(({ id, label, purpose, expect, admin }) => ({
        id, label, purpose, expect, admin, state: 'idle', message: '', ...jobs[id],
      })),
      busy: running !== null,
    };
  }

  async function start({ id } = {}) {
    const task = available.find((candidate) => candidate.id === id);
    if (!task) throw new RequestError('Tarefa indisponível.', 404);
    if (running) throw new RequestError('Espere a tarefa em andamento terminar.', 409);
    const startedAt = new Date(now()).toISOString();
    jobs = { ...jobs, [id]: { state: 'running', message: '', startedAt } };
    begin('tools');
    note('tools', 'iniciando: ' + task.label);
    if (task.admin) note('tools', 'pedindo administrador · o texto destas ferramentas não chega ao painel');
    running = Promise.resolve()
      .then(() => task.run())
      .then((answer) => outcome(task, answer), () => ({ state: 'failed', message: 'Não foi possível iniciar a tarefa.' }))
      .then((finished) => {
        jobs = { ...jobs, [id]: { ...finished, startedAt, finishedAt: new Date(now()).toISOString() } };
        note('tools', finished.message);
        running = null;
      });
    return { started: true };
  }

  /** Resolves when nothing is running. */
  const settled = () => running || Promise.resolve();

  return { list, start, settled };
}
