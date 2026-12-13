import type { Ui } from './context.js';
import { el, setText, toggleAttribute } from './dom.js';
import type { Child } from './dom.js';
import type { IconName } from './icons.js';
import { icon } from './icons.js';
import type { Layer } from './layers.js';
import type { LengthUnit } from './units.js';
import { UNIT_STEP, decimalOf, inUnit, numberText, readLength, toTwips } from './units.js';

export interface ButtonOptions {
  readonly icon?: IconName | undefined;
  readonly label: string;
  readonly text?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly menu?: boolean | undefined;
  readonly toggle?: boolean | undefined;
  readonly class?: string | undefined;
  readonly run: (button: HTMLButtonElement) => void;
}

const MAC = /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform ?? '');

export const shortcutText = (shortcut: string): string =>
  MAC
    ? shortcut.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧')
    : shortcut;

export const button = (options: ButtonOptions): HTMLButtonElement => {
  const { label, text, shortcut } = options;
  const node = el(
    'button',
    {
      class: `dx-button ${options.class ?? ''}`,
      type: 'button',
      'aria-label': text === label ? undefined : label,
      'data-tip': text === label && shortcut === undefined ? undefined : label,
      'data-keys': shortcut === undefined ? undefined : shortcutText(shortcut),
      'aria-haspopup': options.menu === true ? 'true' : undefined,
      'aria-expanded': options.menu === true ? 'false' : undefined,
      'aria-pressed': options.toggle === true ? 'false' : undefined,
    },
    options.icon !== undefined && icon(options.icon),
    text !== undefined && el('span', { class: 'dx-button-text', text }),
    options.menu === true && icon('down', 12),
  );
  node.addEventListener('mousedown', (event) => event.preventDefault());
  node.addEventListener('click', () => {
    if (node.getAttribute('aria-disabled') !== 'true') options.run(node);
  });
  return node;
};

export const setEnabled = (node: HTMLElement, on: boolean): void => {
  const value = on ? 'false' : 'true';
  if (node.getAttribute('aria-disabled') !== value) node.setAttribute('aria-disabled', value);
};

export const togglePopup = (
  ui: Ui,
  anchor: HTMLElement,
  build: (close: () => void) => Node,
  options: { readonly class?: string; readonly keepFocus?: boolean; readonly matchWidth?: boolean } = {},
): Layer | undefined => {
  if (anchor.getAttribute('aria-expanded') === 'true') {
    ui.layers.closeAll(true);
    return undefined;
  }
  let layer: Layer | undefined;
  const content = build(() => layer?.close());
  layer = ui.layers.open(content, { anchor, ...options });
  return layer;
};

export interface Choice<T> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly icon?: IconName | undefined;
  readonly group?: string | undefined;
  readonly style?: Readonly<Record<string, string>> | undefined;
  readonly words?: string | undefined;
}

export interface ListOptions<T> {
  readonly choices: readonly Choice<T>[];
  readonly value?: T | undefined;
  readonly search?: string | undefined;
  readonly empty?: string | undefined;
  readonly label: string;
  readonly pick: (value: T) => void;
  readonly footer?: Node | undefined;
}

const folded = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

let listCount = 0;

