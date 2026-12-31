import type { Ui } from '../context.js';
import { colourField } from '../colour.js';
import { checkbox, field, numberField, segments, select } from '../controls.js';
import { openPanel, row } from '../dialog.js';
import { el } from '../dom.js';
import type { StringKey } from '../strings.js';
import { unitName } from '../units.js';

type Toggle = 'bold' | 'italic' | 'underline' | 'strike' | 'allCaps' | 'smallCaps';

const TOGGLES: readonly Toggle[] = ['bold', 'italic', 'underline', 'strike', 'allCaps', 'smallCaps'];

export const openTextPanel = (ui: Ui): void => {
  const text = ui.look()?.text;
  if (text === undefined) return;
  openPanel(ui, {
    title: ui.t('text'),
    build: (panel) => {
      const run = (patch: Readonly<Record<string, unknown>>): void => panel.apply('format.paint', { run: patch });
      const families = [...new Set([...ui.handle.fonts(), ...ui.fonts.map((entry) => entry.family)])];
      return [
        row(
          field(
            ui.t('font'),
            select<string>(ui, {
              label: ui.t('font'),
              value: text.fontFamily,
              placeholder: ui.t('mixed'),
              search: ui.t('searchFonts'),
              choices: families.map((family) => ({
                value: family,
                label: family,
                style: { 'font-family': `"${family}", sans-serif` },
              })),
              change: (fontFamily) => run({ fontFamily }),
            }).element,
          ),
          field(
            ui.t('fontSize'),
            numberField({
              label: ui.t('fontSize'),
              value: text.sizeHalfPoints === undefined ? undefined : text.sizeHalfPoints / 2,
              placeholder: ui.t('mixed'),
              min: 1,
              max: 400,
              step: 0.5,
              digits: 1,
              suffix: unitName('pt'),
              change: (points) => run({ sizeHalfPoints: Math.round(points * 2) }),
            }).element,
          ),
        ),
        el(
          'div',
          { class: 'dx-grid-2' },
          ...TOGGLES.map((key) => checkbox(ui.t(key satisfies StringKey), text[key], (on) => run({ [key]: on })).element),
        ),
        row(
          field(
            ui.t('textColour'),
            colourField(ui, {
              label: ui.t('textColour'),
              none: ui.t('automatic'),
              value: text.color,
              mixed: true,
              change: (color) => run({ color: color ?? 'auto' }),
            }).element,
          ),
          field(
            ui.t('highlight'),
            colourField(ui, {
              label: ui.t('highlight'),
              none: ui.t('noHighlight'),
              value: text.highlight,
              mixed: true,
              change: (highlight) => run({ highlight: highlight ?? 'none' }),
            }).element,
          ),
        ),
        row(
          field(
            ui.t('textHeight'),
            segments({
              label: ui.t('textHeight'),
              value: text.verticalAlign,
              choices: [
                { value: 'baseline' as const, label: ui.t('styleNormal') },
                { value: 'superscript' as const, label: ui.t('superscript'), icon: 'superscript' as const },
                { value: 'subscript' as const, label: ui.t('subscript'), icon: 'subscript' as const },
              ],
              change: (verticalAlign) => run({ verticalAlign }),
            }).element,
          ),
          field(
            ui.t('letterSpacing'),
            numberField({
              label: ui.t('letterSpacing'),
              value: text.letterSpacingTwips === undefined ? undefined : text.letterSpacingTwips / 20,
              placeholder: ui.t('mixed'),
              min: -10,
              max: 50,
              step: 0.1,
              suffix: unitName('pt'),
              change: (points) => run({ letterSpacingTwips: Math.round(points * 20) }),
            }).element,
          ),
        ),
      ];
    },
  });
};
