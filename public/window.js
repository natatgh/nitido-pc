/**
 * Inside the program window the console is the window itself: its top plate moves it and
 * carries the three window buttons. In a browser nothing here runs.
 */
import { element } from './api-client.js';

export function setupWindow() {
  const host = window.chrome?.webview;
  if (!host) return;
  const button = (kind, label) => {
    const node = element('button', { type: 'button', className: 'window-button ' + kind, title: label });
    node.setAttribute('aria-label', label);
    node.addEventListener('click', () => host.postMessage('janela:' + kind));
    return node;
  };
  const toggle = button('maximizar', 'Maximizar');
  document.querySelector('.console').prepend(element('div', { className: 'window-buttons' },
    button('minimizar', 'Minimizar'), toggle, button('fechar', 'Fechar')));
  host.addEventListener('message', ({ data }) => {
    const full = data === 'janela:maximizada';
    document.documentElement.classList.toggle('maximized', full);
    toggle.title = full ? 'Restaurar' : 'Maximizar';
    toggle.setAttribute('aria-label', toggle.title);
  });
  document.documentElement.classList.add('own-window');
  host.postMessage('janela:estado');
}
