import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import type { BorderEdge, DocPos } from '../../layout/index.js';
import type { BorderSide } from '../../model/index.js';
import {
  TableCellProperties,
  TableProperties,
  TableRowProperties,
  ensureOrderedChild,
  findOrderedChild,
  propertyOf,
  removeWAttr,
  setWAttr,
  wChildren,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import type { EighthPoint } from '../../units/index.js';
import { mpToTwip, twip } from '../../units/index.js';
import type { GridCell, TableGrid } from '../table/grid.js';
import { cellCovering, totalWidth } from '../table/grid.js';
import { MIN_COLUMN_TWIPS, scaleWidths } from '../table/structure.js';
import type { TableTarget } from '../table/target.js';
import { commitGrid, fixWidths, fragmentsOf, gridFor, roomFor, tableTargetOf } from '../table/target.js';
import { slotsWithin } from '../scope.js';
import { areaCommand, changedBy } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

const PLACE_CARET: LocalizedString = 'Place the caret inside a table';
const BAD_VALUE: LocalizedString = 'This table setting needs a valid value';
const HEX = /^[0-9a-fA-F]{6}$/;
const MAX_TABLE_TWIPS = 31680;
const MIN_ROW_TWIPS = 120;

export interface SideMargins {
  readonly top?: number;
  readonly left?: number;
  readonly bottom?: number;
  readonly right?: number;
}

export interface TablePropertiesArgs {
  readonly anchor?: DocPos;
  readonly alignment?: 'left' | 'center' | 'right';
  readonly widthTwips?: number;
  readonly indentTwips?: number;
  readonly layout?: 'autofit' | 'fixed';
  readonly margins?: SideMargins;
}

export interface CellPropertiesArgs {
  readonly vertical?: 'top' | 'center' | 'bottom';
  readonly margins?: SideMargins;
  readonly fill?: string;
}

export interface RowPropertiesArgs {
  readonly anchor?: DocPos;
  readonly heightTwips?: number;
  readonly rule?: 'auto' | 'atLeast' | 'exact';
  readonly header?: boolean;
  readonly canSplit?: boolean;
}

export type BorderPreset =
  | 'all'
  | 'outside'
  | 'inside'
  | 'none'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'insideH'
  | 'insideV';

export interface BordersArgs {
  readonly preset?: BorderPreset;
  readonly style?: string;
  readonly sizeEighths?: number;
  readonly color?: string;
  readonly scope?: 'table' | 'cell';
}

export interface ResizeArgs {
  readonly anchor?: DocPos;
  readonly widths?: readonly number[];
  readonly indentTwips?: number;
  readonly row?: number;
  readonly heightTwips?: number;
}

export interface ColumnWidthArgs {
  readonly anchor?: DocPos;
  readonly column?: number;
  readonly widthTwips?: number;
}

export type TableLook = 'grid' | 'header' | 'striped' | 'lines' | 'plain';

export interface LookArgs {
  readonly look?: TableLook;
}

type Edge = 'top' | 'bottom' | 'left' | 'right';

interface Line {
  readonly style: string;
  readonly size: number;
  readonly color: string;
}

const EDGES: Readonly<Record<BorderPreset, ReadonlySet<string>>> = {
  all: new Set(['top', 'bottom', 'left', 'right', 'insideH', 'insideV']),
  outside: new Set(['top', 'bottom', 'left', 'right']),
  inside: new Set(['insideH', 'insideV']),
  none: new Set(['top', 'bottom', 'left', 'right', 'insideH', 'insideV']),
  top: new Set(['top']),
  bottom: new Set(['bottom']),
  left: new Set(['left']),
  right: new Set(['right']),
  insideH: new Set(['insideH']),
  insideV: new Set(['insideV']),
};

const STYLES: ReadonlySet<string> = new Set(['single', 'double', 'dashed', 'dotted', 'dotDash', 'thick']);
const OPPOSITE: Readonly<Record<Edge, Edge>> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

const positive = (value: number | undefined): boolean =>
  value === undefined || (Number.isFinite(value) && value >= 0 && value <= MAX_TABLE_TWIPS);

const marginsValid = (margins: SideMargins | undefined): boolean =>
  margins === undefined || Object.values(margins).every((value) => positive(value as number));

const formatSpec = <A extends object>(
  id: string,
  label: string,
  valid: (args: A | undefined) => boolean,
  run: (host: AreaHost, target: TableTarget, args: A) => void,
): AreaSpec<A> => ({
  id: `docier.command.table.${id}`,
  label,
  category: 'table',
  permissions: ['format'],
  enabledIn: (host, args) =>
    valid(args) && tableTargetOf(host, (args as { anchor?: DocPos } | undefined)?.anchor) !== undefined,
  reason: (_host, args) => (valid(args) ? PLACE_CARET : BAD_VALUE),
  run: (host, args) => {
    const target = tableTargetOf(host, (args as { anchor?: DocPos } | undefined)?.anchor);
    if (target === undefined) return false;
    const changed = changedBy([target.element], () => run(host, target, args ?? ({} as A)));
    if (!changed) return false;
    host.session.model.context.forgetSubtree(target.element);
    host.session.touched(target.block.story);
    return true;
  },
});

const writeMargins = (container: XmlElement, margins: SideMargins): void => {
  for (const side of ['top', 'left', 'bottom', 'right'] as const) {
    const value = margins[side];
    if (value === undefined) continue;
    const logical = side === 'left' ? 'start' : side === 'right' ? 'end' : undefined;
    if (logical !== undefined) {
      container.children = container.children.filter(
        (child) => child.kind !== 'element' || child.localName !== logical,
      );
    }
    const element = ensureOrderedChild(container, side);
    setWAttr(element, 'w', String(Math.round(value)));
    setWAttr(element, 'type', 'dxa');
  }
};

const applyWidths = (host: AreaHost, target: TableTarget, grid: TableGrid): void => {
  fixWidths(target.element, totalWidth(grid));
  commitGrid(host, target, grid);
};

const setIndent = (target: TableTarget, indent: number): void => {
  const container = (): XmlElement => target.table.properties.ensure();
  const property = propertyOf(container, container, 'tblInd');
  property.setAttribute('w', String(Math.round(indent)));
  property.setAttribute('type', 'dxa');
};

const setPropertiesSpec = formatSpec<TablePropertiesArgs>(
  'setProperties',
  'Table properties',
  (args) =>
    args !== undefined &&
    positive(args.widthTwips) &&
    marginsValid(args.margins) &&
    Object.entries(args).some(([name, value]) => name !== 'anchor' && value !== undefined),
  (host, target, args) => {
    const properties = target.table.properties;
    if (args.widthTwips !== undefined) {
      const grid = gridFor(host, target);
      const least = grid.widths.length * MIN_COLUMN_TWIPS;
      grid.widths = scaleWidths(grid.widths, Math.max(least, Math.floor(args.widthTwips)));
      applyWidths(host, target, grid);
    }
    if (args.layout !== undefined) properties.layout = args.layout;
    if (args.alignment !== undefined) {
      const container = (): XmlElement => properties.ensure();
      propertyOf(container, container, 'jc').value = args.alignment;
    }
    if (args.indentTwips !== undefined) setIndent(target, args.indentTwips);
    if (args.margins !== undefined) {
      writeMargins(ensureOrderedChild(properties.ensure(), 'tblCellMar'), args.margins);
      for (const row of target.table.rows()) {
        for (const cell of row.cells()) {
          const own = cell.properties.element;
          if (own === undefined) continue;
          own.children = own.children.filter(
            (child) => child.kind !== 'element' || child.localName !== 'tcMar',
          );
        }
      }
    }
  },
);

const blockElements = (target: TableTarget): readonly XmlElement[] => {
  const covered = new Set<XmlElement>();
  for (const entry of target.block.cells) {
    covered.add(entry.cell.element);
    for (let row = entry.row + 1; row < entry.row + entry.rowSpan; row += 1) {
      const below = target.table.cellAt(row, entry.column);
      if (below !== undefined) covered.add(below.element);
    }
  }
  return [...covered];
};

const shadeCell = (cell: XmlElement, fill: string | undefined): void => {
  const properties = TableCellProperties.inOwner(cell);
  properties.ensure();
  if (fill === undefined) {
    properties.shading.remove();
    return;
  }
  const shading = properties.shading;
  shading.remove();
  shading.pattern = 'clear';
  shading.color = 'auto';
  shading.fill = fill.toUpperCase();
};

const validFill = (fill: string | undefined): boolean =>
  fill === undefined || fill === 'none' || HEX.test(fill);

const setCellPropertiesSpec = formatSpec<CellPropertiesArgs>(
  'setCellProperties',
  'Cell properties',
  (args) =>
    args !== undefined &&
    validFill(args.fill) &&
    marginsValid(args.margins) &&
    (args.vertical !== undefined || args.margins !== undefined || args.fill !== undefined),
  (_host, target, args) => {
    for (const cell of blockElements(target)) {
      const properties = TableCellProperties.inOwner(cell);
      if (args.vertical !== undefined) properties.verticalAlign = args.vertical;
      if (args.fill !== undefined) shadeCell(cell, args.fill === 'none' ? undefined : args.fill);
      if (args.margins !== undefined) {
        writeMargins(ensureOrderedChild(properties.ensure(), 'tcMar'), args.margins);
      }
    }
  },
);

const setShadingSpec = formatSpec<{ readonly fill?: string }>(
  'setShading',
  'Cell colour',
  (args) => args?.fill !== undefined && validFill(args.fill),
  (_host, target, args) => {
    const fill = args.fill === 'none' ? undefined : args.fill;
    for (const cell of blockElements(target)) shadeCell(cell, fill);
  },
);

const writeSide = (
  container: { side(name: BorderSide): { style: string | undefined; size: EighthPoint | undefined; color: string | undefined; space: number | undefined } },
  side: BorderSide,
  line: Line | undefined,
): void => {
  const border = container.side(side);
  border.style = line === undefined ? 'nil' : line.style;
  border.size = line === undefined ? undefined : (line.size as EighthPoint);
  border.space = line === undefined ? undefined : 0;
  border.color = line === undefined ? undefined : line.color;
};

const dropSides = (cell: XmlElement, sides: readonly string[]): void => {
  const properties = findOrderedChild(cell, 'tcPr');
  const borders = properties === undefined ? undefined : findOrderedChild(properties, 'tcBorders');
  if (properties === undefined || borders === undefined) return;
  borders.children = borders.children.filter(
    (child) => child.kind !== 'element' || !sides.includes(child.localName),
  );
  if (borders.children.some((child) => child.kind === 'element')) return;
  properties.children = properties.children.filter((child) => child !== borders);
};

const tableBorders = (target: TableTarget, grid: TableGrid, edges: ReadonlySet<string>, line: Line | undefined): void => {
  const properties = target.table.properties;
  properties.ensure();
  for (const edge of edges) writeSide(properties.borders, edge as BorderSide, line);
  const lastRow = grid.rows.length - 1;
  const lastColumn = grid.widths.length - 1;
  for (const row of target.table.rows()) {
    const rowAt = grid.rows.indexOf(row.element);
    for (const span of row.cellSpans()) {
      const end = span.start + span.span - 1;
      const gone: string[] = [];
      if (edges.has(rowAt === 0 ? 'top' : 'insideH')) gone.push('top');
      if (edges.has(rowAt === lastRow ? 'bottom' : 'insideH')) gone.push('bottom');
      if (edges.has(span.start === 0 ? 'left' : 'insideV')) gone.push('left', 'start');
      if (edges.has(end >= lastColumn ? 'right' : 'insideV')) gone.push('right', 'end');
      dropSides(span.cell.element, gone);
    }
  }
};

const neighbours = (grid: TableGrid, cell: GridCell, edge: Edge): readonly GridCell[] => {
  const found = new Set<GridCell>();
  if (edge === 'left' || edge === 'right') {
    const column = edge === 'left' ? cell.column - 1 : cell.column + cell.columnSpan;
    for (let row = cell.row; row < cell.row + cell.rowSpan; row += 1) {
      const other = cellCovering(grid, row, column);
      if (other !== undefined && other.row >= cell.row && other.row + other.rowSpan <= cell.row + cell.rowSpan) {
        found.add(other);
      }
    }
    return [...found];
  }
  const row = edge === 'top' ? cell.row - 1 : cell.row + cell.rowSpan;
  for (let column = cell.column; column < cell.column + cell.columnSpan; column += 1) {
    const other = cellCovering(grid, row, column);
    if (
      other !== undefined &&
      other.column >= cell.column &&
      other.column + other.columnSpan <= cell.column + cell.columnSpan
    ) {
      found.add(other);
    }
  }
  return [...found];
};

const blockBorders = (
  host: AreaHost,
  target: TableTarget,
  grid: TableGrid,
  edges: ReadonlySet<string>,
  line: Line | undefined,
): void => {
  const { top, bottom, left, right } = target.block;
  const masters = new Set(target.block.cells.map((entry) => entry.cell.element));
  for (const cell of grid.cells) {
    if (!masters.has(cell.element)) continue;
    const kinds: readonly (readonly [Edge, string])[] = [
      ['top', cell.row === top ? 'top' : 'insideH'],
      ['bottom', cell.row + cell.rowSpan - 1 === bottom ? 'bottom' : 'insideH'],
      ['left', cell.column === left ? 'left' : 'insideV'],
      ['right', cell.column + cell.columnSpan - 1 === right ? 'right' : 'insideV'],
    ];
    const properties = TableCellProperties.inOwner(cell.element);
    properties.ensure();
    for (const [edge, kind] of kinds) {
      if (!edges.has(kind)) continue;
      dropSides(cell.element, edge === 'left' ? ['start'] : edge === 'right' ? ['end'] : []);
      writeSide(properties.borders, edge, line);
      for (const other of neighbours(grid, cell, edge)) {
        const opposing = TableCellProperties.inOwner(other.element);
        opposing.ensure();
        writeSide(opposing.borders, OPPOSITE[edge], line);
      }
    }
  }
  commitGrid(host, target, grid);
};

const lineOf = (args: BordersArgs): Line | undefined =>
  args.preset === 'none' || args.style === 'none'
    ? undefined
    : {
        style: args.style ?? 'single',
        size: Math.max(2, Math.min(96, Math.round(args.sizeEighths ?? 4))),
        color: args.color === undefined || args.color === 'auto' ? 'auto' : args.color.toUpperCase(),
      };

const setBordersSpec = formatSpec<BordersArgs>(
  'setBorders',
  'Borders',
  (args) =>
    args?.preset !== undefined &&
    EDGES[args.preset] !== undefined &&
    (args.style === undefined || args.style === 'none' || STYLES.has(args.style)) &&
    (args.color === undefined || args.color === 'auto' || HEX.test(args.color)),
  (host, target, args) => {
    const edges = EDGES[args.preset ?? 'all'];
    const grid = gridFor(host, target);
    if (args.scope === 'table' || target.block.whole) tableBorders(target, grid, edges, lineOf(args));
    else blockBorders(host, target, grid, edges, lineOf(args));
  },
);

const setRowPropertiesSpec = formatSpec<RowPropertiesArgs>(
  'setRowProperties',
  'Row properties',
  (args) =>
    args !== undefined &&
    positive(args.heightTwips) &&
    (args.heightTwips !== undefined ||
      args.header !== undefined ||
      args.canSplit !== undefined ||
      args.rule !== undefined),
  (host, target, args) => {
    const grid = gridFor(host, target);
    for (let at = target.block.top; at <= target.block.bottom; at += 1) {
      const row = grid.rows[at];
      if (row === undefined) continue;
      const properties = TableRowProperties.inOwner(row);
      if (args.rule === 'auto' || args.heightTwips === 0) {
        propertyOf(() => properties.element, () => properties.ensure(), 'trHeight').remove();
      } else if (args.heightTwips !== undefined) {
        properties.height = twip(Math.max(MIN_ROW_TWIPS, Math.round(args.heightTwips)));
        properties.heightRule = args.rule ?? properties.heightRule ?? 'atLeast';
      } else if (args.rule !== undefined) {
        properties.heightRule = args.rule;
      }
      if (args.canSplit !== undefined) properties.cantSplit = args.canSplit ? undefined : true;
    }
    if (args.header !== undefined) setHeaderRows(grid, args.header, target.block.bottom);
  },
);

const setHeaderRows = (grid: TableGrid, on: boolean, through: number): void => {
  grid.rows.forEach((row, at) => {
    const properties = TableRowProperties.inOwner(row);
    const want = on && at <= through;
    if (want) properties.repeatsAsHeader = true;
    else if (properties.repeatsAsHeader !== undefined) properties.repeatsAsHeader = undefined;
  });
};

const repeatHeaderSpec: AreaSpec<{ readonly repeat?: boolean }> = {
  ...formatSpec<{ readonly repeat?: boolean }>(
    'repeatHeaderRows',
    'Repeat header rows',
    () => true,
    (host, target, args) => {
      const grid = gridFor(host, target);
      const row = target.table.rows()[target.block.bottom];
      setHeaderRows(grid, args.repeat ?? row?.properties.repeatsAsHeader !== true, target.block.bottom);
    },
  ),
  activeIn: (host) => {
    const target = tableTargetOf(host);
    return target?.table.rows()[target.block.top]?.properties.repeatsAsHeader === true;
  },
};

const resizeSpec = formatSpec<ResizeArgs>(
  'resize',
  'Resize table',
  (args) =>
    args !== undefined &&
    (args.widths !== undefined || args.heightTwips !== undefined) &&
    (args.widths ?? []).every((width) => Number.isFinite(width) && width > 0),
  (host, target, args) => {
    const grid = gridFor(host, target);
    if (args.widths !== undefined && args.widths.length === grid.widths.length) {
      grid.widths = args.widths.map((width) => Math.max(MIN_COLUMN_TWIPS, Math.round(width)));
      applyWidths(host, target, grid);
      if (args.indentTwips !== undefined) setIndent(target, args.indentTwips);
    }
    const row = args.row === undefined ? undefined : grid.rows[args.row];
    if (row !== undefined && args.heightTwips !== undefined) {
      const properties = TableRowProperties.inOwner(row);
      properties.height = twip(Math.max(MIN_ROW_TWIPS, Math.round(args.heightTwips)));
      properties.heightRule = properties.heightRule === 'exact' ? 'exact' : 'atLeast';
    }
  },
);

const setColumnWidthSpec = formatSpec<ColumnWidthArgs>(
  'setColumnWidth',
  'Column width',
  (args) => args?.widthTwips !== undefined && positive(args.widthTwips) && args.widthTwips > 0,
  (host, target, args) => {
    const grid = gridFor(host, target);
    const from = args.column ?? target.block.left;
    const to = args.column ?? target.block.right;
    for (let at = from; at <= to && at < grid.widths.length; at += 1) {
      grid.widths[at] = Math.max(MIN_COLUMN_TWIPS, Math.round(args.widthTwips ?? 0));
    }
    applyWidths(host, target, grid);
  },
);

const distributeColumnsSpec = formatSpec<{ readonly anchor?: DocPos }>(
  'distributeColumns',
  'Distribute columns',
  () => true,
  (host, target) => {
    const grid = gridFor(host, target);
    const several = target.chosen && target.block.right > target.block.left;
    const from = several ? target.block.left : 0;
    const to = several ? target.block.right : grid.widths.length - 1;
    const count = to - from + 1;
    const total = grid.widths.slice(from, to + 1).reduce((sum, width) => sum + width, 0);
    const even = scaleWidths(Array.from({ length: count }, () => 1000), total);
    grid.widths.splice(from, count, ...even);
    applyWidths(host, target, grid);
  },
);

const distributeRowsSpec = formatSpec<{ readonly anchor?: DocPos }>(
  'distributeRows',
  'Distribute rows',
  () => true,
  (host, target) => {
    const grid = gridFor(host, target);
    const several = target.chosen && target.block.bottom > target.block.top;
    const from = several ? target.block.top : 0;
    const to = several ? target.block.bottom : grid.rows.length - 1;
    const heights = new Map<number, number>();
    for (const table of fragmentsOf(host, target.block.tableId)) {
      for (const row of table.rows) {
        if (row.repeat || row.row < from || row.row > to) continue;
        heights.set(row.row, (heights.get(row.row) ?? 0) + mpToTwip(row.box.height));
      }
    }
    if (heights.size === 0) return;
    const total = [...heights.values()].reduce((sum, height) => sum + height, 0);
    const each = Math.max(MIN_ROW_TWIPS, Math.floor(total / heights.size));
    for (let at = from; at <= to; at += 1) {
      const row = grid.rows[at];
      if (row === undefined) continue;
      const properties = TableRowProperties.inOwner(row);
      properties.height = twip(each);
      properties.heightRule = 'atLeast';
    }
  },
);

const fitContentSpec = formatSpec<object>(
  'autoFitContents',
  'Fit to content',
  () => true,
  (_host, target) => {
    const properties = target.table.properties;
    properties.ensure();
    properties.layout = 'autofit';
    properties.width.type = 'auto';
    properties.width.twips = twip(0);
    for (const grid of wChildren(target.element, 'tblGrid')) {
      for (const column of wChildren(grid, 'gridCol')) removeWAttr(column, 'w');
    }
    for (const row of target.table.rows()) {
      for (const cell of row.cells()) {
        cell.properties.width.type = 'auto';
        cell.properties.width.twips = twip(0);
      }
    }
  },
);

const fitPageSpec = formatSpec<object>(
  'autoFitWindow',
  'Fit to page width',
  () => true,
  (host, target) => {
    const grid = gridFor(host, target);
    const room = roomFor(host, target);
    if (!Number.isFinite(room)) return;
    grid.widths = scaleWidths(grid.widths, room);
    applyWidths(host, target, grid);
    if (target.table.properties.indentation !== undefined) setIndent(target, 0);
  },
);

const fixedSpec = formatSpec<object>(
  'autoFitFixed',
  'Fixed column widths',
  () => true,
  (host, target) => applyWidths(host, target, gridFor(host, target)),
);

const BAND = 'F2F2F2';
const RULE: Line = { style: 'single', size: 4, color: 'BFBFBF' };
const PLAIN_LINE: Line = { style: 'single', size: 4, color: 'auto' };

const applyLookSpec = formatSpec<LookArgs>(
  'applyLook',
  'Table look',
  (args) => args?.look !== undefined,
  (host, target, args) => {
    const look = args.look ?? 'grid';
    const grid = gridFor(host, target);
    const every = EDGES.all;
    tableBorders(target, grid, every, undefined);
    if (look === 'grid') tableBorders(target, grid, every, PLAIN_LINE);
    if (look === 'header' || look === 'striped') tableBorders(target, grid, every, RULE);
    if (look === 'lines') {
      tableBorders(target, grid, new Set(['top', 'bottom', 'insideH']), RULE);
    }
    const header = look === 'header' || look === 'striped' || look === 'lines';
    grid.rows.forEach((row, at) => {
      for (const cell of cellsOfRow(target, row)) {
        const band = (look === 'header' || look === 'striped') && at === 0;
        const stripe = look === 'striped' && at > 0 && at % 2 === 0;
        shadeCell(cell, band ? 'E7E6E6' : stripe ? BAND : undefined);
      }
    });
    const first = grid.rows[0];
    if (!header || first === undefined) return;
    const roots = new Set(cellsOfRow(target, first));
    for (const slot of slotsWithin(host.session, roots)) {
      if (slot.length > 0) {
        host.session.applyRunFormat({ start: slot.start, end: slot.textEnd }, { bold: true });
      }
    }
  },
);

const cellsOfRow = (target: TableTarget, row: XmlElement): readonly XmlElement[] =>
  target.table
    .rows()
    .find((entry) => entry.element === row)
    ?.cells()
    .map((cell) => cell.element) ?? [];

export const VERTICAL_ALIGNMENTS = ['top', 'center', 'bottom'] as const;

const verticalSpec = (vertical: 'top' | 'center' | 'bottom'): AreaSpec<object> => ({
  ...formatSpec<object>(
    `align${vertical.slice(0, 1).toUpperCase()}${vertical.slice(1)}`,
    `Align ${vertical}`,
    () => true,
    (_host, target) => {
      for (const cell of blockElements(target)) {
        const properties = TableCellProperties.inOwner(cell);
        properties.ensure();
        properties.verticalAlign = vertical;
      }
    },
  ),
  activeIn: (host) => {
    const cell = tableTargetOf(host)?.block.cells[0]?.cell;
    return cell !== undefined && (cell.properties.verticalAlign ?? 'top') === vertical;
  },
});

export const tableIndentOf = (element: XmlElement): number =>
  TableProperties.inOwner(element).indentation ?? 0;

export const tableFormatCommands = (
  host: AreaHost,
): readonly CommandDefinition<never, void>[] => [
  areaCommand(host, setPropertiesSpec),
  areaCommand(host, setCellPropertiesSpec),
  areaCommand(host, setRowPropertiesSpec),
  areaCommand(host, setShadingSpec),
  areaCommand(host, setBordersSpec),
  areaCommand(host, resizeSpec),
  areaCommand(host, setColumnWidthSpec),
  areaCommand(host, distributeColumnsSpec),
  areaCommand(host, distributeRowsSpec),
  areaCommand(host, fitContentSpec),
  areaCommand(host, fitPageSpec),
  areaCommand(host, fixedSpec),
  areaCommand(host, repeatHeaderSpec),
  areaCommand(host, applyLookSpec),
  ...VERTICAL_ALIGNMENTS.map((vertical) => areaCommand(host, verticalSpec(vertical))),
];

export interface TableLines {
  readonly edges: readonly Exclude<BorderPreset, 'all' | 'outside' | 'inside' | 'none'>[];
  readonly style: string | undefined;
  readonly points: number | undefined;
  readonly color: string | undefined;
}

export const tableLinesOf = (host: AreaHost, scope: 'table' | 'cell'): TableLines | undefined => {
  const target = tableTargetOf(host);
  if (target === undefined) return undefined;
  const grid = gridFor(host, target);
  const area =
    scope === 'cell'
      ? target.block
      : { top: 0, left: 0, bottom: grid.rows.length - 1, right: grid.widths.length - 1 };
  const found = new Map<string, BorderEdge>();
  for (const fragment of fragmentsOf(host, target.block.tableId)) {
    for (const row of fragment.rows) {
      if (row.row < area.top || row.row > area.bottom) continue;
      for (const cell of row.cells) {
        const end = cell.column + cell.columnSpan - 1;
        if (cell.column > area.right || end < area.left) continue;
        const { borders } = cell;
        const sides = [
          [borders.top, row.row === area.top ? 'top' : 'insideH'],
          [borders.bottom, row.row === area.bottom ? 'bottom' : 'insideH'],
          [borders.left, cell.column <= area.left ? 'left' : 'insideV'],
          [borders.right, end >= area.right ? 'right' : 'insideV'],
        ] as const;
        for (const [line, edge] of sides) {
          if (line !== undefined && !found.has(edge)) found.set(edge, line);
        }
      }
    }
  }
  const [line] = found.values();
  return {
    edges: [...found.keys()] as TableLines['edges'],
    style: line?.style,
    points: line === undefined ? undefined : Math.round(line.width / 250) / 4,
    color: line?.color,
  };
};