export const listbox = <T>(options: ListOptions<T>): HTMLElement => {
  listCount += 1;
  const id = `dx-list-${String(listCount)}`;
  const list = el('div', { class: 'dx-list', role: 'listbox', id, 'aria-label': options.label });
  const searching = options.search !== undefined;
  const field = searching
    ? el('input', {
        class: 'dx-input dx-list-search',
        type: 'text',
        placeholder: options.search,
        'aria-label': options.search,
        'aria-controls': id,
        'data-autofocus': true,
        autocomplete: 'off',
        spellcheck: 'false',
      })
    : undefined;
  if (!searching) {
    list.tabIndex = 0;
    list.setAttribute('data-autofocus', '');
  }
  let shown: readonly { readonly choice: Choice<T>; readonly node: HTMLElement }[] = [];
  let active = 0;

  const mark = (index: number, scroll: boolean): void => {
    active = Math.max(0, Math.min(shown.length - 1, index));
    for (const [at, entry] of shown.entries()) toggleAttribute(entry.node, 'data-active', at === active);
    const node = shown[active]?.node;
    if (node === undefined) return;
    (field ?? list).setAttribute('aria-activedescendant', node.id);
    if (scroll) node.scrollIntoView({ block: 'nearest' });
  };

  const draw = (query: string): void => {
    const words = folded(query).split(/\s+/).filter((word) => word !== '');
    const matching = options.choices.filter((choice) => {
      const text = folded(`${choice.label} ${choice.words ?? ''} ${choice.group ?? ''}`);
      return words.every((word) => text.includes(word));
    });
    let group: string | undefined;
    const children: Node[] = [];
    shown = matching.map((choice, index) => {
      if (choice.group !== undefined && choice.group !== group) {
        group = choice.group;
        children.push(el('div', { class: 'dx-list-group', text: group }));
      }
      const chosen = choice.value === options.value;
      const node = el(
        'div',
        {
          class: 'dx-option',
          role: 'option',
          id: `${id}-${String(index)}`,
          'aria-selected': String(chosen),
        },
        choice.icon !== undefined && icon(choice.icon, 16),
        el('span', { class: 'dx-option-label', text: choice.label, ...(choice.style === undefined ? {} : { style: choice.style }) }),
        choice.hint !== undefined && el('span', { class: 'dx-option-hint', text: choice.hint }),
        chosen && icon('check', 16),
      );
      node.addEventListener('mousedown', (event) => event.preventDefault());
      node.addEventListener('click', () => options.pick(choice.value));
      node.addEventListener('pointermove', () => {
        if (shown[active]?.node !== node) mark(index, false);
      });
      children.push(node);
      return { choice, node };
    });
    if (shown.length === 0) {
      children.push(el('div', { class: 'dx-list-empty', text: options.empty ?? '—' }));
    }
    list.replaceChildren(...children);
    const at = query === '' ? shown.findIndex((entry) => entry.choice.value === options.value) : 0;
    mark(Math.max(0, at), true);
  };

  const onKey = (event: KeyboardEvent): void => {
    const step: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };
    const delta = step[event.key];
    if (delta !== undefined) {
      event.preventDefault();
      mark(active + delta, true);
    } else if (event.key === 'Home' && !searching) mark(0, true);
    else if (event.key === 'End' && !searching) mark(shown.length - 1, true);
    else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const entry = shown[active];
      if (entry !== undefined) options.pick(entry.choice.value);
    } else if (!searching && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      const wanted = folded(event.key);
      const next = [...shown.keys()]
        .map((offset) => (active + 1 + offset) % shown.length)
        .find((at) => folded(shown[at]?.choice.label ?? '').startsWith(wanted));
      if (next !== undefined) mark(next, true);
    }
  };

  field?.addEventListener('input', () => draw(field.value));
  (field ?? list).addEventListener('keydown', onKey);
  draw('');
  requestAnimationFrame(() => mark(active, true));
  return el('div', { class: 'dx-list-box' }, field, list, options.footer);
};

export interface SelectOptions<T> extends Omit<ListOptions<T>, 'pick'> {
  readonly opening?: (() => void) | undefined;
  readonly placeholder?: string | undefined;
  readonly class?: string | undefined;
  readonly change: (value: T) => void;
}

export interface SelectControl<T> {
  readonly element: HTMLButtonElement;
  set(value: T | undefined, choices?: readonly Choice<T>[]): void;
}

