import type { Placeholder } from '../edit/placeholders/list.js';
import { imageBytesOf } from '../tokens/picture.js';
import type { TokenCatalogueEntry } from '../tokens/types.js';
import { hasValue, imageValueOf } from '../tokens/values.js';
import type { Ui } from './context.js';
import { button, checkbox } from './controls.js';
import { el, setText, toggleAttribute } from './dom.js';
import { readImage } from './image.js';

type Row = Readonly<Record<string, unknown>>;

export interface FillForm {
  readonly element: HTMLElement;
  refresh(): void;
}

interface Asked {
  readonly key: string;
  readonly name: string;
  readonly type: Placeholder['type'];
  readonly loop: TokenCatalogueEntry | undefined;
  readonly readOnly: boolean;
  readonly chips: readonly Placeholder[];
}

const isRows = (value: unknown): value is readonly Row[] => Array.isArray(value);

export const createFillForm = (ui: Ui, onData: ((data: Row) => void) | undefined): FillForm => {
  const { placeholders } = ui.handle;
  const body = el('div', { class: 'dx-fill-fields' });
  const progress = el('span', { class: 'dx-fill-progress', 'aria-live': 'polite' });
  const track = el('div', { class: 'dx-fill-track' }, el('i', {}));
  const nextMissing = button({
    label: ui.t('nextMissing'),
    text: ui.t('nextMissing'),
    icon: 'down',
    run: () => {
      const empty = fields.find(isMissing);
      inputs.get(empty?.key ?? '')?.focus();
    },
  });
  const head = el('div', { class: 'dx-fill-head' }, progress, nextMissing);
  const element = el(
    'div',
    { class: 'dx-fill' },
    head,
    track,
    body,
  );
  let fields: readonly Asked[] = [];
  let shape = '';
  let shown: Row = placeholders.settings.data;
  const inputs = new Map<string, HTMLElement>();
  const marks = new Map<string, HTMLElement>();

  const isMissing = (entry: Asked): boolean => !entry.readOnly && !hasValue(valueOf(entry.key));
  const valueOf = (key: string): unknown => placeholders.settings.data[key];
  const write = (key: string, value: unknown): void => {
    const data = { ...placeholders.settings.data, [key]: value };
    shown = data;
    placeholders.update({ data, mode: 'data' });
    onData?.(data);
    status();
  };
  const status = (): void => {
    const filled = fields.filter((entry) => !isMissing(entry)).length;
    head.hidden = fields.length === 0;
    track.hidden = fields.length === 0;
    setText(progress, ui.t('filledOf', { filled, total: fields.length }));
    track.style.setProperty('--done', `${String(fields.length === 0 ? 100 : (filled / fields.length) * 100)}%`);
    nextMissing.hidden = filled === fields.length;
    for (const entry of fields) {
      const mark = marks.get(entry.key);
      if (mark !== undefined) toggleAttribute(mark, 'data-empty', isMissing(entry));
    }
  };
  const point = (entry: Asked): void => {
    const chip = entry.chips[0];
    if (chip !== undefined) ui.handle.highlight(entry.chips.map((item) => item.range), 0);
  };

  const inputFor = (type: Placeholder['type'], label: string, value: unknown, change: (next: unknown) => void): HTMLElement => {
    if (type === 'boolean') {
      return checkbox(label, value === true || value === 'true', (on) => change(on)).element;
    }
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    const long = text.length > 60;
    const input = long
      ? el('textarea', { class: 'dx-input', rows: '3', 'aria-label': label })
      : el('input', {
          class: 'dx-input',
          type: type === 'date' && (text === '' || /^\d{4}-\d{2}-\d{2}$/.test(text)) ? 'date' : 'text',
          inputmode: type === 'number' || type === 'currency' ? 'decimal' : undefined,
          'aria-label': label,
          autocomplete: 'off',
        });
    input.value = text;
    input.addEventListener('input', () => change(input.value));
    return input;
  };

  const imageEditor = (entry: Asked): HTMLElement => {
    const box = el('div', { class: 'dx-fill-image' });
    const draw = (): void => {
      const value = valueOf(entry.key);
      const source = imageValueOf(value)?.source;
      const picture = source === undefined ? undefined : el('img', { alt: entry.name });
      if (picture !== undefined) {
        void imageBytesOf(value).then((image) => {
          if (image === undefined) {
            picture.remove();
            return;
          }
          const url = URL.createObjectURL(new Blob([image.bytes as BlobPart], { type: image.mimeType }));
          for (const done of ['load', 'error']) picture.addEventListener(done, () => URL.revokeObjectURL(url));
          picture.src = url;
        });
      }
      const choose = button({
        label: ui.t(source === undefined ? 'chooseImage' : 'replaceImage'),
        text: ui.t(source === undefined ? 'chooseImage' : 'replaceImage'),
        icon: 'image',
        run: () => {
          void readImage(ui).then((image) => {
            if (image === undefined) return;
            write(entry.key, {
              kind: 'image',
              source: { kind: 'blob', blob: image.bytes, mimeType: image.contentType },
            });
            draw();
          });
        },
      });
      inputs.set(entry.key, choose);
      box.replaceChildren(
        ...[
          picture,
          !entry.readOnly && choose,
          !entry.readOnly &&
            source !== undefined &&
            button({
              icon: 'trash',
              label: ui.t('deleteImage'),
              run: () => {
                write(entry.key, undefined);
                draw();
              },
            }),
        ].filter((node) => node !== undefined && node !== false),
      );
    };
    draw();
    return box;
  };

  const rowsEditor = (entry: Asked): HTMLElement => {
    const box = el('div', { class: 'dx-rows' });
    const columns = entry.loop?.loop?.fields ?? [];
    const rows = (): readonly Row[] => {
      const value = valueOf(entry.key);
      return isRows(value) ? value : [];
    };
    const draw = (): void => {
      const add = button({
        label: ui.t('addRow'),
        text: ui.t('addRow'),
        icon: 'plus',
        run: () => {
          write(entry.key, [...rows(), Object.fromEntries(columns.map((key) => [key, '']))]);
          draw();
          box.querySelectorAll<HTMLElement>('.dx-row-card:last-of-type .dx-input')[0]?.focus();
        },
      });
      inputs.set(entry.key, add);
      box.replaceChildren(
        ...rows().map((row, at) =>
          el(
            'div',
            { class: 'dx-row-card' },
            el(
              'div',
              { class: 'dx-row-card-head' },
              el('span', { text: `${entry.name} ${String(at + 1)}` }),
              button({
                icon: 'trash',
                label: ui.t('removeRow'),
                run: () => {
                  write(entry.key, rows().filter((_row, index) => index !== at));
                  draw();
                },
              }),
            ),
            ...columns.map((key) => {
              const label = placeholders.choices(key).find((choice) => choice.key === key)?.name ?? key;
              const type = placeholders.choices(key).find((choice) => choice.key === key)?.type ?? 'text';
              return el(
                'label',
                { class: 'dx-fill-field' },
                type !== 'boolean' && el('span', { class: 'dx-field-label', text: label }),
                inputFor(type, label, row[key], (next) => {
                  write(entry.key, rows().map((other, index) => (index === at ? { ...other, [key]: next } : other)));
                }),
              );
            }),
          ),
        ),
        add,
      );
    };
    draw();
    return box;
  };

  const collect = (): readonly Asked[] => {
    const catalogue = new Map(placeholders.settings.catalogue?.tokens.map((entry) => [entry.key, entry]));
    const loops = placeholders.blocks().filter((block) => block.kind === 'loop');
    const inside = new Set(loops.flatMap((block) => catalogue.get(block.key)?.loop?.fields ?? []));
    const found = new Map<string, Asked & { readonly at: number }>();
    for (const chip of placeholders.list()) {
      if (inside.has(chip.key) && chip.repeatedBy !== undefined) continue;
      const before = found.get(chip.key);
      found.set(chip.key, {
        key: chip.key,
        name: chip.name,
        type: chip.kind === 'image' ? 'image' : chip.type,
        loop: undefined,
        readOnly: catalogue.get(chip.key)?.readOnly === true,
        chips: [...(before?.chips ?? []), chip],
        at: before?.at ?? chip.range.start,
      });
    }
    for (const block of placeholders.blocks()) {
      if (found.has(block.key)) continue;
      const entry = catalogue.get(block.key);
      found.set(block.key, {
        key: block.key,
        name: block.name,
        type: entry?.type ?? (block.kind === 'loop' ? 'rows' : 'boolean'),
        loop: entry,
        readOnly: entry?.readOnly === true,
        chips: [],
        at: block.range.start,
      });
    }
    return [...found.values()].sort((a, b) => a.at - b.at);
  };

  const refresh = (): void => {
    fields = collect();
    const next = JSON.stringify(fields.map((entry) => [entry.key, entry.name, entry.type]));
    const { data } = placeholders.settings;
    if (next === shape && data === shown) {
      status();
      return;
    }
    shape = next;
    shown = data;
    inputs.clear();
    marks.clear();
    body.replaceChildren(
      ...(fields.length === 0 ? [el('p', { class: 'dx-hint', text: ui.t('nothingToFill') })] : []),
      ...fields.map((entry) => {
        const boxed = entry.type === 'rows' || entry.type === 'image';
        const control =
          entry.type === 'rows'
            ? rowsEditor(entry)
            : entry.type === 'image'
              ? imageEditor(entry)
              : inputFor(entry.type, entry.name, valueOf(entry.key), (value) => write(entry.key, value));
        if (entry.readOnly) {
          for (const input of [control, ...control.querySelectorAll('input')]) {
            if (!(input instanceof HTMLInputElement) && !(input instanceof HTMLTextAreaElement)) continue;
            input.disabled = true;
            if (input.value === '' && input.type !== 'checkbox') {
              input.setAttribute('type', 'text');
              input.placeholder = ui.t('addedLater');
            }
          }
        }
        if (!boxed) inputs.set(entry.key, control.matches('input,textarea') ? control : (control.querySelector('input') ?? control));
        const field = el(
          boxed ? 'div' : 'label',
          { class: 'dx-fill-field' },
          (boxed || entry.type !== 'boolean') && el('span', { class: 'dx-field-label', text: entry.name }),
          control,
        );
        field.addEventListener('focusin', () => {
          const current = fields.find((item) => item.key === entry.key);
          if (current !== undefined) point(current);
        });
        marks.set(entry.key, field);
        return field;
      }),
    );
    status();
  };
  element.addEventListener('focusout', (event) => {
    if (!element.contains(event.relatedTarget as Node | null)) ui.handle.highlight([]);
  });
  return { element, refresh };
};
