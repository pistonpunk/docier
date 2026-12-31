import { MARGIN_PRESETS, PAPER_SIZES, marginPresetOf, paperOf } from '../../edit/page/paper.js';
import type { PageScope } from '../../edit/page/sections.js';
import type { Ui } from '../context.js';
import { colourField } from '../colour.js';
import { field, lengthField, numberField, segments, select, textField } from '../controls.js';
import { group, openPanel, row } from '../dialog.js';
import { el } from '../dom.js';
import type { StringKey } from '../strings.js';
import type { LengthUnit } from '../units.js';
import { lengthText, unitName } from '../units.js';

const UNITS: readonly LengthUnit[] = ['cm', 'mm', 'in'];
const SIDES = ['top', 'bottom', 'left', 'right'] as const;
const KEYS = { top: 'topTwips', bottom: 'bottomTwips', left: 'leftTwips', right: 'rightTwips' } as const;

const MARGIN_NAMES: Readonly<Record<string, StringKey>> = {
  normal: 'marginNormal',
  narrow: 'marginNarrow',
  moderate: 'marginModerate',
  wide: 'marginWide',
};

export const marginName = (ui: Ui, id: string): string => ui.t(MARGIN_NAMES[id] ?? 'custom');

export const openPageSetup = (ui: Ui): void => {
  const start = ui.look()?.page;
  if (start === undefined) return;
  let { width, height } = start;
  const margins = { ...start.margins };
  let scope: PageScope = start.mixed ? 'section' : 'document';

  openPanel(ui, {
    title: ui.t('pageSetup'),
    build: (panel) => {
      const unit = ui.unit;
      const apply = (patch: Readonly<Record<string, unknown>>): void => panel.apply('doc.pageSetup', { scope, ...patch });
      const applyAll = (): void =>
        apply({
          widthTwips: width,
          heightTwips: height,
          topTwips: margins.top,
          rightTwips: margins.right,
          bottomTwips: margins.bottom,
          leftTwips: margins.left,
        });
      const size = (): void => {
        widthField.set(width);
        heightField.set(height);
        paper.set(paperOf(width, height)?.id ?? 'custom');
        turn.set(width > height ? 'landscape' : 'portrait');
        apply({ widthTwips: width, heightTwips: height });
      };
      const paper = select<string>(ui, {
        label: ui.t('paperSize'),
        value: paperOf(width, height)?.id ?? 'custom',
        choices: [
          ...PAPER_SIZES.map((entry) => ({
            value: entry.id,
            label: entry.name,
            hint: `${lengthText(entry.width, unit).replace(/ \S+$/, '')} × ${lengthText(entry.height, unit)}`,
          })),
          { value: 'custom', label: ui.t('custom') },
        ],
        change: (id) => {
          const chosen = PAPER_SIZES.find((entry) => entry.id === id);
          if (chosen === undefined) return;
          const wide = width > height;
          width = wide ? chosen.height : chosen.width;
          height = wide ? chosen.width : chosen.height;
          size();
        },
      });
      const turn = segments({
        label: ui.t('orientation'),
        value: width > height ? 'landscape' : 'portrait',
        choices: [
          { value: 'portrait', label: ui.t('portrait') },
          { value: 'landscape', label: ui.t('landscape') },
        ],
        change: (next) => {
          if (next === 'landscape' === width > height) return;
          [width, height] = [height, width];
          size();
        },
      });
      const widthField = lengthField({
        label: ui.t('width'),
        unit,
        twips: width,
        min: 1440,
        change: (twips) => {
          width = twips;
          size();
        },
      });
      const heightField = lengthField({
        label: ui.t('height'),
        unit,
        twips: height,
        min: 1440,
        change: (twips) => {
          height = twips;
          size();
        },
      });
      const sides = SIDES.map((side) =>
        lengthField({
          label: ui.t(side),
          unit,
          twips: margins[side],
          change: (twips) => {
            margins[side] = twips;
            preset.set(marginPresetOf(margins)?.id ?? 'custom');
            apply({ [KEYS[side]]: twips });
          },
        }),
      );
      const preset = select<string>(ui, {
        label: ui.t('margins'),
        value: marginPresetOf(margins)?.id ?? 'custom',
        choices: [
          ...MARGIN_PRESETS.map((entry) => ({
            value: entry.id,
            label: marginName(ui, entry.id),
            hint: `${lengthText(entry.top, unit)} · ${lengthText(entry.left, unit)}`,
          })),
          { value: 'custom', label: ui.t('custom') },
        ],
        change: (id) => {
          const chosen = MARGIN_PRESETS.find((entry) => entry.id === id);
          if (chosen === undefined) return;
          for (const [at, side] of SIDES.entries()) {
            margins[side] = chosen[side];
            sides[at]?.set(chosen[side]);
          }
          apply({
            topTwips: chosen.top,
            rightTwips: chosen.right,
            bottomTwips: chosen.bottom,
            leftTwips: chosen.left,
          });
        },
      });
      const columns = segments({
        label: ui.t('columns'),
        value: Math.min(3, start.columns),
        choices: [1, 2, 3].map((count) => ({ value: count, label: String(count) })),
        change: (count) => panel.apply('doc.setColumns', { scope, count }),
      });
      const unitControl = segments({
        label: ui.t('unit'),
        value: unit,
        choices: UNITS.map((value) => ({ value, label: unitName(value) })),
        change: (next) => {
          ui.unit = next;
          ui.refresh();
          panel.close();
          openPageSetup(ui);
        },
      });
      const scopes = segments<PageScope>({
        label: ui.t('applyTo'),
        value: scope,
        choices: [
          { value: 'document', label: ui.t('wholeDocument') },
          ...(start.sections > 1 ? [{ value: 'section' as const, label: ui.t('thisSection') }] : []),
          { value: 'forward', label: ui.t('fromHereOn') },
        ],
        change: (next) => {
          scope = next;
          applyAll();
        },
      });
      return [
        field(ui.t('paperSize'), paper.element),
        field(ui.t('orientation'), turn.element),
        row(field(ui.t('width'), widthField.element), field(ui.t('height'), heightField.element)),
        group(
          ui.t('margins'),
          preset.element,
          el(
            'div',
            { class: 'dx-grid-2' },
            ...SIDES.map((side, at) => field(ui.t(side), sides[at]?.element)),
          ),
        ),
        field(ui.t('columns'), columns.element),
        field(ui.t('applyTo'), scopes.element),
        field(ui.t('unit'), unitControl.element),
      ];
    },
  });
};

