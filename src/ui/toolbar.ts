import { UI_KEYS } from './keys.js';
import type { CopiedFormat } from '../edit/copied-format.js';
import { LIST_PRESETS } from '../edit/list.js';
import type { ListPreset } from '../edit/list.js';
import { actionButton, actionItem } from './actions.js';
import type { ActionName } from './actions.js';
import { colourPanel } from './colour.js';
import type { Ui } from './context.js';
import { button, select, setEnabled, togglePopup } from './controls.js';
import { openLinkEditor } from './link.js';
import { openListPanel } from './dialogs/list.js';
import { openParagraphPanel } from './dialogs/paragraph.js';
import { styleChoices, styleMenu } from './styles-menu.js';
import { el, setPressed, setText, toggleAttribute, watchSize } from './dom.js';
import { icon } from './icons.js';
import type { IconName } from './icons.js';
import { chooseImage } from './image.js';
import { menuList, openMenu } from './menu.js';
import type { MenuEntry } from './menu.js';
import { openSymbols } from './symbols.js';
import { tablePicker } from './table-picker.js';
import { decimalOf, numberText } from './units.js';

const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const MIN_POINTS = 1;
const MAX_POINTS = 400;

interface Group {
  readonly name: string;
  readonly node: HTMLElement;
  readonly keep: number;
}

const colourButton = (
  ui: Ui,
  kind: 'text' | 'highlight',
): HTMLElement => {
  const highlight = kind === 'highlight';
  const label = ui.t(highlight ? 'highlight' : 'textColour');
  let last: string | undefined = highlight ? 'FFF2CC' : 'C62828';
  const apply = (colour: string | undefined): void => {
    if (colour !== undefined) last = colour;
    bar.style.setProperty('--swatch', `#${last ?? ''}`);
    void (highlight
      ? ui.run('format.setHighlight', { highlight: colour ?? 'none' })
      : ui.run('format.setColor', { color: colour ?? 'auto' }));
  };
  const bar = el('span', { class: 'dx-colour-bar', style: { '--swatch': `#${last}` } });
  const main = button({ icon: highlight ? 'highlight' : 'textColor', label, run: () => apply(last) });
  main.append(bar);
  const arrow = button({
    icon: 'down',
    label: ui.t('chooseColour', { name: label }),
    class: 'dx-arrow',
    run: (node) => {
      togglePopup(
        ui,
        node,
        (close) => {
          const { text } = ui.look() ?? { text: undefined };
          return colourPanel(ui, {
            value: highlight ? text?.highlight : text?.color,
            none: ui.t(highlight ? 'noHighlight' : 'automatic'),
            pick: (colour) => {
              close();
              apply(colour);
            },
          });
        },
        { class: 'dx-colour-layer' },
      );
    },
  });
  arrow.setAttribute('aria-expanded', 'false');
  ui.onUpdate(() => {
    const on = ui.enabled(highlight ? 'format.setHighlight' : 'format.setColor', { highlight: 'none', color: 'auto' });
    setEnabled(main, on);
    setEnabled(arrow, on);
  });
  return el('span', { class: 'dx-split' }, main, arrow);
};

const presetTile = (preset: ListPreset, chosen: boolean, pick: () => void): HTMLElement => {
  const node = el(
    'button',
    { class: 'dx-preset', type: 'button', 'aria-pressed': String(chosen), 'aria-label': preset.sample.join(' ') },
    ...preset.sample.map((mark, level) =>
      el(
        'span',
        { class: 'dx-preset-line', style: { 'padding-left': `${String(level * 8)}px` } },
        el('b', { text: mark }),
        el('i', {}),
      ),
    ),
  );
  node.addEventListener('mousedown', (event) => event.preventDefault());
  node.addEventListener('click', pick);
  return node;
};

const listButton = (ui: Ui, kind: 'bullets' | 'numbers'): HTMLElement => {
  const arrow = button({
    icon: 'down',
    label: ui.t(kind === 'bullets' ? 'bulletStyles' : 'numberStyles'),
    class: 'dx-arrow',
    run: (node) => {
      togglePopup(ui, node, (close) => {
        const current = ui.look()?.paragraph;
        const presets = LIST_PRESETS.filter((preset) => (preset.kind === 'bullet') === (kind === 'bullets'));
        const pick = (preset: ListPreset) => (): void => {
          close();
          const id = preset.kind === 'bullet' ? 'bullets' : preset.kind === 'number' ? 'numbers' : 'multilevel';
          void ui.run(`numbering.${id}`, { preset: preset.id });
        };
        const items: readonly MenuEntry[] = [
          kind === 'numbers' && actionItem(ui, 'continueList'),
          {
            label: ui.t('listSettings'),
            icon: 'settings',
            disabled: current?.list === undefined,
            run: () => openListPanel(ui),
          },
          { ...actionItem(ui, 'removeList'), disabled: current?.list === undefined },
        ];
        return el(
          'div',
          { class: 'dx-presets-box' },
          el(
            'div',
            { class: 'dx-presets' },
            ...presets.map((preset) => presetTile(preset, current?.listPreset === preset.id, pick(preset))),
          ),
          menuList(ui, items, ui.t('listSettings')),
        );
      });
    },
  });
  arrow.setAttribute('aria-expanded', 'false');
  ui.onUpdate(() => setEnabled(arrow, ui.enabled(`numbering.${kind}`)));
  return el('span', { class: 'dx-split' }, actionButton(ui, kind), arrow);
};

