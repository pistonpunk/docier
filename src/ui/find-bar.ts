import type { DocRange } from '../layout/index.js';
import type { Ui } from './context.js';
import { button, setEnabled } from './controls.js';
import { el, setPressed, setText, toggleAttribute } from './dom.js';

interface FindBar {
  open(replace: boolean): void;
  close(): void;
}

const bars = new WeakMap<Ui, FindBar>();

const create = (ui: Ui): FindBar => {
  let matchCase = false;
  let wholeWord = false;
  let found: readonly DocRange[] = [];
  let at = -1;
  let shown = false;
  const input = (label: string): HTMLInputElement =>
    el('input', { class: 'dx-input', type: 'text', 'aria-label': label, placeholder: label, autocomplete: 'off', spellcheck: 'false' });
  const query = input(ui.t('find'));
  const by = input(ui.t('replaceWith'));
  const count = el('span', { class: 'dx-find-count', 'aria-live': 'polite' });

  const paint = (): void => {
    ui.handle.highlight(found, at);
    setText(count, query.value === '' ? '' : found.length === 0 ? ui.t('nothingFound') : `${String(at + 1)} / ${String(found.length)}`);
    for (const node of [previous, next, one, all]) setEnabled(node, found.length > 0);
  };
  const search = (from?: number): void => {
    found = ui.handle.find({ text: query.value, matchCase, wholeWord });
    const start = from ?? ui.look()?.range.start ?? 0;
    const after = found.findIndex((range) => range.start >= start);
    at = found.length === 0 ? -1 : after < 0 ? 0 : after;
    paint();
  };
  const move = (step: number): void => {
    if (found.length === 0) return;
    at = (at + step + found.length) % found.length;
    paint();
  };
  const toggle = (label: string, text: string, change: (on: boolean) => void): HTMLButtonElement => {
    const node = button({
      label,
      text,
      toggle: true,
      run: () => {
        const on = node.getAttribute('aria-pressed') !== 'true';
        setPressed(node, on);
        change(on);
        search(found[at]?.start);
      },
    });
    return node;
  };
  const replaceOne = async (): Promise<void> => {
    const range = found[at];
    if (range === undefined) return;
    await ui.handle.commands.execute('docier.command.edit.replace', {
      text: query.value,
      by: by.value,
      index: at,
      matchCase,
      wholeWord,
    });
    search(range.start + by.value.length);
  };
  const replaceAll = async (): Promise<void> => {
    const total = found.length;
    if (total === 0) return;
    await ui.handle.commands.execute('docier.command.edit.replace', {
      text: query.value,
      by: by.value,
      matchCase,
      wholeWord,
    });
    search();
    setText(count, ui.t('replacedCount', { count: total }));
  };

  const previous = button({ icon: 'up', label: ui.t('previous'), shortcut: 'Shift+Enter', run: () => move(-1) });
  const next = button({ icon: 'down', label: ui.t('next'), shortcut: 'Enter', run: () => move(1) });
  const one = button({ label: ui.t('replace'), text: ui.t('replace'), run: () => void replaceOne() });
  const all = button({ label: ui.t('replaceAll'), text: ui.t('replaceAll'), run: () => void replaceAll() });
  const close = (): void => {
    const range = found[at];
    shown = false;
    element.remove();
    found = [];
    at = -1;
    ui.handle.highlight([]);
    if (range !== undefined) {
      void ui.handle.commands.execute('docier.command.selection.setRange', { anchor: range.start, focus: range.end });
    }
    ui.focus();
  };
  const replaceRow = el('div', { class: 'dx-row' }, by, one, all);
  const element = el(
    'div',
    { class: 'dx-find', role: 'search', 'aria-label': ui.t('findReplace') },
    el(
      'div',
      { class: 'dx-row' },
      query,
      count,
      previous,
      next,
      toggle(ui.t('matchCase'), 'Aa', (on) => {
        matchCase = on;
      }),
      toggle(ui.t('wholeWord'), 'ab|', (on) => {
        wholeWord = on;
      }),
      button({ icon: 'close', label: ui.t('close'), run: close }),
    ),
    replaceRow,
  );
  query.addEventListener('input', () => search());
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && event.target === query) {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Enter' && event.target === by) {
      event.preventDefault();
      void replaceOne();
    }
  });
  let revision = 0;
  const off = ui.handle.events.on('docier:doc:change', () => {
    if (!shown || element.contains(document.activeElement)) return;
    revision += 1;
    const mine = revision;
    setTimeout(() => {
      if (shown && mine === revision) search(found[at]?.start);
    }, 150);
  });
  ui.onDispose(() => {
    off();
    element.remove();
  });

  return {
    open: (replace) => {
      const look = ui.look();
      const picked =
        look === undefined || look.collapsed || look.range.end - look.range.start > 80
          ? ''
          : ui.handle.textOf(look.range);
      if (picked !== '' && !picked.includes('\n')) query.value = picked;
      toggleAttribute(replaceRow, 'hidden', false);
      if (!shown) {
        shown = true;
        ui.root.querySelector('.dx-stage')?.append(element);
      }
      search();
      (replace ? by : query).focus();
      query.select();
    },
    close,
  };
};

export const openFind = (ui: Ui, replace = false): void => {
  const existing = bars.get(ui) ?? create(ui);
  bars.set(ui, existing);
  existing.open(replace);
};
