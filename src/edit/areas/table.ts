import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import type { DocPos } from '../../layout/index.js';
import { mpToTwip, twip } from '../../units/index.js';
import { childElements, createWElement, isWElement } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode } from '../../ooxml/xml/index.js';
import { removeTable } from '../removal.js';
import { caretSelection } from '../selection.js';
import type { ParagraphSlot } from '../session.js';
import {
  DEFAULT_TABLE_COLUMNS,
  DEFAULT_TABLE_ROWS,
  MAX_TABLE_DEPTH,
  MAX_TABLE_DIMENSION,
  createTableElement,
  firstParagraphOf,
  insertBlockAfter,
  insertParagraphAt,
  tableDepthAllowed,
} from '../tables.js';
import type { GridCell, TableGrid } from '../table/grid.js';
import {
  deleteColumns,
  deleteRows,
  insertColumns,
  insertRows,
  mergeArea,
  splitCell,
} from '../table/structure.js';
import type { TableTarget } from '../table/target.js';
import { caretAt, commitShape, gridFor, roomFor, selectCells, tableTargetOf } from '../table/target.js';
import { BODY_INVALIDATION, areaCommand, changedBy, documentSection } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';
import { tableFormatCommands } from './table-format.js';

const PLACE_CARET: LocalizedString = 'Place the caret inside a table';
const SELECT_CELLS: LocalizedString = 'Select two or more cells to merge them';
const BAD_SHAPE: LocalizedString = `A table can have 1 to ${String(MAX_TABLE_DIMENSION)} rows and columns`;
const TOO_DEEP: LocalizedString = `Tables can be nested up to ${String(MAX_TABLE_DEPTH)} levels`;
const NO_PARAGRAPH: LocalizedString = 'Place the caret where the table should go';

export interface InsertTableArgs {
  readonly rows?: number;
  readonly columns?: number;
  readonly widthTwips?: number;
}

export interface CountArgs {
  readonly count?: number;
  readonly anchor?: DocPos;
}

export interface RowArgs extends CountArgs {
  readonly side?: 'above' | 'below';
}

export interface ColumnArgs extends CountArgs {
  readonly side?: 'left' | 'right';
}

export interface SplitArgs {
  readonly rows?: number;
  readonly columns?: number;
}

export interface SortArgs {
  readonly descending?: boolean;
  readonly headerRow?: boolean;
}

export interface SelectTrackArgs {
  readonly anchor?: DocPos;
  readonly from?: number;
  readonly to?: number;
}

export interface NavigateCellArgs {
  readonly direction?: 'next' | 'previous';
}

const inTable = <A>(): Pick<AreaSpec<A>, 'enabledIn' | 'reason'> => ({
  enabledIn: (host) => tableTargetOf(host) !== undefined,
  reason: () => PLACE_CARET,
});

const validCount = (value: number | undefined): boolean =>
  value === undefined || (Number.isInteger(value) && value >= 1 && value <= MAX_TABLE_DIMENSION);

const shapeReason = (host: AreaHost, args: InsertTableArgs | undefined): LocalizedString | undefined => {
  if (!validCount(args?.rows) || !validCount(args?.columns)) return BAD_SHAPE;
  const slot = host.session.resolve(host.selection.focus)?.slot;
  if (slot === undefined) return NO_PARAGRAPH;
  return tableDepthAllowed(slot.element) ? undefined : TOO_DEEP;
};

const roomAt = (host: AreaHost, slot: ParagraphSlot): number => {
  for (const page of host.session.layout.pages) {
    for (const blocks of [page.blocks, page.header?.blocks ?? [], page.footer?.blocks ?? []]) {
      const own = blocks.find((block) => block.docRange.start === slot.span.start);
      if (own !== undefined && own.box.width > 0) return mpToTwip(own.box.width);
    }
  }
  const section = documentSection(host);
  const { left, right } = section.margins;
  const content = section.pageSize.width - left - right;
  return content > 0 ? content : section.pageSize.width;
};

const blockSiblings = (element: XmlElement): { before?: XmlElement; after?: XmlElement } => {
  const siblings = childElements(element.parent ?? element).filter(
    (child) => isWElement(child, 'p') || isWElement(child, 'tbl') || isWElement(child, 'sdt'),
  );
  const at = siblings.indexOf(element);
  const before = siblings[at - 1];
  const after = siblings[at + 1];
  return { ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) };
};