export const select = <T>(ui: Ui, options: SelectOptions<T>): SelectControl<T> => {
  let { value, choices } = options;
  const text = el('span', { class: 'dx-select-text' });
  const node = el(
    'button',
    {
      class: `dx-select ${options.class ?? ''}`,
      type: 'button',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-label': options.label,
      'data-tip': options.class === undefined ? undefined : options.label,
    },
    text,
    icon('down', 12),
  );
  const show = (): void => {
    const chosen = choices.find((choice) => choice.value === value);
    setText(text, chosen?.label ?? options.placeholder ?? '');
    toggleAttribute(node, 'data-empty', chosen === undefined);
  };
  node.addEventListener('mousedown', (event) => event.preventDefault());
  node.addEventListener('click', () => {
    if (node.getAttribute('aria-expanded') === 'true') {
      ui.layers.closeAll(true);
      return;
    }
    options.opening?.();
    const layer = ui.layers.open(
      listbox({
        ...options,
        choices,
        value,
        pick: (next) => {
          value = next;
          show();
          layer.close();
          options.change(next);
        },
      }),
      { anchor: node, class: 'dx-select-layer', matchWidth: true },
    );
  });
  show();
  return {
    element: node,
    set: (next, list) => {
      if (next === value && list === undefined) return;
      value = next;
      if (list !== undefined) choices = list;
      show();
    },
  };
};

export interface NumberOptions {
  readonly label: string;
  readonly value: number | undefined;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly step?: number | undefined;
  readonly digits?: number | undefined;
  readonly suffix?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly read?: ((text: string) => number | undefined) | undefined;
  readonly change: (value: number) => void;
}

export interface NumberControl {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  set(value: number | undefined): void;
}

export const numberField = (options: NumberOptions): NumberControl => {
  const { min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, digits = 2 } = options;
  let { value } = options;
  const input = el('input', {
    class: 'dx-input',
    type: 'text',
    inputmode: 'decimal',
    'aria-label': options.label,
    placeholder: options.placeholder,
    autocomplete: 'off',
  });
  const show = (): void => {
    input.value = value === undefined ? '' : numberText(value, digits);
  };
  const apply = (next: number): void => {
    const held = Number(Math.max(min, Math.min(max, next)).toFixed(digits));
    input.removeAttribute('aria-invalid');
    if (held === value) return;
    value = held;
    options.change(held);
  };
  const read = options.read ?? decimalOf;
  input.addEventListener('input', () => {
    const parsed = read(input.value);
    const valid = parsed !== undefined && parsed >= min && parsed <= max;
    if (input.value.trim() !== '') input.setAttribute('aria-invalid', String(!valid));
    if (valid) apply(parsed);
  });
  input.addEventListener('blur', () => {
    const parsed = read(input.value);
    if (parsed !== undefined) apply(parsed);
    input.removeAttribute('aria-invalid');
    show();
  });
  input.addEventListener('focus', () => input.select());
  const nudge = (direction: number): void => {
    apply((value ?? min) + direction * step);
    show();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    nudge((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1));
  });
  const stepper = (name: IconName, direction: number): HTMLElement => {
    const node = el('button', { class: 'dx-step', type: 'button', tabindex: '-1', 'aria-hidden': 'true' }, icon(name, 12));
    node.addEventListener('mousedown', (event) => {
      event.preventDefault();
      nudge(direction);
    });
    return node;
  };
  show();
  return {
    input,
    element: el(
      'span',
      { class: 'dx-number' },
      input,
      options.suffix !== undefined && el('span', { class: 'dx-suffix', text: options.suffix }),
      el('span', { class: 'dx-steps' }, stepper('up', 1), stepper('down', -1)),
    ),
    set: (next) => {
      if (next === value && input.value !== '') return;
      value = next;
      if (document.activeElement !== input) show();
    },
  };
};

export interface LengthOptions {
  readonly label: string;
  readonly unit: LengthUnit;
  readonly twips: number | undefined;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly change: (twips: number) => void;
}

export interface LengthControl {
  readonly element: HTMLElement;
  set(twips: number | undefined): void;
}

