import type { Ui } from '../context.js';
import { field, lengthField, numberField, segments, select, textField } from '../controls.js';
import { openPanel, row } from '../dialog.js';

const FORMATS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'decimal', label: '1, 2, 3' },
  { value: 'decimalZero', label: '01, 02, 03' },
  { value: 'lowerLetter', label: 'a, b, c' },
  { value: 'upperLetter', label: 'A, B, C' },
  { value: 'lowerRoman', label: 'i, ii, iii' },
  { value: 'upperRoman', label: 'I, II, III' },
];

export const openListPanel = (ui: Ui): void => {
  const state = ui.handle.listLevel();
  const kind = ui.look()?.paragraph.list;
  if (state === undefined) return;
  const mark = `%${String(state.level + 1)}`;
  const at = state.text.indexOf(mark);
  const before = at < 0 ? '' : state.text.slice(0, at);
  const after = at < 0 ? '' : state.text.slice(at + mark.length);
  openPanel(ui, {
    title: ui.t('listSettings'),
    build: (panel) => {
      const set = (patch: Readonly<Record<string, unknown>>): void =>
        panel.apply('numbering.setFormat', { level: state.level, ...patch });
      const level = field(
        ui.t('listLevel'),
        segments({
          label: ui.t('listLevel'),
          value: state.level + 1,
          choices: [1, 2, 3, 4, 5].map((value) => ({ value, label: String(value) })),
          change: (next) => {
            panel.apply('numbering.setLevel', { level: next - 1 });
            panel.close();
          },
        }).element,
      );
      const indent = field(
        ui.t('indent'),
        lengthField({
          label: ui.t('indent'),
          unit: ui.unit,
          twips: state.indentTwips,
          max: 15840,
          change: (indentTwips) => set({ indentTwips }),
        }).element,
      );
      if (kind === 'bullet') return [level, indent];
      return [
        level,
        field(
          ui.t('numberFormat'),
          select<string>(ui, {
            label: ui.t('numberFormat'),
            value: state.format,
            choices: FORMATS,
            change: (format) => set({ format }),
          }).element,
        ),
        row(
          field(
            ui.t('textBefore'),
            textField({ label: ui.t('textBefore'), value: before, change: (prefix) => set({ prefix }) }),
          ),
          field(
            ui.t('textAfter'),
            textField({ label: ui.t('textAfter'), value: after, change: (suffix) => set({ suffix }) }),
          ),
        ),
        row(
          field(
            ui.t('startAt'),
            numberField({
              label: ui.t('startAt'),
              value: state.start,
              min: 0,
              max: 32767,
              digits: 0,
              change: (value) => panel.apply('numbering.restart', { value }),
            }).element,
          ),
          indent,
        ),
      ];
    },
  });
};
