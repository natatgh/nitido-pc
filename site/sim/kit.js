/** Small helpers of the simulated console. Nothing here reads the visitor's computer. */

export function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (name === 'on') Object.entries(value).forEach(([type, listener]) => node.addEventListener(type, listener));
    else if (name in node && name !== 'list') node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child !== undefined && child !== null && child !== false));
  return node;
}

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, still() ? 0 : ms));

/** Calls step with a value from 0 to 1 over the duration; at once when motion is reduced. */
export function tween(ms, step) {
  if (still()) {
    step(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    // A timer, not animation frames, so a hidden tab still finishes.
    const timer = setInterval(() => {
      const part = Math.min(1, (performance.now() - start) / ms);
      step(part);
      if (part === 1) {
        clearInterval(timer);
        resolve();
      }
    }, 40);
  });
}

export const megas = (value) => Math.round(value) + ' MB';

export const count = (value, one, many) => value + ' ' + (value === 1 ? one : many);
