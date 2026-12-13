import { childElements, createWElement, findOrderedChild, isWElement } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import type { GridCell, TableGrid } from './grid.js';
import { cellCovering, cellLike, rowLike, totalWidth, widthBetween } from './grid.js';

export interface GridArea {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export const MIN_COLUMN_TWIPS = 400;

export const insertRows = (
  grid: TableGrid,
  at: number,
  count: number,
  templateRow: number,
): void => {
  const source = grid.rows[templateRow];
  const spanning = grid.cells.filter((cell) => cell.row < at && cell.row + cell.rowSpan > at);
  const taken = new Set<number>();
  for (const cell of spanning) {
    cell.rowSpan += count;
    for (let column = cell.column; column < cell.column + cell.columnSpan; column += 1) {
      taken.add(column);
    }
  }
  const models: GridCell[] = [];
  let column = 0;
  while (column < grid.widths.length) {
    const model = cellCovering(grid, templateRow, column);
    if (taken.has(column)) {
      column += 1;
      continue;
    }
    if (model === undefined) {
      models.push({ element: grid.table, row: 0, column, rowSpan: 1, columnSpan: 1 });
      column += 1;
      continue;
    }
    let span = 1;
    const end = model.column + model.columnSpan;
    while (column + span < end && !taken.has(column + span)) span += 1;
    models.push({ ...model, column, columnSpan: span });
    column += span;
  }
  for (const cell of grid.cells) if (cell.row >= at) cell.row += count;
  const created: XmlElement[] = [];
  for (let step = 0; step < count; step += 1) {
    const row = rowLike(grid.table, source);
    created.push(row);
    for (const model of models) {
      grid.cells.push({
        element: cellLike(row, model.element === grid.table ? undefined : model.element),
        row: at + step,
        column: model.column,
        rowSpan: 1,
        columnSpan: model.columnSpan,
      });
    }
  }
  grid.rows.splice(at, 0, ...created);
};

export const scaleWidths = (widths: readonly number[], total: number): number[] => {
  const current = widths.reduce((sum, width) => sum + width, 0);
  if (current <= 0 || widths.length === 0) return [...widths];
  const scaled = widths.map((width) =>
    Math.max(MIN_COLUMN_TWIPS, Math.floor((width * total) / current)),
  );
  let rest = Math.round(total) - scaled.reduce((sum, width) => sum + width, 0);
  for (let at = 0; rest > 0 && at < scaled.length; at += 1) {
    scaled[at] = (scaled[at] ?? 0) + 1;
    rest -= 1;
  }
  while (rest < 0) {
    const widest = scaled.indexOf(Math.max(...scaled));
    const room = (scaled[widest] ?? 0) - MIN_COLUMN_TWIPS;
    if (room <= 0) break;
    const take = Math.min(room, -rest);
    scaled[widest] = (scaled[widest] ?? 0) - take;
    rest += take;
  }
  return scaled;
};

export const insertColumns = (
  grid: TableGrid,
  at: number,
  count: number,
  templateColumn: number,
  room: number,
): void => {
  const before = totalWidth(grid);
  const width = grid.widths[templateColumn] ?? MIN_COLUMN_TWIPS;
  const spanning = grid.cells.filter(
    (cell) => cell.column < at && cell.column + cell.columnSpan > at,
  );
  const taken = new Set<number>();
  for (const cell of spanning) {
    cell.columnSpan += count;
    for (let row = cell.row; row < cell.row + cell.rowSpan; row += 1) taken.add(row);
  }
  const created: GridCell[] = [];
  let row = 0;
  while (row < grid.rows.length) {
    const owner = grid.rows[row];
    const model = cellCovering(grid, row, templateColumn);
    if (taken.has(row) || owner === undefined || model === undefined) {
      row += 1;
      continue;
    }
    for (let step = 0; step < count; step += 1) {
      created.push({
        element: cellLike(owner, model.element),
        row,
        column: at + step,
        rowSpan: 1,
        columnSpan: 1,
      });
    }
    row += 1;
  }
  for (const cell of grid.cells) if (cell.column >= at) cell.column += count;
  grid.cells.push(...created);
  grid.widths.splice(at, 0, ...Array.from({ length: count }, () => width));
  const limit = Math.max(before, room);
  if (totalWidth(grid) > limit) grid.widths = scaleWidths(grid.widths, limit);
};

export const deleteRows = (grid: TableGrid, top: number, bottom: number): void => {
  const count = bottom - top + 1;
  grid.cells = grid.cells.filter((cell) => {
    const end = cell.row + cell.rowSpan - 1;
    const overlap = Math.min(end, bottom) - Math.max(cell.row, top) + 1;
    if (overlap > 0) {
      if (overlap === cell.rowSpan) return false;
      cell.rowSpan -= overlap;
      if (cell.row >= top) cell.row = top;
      return true;
    }
    if (cell.row > bottom) cell.row -= count;
    return true;
  });
  grid.rows.splice(top, count);
  dropEmptyTracks(grid);
};

export const deleteColumns = (grid: TableGrid, left: number, right: number): void => {
  const count = right - left + 1;
  grid.cells = grid.cells.filter((cell) => {
    const end = cell.column + cell.columnSpan - 1;
    const overlap = Math.min(end, right) - Math.max(cell.column, left) + 1;
    if (overlap > 0) {
      if (overlap === cell.columnSpan) return false;
      cell.columnSpan -= overlap;
      if (cell.column >= left) cell.column = left;
      return true;
    }
    if (cell.column > right) cell.column -= count;
    return true;
  });
  grid.widths.splice(left, count);
  dropEmptyTracks(grid);
};

const dropEmptyTracks = (grid: TableGrid): void => {
  for (let row = grid.rows.length - 1; row >= 0; row -= 1) {
    if (grid.cells.some((cell) => cell.row === row)) continue;
    for (const cell of grid.cells) {
      if (cell.row < row && cell.row + cell.rowSpan > row) cell.rowSpan -= 1;
      else if (cell.row > row) cell.row -= 1;
    }
    grid.rows.splice(row, 1);
  }
  for (let column = grid.widths.length - 1; column > 0; column -= 1) {
    if (grid.cells.some((cell) => cell.column === column)) continue;
    const width = grid.widths[column] ?? 0;
    for (const cell of grid.cells) {
      if (cell.column < column && cell.column + cell.columnSpan > column) cell.columnSpan -= 1;
      else if (cell.column > column) cell.column -= 1;
    }
    grid.widths[column - 1] = (grid.widths[column - 1] ?? 0) + width;
    grid.widths.splice(column, 1);
  }
};

const contentOf = (cell: XmlElement): readonly XmlElement[] =>
  childElements(cell).filter((child) => !isWElement(child, 'tcPr'));

const isBlank = (block: XmlElement): boolean => {
  if (!isWElement(block, 'p')) return false;
  return childElements(block).every((child) => isWElement(child, 'pPr'));
};

const closeCell = (cell: XmlElement): void => {
  const blocks = contentOf(cell);
  const last = blocks[blocks.length - 1];
  if (last !== undefined && isWElement(last, 'p')) return;
  const paragraph = createWElement(cell, 'p');
  paragraph.parent = cell;
  cell.children.push(paragraph);
  cell.selfClosing = false;
};

export const mergeArea = (grid: TableGrid, area: GridArea): GridCell | undefined => {
  const covered = grid.cells
    .filter(
      (cell) =>
        cell.row >= area.top &&
        cell.row <= area.bottom &&
        cell.column >= area.left &&
        cell.column <= area.right,
    )
    .sort((a, b) => a.row - b.row || a.column - b.column);
  const first = covered[0];
  if (first === undefined || covered.length < 2) return undefined;
  const blocks = covered.flatMap((cell) => contentOf(cell.element).filter((block) => !isBlank(block)));
  const properties = findOrderedChild(first.element, 'tcPr');
  const kept = blocks.length > 0 ? blocks : contentOf(first.element).slice(0, 1);
  first.element.children = properties === undefined ? [...kept] : [properties, ...kept];
  for (const block of kept) block.parent = first.element;
  closeCell(first.element);
  first.row = area.top;
  first.column = area.left;
  first.rowSpan = area.bottom - area.top + 1;
  first.columnSpan = area.right - area.left + 1;
  const gone = new Set(covered.slice(1));
  grid.cells = grid.cells.filter((cell) => !gone.has(cell));
  dropEmptyTracks(grid);
  return first;
};

const addColumnsInside = (grid: TableGrid, cell: GridCell, wanted: number): void => {
  const missing = wanted - cell.columnSpan;
  if (missing <= 0) return;
  const share = Math.max(
    MIN_COLUMN_TWIPS,
    Math.floor(widthBetween(grid, cell.column, cell.columnSpan) / wanted),
  );
  const at = cell.column + cell.columnSpan;
  const last = at - 1;
  for (const other of grid.cells) {
    if (other === cell) continue;
    if (other.column <= last && other.column + other.columnSpan > last) other.columnSpan += missing;
    else if (other.column > last) other.column += missing;
  }
  const spare = grid.widths[last] ?? share;
  const taken = Math.min(share * missing, Math.max(0, spare - share));
  grid.widths[last] = spare - taken;
  const each = Math.max(MIN_COLUMN_TWIPS, Math.floor(taken / missing));
  grid.widths.splice(at, 0, ...Array.from({ length: missing }, () => each));
  cell.columnSpan = wanted;
};

const addRowsInside = (grid: TableGrid, cell: GridCell, wanted: number): void => {
  const missing = wanted - cell.rowSpan;
  if (missing <= 0) return;
  const at = cell.row + cell.rowSpan;
  const last = at - 1;
  for (const other of grid.cells) {
    if (other === cell) continue;
    if (other.row <= last && other.row + other.rowSpan > last) other.rowSpan += missing;
    else if (other.row > last) other.row += missing;
  }
  const source = grid.rows[last];
  grid.rows.splice(at, 0, ...Array.from({ length: missing }, () => rowLike(grid.table, source)));
  cell.rowSpan = wanted;
};

const portions = (from: number, size: number, parts: number): readonly (readonly [number, number])[] => {
  const out: (readonly [number, number])[] = [];
  let at = from;
  for (let part = 0; part < parts; part += 1) {
    const span = Math.floor(size / parts) + (part < size % parts ? 1 : 0);
    out.push([at, span]);
    at += span;
  }
  return out;
};

export const splitCell = (
  grid: TableGrid,
  cell: GridCell,
  rows: number,
  columns: number,
): void => {
  addColumnsInside(grid, cell, columns);
  addRowsInside(grid, cell, rows);
  const across = portions(cell.column, cell.columnSpan, columns);
  const down = portions(cell.row, cell.rowSpan, rows);
  down.forEach(([row, rowSpan], downAt) => {
    across.forEach(([column, columnSpan], acrossAt) => {
      if (downAt === 0 && acrossAt === 0) return;
      const owner = grid.rows[row];
      if (owner === undefined) return;
      grid.cells.push({
        element: cellLike(owner, cell.element),
        row,
        column,
        rowSpan,
        columnSpan,
      });
    });
  });
  cell.columnSpan = across[0]?.[1] ?? 1;
  cell.rowSpan = down[0]?.[1] ?? 1;
};
