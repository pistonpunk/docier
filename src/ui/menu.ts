import type { Ui } from './context.js';
import { el } from './dom.js';
import type { IconName } from './icons.js';
import { icon } from './icons.js';
import type { Anchor, Layer } from './layers.js';
import { shortcutText } from './controls.js';

export interface MenuItem {
  readonly label: string;
  readonly icon?: IconName | undefined;
  readonly shortcut?: string | undefined;
  readonly checked?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly danger?: boolean | undefined;
  readonly items?: (() => readonly MenuEntry[]) | undefined;
  readonly panel?: ((close: () => void) => Node) | undefined;
  readonly run?: (() => void) | undefined;
}

export type MenuEntry = MenuItem | 'separator' | undefined | false;

const HOVER_MS = 120;

export const menuList = (ui: Ui, entries: readonly MenuEntry[], label: string): HTMLElement => {
  const list = el('div', { class: 'dx-menu', role: 'menu', 'aria-label': label });
  let child: Layer | undefined;
  let hover: number | undefined;

  const openChild = (node: HTMLElement, item: MenuItem, focus: boolean): void => {
    if (child?.open === true && node.getAttribute('aria-expanded') === 'true') return;
    const content =
      item.panel === undefined
        ? menuList(ui, item.items?.() ?? [], item.label)
        : item.panel(() => ui.layers.closeAll(true));
    child = ui.layers.open(content, { anchor: node, side: 'beside', class: 'dx-menu-layer', keepFocus: !focus });
  };

  let separated = true;
  for (const item of entries) {
    if (item === undefined || item === false) continue;
    if (item === 'separator') {
      if (!separated) list.append(el('div', { class: 'dx-menu-line', role: 'separator' }));
      separated = true;
      continue;
    }
    separated = false;
    const nested = item.items !== undefined || item.panel !== undefined;
    const node = el(
      'button',
      {
        class: `dx-menu-item ${item.danger === true ? 'dx-danger' : ''}`,
        type: 'button',
        role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox',
        tabindex: '-1',
        'aria-checked': item.checked === undefined ? undefined : String(item.checked),
        'aria-disabled': item.disabled === true ? 'true' : undefined,
        'aria-haspopup': nested ? 'true' : undefined,
        'aria-expanded': nested ? 'false' : undefined,
      },
      el(
        'span',
        { class: 'dx-menu-icon' },
        item.checked === true ? icon('check', 16) : item.icon !== undefined && icon(item.icon, 16),
      ),
      el('span', { class: 'dx-menu-text', text: item.label }),
      item.shortcut !== undefined && el('kbd', { text: shortcutText(item.shortcut) }),
      nested && icon('right', 12),
    );
    node.addEventListener('mousedown', (event) => event.preventDefault());
    node.addEventListener('pointerenter', () => {
      window.clearTimeout(hover);
      node.focus({ preventScroll: true });
      hover = window.setTimeout(() => {
        if (!list.isConnected) return;
        if (nested && item.disabled !== true) openChild(node, item, false);
        else if (child?.open === true) child.close(false);
      }, HOVER_MS);
    });
    node.addEventListener('click', () => {
      if (item.disabled === true) return;
      if (nested) {
        openChild(node, item, true);
        return;
      }
      ui.layers.closeAll(true);
      item.run?.();
    });
    node.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' && nested) {
        event.preventDefault();
        event.stopPropagation();
        openChild(node, item, true);
      }
    });
    list.append(node);
  }
  if (list.lastElementChild?.getAttribute('role') === 'separator') list.lastElementChild.remove();
  list.querySelector('button')?.setAttribute('data-autofocus', '');

  list.addEventListener('keydown', (event) => {
    const all = [...list.querySelectorAll<HTMLElement>('.dx-menu-item')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = (index: number): void => {
      event.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    if (event.key === 'ArrowDown') to(at + 1);
    else if (event.key === 'ArrowUp') to(at < 0 ? -1 : at - 1);
    else if (event.key === 'Home') to(0);
    else if (event.key === 'End') to(-1);
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && event.key !== ' ') {
      const wanted = event.key.toLowerCase();
      const next = [...all.keys()]
        .map((offset) => (at + 1 + offset) % all.length)
        .find((index) => all[index]?.textContent?.trim().toLowerCase().startsWith(wanted));
      if (next !== undefined) to(next);
    }
  });
  return list;
};

export const openMenu = (
  ui: Ui,
  anchor: Anchor,
  entries: readonly MenuEntry[],
  label: string,
  keepFocus = false,
): Layer =>
  ui.layers.open(menuList(ui, entries, label), { anchor, class: 'dx-menu-layer', keepFocus });
