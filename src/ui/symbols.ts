import type { Ui } from './context.js';
import { el } from './dom.js';
import type { Anchor } from './layers.js';
import type { StringKey } from './strings.js';

const SETS: readonly { readonly name: StringKey; readonly marks: string }[] = [
  { name: 'symbolsPunctuation', marks: '—–…„”“«»‘’•·§¶†‡№©®™°′″' },
  { name: 'symbolsMoney', marks: '€$£₽₴¥¢' },
  { name: 'symbolsMath', marks: '±×÷≈≠≤≥∞√∑²³½¼¾‰µπ' },
  { name: 'symbolsShapes', marks: '→←↑↓↔✓✔✗☐☑☒★☆■□●○◆▶' },
  { name: 'symbolsLetters', marks: 'ăâîșțĂÂÎȘȚéèêëöüßñçø' },
];

const SPACES: readonly { readonly label: StringKey; readonly text: string }[] = [
  { label: 'nonBreakingSpace', text: ' ' },
  { label: 'nonBreakingHyphen', text: '‑' },
];

export const symbolPanel = (ui: Ui, close: () => void): HTMLElement => {
  const insert = (text: string): void => {
    close();
    void ui.run('edit.insertText', { text });
  };
  const item = (label: string, text: string, name: string): HTMLElement =>
    el('button', {
      class: name,
      type: 'button',
      text: label,
      on: { mousedown: (event: MouseEvent) => event.preventDefault(), click: () => insert(text) },
    });
  return el(
    'div',
    { class: 'dx-symbols' },
    ...SETS.flatMap((set) => [
      el('h3', { class: 'dx-group-title', text: ui.t(set.name) }),
      el('div', { class: 'dx-symbol-grid' }, ...[...set.marks].map((mark) => item(mark, mark, 'dx-symbol'))),
    ]),
    el('div', { class: 'dx-row' }, ...SPACES.map((entry) => item(ui.t(entry.label), entry.text, 'dx-button'))),
  );
};

export const openSymbols = (ui: Ui, anchor: Anchor): void => {
  const layer = ui.layers.open(symbolPanel(ui, () => layer.close()), {
    anchor,
    role: 'dialog',
    label: ui.t('symbol'),
    class: 'dx-symbol-layer',
  });
};