export const lengthField = (options: LengthOptions): LengthControl => {
  const { unit, min = 0, max = 31680 } = options;
  const control = numberField({
    label: options.label,
    value: options.twips === undefined ? undefined : inUnit(options.twips, unit),
    min: inUnit(min, unit),
    max: inUnit(max, unit),
    step: UNIT_STEP[unit],
    suffix: unit,
    read: (text) => {
      const twips = readLength(text, unit);
      return twips === undefined ? undefined : inUnit(twips, unit);
    },
    change: (value) => options.change(toTwips(value, unit)),
  });
  return {
    element: control.element,
    set: (twips) => control.set(twips === undefined ? undefined : inUnit(twips, unit)),
  };
};

export interface SegmentOptions<T> {
  readonly label: string;
  readonly value: T | undefined;
  readonly choices: readonly Choice<T>[];
  readonly change: (value: T) => void;
}

export interface SegmentControl<T> {
  readonly element: HTMLElement;
  set(value: T | undefined): void;
}

export const segments = <T>(options: SegmentOptions<T>): SegmentControl<T> => {
  let { value } = options;
  const nodes = options.choices.map((choice) => {
    const node = el(
      'button',
      {
        class: 'dx-segment',
        type: 'button',
        role: 'radio',
        'aria-label': choice.icon === undefined ? undefined : choice.label,
        'data-tip': choice.icon === undefined ? undefined : choice.label,
      },
      choice.icon === undefined ? choice.label : icon(choice.icon),
    );
    node.addEventListener('click', () => {
      value = choice.value;
      show();
      options.change(choice.value);
    });
    return { choice, node };
  });
  const show = (): void => {
    const chosen = nodes.findIndex((entry) => entry.choice.value === value);
    for (const [at, { node }] of nodes.entries()) {
      node.setAttribute('aria-checked', String(at === chosen));
      node.tabIndex = at === Math.max(0, chosen) ? 0 : -1;
    }
  };
  const element = el(
    'div',
    { class: 'dx-segments', role: 'radiogroup', 'aria-label': options.label },
    ...nodes.map((entry) => entry.node),
  );
  element.addEventListener('keydown', (event) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const at = nodes.findIndex((entry) => entry.node === document.activeElement);
    const next = nodes[(at + delta + nodes.length) % nodes.length];
    next?.node.focus();
    next?.node.click();
  });
  show();
  return {
    element,
    set: (next) => {
      value = next;
      show();
    },
  };
};

export interface SwitchControl {
  readonly element: HTMLElement;
  set(on: boolean | undefined): void;
}

export const checkbox = (
  label: string,
  on: boolean | undefined,
  change: (on: boolean) => void,
): SwitchControl => {
  const input = el('input', { type: 'checkbox', class: 'dx-check' });
  const set = (next: boolean | undefined): void => {
    input.checked = next === true;
    input.indeterminate = next === undefined;
  };
  set(on);
  input.addEventListener('change', () => change(input.checked));
  return { element: el('label', { class: 'dx-checkbox' }, input, el('span', { text: label })), set };
};

export const field = (label: string, control: Child, wide = false): HTMLElement =>
  el(
    'div',
    { class: `dx-field ${wide ? 'dx-wide' : ''}` },
    el('span', { class: 'dx-field-label', text: label }),
    control,
  );

export const textField = (options: {
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string | undefined;
  readonly multiline?: boolean | undefined;
  readonly change: (value: string) => void;
}): HTMLInputElement | HTMLTextAreaElement => {
  const props = {
    class: 'dx-input',
    'aria-label': options.label,
    placeholder: options.placeholder,
    autocomplete: 'off',
  };
  const node =
    options.multiline === true
      ? el('textarea', { ...props, rows: '3' })
      : el('input', { ...props, type: 'text' });
  node.value = options.value;
  node.addEventListener('input', () => options.change(node.value));
  return node;
};