const sizeControl = (ui: Ui): HTMLElement => {
  let size: number | undefined;
  const input = el('input', {
    class: 'dx-size',
    type: 'text',
    inputmode: 'decimal',
    'aria-label': ui.t('fontSize'),
    'data-tip': ui.t('fontSize'),
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    autocomplete: 'off',
  });
  const show = (): void => {
    input.value = size === undefined ? '' : numberText(size, 1);
  };
  const apply = (points: number | undefined): void => {
    ui.layers.closeAll(false);
    if (points !== undefined && points >= MIN_POINTS && points <= MAX_POINTS) {
      void ui.run('format.setFontSize', { sizeHalfPoints: Math.round(points * 2) });
    } else show();
    ui.focus();
  };
  const open = (): void => {
    if (input.getAttribute('aria-expanded') === 'true') return;
    const list = el(
      'div',
      { class: 'dx-list dx-size-list', role: 'listbox' },
      ...FONT_SIZES.map((points) => {
        const option = el('div', {
          class: 'dx-option',
          role: 'option',
          'aria-selected': String(points === size),
          text: numberText(points, 1),
        });
        option.addEventListener('mousedown', (event) => event.preventDefault());
        option.addEventListener('click', () => apply(points));
        return option;
      }),
    );
    ui.layers.open(list, { anchor: input, class: 'dx-select-layer', keepFocus: true });
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('click', open);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      apply(decimalOf(input.value));
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      show();
      apply(undefined);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const up = event.key === 'ArrowUp';
      const from = decimalOf(input.value) ?? size ?? 11;
      const next = up ? FONT_SIZES.find((value) => value > from) : FONT_SIZES.findLast((value) => value < from);
      if (next === undefined) return;
      input.value = numberText(next, 1);
      input.select();
    }
  });
  input.addEventListener('blur', show);
  const step = (name: IconName, command: string, key: 'growFont' | 'shrinkFont', keys: string): HTMLElement => {
    const node = button({ icon: name, label: ui.t(key), shortcut: keys, run: () => void ui.run(command) });
    ui.onUpdate(() => setEnabled(node, ui.enabled(command)));
    return node;
  };
  ui.onUpdate((look) => {
    const half = look?.text.sizeHalfPoints;
    size = half === undefined ? undefined : half / 2;
    if (document.activeElement !== input) show();
    input.disabled = !ui.enabled('format.setFontSize', { sizeHalfPoints: 22 });
  });
  return el(
    'span',
    { class: 'dx-size-group' },
    step('minus', 'format.shrinkFont', 'shrinkFont', 'Ctrl+Shift+,'),
    input,
    step('plus', 'format.growFont', 'growFont', 'Ctrl+Shift+.'),
  );
};

const spacingButton = (ui: Ui): HTMLElement => {
  const node = button({
    icon: 'spacing',
    label: ui.t('lineSpacing'),
    menu: true,
    class: 'dx-icon-menu',
    run: (anchor) => {
      if (anchor.getAttribute('aria-expanded') === 'true') {
        ui.layers.closeAll(true);
        return;
      }
      const paragraph = ui.look()?.paragraph;
      const before = paragraph?.beforePoints ?? 0;
      const after = paragraph?.afterPoints ?? 0;
      const line = (value: number, label: string): MenuEntry => ({
        label,
        checked: paragraph?.lineSpacing === value,
        run: () => void ui.run('format.setLineSpacing', { lineSpacing: value }),
      });
      openMenu(
        ui,
        anchor,
        [
          line(1, ui.t('single')),
          line(1.15, numberText(1.15)),
          line(1.5, numberText(1.5)),
          line(2, ui.t('double')),
          'separator',
          {
            label: ui.t(before > 0 ? 'removeSpaceBefore' : 'addSpaceBefore'),
            run: () => void ui.run('format.setSpaceBefore', { points: before > 0 ? 0 : 10 }),
          },
          {
            label: ui.t(after > 0 ? 'removeSpaceAfter' : 'addSpaceAfter'),
            run: () => void ui.run('format.setSpaceAfter', { points: after > 0 ? 0 : 10 }),
          },
          'separator',
          { label: ui.t('paragraphSettings'), icon: 'settings', run: () => openParagraphPanel(ui) },
        ],
        ui.t('lineSpacing'),
      );
    },
  });
  ui.onUpdate(() => setEnabled(node, ui.enabled('format.setLineSpacing', { lineSpacing: 1 })));
  return node;
};