const insertTableSpec: AreaSpec<InsertTableArgs> = {
  id: 'docier.command.insert.table',
  label: 'Table',
  category: 'insert',
  permissions: ['insert'],
  enabledIn: (host, args) => shapeReason(host, args) === undefined,
  reason: (host, args) => shapeReason(host, args) ?? BAD_SHAPE,
  run: (host, args) => {
    const session = host.session;
    const pos = host.selection.focus;
    const resolved = session.resolve(pos);
    if (resolved === undefined) return false;
    const width = args?.widthTwips ?? roomAt(host, resolved.slot);
    const { slot, offset } = resolved;
    if (offset > 0 && offset < slot.length) session.splitAt(pos);
    const element = slot.element;
    const parent = element.parent;
    if (parent === undefined) return false;
    const table = createTableElement(parent, {
      rows: args?.rows ?? DEFAULT_TABLE_ROWS,
      columns: args?.columns ?? DEFAULT_TABLE_COLUMNS,
      widthTwips: twip(Math.max(1, Math.floor(width))),
    });
    const above = blockSiblings(element).before;
    if (offset === 0) {
      const at = parent.children.indexOf(element);
      if (above !== undefined && isWElement(above, 'tbl')) insertParagraphAt(parent, at);
      const place = parent.children.indexOf(element);
      table.parent = parent;
      parent.children.splice(place, 0, table);
    } else {
      insertBlockAfter(parent, element, table);
      const below = blockSiblings(table).after;
      if (below === undefined || !isWElement(below, 'p')) {
        insertParagraphAt(parent, parent.children.indexOf(table) + 1);
      }
    }
    session.model.context.forgetSubtree(parent);
    session.touched(slot.story);
    caretAt(host, firstParagraphOf(table));
    return true;
  },
};

const firstCellAt = (
  grid: TableGrid,
  matches: (cell: GridCell) => boolean,
): XmlElement | undefined =>
  [...grid.cells]
    .filter(matches)
    .sort((a, b) => a.row - b.row || a.column - b.column)[0]?.element;

const addRows = (host: AreaHost, args: RowArgs | undefined, below: boolean): boolean => {
  const target = tableTargetOf(host, args?.anchor);
  if (target === undefined) return false;
  const grid = gridFor(host, target);
  const { top, bottom } = target.block;
  const at = below ? bottom + 1 : top;
  const count = args?.count ?? (target.chosen ? bottom - top + 1 : 1);
  insertRows(grid, at, Math.max(1, Math.min(MAX_TABLE_DIMENSION, count)), below ? bottom : top);
  commitShape(host, target, grid);
  const column = target.chosen ? 0 : target.block.left;
  caretAt(
    host,
    firstCellAt(grid, (cell) => cell.row === at && cell.column >= column) ??
      firstCellAt(grid, (cell) => cell.row === at),
  );
  return true;
};

const addColumns = (host: AreaHost, args: ColumnArgs | undefined, right: boolean): boolean => {
  const target = tableTargetOf(host, args?.anchor);
  if (target === undefined) return false;
  const grid = gridFor(host, target);
  const block = target.block;
  const at = right ? block.right + 1 : block.left;
  const count = args?.count ?? (target.chosen ? block.right - block.left + 1 : 1);
  insertColumns(
    grid,
    at,
    Math.max(1, Math.min(MAX_TABLE_DIMENSION, count)),
    right ? block.right : block.left,
    roomFor(host, target),
  );
  commitShape(host, target, grid);
  const row = target.chosen ? 0 : block.top;
  caretAt(
    host,
    firstCellAt(grid, (cell) => cell.column === at && cell.row >= row) ??
      firstCellAt(grid, (cell) => cell.column === at),
  );
  return true;
};

const rowsSpec = (id: string, label: string, below: boolean | undefined): AreaSpec<RowArgs> => ({
  id: `docier.command.table.${id}`,
  label,
  category: 'table',
  permissions: ['insert'],
  enabledIn: (host, args) => tableTargetOf(host, args?.anchor) !== undefined,
  reason: () => PLACE_CARET,
  run: (host, args) => addRows(host, args, below ?? args?.side !== 'above'),
});

