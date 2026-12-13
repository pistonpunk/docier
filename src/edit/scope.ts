import type { DocPos, DocRange, StoryId } from '../layout/index.js';
import type { Table, TableCell } from '../model/index.js';
import { Table as TableClass, isWElement } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type { EditSelection } from './selection.js';
import { isCollapsed, rangeAsDocRange } from './selection.js';
import type { EditSession, ParagraphSlot } from './session.js';

export interface CellSpot {
  readonly table: XmlElement;
  readonly cell: XmlElement;
}

export interface BlockCell {
  readonly cell: TableCell;
  readonly row: number;
  readonly column: number;
  readonly rowSpan: number;
  readonly columnSpan: number;
}

export interface CellBlock {
  readonly table: Table;
  readonly tableId: number | undefined;
  readonly story: StoryId;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly cells: readonly BlockCell[];
  readonly whole: boolean;
}

export type SelectionScope =
  | { readonly kind: 'caret'; readonly pos: DocPos }
  | { readonly kind: 'text'; readonly range: DocRange }
  | { readonly kind: 'cells'; readonly block: CellBlock }
  | { readonly kind: 'mixed'; readonly range: DocRange };

export const cellTrailOf = (element: XmlElement): readonly CellSpot[] => {
  const trail: CellSpot[] = [];
  let cell: XmlElement | undefined;
  let current = element.parent;
  while (current !== undefined) {
    if (isWElement(current, 'tc')) cell = current;
    if (isWElement(current, 'tbl') && cell !== undefined) {
      trail.push({ table: current, cell });
      cell = undefined;
    }
    current = current.parent;
  }
  return trail.reverse();
};

export const gridOf = (table: Table): readonly (readonly (BlockCell | undefined)[])[] => {
  const grid: (BlockCell | undefined)[][] = [];
  table.rows().forEach((row, rowIndex) => {
    const line: (BlockCell | undefined)[] = [];
    for (const span of row.cellSpans()) {
      const above = grid[rowIndex - 1]?.[span.start];
      const entry: BlockCell =
        span.cell.isVerticalContinuation && above !== undefined
          ? { ...above, rowSpan: rowIndex - above.row + 1 }
          : {
              cell: span.cell,
              row: rowIndex,
              column: span.start,
              rowSpan: 1,
              columnSpan: span.span,
            };
      for (let at = span.start; at < span.start + span.span; at += 1) line[at] = entry;
      if (entry.row === rowIndex) continue;
      for (let up = entry.row; up < rowIndex; up += 1) {
        const earlier = grid[up];
        if (earlier === undefined) continue;
        for (let at = span.start; at < span.start + span.span; at += 1) earlier[at] = entry;
      }
    }
    grid.push(line);
  });
  return grid;
};

const spotIn = (
  grid: readonly (readonly (BlockCell | undefined)[])[],
  element: XmlElement,
): BlockCell | undefined => {
  for (const row of grid) {
    for (const entry of row) if (entry?.cell.element === element) return entry;
  }
  return undefined;
};

const tableIdOf = (session: EditSession, table: XmlElement): number | undefined => {
  for (const slot of session.slots()) {
    if (slot.cell === undefined) continue;
    const trail = cellTrailOf(slot.element);
    if (trail[trail.length - 1]?.table === table) return slot.cell.table;
  }
  return undefined;
};

export const blockBetween = (
  session: EditSession,
  tableElement: XmlElement,
  first: XmlElement,
  last: XmlElement,
  story: StoryId,
): CellBlock | undefined => {
  const table = TableClass.of(session.model.context, tableElement);
  const grid = gridOf(table);
  const from = spotIn(grid, first);
  const to = spotIn(grid, last);
  if (from === undefined || to === undefined) return undefined;
  let top = Math.min(from.row, to.row);
  let bottom = Math.max(from.row + from.rowSpan, to.row + to.rowSpan) - 1;
  let left = Math.min(from.column, to.column);
  let right = Math.max(from.column + from.columnSpan, to.column + to.columnSpan) - 1;
  let grown = true;
  const cells = new Set<BlockCell>();
  while (grown) {
    grown = false;
    cells.clear();
    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const entry = grid[row]?.[column];
        if (entry === undefined) continue;
        cells.add(entry);
        if (entry.row < top) {
          top = entry.row;
          grown = true;
        }
        if (entry.column < left) {
          left = entry.column;
          grown = true;
        }
        if (entry.row + entry.rowSpan - 1 > bottom) {
          bottom = entry.row + entry.rowSpan - 1;
          grown = true;
        }
        if (entry.column + entry.columnSpan - 1 > right) {
          right = entry.column + entry.columnSpan - 1;
          grown = true;
        }
      }
    }
  }
  const unique = new Map<XmlElement, BlockCell>();
  for (const entry of cells) unique.set(entry.cell.element, entry);
  const ordered = [...unique.values()].sort((a, b) => a.row - b.row || a.column - b.column);
  const width = Math.max(...grid.map((row) => row.length));
  return {
    table,
    tableId: tableIdOf(session, tableElement),
    story,
    top,
    bottom,
    left,
    right,
    cells: ordered,
    whole: top === 0 && left === 0 && bottom >= grid.length - 1 && right >= width - 1,
  };
};

