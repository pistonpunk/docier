import type { Placeholder } from '../edit/placeholders/list.js';
import type { PlaceholderChoice } from '../edit/placeholders/suggest.js';
import { CASE_FORMATS, DATE_FORMATS, NUMBER_FORMATS, PICTURE_WIDTHS_MM, presentText } from '../tokens/present.js';
import type { PlaceholderFormat } from '../tokens/present.js';
import type { Ui } from './context.js';
import type { Choice } from './controls.js';
import { button, listbox, select } from './controls.js';
import { el, setText } from './dom.js';
import type { IconName } from './icons.js';

export const typeIcon = (choice: Pick<PlaceholderChoice, 'kind' | 'type'>): IconName => {
  if (choice.kind === 'image' || choice.type === 'image') return 'image';
  if (choice.kind === 'loop') return 'repeat';
  if (choice.type === 'date') return 'calendar';
  if (choice.type === 'number') return 'number';
  if (choice.type === 'boolean') return 'toggle';
  return 'text';
};

export const placeholderChoices = (ui: Ui, kinds?: readonly PlaceholderChoice['kind'][]): readonly Choice<string>[] =>
  ui.handle.placeholders.choices('', kinds).map((choice) => ({
    value: choice.key,
    label: choice.name,
    hint: choice.sample,
    group: choice.group === '' ? undefined : choice.group,
    icon: typeIcon(choice),
    words: `${choice.key} ${choice.description}`,
  }));

const EXAMPLE_DATE = '2027-01-11';
const EXAMPLE_NUMBER = '18500.5';

export const chipCard = (ui: Ui): { readonly element: HTMLElement; show(placeholder: Placeholder): void } => {
  const name = el('b', { class: 'dx-chip-name' });
  const note = el('span', { class: 'dx-chip-note' });
  let current: Placeholder | undefined;
  const { locale } = ui.handle.placeholders.settings;

  const format = select<string>(ui, {
    label: ui.t('showAs'),
    choices: [],
    change: (value) => {
      if (current === undefined) return;
      const { type, format: before } = current;
      const chosen = value === '' ? undefined : value;
      const next: PlaceholderFormat =
        current.kind === 'image'
          ? { widthMm: chosen === undefined ? undefined : Number(chosen) }
          : type === 'date'
          ? { ...before, date: chosen as PlaceholderFormat['date'] }
          : type === 'number'
            ? { ...before, number: chosen as PlaceholderFormat['number'] }
            : { ...before, case: chosen as PlaceholderFormat['case'] };
      void ui.run('placeholder.setFormat', next);
    },
  });
  const formatChoices = (placeholder: Placeholder): readonly Choice<string>[] => {
    const sample = (value: string, patch: PlaceholderFormat): string => presentText(value, patch, locale);
    if (placeholder.kind === 'image') {
      return [
        { value: '', label: ui.t('originalSize') },
        ...PICTURE_WIDTHS_MM.map((width) => ({ value: String(width), label: ui.t('widthCm', { value: String(width / 10) }) })),
      ];
    }
    if (placeholder.type === 'date') {
      return [
        { value: '', label: sample(EXAMPLE_DATE, {}) },
        ...DATE_FORMATS.filter((date) => date !== 'short').map((date) => ({ value: date, label: sample(EXAMPLE_DATE, { date }) })),
      ];
    }
    if (placeholder.type === 'number') {
      return [
        { value: '', label: ui.t('asEntered') },
        ...NUMBER_FORMATS.map((number) => ({ value: number, label: sample(EXAMPLE_NUMBER, { number }) })),
      ];
    }
    const text = placeholder.name;
    return [
      { value: '', label: ui.t('asEntered') },
      ...CASE_FORMATS.map((entry) => ({ value: entry, label: sample(text, { case: entry }) })),
    ];
  };

  const swap = button({
    icon: 'replace',
    label: ui.t('replacePlaceholder'),
    run: (node) => {
      const layer = ui.layers.open(
        listbox({
          label: ui.t('replacePlaceholder'),
          search: ui.t('searchPlaceholders'),
          empty: ui.t('nothingFound'),
          choices: placeholderChoices(ui),
          value: current?.key,
          pick: (key) => {
            layer.close();
            void ui.run('placeholder.replace', { key });
          },
        }),
        { anchor: node, class: 'dx-select-layer dx-choice-layer' },
      );
    },
  });
  const element = el(
    'div',
    { class: 'dx-float dx-chip-card', role: 'toolbar', 'aria-label': ui.t('placeholder') },
    el('div', { class: 'dx-chip-text' }, name, note),
    format.element,
    swap,
    button({ icon: 'up', label: ui.t('previousPlaceholder'), run: () => void ui.run('placeholder.previous') }),
    button({ icon: 'down', label: ui.t('nextPlaceholder'), run: () => void ui.run('placeholder.next') }),
    button({ icon: 'trash', label: ui.t('remove'), class: 'dx-danger', run: () => void ui.run('edit.deleteSelection') }),
  );
  return {
    element,
    show: (placeholder) => {
      current = placeholder;
      setText(name, placeholder.name);
      const sample = ui.handle.placeholders.choices(placeholder.key, ['field', 'image']).find((entry) => entry.key === placeholder.key)?.sample;
      setText(
        note,
        !placeholder.known
          ? ui.t('unknownPlaceholder')
          : placeholder.repeatedBy !== undefined
            ? ui.t('repeatsWith', { name: placeholder.repeatedBy })
            : sample === undefined
              ? ''
              : ui.t('example', { value: sample }),
      );
      note.toggleAttribute('data-bad', !placeholder.known);
      const text = placeholder.type !== 'boolean';
      format.element.hidden = !text;
      const { date, number, case: letters, widthMm } = placeholder.format;
      const value = placeholder.kind === 'image' ? widthMm?.toString() : placeholder.type === 'date' ? date : placeholder.type === 'number' ? number : letters;
      if (text) format.set(value === 'short' ? '' : (value ?? ''), formatChoices(placeholder));
    },
  };
};

export const blockCard = (ui: Ui, id: number, close: () => void): HTMLElement => {
  const block = ui.handle.placeholders.blocks().find((entry) => entry.id === id);
  if (block === undefined) return el('div', { class: 'dx-hint', text: ui.t('nothingFound') });
  const repeat = block.kind === 'loop';
  const rule = select<string>(ui, {
    label: ui.t(repeat ? 'repeatFor' : 'showOnlyIf'),
    value: block.key,
    placeholder: block.name,
    search: ui.t('searchPlaceholders'),
    choices: placeholderChoices(ui, repeat ? ['loop'] : ['field', 'image', 'loop']),
    change: (key) => void ui.run('placeholder.setBlock', { id, key }),
  });
  return el(
    'div',
    { class: 'dx-rule' },
    el('p', { class: 'dx-hint', text: ui.t(repeat ? 'repeatHint' : 'conditionHint') }),
    el('div', { class: 'dx-field dx-wide' }, el('span', { class: 'dx-field-label', text: ui.t(repeat ? 'repeatFor' : 'showOnlyIf') }), rule.element),
    el(
      'div',
      { class: 'dx-row dx-end' },
      button({
        label: ui.t('removeRule'),
        text: ui.t('removeRule'),
        class: 'dx-danger',
        run: () => {
          close();
          void ui.run('placeholder.removeBlock', { id });
        },
      }),
      button({ label: ui.t('done'), text: ui.t('done'), class: 'dx-primary', run: close }),
    ),
  );
};