const columnsSpec = (
  id: string,
  label: string,
  right: boolean | undefined,
): AreaSpec<ColumnArgs> => ({
  id: `docier.command.table.${id}`,
  label,
  category: 'table',
  permissions: ['insert'],
  enabledIn: (host, args) => tableTargetOf(host, args?.anchor) !== undefined,
  reason: () => PLACE_CARET,
  run: (host, args) => addColumns(host, args, right ?? args?.side !== 'left'),
});

const dropTable = (host: AreaHost, target: TableTarget): boolean => {
  const pos = removeTable(host.session, target.block);
  if (pos !== undefined) {
    host.setSelection(caretSelection(host.session.index.clamp(pos), 'downstream'), 'set');
  }
  return true;
};

const deleteRowSpec: AreaSpec<CountArgs> = {
  id: 'docier.command.table.deleteRow',
  label: 'Delete row',
  category: 'table',
  permissions: ['edit'],
  ...inTable(),
  run: (host, args) => {
    const target = tableTargetOf(host, args?.anchor);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    const { top, bottom, left } = target.block;
    if (bottom - top + 1 >= grid.rows.length) return dropTable(host, target);
    deleteRows(grid, top, bottom);
    commitShape(host, target, grid);
    const row = Math.min(top, grid.rows.length - 1);
    caretAt(
      host,
      firstCellAt(grid, (cell) => cell.row <= row && cell.row + cell.rowSpan > row && cell.column >= left) ??
        firstCellAt(grid, (cell) => cell.row === row),
    );
    return true;
  },
};

const deleteColumnSpec: AreaSpec<CountArgs> = {
  id: 'docier.command.table.deleteColumn',
  label: 'Delete column',
  category: 'table',
  permissions: ['edit'],
  ...inTable(),
  run: (host, args) => {
    const target = tableTargetOf(host, args?.anchor);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    const { left, right, top } = target.block;
    if (right - left + 1 >= grid.widths.length) return dropTable(host, target);
    deleteColumns(grid, left, right);
    commitShape(host, target, grid);
    const column = Math.min(left, grid.widths.length - 1);
    caretAt(
      host,
      firstCellAt(
        grid,
        (cell) => cell.column <= column && cell.column + cell.columnSpan > column && cell.row >= top,
      ) ?? firstCellAt(grid, (cell) => cell.column === column),
    );
    return true;
  },
};

const deleteSpec: AreaSpec<CountArgs> = {
  id: 'docier.command.table.delete',
  label: 'Delete table',
  category: 'table',
  permissions: ['edit'],
  ...inTable(),
  run: (host, args) => {
    const target = tableTargetOf(host, args?.anchor);
    return target !== undefined && dropTable(host, target);
  },
};

const mergeable = (host: AreaHost): TableTarget | undefined => {
  const target = tableTargetOf(host);
  return target !== undefined && target.block.cells.length > 1 ? target : undefined;
};

const mergeSpec: AreaSpec<CountArgs> = {
  id: 'docier.command.table.mergeCells',
  label: 'Merge cells',
  category: 'table',
  permissions: ['edit'],
  enabledIn: (host) => mergeable(host) !== undefined,
  reason: (host) => (tableTargetOf(host) === undefined ? PLACE_CARET : SELECT_CELLS),
  run: (host) => {
    const target = mergeable(host);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    const merged = mergeArea(grid, target.block);
    if (merged === undefined) return false;
    commitShape(host, target, grid);
    caretAt(host, merged.element);
    return true;
  },
};

const splitShape = (
  target: TableTarget,
  args: SplitArgs | undefined,
): { readonly rows: number; readonly columns: number } => {
  const cell = target.block.cells[0];
  const rows = cell?.rowSpan ?? 1;
  const columns = cell?.columnSpan ?? 1;
  if (args?.rows !== undefined || args?.columns !== undefined) {
    return { rows: args.rows ?? 1, columns: args.columns ?? 1 };
  }
  return rows * columns > 1 ? { rows, columns } : { rows: 1, columns: 2 };
};

const splitSpec: AreaSpec<SplitArgs> = {
  id: 'docier.command.table.splitCells',
  label: 'Split cell',
  category: 'table',
  permissions: ['edit'],
  enabledIn: (host, args) =>
    tableTargetOf(host) !== undefined && validCount(args?.rows) && validCount(args?.columns),
  reason: (host) => (tableTargetOf(host) === undefined ? PLACE_CARET : BAD_SHAPE),
  run: (host, args) => {
    const target = tableTargetOf(host);
    const first = target?.block.cells[0];
    if (target === undefined || first === undefined) return false;
    const { rows, columns } = splitShape(target, args);
    if (rows * columns < 2) return false;
    const grid = gridFor(host, target);
    const cell = grid.cells.find((entry) => entry.element === first.cell.element);
    if (cell === undefined) return false;
    splitCell(grid, cell, rows, columns);
    commitShape(host, target, grid);
    caretAt(host, cell.element);
    return true;
  },
};

