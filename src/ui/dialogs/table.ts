import type { BorderPreset, TableLook } from '../../edit/areas/table-format.js';
import type { Ui } from '../context.js';
import { colourField } from '../colour.js';
import { checkbox, field, lengthField, numberField, segments, select } from '../controls.js';
import { group, openPanel, row } from '../dialog.js';
import { el } from '../dom.js';
import type { StringKey } from '../strings.js';
import { lineStyles } from './page.js';
import { unitName } from '../units.js';

const MAX_TWIPS = 31680;

export const openTablePanel = (ui: Ui): void => {
  const table = ui.look()?.table;
  if (table === undefined) return;
  openPanel(ui, {
    title: ui.t('tableSettings'),
    build: (panel) => {
      const length = (
        label: StringKey,
        twips: number | undefined,
        change: (value: number) => void,
        min = 0,
      ): HTMLElement =>
        field(ui.t(label), lengthField({ label: ui.t(label), unit: ui.unit, twips, min, max: MAX_TWIPS, change }).element);
      let rule = table.rowRule;
      let height = table.rowHeightTwips ?? 400;
      const rowHeight = lengthField({
        label: ui.t('height'),
        unit: ui.unit,
        twips: table.rowHeightTwips,
        max: MAX_TWIPS,
        change: (twips) => {
          height = twips;
          if (rule === 'auto') {
            rule = 'atLeast';
            ruleField.set(rule);
          }
          panel.apply('table.setRowProperties', { heightTwips: height, rule });
        },
      });
      const ruleField = select<'auto' | 'atLeast' | 'exact'>(ui, {
        label: ui.t('rowHeight'),
        value: rule,
        choices: [
          { value: 'auto', label: ui.t('fitText') },
          { value: 'atLeast', label: ui.t('atLeast') },
          { value: 'exact', label: ui.t('exactly') },
        ],
        change: (next) => {
          rule = next;
          rowHeight.set(next === 'auto' ? undefined : height);
          panel.apply('table.setRowProperties', next === 'auto' ? { rule: next } : { rule: next, heightTwips: height });
        },
      });
      const margin = (side: 'top' | 'bottom' | 'left' | 'right'): HTMLElement =>
        length(side, table.margins[side], (value) =>
          panel.apply('table.setProperties', { margins: { [side]: value } }),
        );
      return [
        row(
          field(
            ui.t('tableAlignment'),
            segments({
              label: ui.t('tableAlignment'),
              value: table.alignment,
              choices: [
                { value: 'left' as const, label: ui.t('left'), icon: 'alignLeft' as const },
                { value: 'center' as const, label: ui.t('center'), icon: 'alignCenter' as const },
                { value: 'right' as const, label: ui.t('right'), icon: 'alignRight' as const },
              ],
              change: (alignment) => panel.apply('table.setProperties', { alignment }),
            }).element,
          ),
          length('width', table.widthTwips, (widthTwips) => panel.apply('table.setProperties', { widthTwips }), 360),
        ),
        field(
          ui.t('columnSizing'),
          segments({
            label: ui.t('columnSizing'),
            value: table.fixed ? 'fixed' : 'autofit',
            choices: [
              { value: 'fixed', label: ui.t('keepWidths') },
              { value: 'autofit', label: ui.t('fitContent') },
            ],
            change: (layout) => panel.apply('table.setProperties', { layout }),
          }).element,
        ),
        group(
          ui.t(table.selectedRows > 1 ? 'selectedRows' : 'row'),
          row(field(ui.t('rowHeight'), ruleField.element), field(ui.t('height'), rowHeight.element)),
          checkbox(ui.t('repeatHeader'), table.header, (header) =>
            panel.apply('table.setRowProperties', { header }),
          ).element,
          checkbox(ui.t('rowCanSplit'), table.canSplit, (canSplit) =>
            panel.apply('table.setRowProperties', { canSplit }),
          ).element,
        ),
        group(
          ui.t(table.selectedColumns > 1 ? 'selectedColumns' : 'column'),
          length('width', table.columnWidthTwips, (widthTwips) => panel.apply('table.setColumnWidth', { widthTwips }), 200),
        ),
        group(
          ui.t(table.selectedCells > 1 ? 'selectedCells' : 'cell'),
          row(
            field(
              ui.t('textPosition'),
              segments({
                label: ui.t('textPosition'),
                value: table.vertical,
                choices: [
                  { value: 'top' as const, label: ui.t('top'), icon: 'top' as const },
                  { value: 'center' as const, label: ui.t('middle'), icon: 'middle' as const },
                  { value: 'bottom' as const, label: ui.t('bottom'), icon: 'bottom' as const },
                ],
                change: (vertical) => panel.apply('table.setCellProperties', { vertical }),
              }).element,
            ),
            field(
              ui.t('shading'),
              colourField(ui, {
                label: ui.t('shading'),
                none: ui.t('noColour'),
                value: table.fill,
                change: (fill) => panel.apply('table.setCellProperties', { fill: fill ?? 'none' }),
              }).element,
            ),
          ),
        ),
        group(
          ui.t('cellPadding'),
          el('div', { class: 'dx-grid-2' }, margin('top'), margin('bottom'), margin('left'), margin('right')),
        ),
      ];
    },
  });
};

const EDGES = ['top', 'insideH', 'bottom', 'left', 'insideV', 'right'] as const;

