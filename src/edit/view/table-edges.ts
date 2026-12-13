import type { PageFragment, TableFragment } from '../../layout/index.js';
import type { Mp } from '../../units/index.js';
import { fromCssPx, mp, mpToTwip } from '../../units/index.js';
import type { PagePoint } from '../caret.js';

export interface ColumnEdge {
  readonly kind: 'column';
  readonly table: TableFragment;
  readonly boundary: number;
  readonly x: Mp;
}

export interface RowEdge {
  readonly kind: 'row';
  readonly table: TableFragment;
  readonly row: number;
  readonly y: Mp;
  readonly height: Mp;
}

export type TableEdge = ColumnEdge | RowEdge;

export const MIN_COLUMN_TWIPS = 200;
export const MIN_ROW_TWIPS = 200;

const columnEdgeOf = (
  table: TableFragment,
  point: PagePoint,
  tolerance: Mp,
): { readonly edge: ColumnEdge; readonly distance: number } | undefined => {
  let best: { readonly edge: ColumnEdge; readonly distance: number } | undefined;
  for (const row of table.rows) {
    if (point.y < row.box.y || point.y > row.box.y + row.box.height) continue;
    for (const cell of row.cells) {
      const sides: readonly (readonly [number, number])[] = [
        [cell.column, cell.box.x],
        [cell.column + cell.columnSpan, cell.box.x + cell.box.width],
      ];
      for (const [boundary, x] of sides) {
        const distance = Math.abs(point.x - x);
        if (distance > tolerance || (best !== undefined && distance >= best.distance)) continue;
        best = { edge: { kind: 'column', table, boundary, x: mp(x) }, distance };
      }
    }
  }
  return best;
};

const rowEdgeOf = (
  table: TableFragment,
  point: PagePoint,
  tolerance: Mp,
): { readonly edge: RowEdge; readonly distance: number } | undefined => {
  if (point.x < table.box.x || point.x > table.box.x + table.box.width) return undefined;
  let best: { readonly edge: RowEdge; readonly distance: number } | undefined;
  for (const row of table.rows) {
    const y = row.box.y + row.box.height;
    const distance = Math.abs(point.y - y);
    if (distance > tolerance || (best !== undefined && distance >= best.distance)) continue;
    const cut = row.cells.some(
      (cell) => point.x >= cell.box.x && point.x <= cell.box.x + cell.box.width &&
        Math.abs(cell.box.y + cell.box.height - y) > tolerance,
    );
    if (cut) continue;
    best = { edge: { kind: 'row', table, row: row.row, y: mp(y), height: row.box.height }, distance };
  }
  return best;
};

export const tableEdgeAt = (
  tables: readonly TableFragment[],
  point: PagePoint,
  tolerance: Mp,
): TableEdge | undefined => {
  let best: { readonly edge: TableEdge; readonly distance: number } | undefined;
  for (const table of tables) {
    for (const found of [columnEdgeOf(table, point, tolerance), rowEdgeOf(table, point, tolerance)]) {
      if (found !== undefined && (best === undefined || found.distance <= best.distance)) best = found;
    }
  }
  return best?.edge;
};

export const anchorPointOf = (edge: TableEdge): PagePoint | undefined => {
  const rows = edge.table.rows;
  const row = edge.kind === 'row' ? rows.find((entry) => entry.row === edge.row) : rows[0];
  const cell = (row ?? rows[0])?.cells.find((entry) => entry.merge !== 'continue');
  if (cell === undefined) return undefined;
  return {
    x: mp(cell.box.x + Math.round(cell.box.width / 2)),
    y: mp(cell.box.y + Math.round(cell.box.height / 2)),
  };
};

export interface ResizedColumns {
  readonly widths: readonly number[];
  readonly indentDelta: number;
}

export const resizeColumns = (
  edge: ColumnEdge,
  deltaPx: number,
  zoom: number,
  page: PageFragment,
): ResizedColumns => {
  const widths = edge.table.columns.map((width) => mpToTwip(width) as number);
  const wanted = mpToTwip(fromCssPx(deltaPx, zoom)) as number;
  const before = widths[edge.boundary - 1];
  const after = widths[edge.boundary];
  const room = mpToTwip(mp(page.page.x + page.page.width - edge.x)) as number;
  const most = after === undefined ? room : after - MIN_COLUMN_TWIPS;
  const least = before === undefined ? -(mpToTwip(mp(edge.x - page.page.x)) as number) : MIN_COLUMN_TWIPS - before;
  const delta = Math.round(Math.max(Math.min(least, 0), Math.min(Math.max(most, 0), wanted)));
  if (before !== undefined) widths[edge.boundary - 1] = before + delta;
  if (after !== undefined) widths[edge.boundary] = after - delta;
  return { widths, indentDelta: before === undefined ? delta : 0 };
};

export const resizeRow = (edge: RowEdge, deltaPx: number, zoom: number): number =>
  Math.max(MIN_ROW_TWIPS, Math.round(mpToTwip(mp(edge.height + fromCssPx(deltaPx, zoom)))));