export const tableBlockOf = (
  session: EditSession,
  table: XmlElement,
  story: StoryId,
): CellBlock | undefined => {
  const entries = gridOf(TableClass.of(session.model.context, table)).flat();
  const first = entries[0];
  const last = entries[entries.length - 1];
  if (first === undefined || last === undefined) return undefined;
  return blockBetween(session, table, first.cell.element, last.cell.element, story);
};

const scopes = new WeakMap<
  EditSession,
  { readonly revision: number; readonly selection: EditSelection; readonly scope: SelectionScope }
>();

const compute = (session: EditSession, selection: EditSelection): SelectionScope => {
  if (isCollapsed(selection)) return { kind: 'caret', pos: selection.focus };
  const range = rangeAsDocRange(selection);
  const start = session.resolve(range.start)?.slot;
  const end = session.resolve(range.end)?.slot;
  if (start === undefined || end === undefined) return { kind: 'text', range };
  const from = cellTrailOf(start.element);
  const to = cellTrailOf(end.element);
  const depth = Math.min(from.length, to.length);
  for (let at = 0; at < depth; at += 1) {
    const left = from[at];
    const right = to[at];
    if (left === undefined || right === undefined || left.table !== right.table) break;
    if (left.cell === right.cell) continue;
    const block = blockBetween(session, left.table, left.cell, right.cell, start.story);
    return block === undefined ? { kind: 'mixed', range } : { kind: 'cells', block };
  }
  return start.container === end.container && session.crossing(range) === 'none'
    ? { kind: 'text', range }
    : { kind: 'mixed', range };
};

export const scopeOf = (session: EditSession, selection: EditSelection): SelectionScope => {
  const known = scopes.get(session);
  if (
    known !== undefined &&
    known.revision === session.revision &&
    known.selection.anchor === selection.anchor &&
    known.selection.focus === selection.focus
  ) {
    return known.scope;
  }
  const scope = compute(session, selection);
  scopes.set(session, { revision: session.revision, selection, scope });
  return scope;
};

export const cellBlockOf = (
  session: EditSession,
  selection: EditSelection,
): CellBlock | undefined => {
  const scope = scopeOf(session, selection);
  return scope.kind === 'cells' ? scope.block : undefined;
};

export const slotsWithin = (
  session: EditSession,
  roots: ReadonlySet<XmlElement>,
): readonly ParagraphSlot[] =>
  session.slots().filter((slot) => {
    if (slot.cell === undefined) return false;
    let current = slot.element.parent;
    while (current !== undefined) {
      if (roots.has(current)) return true;
      current = current.parent;
    }
    return false;
  });

export const selectedRanges = (
  session: EditSession,
  selection: EditSelection,
): readonly DocRange[] => {
  const scope = scopeOf(session, selection);
  if (scope.kind === 'caret') return [{ start: scope.pos, end: scope.pos }];
  if (scope.kind !== 'cells') return [scope.range];
  const roots = new Set(scope.block.cells.map((entry) => entry.cell.element));
  const out: { start: DocPos; end: DocPos }[] = [];
  for (const slot of slotsWithin(session, roots)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.end === slot.start) last.end = slot.end;
    else out.push({ start: slot.start, end: slot.end });
  }
  return out;
};

export const selectedSlots = (
  session: EditSession,
  selection: EditSelection,
): readonly ParagraphSlot[] => {
  const scope = scopeOf(session, selection);
  if (scope.kind === 'caret') {
    const slot = session.resolve(scope.pos)?.slot;
    return slot === undefined ? [] : [slot];
  }
  if (scope.kind === 'cells') {
    return slotsWithin(session, new Set(scope.block.cells.map((entry) => entry.cell.element)));
  }
  const { start, end } = scope.range;
  return session.slots().filter(
    (slot) =>
      (slot.end as number) > (start as number) && (slot.start as number) < (end as number),
  );
};
