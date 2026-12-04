import { element, request } from './api-client.js';
import { icons, sprite } from './pixel.js';

const known = new Map();

/** The picture of a program, or a drawing of ours while there is none. */
export function appIcon(id) {
  const box = element('span', { className: 'app-icon', ariaHidden: 'true' });
  box.dataset.app = id;
  box.append(known.has(id) ? element('img', { src: known.get(id), alt: '' }) : sprite(icons.programas, 'blank'));
  return box;
}

/** Asks for the pictures after the list is on screen and puts them in place. */
export async function loadIcons(path) {
  try {
    const result = await request(path, {});
    for (const [id, address] of Object.entries(result.icons)) {
      known.set(id, address);
      document.querySelectorAll('.app-icon').forEach((box) => {
        if (box.dataset.app === id) box.replaceChildren(element('img', { src: address, alt: '' }));
      });
    }
  } catch {
    // Pictures are decoration: the list works without them.
  }
}
