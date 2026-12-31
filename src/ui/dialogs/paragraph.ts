import type { Ui } from '../context.js';
import { colourField } from '../colour.js';
import { checkbox, field, lengthField, numberField, segments, select } from '../controls.js';
import { group, openPanel, row } from '../dialog.js';
import { el } from '../dom.js';
import type { IconName } from '../icons.js';
import { icon } from '../icons.js';
import type { StringKey } from '../strings.js';
import { lineStyles } from './page.js';
import { unitName } from '../units.js';

type Alignment = 'left' | 'center' | 'right' | 'justify';

const ALIGN: readonly { readonly value: Alignment; readonly icon: IconName; readonly label: StringKey; readonly command: string }[] = [
  { value: 'left', icon: 'alignLeft', label: 'alignLeft', command: 'format.alignLeft' },
  { value: 'center', icon: 'alignCenter', label: 'alignCenter', command: 'format.alignCenter' },
  { value: 'right', icon: 'alignRight', label: 'alignRight', command: 'format.alignRight' },
  { value: 'justify', icon: 'alignJustify', label: 'alignJustify', command: 'format.alignJustify' },
];

const INDENT_LIMIT = 15840;

export const openParagraphPanel = (ui: Ui): void => {
  const look = ui.look()?.paragraph;
  if (look === undefined) return;
  const first = look.firstLineTwips;
  let special = first === undefined ? undefined : first > 0 ? 'first' : first < 0 ? 'hanging' : 'none';
  let by = Math.abs(first ?? 0) || 720;
  openPanel(ui, {
    title: ui.t('paragraph'),
    build: (panel) => {
      const specialField = lengthField({
        label: ui.t('by'),
        unit: ui.unit,
        twips: special === 'none' ? 0 : by,
        max: INDENT_LIMIT,
        change: (twips) => {
          by = twips;
          if (special === 'none' || special === undefined) {
            special = 'first';
            specialSelect.set('first');
          }
          firstLine();
        },
      });
      const firstLine = (): void =>
        panel.apply('format.setParagraphIndent', {
          firstLineTwips: special === 'first' ? by : special === 'hanging' ? -by : 0,
        });
      const specialSelect = select<string>(ui, {
        label: ui.t('firstLine'),
        value: special,
        choices: [
          { value: 'none', label: ui.t('none') },
          { value: 'first', label: ui.t('firstLineIndent') },
          { value: 'hanging', label: ui.t('hangingIndent') },
        ],
        change: (next) => {
          special = next;
          if (by === 0) by = 720;
          specialField.set(next === 'none' ? 0 : by);
          firstLine();
        },
      });
      const exact = look.exactLinePoints !== undefined;
      const lines = numberField({
        label: ui.t('lineSpacing'),
        value: exact ? undefined : look.lineSpacing,
        min: 0.5,
        max: 10,
        step: 0.05,
        suffix: '×',
        change: (next) => panel.apply('format.setLineSpacing', { lineSpacing: next }),
      });
      const space = (label: StringKey, command: string, value: number | undefined): HTMLElement =>
        field(
          ui.t(label),
          numberField({
            label: ui.t(label),
            value,
            max: 1584,
            step: 1,
            digits: 1,
            suffix: unitName('pt'),
            change: (points) => panel.apply(command, { points }),
          }).element,
        );
      const flow = (label: StringKey, key: 'keepNext' | 'keepLines' | 'pageBreakBefore' | 'widowControl'): HTMLElement =>
        checkbox(ui.t(label), look[key], (on) => panel.apply('format.setParagraphFlow', { [key]: on })).element;
      return [
        field(
          ui.t('alignment'),
          segments<Alignment>({
            label: ui.t('alignment'),
            value: look.alignment,
            choices: ALIGN.map((entry) => ({ value: entry.value, label: ui.t(entry.label), icon: entry.icon })),
            change: (next) => {
              const chosen = ALIGN.find((entry) => entry.value === next);
              if (chosen !== undefined) panel.apply(chosen.command);
            },
          }).element,
        ),
        group(
          ui.t('indents'),
          el(
            'div',
            { class: 'dx-grid-2' },
            field(
              ui.t('left'),
              lengthField({
                label: ui.t('left'),
                unit: ui.unit,
                twips: look.leftTwips,
                max: INDENT_LIMIT,
                change: (leftTwips) => panel.apply('format.setParagraphIndent', { leftTwips }),
              }).element,
            ),
            field(
              ui.t('right'),
              lengthField({
                label: ui.t('right'),
                unit: ui.unit,
                twips: look.rightTwips,
                max: INDENT_LIMIT,
                change: (rightTwips) => panel.apply('format.setParagraphIndent', { rightTwips }),
              }).element,
            ),
            field(ui.t('firstLine'), specialSelect.element),
            field(ui.t('by'), specialField.element),
          ),
        ),
        group(
          ui.t('spacing'),
          row(
            space('before', 'format.setSpaceBefore', look.beforePoints),
            space('after', 'format.setSpaceAfter', look.afterPoints),
            field(ui.t('lineSpacing'), lines.element),
          ),
        ),
        group(
          ui.t('pageFlow'),
          flow('keepNext', 'keepNext'),
          flow('keepLines', 'keepLines'),
          flow('pageBreakBefore', 'pageBreakBefore'),
          flow('widowControl', 'widowControl'),
        ),
      ];
    },
  });
};

type Side = 'top' | 'right' | 'bottom' | 'left';

const EDGES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export const openParagraphBorders = (ui: Ui): void => {
  const look = ui.look()?.paragraph;
  if (look === undefined) return;
  const sides = new Set<Side>((look.border ?? '').split(',').filter((side): side is Side => EDGES.includes(side as Side)));
  let style = 'single';
  let points = 0.5;
  let colour = 'auto';
  openPanel(ui, {
    title: ui.t('bordersAndShading'),
    build: (panel) => {
      const apply = (): void =>
        panel.apply('format.setParagraphBorders', {
          sides: [...sides],
          style,
          sizeEighths: Math.round(points * 8),
          color: colour,
        });
      const picture = el('div', { class: 'dx-edges dx-edges-text' }, icon('alignLeft', 40));
      for (const side of EDGES) {
        const node = el('button', {
          class: `dx-edge dx-edge-${side}`,
          type: 'button',
          'aria-label': ui.t(side),
          'aria-pressed': String(sides.has(side)),
        });
        node.addEventListener('click', () => {
          if (!sides.delete(side)) sides.add(side);
          node.setAttribute('aria-pressed', String(sides.has(side)));
          apply();
        });
        picture.append(node);
      }
      const redraw = (): void => {
        if (sides.size > 0) apply();
      };
      return [
        el('p', { class: 'dx-hint', text: ui.t('clickEdges') }),
        picture,
        row(
          field(
            ui.t('lineStyle'),
            select(ui, {
              label: ui.t('lineStyle'),
              value: style,
              choices: lineStyles(ui, false),
              change: (next) => {
                style = next;
                redraw();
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
                redraw();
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
              redraw();
            },
          }).element,
        ),
        field(
          ui.t('shading'),
          colourField(ui, {
            label: ui.t('shading'),
            none: ui.t('noColour'),
            value: look.fill,
            change: (next) => panel.apply('format.setParagraphShading', next === undefined ? {} : { fill: next }),
          }).element,
        ),
      ];
    },
  });
};