export const openPageLook = (ui: Ui): void => {
  const start = ui.look()?.page;
  if (start === undefined) return;
  let style = start.border?.style ?? 'none';
  let points = (start.border?.size ?? 4) / 8;
  let colour = start.border?.color ?? 'auto';
  const look = ui.handle.pageLook();
  let words = look?.watermark?.text ?? '';
  let grey = look?.watermark?.color ?? 'BFBFBF';
  openPanel(ui, {
    title: ui.t('pageLook'),
    build: (panel) => {
      const border = (): void =>
        panel.apply(
          'doc.setPageBorders',
          style === 'none' ? { none: true } : { style, sizeEighths: Math.round(points * 8), color: colour },
        );
      const mark = (): void =>
        panel.apply('doc.setWatermark', words.trim() === '' ? { none: true } : { text: words.trim(), color: grey });
      return [
        field(
          ui.t('pageColour'),
          colourField(ui, {
            label: ui.t('pageColour'),
            none: ui.t('noColour'),
            value: look?.background,
            change: (next) => panel.apply('doc.setPageBackground', { color: next ?? 'none' }),
          }).element,
        ),
        group(
          ui.t('pageBorder'),
          row(
            field(
              ui.t('lineStyle'),
              select(ui, {
                label: ui.t('lineStyle'),
                value: style,
                choices: lineStyles(ui, true),
                change: (next) => {
                  style = next;
                  border();
                },
              }).element,
            ),
            field(
              ui.t('thickness'),
              numberField({
                label: ui.t('thickness'),
                value: points,
                min: 0.25,
                max: 12,
                step: 0.25,
                suffix: unitName('pt'),
                change: (next) => {
                  points = next;
                  if (style !== 'none') border();
                },
              }).element,
            ),
          ),
          field(
            ui.t('colour'),
            colourField(ui, {
              label: ui.t('colour'),
              none: ui.t('automatic'),
              value: colour,
              change: (next) => {
                colour = next ?? 'auto';
                if (style !== 'none') border();
              },
            }).element,
          ),
        ),
        group(
          ui.t('watermark'),
          textField({
            label: ui.t('watermark'),
            value: words,
            placeholder: ui.t('watermarkExample'),
            change: (next) => {
              words = next;
              mark();
            },
          }),
          field(
            ui.t('colour'),
            colourField(ui, {
              label: ui.t('colour'),
              none: ui.t('automatic'),
              value: grey,
              change: (next) => {
                grey = next ?? 'BFBFBF';
                mark();
              },
            }).element,
          ),
        ),
      ];
    },
  });
};

export const lineStyles = (
  ui: Ui,
  none: boolean,
): readonly { readonly value: string; readonly label: string }[] => [
  ...(none ? [{ value: 'none', label: ui.t('noLine') }] : []),
  { value: 'single', label: ui.t('lineSolid') },
  { value: 'dashed', label: ui.t('lineDashed') },
  { value: 'dotted', label: ui.t('lineDotted') },
  { value: 'double', label: ui.t('lineDouble') },
];
