import { el, raise } from './dom.js';
import { placeBeside } from './layers.js';

const DELAY_MS = 450;
const WARM_MS = 400;

export const attachTooltips = (root: HTMLElement): (() => void) => {
  const label = el('span', {});
  const keys = el('kbd', {});
  const tip = el('div', { class: 'dx-tip', role: 'tooltip' }, label, keys);
  let timer: number | undefined;
  let target: Element | undefined;
  let hiddenAt = 0;

  const hide = (): void => {
    window.clearTimeout(timer);
    if (tip.isConnected) {
      tip.remove();
      hiddenAt = performance.now();
    }
    target = undefined;
  };
  const show = (node: Element): void => {
    if (!node.isConnected || node.getAttribute('aria-expanded') === 'true') return;
    label.textContent = node.getAttribute('data-tip');
    const shortcut = node.getAttribute('data-keys');
    keys.textContent = shortcut;
    keys.hidden = shortcut === null;
    raise(root, tip);
    placeBeside(tip, node, 'below', 'center');
  };
  const over = (event: PointerEvent): void => {
    const node = (event.target as Element | null)?.closest('[data-tip]') ?? undefined;
    if (node === target) return;
    hide();
    if (node === undefined || event.pointerType === 'touch') return;
    target = node;
    timer = window.setTimeout(() => show(node), performance.now() - hiddenAt < WARM_MS ? 0 : DELAY_MS);
  };
  const focus = (event: FocusEvent): void => {
    const node = event.target as Element;
    if (!node.matches('[data-tip]:focus-visible')) return;
    hide();
    target = node;
    timer = window.setTimeout(() => show(node), DELAY_MS);
  };
  root.addEventListener('pointerover', over);
  root.addEventListener('pointerleave', hide);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('keydown', hide, true);
  root.addEventListener('focusin', focus);
  root.addEventListener('focusout', hide);
  return hide;
};