const selectSpec = (id: string, label: string, track: 'row' | 'column' | 'table' | 'cell'): AreaSpec<SelectTrackArgs> => ({
  id: `docier.command.table.${id}`,
  label,
  category: 'table',
  layer: 'chrome',
  chrome: true,
  undoable: false,
  enabledIn: (host, args) => tableTargetOf(host, args?.anchor) !== undefined,
  reason: () => PLACE_CARET,
  run: (host, args) => {
    const target = tableTargetOf(host, args?.anchor);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    const { block } = target;
    const low = Math.min(args?.from ?? 0, args?.to ?? args?.from ?? 0);
    const high = Math.max(args?.from ?? 0, args?.to ?? args?.from ?? 0);
    const given = args?.from !== undefined;
    const rows = track === 'row' ? (given ? [low, high] : [block.top, block.bottom]) : [0, grid.rows.length - 1];
    const columns =
      track === 'column' ? (given ? [low, high] : [block.left, block.right]) : [0, grid.widths.length - 1];
    const covered =
      track === 'cell'
        ? block.cells.map((entry) => ({ element: entry.cell.element, row: entry.row, column: entry.column }))
        : grid.cells.filter(
            (cell) =>
              cell.row <= (rows[1] ?? 0) &&
              cell.row + cell.rowSpan > (rows[0] ?? 0) &&
              cell.column <= (columns[1] ?? 0) &&
              cell.column + cell.columnSpan > (columns[0] ?? 0),
          );
    const ordered = [...covered].sort((a, b) => a.row - b.row || a.column - b.column);
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    return first !== undefined && last !== undefined && selectCells(host, first.element, last.element);
  },
});

const textOfCell = (cell: XmlElement): string => {
  let out = '';
  const walk = (element: XmlElement): void => {
    for (const child of element.children) {
      if (child.kind === 'text' && element.localName === 't') out += child.value;
      else if (child.kind === 'element') walk(child);
    }
  };
  walk(cell);
  return out.trim();
};

const compareText = (left: string, right: string): number =>
  left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });

const sortSpec: AreaSpec<SortArgs> = {
  id: 'docier.command.table.sort',
  label: 'Sort rows',
  category: 'table',
  permissions: ['edit'],
  ...inTable(),
  run: (host, args) => {
    const target = tableTargetOf(host);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    if (grid.cells.some((cell) => cell.rowSpan > 1)) return false;
    const first = (args?.headerRow ?? true) ? 1 : 0;
    const column = target.block.left;
    const keys = grid.rows.map((_, row) => {
      const cell = grid.cells.find(
        (entry) =>
          entry.row === row && entry.column <= column && entry.column + entry.columnSpan > column,
      );
      return cell === undefined ? '' : textOfCell(cell.element);
    });
    const order = grid.rows.map((_, row) => row).slice(first);
    const sorted = [...order].sort(
      (a, b) => compareText(keys[a] ?? '', keys[b] ?? '') * (args?.descending === true ? -1 : 1),
    );
    if (sorted.every((row, at) => row === order[at])) return false;
    const rows = grid.rows;
    const parents = rows.map((row) => ({ parent: row.parent, at: row.parent?.children.indexOf(row) ?? -1 }));
    sorted.forEach((from, at) => {
      const place = parents[at + first];
      const row = rows[from];
      if (place?.parent === undefined || row === undefined) return;
      place.parent.children[place.at] = row;
      row.parent = place.parent;
    });
    host.session.model.context.forgetSubtree(target.element);
    host.session.touched(target.block.story);
    caretAt(host, target.block.cells[0]?.cell.element);
    return true;
  },
};

