import type { Ui } from './context.js';
import { el } from './dom.js';
import { button } from './controls.js';

const GREYS = ['000000', '434343', '666666', '999999', 'B7B7B7', 'CCCCCC', 'D9D9D9', 'EFEFEF', 'F7F7F7', 'FFFFFF'];
const HUES: readonly (readonly string[])[] = [
  ['F4CCCC', 'FCE5CD', 'FFF2CC', 'E2F0C9', 'D9EAD3', 'D0E8E4', 'CFE2F3', 'D3DAF0', 'E2D6F0', 'F3D6E4'],
  ['E58A8A', 'F6B26B', 'FFD966', 'B5D56A', '93C47D', '76BDB2', '6FA8DC', '8098D8', 'A88BD0', 'D88AB0'],
  ['C62828', 'E07010', 'D9A400', '7CA11A', '3C8C40', '1F8577', '1F6FB2', '3450A8', '6B3FA0', 'A8326B'],
  ['7F1515', '8A4408', '7D5F00', '4A6210', '235526', '115047', '11436C', '1E2F66', '402561', '661D41'],
];

const RECENT_LIMIT = 10;
const recent: string[] = [];

export const rememberColour = (colour: string): void => {
  const at = recent.indexOf(colour);
  if (at >= 0) recent.splice(at, 1);
  recent.unshift(colour);
  recent.length = Math.min(recent.length, RECENT_LIMIT);
};

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

const hexOf = (text: string): string | undefined => {
  const found = HEX.exec(text.trim())?.[1]?.toUpperCase();
  if (found === undefined) return undefined;
  return found.length === 3 ? [...found].map((digit) => digit + digit).join('') : found;
};

export interface ColourPanelOptions {
  readonly value: string | undefined;
  readonly none: string;
  readonly pick: (colour: string | undefined) => void;
}

export const colourPanel = (ui: Ui, options: ColourPanelOptions): HTMLElement => {
  const current = options.value?.toUpperCase();
  const choose = (colour: string | undefined): void => {
    if (colour !== undefined) rememberColour(colour);
    options.pick(colour);
  };
  const swatch = (colour: string): HTMLElement => {
    const chosen = colour === current;
    const node = el('button', {
      class: 'dx-swatch',
      type: 'button',
      'aria-label': `#${colour}`,
      'aria-pressed': String(chosen),
      tabindex: '-1',
      style: { '--swatch': `#${colour}` },
    });
    node.addEventListener('click', () => choose(colour));
    return node;
  };
  const grid = el(
    'div',
    { class: 'dx-swatches', role: 'group' },
    ...[GREYS, ...HUES].flatMap((row) => row.map(swatch)),
  );
  const rows = [grid, ...(recent.length === 0 ? [] : [el('div', { class: 'dx-swatches' }, ...recent.map(swatch))])];
  const cells = rows.flatMap((row) => [...row.children]) as HTMLElement[];
  const start = cells.find((cell) => cell.getAttribute('aria-pressed') === 'true') ?? cells[0];
  if (start !== undefined) {
    start.tabIndex = 0;
    start.setAttribute('data-autofocus', '');
  }
  for (const row of rows) {
    row.addEventListener('keydown', (event) => {
      const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[event.key];
      if (delta === undefined) return;
      event.preventDefault();
      const at = cells.indexOf(document.activeElement as HTMLElement);
      const next = cells[at + delta];
      if (next === undefined) return;
      for (const cell of cells) cell.tabIndex = cell === next ? 0 : -1;
      next.focus();
    });
  }
  const input = el('input', {
    class: 'dx-input',
    type: 'text',
    'aria-label': ui.t('hex'),
    placeholder: '#1F6FB2',
    maxlength: '7',
    spellcheck: 'false',
  });
  input.value = current === undefined || current === 'AUTO' ? '' : `#${current}`;
  const apply = (): void => {
    const hex = hexOf(input.value);
    input.setAttribute('aria-invalid', String(hex === undefined));
    if (hex !== undefined) choose(hex);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    apply();
  });
  const native = el('input', { class: 'dx-native-colour', type: 'color', 'aria-label': ui.t('customColour') });
  native.value = `#${(hexOf(current ?? '') ?? '1F6FB2').toLowerCase()}`;
  native.addEventListener('change', () => choose(hexOf(native.value)));
  return el(
    'div',
    { class: 'dx-colours' },
    button({ label: options.none, text: options.none, class: 'dx-none', run: () => choose(undefined) }),
    ...rows,
    el('div', { class: 'dx-colour-custom' }, native, input, button({ label: ui.t('apply'), text: ui.t('apply'), run: apply })),
  );
};

export interface ColourFieldOptions {
  readonly label: string;
  readonly none: string;
  readonly value: string | undefined;
  readonly mixed?: boolean | undefined;
  readonly change: (colour: string | undefined) => void;
}

export const colourField = (
  ui: Ui,
  options: ColourFieldOptions,
): { readonly element: HTMLElement; set(value: string | undefined): void } => {
  let { value, mixed = false } = options;
  const chip = el('span', { class: 'dx-colour-chip' });
  const text = el('span', { class: 'dx-select-text' });
  const show = (): void => {
    const plain = value === undefined || value === 'auto' || value === 'none';
    chip.style.setProperty('--swatch', value === 'auto' ? 'currentColor' : plain ? 'transparent' : `#${value ?? ''}`);
    chip.toggleAttribute('data-none', plain && value !== 'auto');
    text.textContent = mixed && value === undefined ? ui.t('mixed') : plain ? options.none : `#${(value ?? '').toUpperCase()}`;
  };
  const node = el(
    'button',
    { class: 'dx-select', type: 'button', 'aria-label': options.label, 'aria-haspopup': 'true', 'aria-expanded': 'false' },
    chip,
    text,
  );
  node.addEventListener('click', () => {
    const layer = ui.layers.open(
      colourPanel(ui, {
        value,
        none: options.none,
        pick: (next) => {
          value = next ?? (value === 'auto' ? 'auto' : undefined);
          mixed = false;
          show();
          layer.close();
          options.change(next);
        },
      }),
      { anchor: node, class: 'dx-colour-layer' },
    );
  });
  show();
  return {
    element: node,
    set: (next) => {
      value = next;
      show();
    },
  };
};