const paintButton = (ui: Ui): HTMLElement => {
  let copied: CopiedFormat | undefined;
  let sticky = false;
  const node = button({
    icon: 'paint',
    label: ui.t('paintFormat'),
    toggle: true,
    run: () => {
      if (copied !== undefined) stop();
      else start(false);
    },
  });
  const show = (): void => {
    setPressed(node, copied !== undefined);
    toggleAttribute(ui.root, 'data-painting', copied !== undefined);
    ui.painting = copied !== undefined;
  };
  const start = (keep: boolean): void => {
    copied = ui.handle.copiedFormat();
    sticky = keep;
    show();
  };
  const stop = (): void => {
    copied = undefined;
    show();
  };
  node.addEventListener('dblclick', () => start(true));
  const onUp = (event: PointerEvent): void => {
    if (copied === undefined || !ui.handle.root.contains(event.target as Node)) return;
    requestAnimationFrame(() => {
      const format = copied;
      if (format === undefined) return;
      void ui.run('format.paint', format);
      if (!sticky) stop();
    });
  };
  document.addEventListener('pointerup', onUp);
  const release = ui.handle.filterKeys((event) => {
    if (event.key !== 'Escape' || copied === undefined) return false;
    stop();
    return true;
  });
  ui.onDispose(() => {
    document.removeEventListener('pointerup', onUp);
    release();
  });
  ui.onUpdate(() => setEnabled(node, ui.enabled('format.bold')));
  return node;
};

const tableButton = (ui: Ui): HTMLElement => {
  const node = button({
    icon: 'table',
    label: ui.t('insertTable'),
    menu: true,
    class: 'dx-icon-menu',
    run: (anchor) => {
      togglePopup(ui, anchor, (close) =>
        tablePicker(ui, (rows, columns) => {
          close();
          void ui.run('insert.table', { rows, columns });
        }),
      );
    },
  });
  ui.onUpdate(() => setEnabled(node, ui.enabled('insert.table', { rows: 1, columns: 1 })));
  return node;
};

export interface Toolbar {
  readonly element: HTMLElement;
}

export interface ToolbarHooks {
  readonly placeholders?: (() => void) | undefined;
}

