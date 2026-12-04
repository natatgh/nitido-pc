const holdTime = 1500;

/** For what cannot be undone: the action only runs after the button is held down. */
export function holdToConfirm(button, action) {
  let timer = null;
  const release = () => {
    clearTimeout(timer);
    timer = null;
    button.classList.remove('holding');
  };
  const press = () => {
    if (timer || button.disabled) return;
    button.classList.add('holding');
    timer = setTimeout(() => { release(); action(); }, holdTime);
  };
  const isKey = (event) => event.key === ' ' || event.key === 'Enter';
  button.addEventListener('pointerdown', (event) => { if (event.button === 0) press(); });
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((name) => button.addEventListener(name, release));
  button.addEventListener('keydown', (event) => {
    if (!isKey(event)) return;
    event.preventDefault();
    if (!event.repeat) press();
  });
  button.addEventListener('keyup', release);
}
