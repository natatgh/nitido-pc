import { byId, bytes, element, files, request, status, text } from './api-client.js';

let visit = null;

const when = (value) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const change = (before, current) => {
  if (!before || !current) return 'Não foi possível medir';
  const difference = current.freeBytes - before.freeBytes;
  return (difference < 0 ? '−' : '+') + bytes(Math.abs(difference));
};

/** The same lines on the screen and in the file handed to the client. */
function facts(data) {
  const still = data.stillInBin ? files(data.stillInBin.files) + ' · ' + bytes(data.stillInBin.bytes) : 'Não foi possível ler';
  const lines = [
    ['Início do atendimento', when(data.startedAt)],
    ['Disco livre antes', bytes(data.before.freeBytes)],
    ['Disco livre agora', bytes(data.current?.freeBytes)],
    ['Variação medida no disco', change(data.before, data.current)],
    ['Enviado neste atendimento e ainda na Lixeira (ocupa o disco)', still],
    ['Restaurados para o lugar', files(data.restored)],
    ['Apagados em definitivo (enviados pelo app)', files(data.deleted.files) + ' · ' + bytes(data.deleted.bytes)],
    ['Ficaram no lugar na hora de mover', files(data.skipped)],
  ];
  if (data.emptied.times) {
    lines.push(['Lixeira inteira do Windows esvaziada', data.emptied.items + ' itens · ' + bytes(data.emptied.bytes)]);
  }
  return lines;
}

const caveats = [
  'Mover para a Lixeira não libera espaço: o disco só ganha espaço quando os arquivos são apagados.',
  'A variação do disco inclui o que o Windows e outros programas gravaram ou apagaram no mesmo período.',
  'Este relatório não mede velocidade nem desempenho.',
];

function areaRows(data) {
  return data.moved.map((item) => element('tr', {},
    element('td', { textContent: item.area }), element('td', { textContent: files(item.files) }),
    element('td', { textContent: bytes(item.bytes) })));
}

function show(data) {
  visit = data.active ? data : null;
  byId('report-idle').hidden = data.active;
  byId('report-open').hidden = !data.active;
  byId('report-confirm').hidden = true;
  if (!data.active) return;
  byId('report-facts').replaceChildren(...facts(data).map(([name, value]) => element('div', {},
    element('dt', { textContent: name }), element('dd', { textContent: value }))));
  byId('report-areas').replaceChildren(...areaRows(data));
  byId('report-areas-wrap').hidden = data.moved.length === 0;
  text('report-empty', data.moved.length ? '' : 'Nada foi enviado à Lixeira desde o início.');
}

async function load(message = '') {
  try {
    const data = await request('/api/report/read', {});
    show(data);
    const lost = data.incomplete ? 'Alguma ação não pôde ser anotada: os totais podem estar incompletos.' : '';
    const damaged = data.damaged ? 'As anotações do atendimento anterior não puderam ser lidas. Marque um novo antes.' : '';
    status('report-status', damaged || lost || message, Boolean(damaged || lost));
  } catch (error) {
    status('report-status', error.message || 'Relatório indisponível.', true);
  }
}

async function act(path, message) {
  try {
    await request(path, {});
    await load(message);
  } catch (error) {
    status('report-status', error.message, true);
  }
}

const style = 'body{font:15px/1.5 "Segoe UI",sans-serif;color:#17141f;max-width:720px;margin:32px auto;padding:0 20px}' +
  'h1{font-size:1.5rem;margin-bottom:0}table{border-collapse:collapse;width:100%;margin:12px 0}' +
  'td,th{border-bottom:1px solid #ccc;padding:6px 4px;text-align:left;vertical-align:top}' +
  '.notes{white-space:pre-wrap}small{color:#555}';

/** A page of its own, with no scripts, that the client can open or print. */
function page(data, client, notes) {
  const row = (cells, tag = 'td') => element('tr', {}, ...cells.map((value) => element(tag, { textContent: value })));
  const body = element('body', {},
    element('h1', { textContent: 'Atendimento · antes e depois' }),
    element('p', { textContent: (client ? client + ' · ' : '') + 'medido em ' + when(data.measuredAt) }),
    element('table', {}, element('tbody', {}, ...facts(data).map((line) => row(line)))));
  if (data.moved.length) {
    body.append(element('h2', { textContent: 'Enviado à Lixeira, por área' }), element('table', {},
      element('thead', {}, row(['Área', 'Arquivos', 'Tamanho'], 'th')),
      element('tbody', {}, ...data.moved.map((item) => row([item.area, files(item.files), bytes(item.bytes)])))));
  }
  if (notes) body.append(element('h2', { textContent: 'Observações' }), element('p', { className: 'notes', textContent: notes }));
  if (data.incomplete) body.append(element('p', { textContent: 'Os totais podem estar incompletos: alguma ação não foi anotada.' }));
  body.append(element('h2', { textContent: 'Como ler' }), element('ul', {}, ...caveats.map((line) => element('li', { textContent: line }))),
    element('small', { textContent: 'Gerado pelo Nítido PC (Beta). Não inclui nomes de arquivos.' }));
  return '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Atendimento</title><style>' + style +
    '</style></head>' + body.outerHTML + '</html>\n';
}

async function download() {
  await load();
  if (!visit) return;
  const content = page(visit, byId('report-client').value.trim(), byId('report-notes').value.trim());
  const url = URL.createObjectURL(new Blob([content], { type: 'text/html' }));
  element('a', { href: url, download: 'nitido-pc-atendimento-' + visit.measuredAt.slice(0, 10) + '.html' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  status('report-status', 'Relatório baixado. Confira antes de entregar.');
}

export const openReport = () => load();

export function setupReport() {
  byId('report-start').addEventListener('click', () => act('/api/report/start', 'Antes marcado. Faça a limpeza e volte aqui.'));
  byId('report-refresh').addEventListener('click', () => load('Medidas atualizadas.'));
  byId('report-download').addEventListener('click', download);
  byId('report-finish').addEventListener('click', () => {
    byId('report-confirm').hidden = false;
    byId('report-yes').focus();
  });
  byId('report-no').addEventListener('click', () => { byId('report-confirm').hidden = true; });
  byId('report-yes').addEventListener('click', () => {
    byId('report-client').value = '';
    byId('report-notes').value = '';
    act('/api/report/finish', 'Atendimento encerrado. As anotações foram apagadas.');
  });
}