const EDGE_NAMES: Readonly<Record<(typeof EDGES)[number], StringKey>> = {
  top: 'top',
  bottom: 'bottom',
  left: 'left',
  right: 'right',
  insideH: 'insideRows',
  insideV: 'insideColumns',
};

const PRESETS: readonly { readonly value: BorderPreset; readonly label: StringKey }[] = [
  { value: 'all', label: 'allBorders' },
  { value: 'outside', label: 'outsideBorders' },
  { value: 'inside', label: 'insideBorders' },
  { value: 'none', label: 'noBorders' },
];

const LOOKS: readonly { readonly value: TableLook; readonly label: StringKey }[] = [
  { value: 'grid', label: 'lookGrid' },
  { value: 'header', label: 'lookHeader' },
  { value: 'striped', label: 'lookStriped' },
  { value: 'lines', label: 'lookLines' },
  { value: 'plain', label: 'lookPlain' },
];

export const tableLooks = (ui: Ui, pick: (look: TableLook) => void): HTMLElement =>
  el(
    'div',
    { class: 'dx-looks' },
    ...LOOKS.map((entry) =>
      el(
        'button',
        {
          class: 'dx-look',
          type: 'button',
          on: { mousedown: (event: MouseEvent) => event.preventDefault(), click: () => pick(entry.value) },
        },
        el('span', { class: 'dx-look-table', 'data-look': entry.value }, ...Array.from({ length: 9 }, () => el('i', {}))),
        el('span', { text: ui.t(entry.label) }),
      ),
    ),
  );

export const openTableBorders = (ui: Ui): void => {
  const table = ui.look()?.table;
  if (table === undefined) return;
  const several = table.selectedCells > 1 && table.selectedCells < table.rows * table.columns;
  let scope: 'table' | 'cell' = several ? 'cell' : 'table';
  const now = ui.handle.tableLines(scope);
  let style = now?.style ?? 'single';
  let points = now?.points ?? 0.5;
  let colour = now?.color ?? '000000';
  let preset: BorderPreset | undefined;
  openPanel(ui, {
    title: ui.t('tableBorders'),
    build: (panel) => {
      const draw = (next: BorderPreset, off = false): void => {
        preset = off ? undefined : next;
        panel.apply('table.setBorders', {
          preset: next,
          scope,
          style: off ? 'none' : style,
          sizeEighths: Math.round(points * 8),
          color: colour,
        });
        panel.settled(sync);
      };
      const marks = new Map<string, HTMLElement>();
      const sync = (): void => {
        const edges: readonly string[] = ui.handle.tableLines(scope)?.edges ?? [];
        for (const [edge, node] of marks) node.setAttribute('aria-pressed', String(edges.includes(edge)));
      };
      const picture = el('div', { class: 'dx-edges dx-edges-cells' });
      for (const edge of EDGES) {
        const node = el('button', {
          class: `dx-edge dx-edge-${edge}`,
          type: 'button',
          'aria-label': ui.t(EDGE_NAMES[edge]),
          'aria-pressed': 'false',
        });
        node.addEventListener('click', () => {
          draw(edge, node.getAttribute('aria-pressed') === 'true');
        });
        marks.set(edge, node);
        picture.append(node);
      }
      sync();
      const redraw = (): void => {
        if (preset !== undefined && preset !== 'none') draw(preset);
      };
      return [
        group(ui.t('readyLooks'), 
          tableLooks(ui, (look) => {
            panel.apply('table.applyLook', { look });
            panel.settled(sync);
          }),
        ),
        field(
          ui.t('applyTo'),
          segments<'table' | 'cell'>({
            label: ui.t('applyTo'),
            value: scope,
            choices: [
              { value: 'table', label: ui.t('wholeTable') },
              { value: 'cell', label: ui.t(table.selectedCells > 1 ? 'selectedCells' : 'thisCell') },
            ],
            change: (next) => {
              scope = next;
              sync();
            },
          }).element,
        ),
        el('p', { class: 'dx-hint', text: ui.t('clickEdges') }),
        el(
          'div',
          { class: 'dx-row dx-borders-row' },
          picture,
          el(
            'div',
            { class: 'dx-stack' },
            ...PRESETS.map((entry) =>
              el('button', {
                class: 'dx-button',
                type: 'button',
                text: ui.t(entry.label),
                on: {
                  click: () => draw(entry.value),
                },
              }),
            ),
          ),
        ),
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
          field(
            ui.t('colour'),
            colourField(ui, {
              label: ui.t('colour'),
              none: ui.t('automatic'),
              value: colour,
              change: (next) => {
                colour = next ?? '000000';
                redraw();
              },
            }).element,
          ),
        ),
      ];
    },
  });
};

export const openSplitCells = (ui: Ui): void => {
  let rows = 1;
  let columns = 2;
  openPanel(ui, {
    title: ui.t('splitCells'),
    done: ui.t('splitCells'),
    submit: (panel) => panel.preview.run('table.splitCells', { rows, columns }),
    build: () => [
      row(
        field(
          ui.t('columns'),
          numberField({
            label: ui.t('columns'),
            value: columns,
            min: 1,
            max: 20,
            digits: 0,
            change: (next) => {
              columns = next;
            },
          }).element,
        ),
        field(
          ui.t('rows'),
          numberField({
            label: ui.t('rows'),
            value: rows,
            min: 1,
            max: 20,
            digits: 0,
            change: (next) => {
              rows = next;
            },
          }).element,
        ),
      ),
    ],
  });
};