export const createToolbar = (ui: Ui, hooks: ToolbarHooks): Toolbar => {
  const styleText = el('span', { class: 'dx-select-text' });
  const styleButton = el(
    'button',
    {
      class: 'dx-select dx-bare dx-style-select',
      type: 'button',
      'aria-label': ui.t('textStyle'),
      'data-tip': ui.t('textStyle'),
      'aria-haspopup': 'true',
      'aria-expanded': 'false',
    },
    styleText,
    icon('down', 12),
  );
  styleButton.addEventListener('mousedown', (event) => event.preventDefault());
  styleButton.addEventListener('click', () => {
    if (!styleButton.hasAttribute('data-off')) {
      togglePopup(ui, styleButton, (close) => styleMenu(ui, close), { class: 'dx-style-layer' });
    }
  });

  const font = select<string>(ui, {
    label: ui.t('font'),
    choices: [],
    search: ui.t('searchFonts'),
    empty: ui.t('nothingFound'),
    class: 'dx-bare dx-font-select',
    opening: ui.previewFonts,
    change: (family) => void ui.run('format.setFontFamily', { fontFamily: family }),
  });
  let fontKey = '';
  ui.onUpdate((look) => {
    const styles = styleChoices(ui);
    const id = look?.paragraph.styleId;
    setText(styleText, styles.find((entry) => entry.value === id)?.label ?? '');
    toggleAttribute(styleButton, 'data-off', !ui.enabled('style.apply', { styleId: 'Normal' }));
    const family = look?.text.fontFamily;
    const extra = ui.handle.fonts().filter((name) => !ui.fonts.some((entry) => entry.family === name));
    const key = `${family ?? ''}|${extra.join('|')}`;
    if (key === fontKey) return;
    fontKey = key;
    const choice = (name: string, label = name, group: string) => ({
      value: name,
      label,
      group,
      style: { 'font-family': `"${name}", sans-serif` },
    });
    font.set(family, [
      ...extra.map((name) => choice(name, name, ui.t('inThisDocument'))),
      ...ui.fonts.map((entry) => choice(entry.family, entry.label, ui.t('allFonts'))),
    ]);
  });

  const linkButton = button({
    icon: 'link',
    label: ui.t('link'),
    shortcut: UI_KEYS.link,
    run: () => openLinkEditor(ui),
  });
  const imageButton = button({ icon: 'image', label: ui.t('insertImage'), run: () => void chooseImage(ui) });
  const symbolButton = button({ icon: 'symbol', label: ui.t('symbol'), run: (node) => openSymbols(ui, node) });
  ui.onUpdate(() => {
    setEnabled(linkButton, ui.enabled('insert.link', { url: 'https://example.com' }));
    const typing = ui.enabled('edit.insertText', { text: 'a' });
    setEnabled(imageButton, typing);
    setEnabled(symbolButton, typing);
  });

  const group = (name: string, keep: number, ...nodes: readonly (HTMLElement | undefined)[]): Group => ({
    name,
    keep,
    node: el('div', { class: 'dx-group-bar', role: 'group', 'data-group': name }, ...nodes),
  });
  const actions = (...names: readonly ActionName[]): HTMLElement[] => names.map((name) => actionButton(ui, name));

  const { placeholders } = hooks;
  const groups: readonly Group[] = [
    group('history', 9, ...actions('undo', 'redo'), paintButton(ui)),
    group('style', 6, styleButton),
    group('font', 7, font.element, sizeControl(ui)),
    group('text', 10, ...actions('bold', 'italic', 'underline'), colourButton(ui, 'text'), colourButton(ui, 'highlight')),
    ...(placeholders === undefined
      ? []
      : [
          group(
            'placeholder',
            11,
            button({
              icon: 'placeholder',
              label: ui.t('insertPlaceholder'),
              text: ui.t('placeholder'),
              class: 'dx-accent',
              run: placeholders,
            }),
          ),
        ]),
    group('insert', 5, linkButton, imageButton, tableButton(ui)),
    group('align', 4, ...actions('alignLeft', 'alignCenter', 'alignRight', 'alignJustify'), spacingButton(ui)),
    group('lists', 3, listButton(ui, 'bullets'), listButton(ui, 'numbers'), ...actions('outdent', 'indent')),
    group('extra', 1, ...actions('strike', 'superscript', 'subscript'), symbolButton, ...actions('clear')),
  ];

  const spill = el('div', { class: 'dx-spill' });
  const more = button({
    icon: 'more',
    label: ui.t('more'),
    class: 'dx-more',
    run: (node) => {
      togglePopup(ui, node, () => spill, { class: 'dx-spill-layer' });
    },
  });
  more.setAttribute('aria-expanded', 'false');
  const row = el('div', { class: 'dx-toolbar-row' }, ...groups.map((entry) => entry.node), more);
  const element = el('div', { class: 'dx-toolbar', role: 'toolbar', 'aria-label': ui.t('toolbar') }, row);

  const widths = new Map<Group, number>();
  const fit = (): void => {
    if (element.clientWidth === 0) return;
    for (const entry of groups) {
      if (entry.node.parentElement === row) widths.set(entry, entry.node.offsetWidth);
    }
    const gap = 9;
    const widthOf = (entry: Group): number => (widths.get(entry) ?? 120) + gap;
    const available = row.clientWidth;
    let total = groups.reduce((sum, entry) => sum + widthOf(entry), 0);
    const spilled = new Set<Group>();
    for (const entry of [...groups].sort((a, b) => a.keep - b.keep)) {
      if (total <= available - (spilled.size > 0 ? 40 : 0)) break;
      spilled.add(entry);
      total -= widthOf(entry);
    }
    let last: Element | null = null;
    for (const entry of groups) {
      const home = spilled.has(entry) ? spill : row;
      if (home === row) {
        const next: ChildNode | null = last === null ? row.firstChild : last.nextSibling;
        if (entry.node !== next) row.insertBefore(entry.node, next);
        last = entry.node;
      } else if (entry.node.parentElement !== spill) spill.append(entry.node);
    }
    for (const entry of groups) if (spilled.has(entry)) spill.append(entry.node);
    more.hidden = spilled.size === 0;
  };
  ui.onDispose(watchSize(element, fit));
  void document.fonts?.ready.then(fit);

  element.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (event.target instanceof HTMLInputElement) return;
    const items = [...row.querySelectorAll<HTMLElement>('button,input')].filter((node) => node.offsetParent !== null);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(at + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    event.preventDefault();
    next?.focus();
  });
  return { element };
};