const navigateSpec: AreaSpec<NavigateCellArgs> = {
  id: 'docier.command.table.navigate',
  label: 'Move to the next cell',
  category: 'table',
  layer: 'chrome',
  chrome: true,
  undoable: true,
  ...inTable(),
  run: (host, args, ctx) => {
    const target = tableTargetOf(host);
    if (target === undefined) return false;
    const grid = gridFor(host, target);
    const ordered = [...grid.cells].sort((a, b) => a.row - b.row || a.column - b.column);
    const here = target.block.cells[0]?.cell.element;
    const at = ordered.findIndex((cell) => cell.element === here);
    const next = ordered[at + (args?.direction === 'previous' ? -1 : 1)];
    if (next !== undefined) {
      caretAt(host, next.element);
      return true;
    }
    if (args?.direction === 'previous' || !host.editable) return false;
    const row = grid.rows.length;
    insertRows(grid, row, 1, row - 1);
    commitShape(host, target, grid);
    ctx.mutate(() => ({
      value: undefined,
      changed: true,
      affectedRanges: [],
      invalidation: BODY_INVALIDATION,
    }));
    caretAt(host, firstCellAt(grid, (cell) => cell.row === row));
    return true;
  },
};

const splitTableSpec: AreaSpec<CountArgs> = {
  id: 'docier.command.table.splitTable',
  label: 'Split table',
  category: 'table',
  permissions: ['insert'],
  enabledIn: (host) => (tableTargetOf(host)?.block.top ?? 0) > 0,
  reason: (host) =>
    tableTargetOf(host) === undefined ? PLACE_CARET : 'Place the caret in the row that should start the new table',
  run: (host) => {
    const target = tableTargetOf(host);
    const parent = target?.element.parent;
    if (target === undefined || parent === undefined || target.block.top === 0) return false;
    const grid = gridFor(host, target);
    const upper: TableGrid = { ...grid, rows: [...grid.rows], widths: [...grid.widths], cells: grid.cells.map((cell) => ({ ...cell })) };
    const second = createWElement(parent, 'tbl');
    second.selfClosing = false;
    second.parent = parent;
    const changed = changedBy([parent], () => {
      for (const child of childElements(target.element)) {
        if (!isWElement(child, 'tblPr')) continue;
        const copy = cloneNode(child) as XmlElement;
        copy.parent = second;
        second.children.push(copy);
      }
      const lower: TableGrid = {
        table: second,
        rows: grid.rows.slice(target.block.top),
        widths: [...grid.widths],
        cells: grid.cells
          .filter((cell) => cell.row >= target.block.top)
          .map((cell) => ({ ...cell, row: cell.row - target.block.top })),
      };
      deleteRows(upper, target.block.top, grid.rows.length - 1);
      for (const row of lower.rows) {
        const owner = row.parent;
        if (owner !== undefined) owner.children = owner.children.filter((child) => child !== row);
        row.parent = second;
        second.children.push(row);
      }
      const at = parent.children.indexOf(target.element) + 1;
      parent.children.splice(at, 0, second);
      insertParagraphAt(parent, at);
      commitShape(host, target, upper);
      commitShape(host, target, lower);
    });
    if (!changed) return false;
    host.session.model.context.forgetSubtree(parent);
    caretAt(host, firstParagraphOf(second));
    return true;
  },
};

export const tableCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand(host, insertTableSpec),
  areaCommand(host, rowsSpec('insertRowsAbove', 'Insert row above', false)),
  areaCommand(host, rowsSpec('insertRowsBelow', 'Insert row below', true)),
  areaCommand(host, rowsSpec('insertRow', 'Insert row', undefined)),
  areaCommand(host, columnsSpec('insertColumnsLeft', 'Insert column left', false)),
  areaCommand(host, columnsSpec('insertColumnsRight', 'Insert column right', true)),
  areaCommand(host, columnsSpec('insertColumn', 'Insert column', undefined)),
  areaCommand(host, deleteRowSpec),
  areaCommand(host, deleteColumnSpec),
  areaCommand(host, deleteSpec),
  areaCommand(host, mergeSpec),
  areaCommand(host, splitSpec),
  areaCommand(host, splitTableSpec),
  areaCommand(host, selectSpec('selectCell', 'Select cell', 'cell')),
  areaCommand(host, selectSpec('selectRow', 'Select row', 'row')),
  areaCommand(host, selectSpec('selectColumn', 'Select column', 'column')),
  areaCommand(host, selectSpec('selectTable', 'Select table', 'table')),
  areaCommand(host, sortSpec),
  areaCommand(host, navigateSpec),
  ...tableFormatCommands(host),
];
