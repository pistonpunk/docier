import { PLACEHOLDER_TYPE } from '../edit/input.js';
import type { PlaceholderMode } from '../edit/placeholders/book.js';
import type { PlaceholderChoice } from '../edit/placeholders/suggest.js';
import type { Ui } from './context.js';
import type { Choice } from './controls.js';
import { button, segments } from './controls.js';
import { el, setText } from './dom.js';
import { createFillForm } from './fill-form.js';
import { icon } from './icons.js';
import { typeIcon } from './placeholder-cards.js';

export interface PlaceholderPanelOptions {
  readonly fill: boolean;
  readonly insert: boolean;
  readonly onData?: ((data: Readonly<Record<string, unknown>>) => void) | undefined;
}

export interface PlaceholderPanel {
  readonly element: HTMLElement;
  readonly shown: boolean;
  open(tab?: 'insert' | 'fill'): void;
  toggle(): void;
}

export const createPlaceholderPanel = (
  ui: Ui,
  options: PlaceholderPanelOptions,
  onToggle: () => void,
): PlaceholderPanel => {
  const { placeholders } = ui.handle;
  let shown = false;
  let tab: 'insert' | 'fill' = options.insert ? 'insert' : 'fill';
  const search = el('input', {
    class: 'dx-input',
    type: 'search',
    placeholder: ui.t('searchPlaceholders'),
    'aria-label': ui.t('searchPlaceholders'),
    autocomplete: 'off',
  });
  const list = el('div', { class: 'dx-fields' });
  const problems = el('button', { class: 'dx-problems', type: 'button', hidden: true });
  const form = createFillForm(ui, options.onData);

  const card = (choice: PlaceholderChoice): HTMLElement => {
    const node = el(
      'button',
      { class: 'dx-field-item', type: 'button', draggable: choice.kind === 'loop' ? undefined : 'true', title: choice.description || choice.name },
      icon(typeIcon(choice), 16),
      el('span', { class: 'dx-option-label', text: choice.name }),
      el('span', { class: 'dx-option-hint', text: choice.sample }),
    );
    node.addEventListener('mousedown', (event) => {
      if (event.detail > 1) event.preventDefault();
    });
    node.addEventListener('click', () => {
      void ui.run(choice.kind === 'loop' ? 'placeholder.repeat' : 'placeholder.insert', { key: choice.key });
      ui.focus();
    });
    node.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData(PLACEHOLDER_TYPE, choice.key);
      if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'copy';
    });
    return node;
  };
  let key = '';
  const drawList = (): void => {
    const choices = placeholders.choices(search.value, ['field', 'image', 'loop']);
    const next = JSON.stringify([choices, search.value]);
    if (next === key) return;
    key = next;
    const groups = new Map<string, PlaceholderChoice[]>();
    for (const choice of choices) groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
    list.replaceChildren(
      ...(choices.length === 0 ? [el('p', { class: 'dx-hint', text: ui.t('nothingFound') })] : []),
      ...[...groups].flatMap(([name, items]) => [
        ...(name === '' ? [] : [el('h3', { class: 'dx-group-title', text: name })]),
        ...items.map(card),
      ]),
    );
  };
  const drawProblems = (): void => {
    const unknown = placeholders.list().filter((entry) => !entry.known);
    problems.hidden = unknown.length === 0;
    setText(problems, ui.t('unknownCount', { count: unknown.length }));
  };
  problems.addEventListener('click', () => {
    const all = placeholders.list().filter((entry) => !entry.known);
    const from = ui.look()?.range.start ?? 0;
    const next = all.find((entry) => entry.range.start > from) ?? all[0];
    if (next === undefined) return;
    void ui.run('selection.setRange', { anchor: next.range.start, focus: next.range.end });
    ui.focus();
  });
  search.addEventListener('input', drawList);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && search.value !== '') {
      event.stopPropagation();
      search.value = '';
      drawList();
    } else if (event.key === 'Enter') list.querySelector<HTMLElement>('.dx-field-item')?.click();
    else if (event.key === 'ArrowDown') list.querySelector<HTMLElement>('.dx-field-item')?.focus();
    else return;
    event.preventDefault();
  });
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...list.querySelectorAll<HTMLElement>('.dx-field-item')];
    const at = items.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
    if (at < 0) search.focus();
    else items[Math.min(at, items.length - 1)]?.focus();
  });

  const modes: readonly Choice<PlaceholderMode>[] = [
    { value: 'names', label: ui.t('showNames') },
    { value: 'samples', label: ui.t('showSamples') },
    ...(options.fill ? [{ value: 'data' as const, label: ui.t('showValues') }] : []),
  ];
  const mode = segments<PlaceholderMode>({
    label: ui.t('showOnPage'),
    value: placeholders.settings.mode,
    choices: modes,
    change: (next) => placeholders.update({ mode: next }),
  });
  const insertView = el(
    'div',
    { class: 'dx-side-view' },
    el('div', { class: 'dx-side-fixed' }, search, problems),
    list,
    el('p', { class: 'dx-hint dx-side-tip', text: ui.t('placeholderTip') }),
  );
  const fillView = el('div', { class: 'dx-side-view' }, form.element);
  const tabs = segments<'insert' | 'fill'>({
    label: ui.t('placeholders'),
    value: tab,
    choices: [
      { value: 'insert', label: ui.t('insert') },
      { value: 'fill', label: ui.t('fillIn') },
    ],
    change: (next) => show(next),
  });
  const element = el(
    'aside',
    { class: 'dx-side dx-side-right', hidden: true, 'aria-label': ui.t('placeholders') },
    el(
      'header',
      { class: 'dx-side-head' },
      options.fill && options.insert ? tabs.element : el('h2', { text: ui.t(options.insert ? 'placeholders' : 'fillIn') }),
      options.insert && button({ icon: 'close', label: ui.t('close'), run: () => toggle() }),
    ),
    options.insert && insertView,
    options.fill && fillView,
    el('footer', { class: 'dx-side-foot' }, el('span', { class: 'dx-field-label', text: ui.t('showOnPage') }), mode.element),
  );
  const update = (): void => {
    if (!shown) return;
    mode.set(placeholders.settings.mode);
    if (tab === 'insert') {
      drawList();
      drawProblems();
    } else form.refresh();
  };
  const show = (next: 'insert' | 'fill'): void => {
    tab = next;
    tabs.set(next);
    insertView.hidden = next !== 'insert';
    fillView.hidden = next !== 'fill';
    if (next === 'fill' && placeholders.settings.mode !== 'data') placeholders.update({ mode: 'data' });
    if (next === 'insert' && placeholders.settings.mode === 'data') placeholders.update({ mode: 'names' });
    update();
  };
  const toggle = (): void => {
    shown = !shown;
    element.hidden = !shown;
    show(tab);
    onToggle();
  };
  let timer: number | undefined;
  ui.onUpdate(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(update, 60);
  });
  ui.onDispose(() => window.clearTimeout(timer));
  return {
    element,
    get shown(): boolean {
      return shown;
    },
    open: (next) => {
      if (!shown) toggle();
      if (next !== undefined) show(next);
      if (tab === 'insert') search.focus();
    },
    toggle,
  };
};
