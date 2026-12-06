export const byId = (id) => document.getElementById(id);
export const ptNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

export function text(id, value) {
  byId(id).textContent = value;
}

export function bytes(value) {
  if (!Number.isFinite(value)) return 'Indisponível';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return ptNumber.format(value) + ' ' + units[unit];
}

export const files = (count) => ptNumber.format(count) + (count === 1 ? ' arquivo' : ' arquivos');

const partStates = { partial: 'lido em parte', unavailable: 'não abriu', unread: 'não foi lido' };

/** With several disks measured together, names those that are not all there. */
export const missingParts = (parts = []) => parts.filter((part) => part.state !== 'complete')
  .map((part) => part.label + ' ' + partStates[part.state]).join(', ');

/** Lights the dot of a screen in the menu when there is something there. */
export function badge(view, on) {
  document.querySelector('nav a[href="#' + view + '"]')?.classList.toggle('has', on);
}

export function status(id, message, error = false) {
  text(id, message);
  byId(id).toggleAttribute('data-error', error);
}

// The session key arrives in the address fragment, which is never sent to the server.
const fromAddress = /^#chave=([0-9a-f]+)$/.exec(location.hash)?.[1];
if (fromAddress) {
  sessionStorage.setItem('nitido-chave', fromAddress);
  history.replaceState(null, '', location.pathname);
}

export async function request(path, body) {
  const options = body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Nitido-Token': sessionStorage.getItem('nitido-chave') || '' },
    body: JSON.stringify(body),
  };
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error(payload.error), { status: response.status });
  return payload;
}
