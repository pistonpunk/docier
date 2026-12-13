import type { CellRef, DocPos, PageFragment } from '../layout/index.js';
import type { TextAffinity } from '../api/types.js';
import { docPos } from '../layout/index.js';
import type { Mp } from '../units/index.js';
import { fromCssPx, mp, toCssPx } from '../units/index.js';
import type { CaretGeometry } from '../api/types.js';
import type { CaretStopEntry, LineEntry, ParagraphSpan, PositionIndex } from './positions.js';

export interface PagePoint {
  readonly x: Mp;
  readonly y: Mp;
}

export interface CaretHit {
  readonly pos: DocPos;
  readonly affinity: TextAffinity;
  readonly page: number;
}

export interface SheetOffset {
  readonly left: number;
  readonly top: number;
}

export const linesOnPage = (index: PositionIndex, page: number): readonly LineEntry[] =>
  index.linesOnPage(page);

export const stopsOfLine = (index: PositionIndex, line: LineEntry): readonly CaretStopEntry[] =>
  index.stopsOfLine(line);

const lineTop = (line: LineEntry): number => line.box.y as number;

const lineBottom = (line: LineEntry): number => (line.box.y as number) + (line.box.height as number);

const verticalDistance = (line: LineEntry, y: number): number => {
  const top = lineTop(line);
  const bottom = lineBottom(line);
  if (y < top) return top - y;
  if (y > bottom) return y - bottom;
  return 0;
};

const horizontalDistance = (line: LineEntry, x: number): number => {
  const left = line.box.x as number;
  const right = left + (line.box.width as number);
  if (x < left) return left - x;
  if (x > right) return x - right;
  return 0;
};

export const lineOfPoint = (
  index: PositionIndex,
  page: number,
  x: Mp,
  y: Mp,
): LineEntry | undefined => {
  const candidates: LineEntry[] = [];
  const vertical: number[] = [];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const line of linesOnPage(index, page)) {
    if (line.box.height === 0) continue;
    const distance = verticalDistance(line, y);
    candidates.push(line);
    vertical.push(distance);
    if (distance < bestDistance) bestDistance = distance;
  }

  let best: LineEntry | undefined;
  let bestHorizontal = Number.POSITIVE_INFINITY;
  for (let at = 0; at < candidates.length; at += 1) {
    if ((vertical[at] ?? 0) > bestDistance) continue;
    const line = candidates[at];
    if (line === undefined) continue;
    const distance = horizontalDistance(line, x);
    if (distance < bestHorizontal) {
      bestHorizontal = distance;
      best = line;
    }
  }
  return best;
};

export const affinityOfPoint = (line: LineEntry, y: Mp): TextAffinity => {
  const top = lineTop(line);
  const bottom = lineBottom(line);
  if (y <= top) return 'upstream';
  if (y >= bottom) return 'downstream';
  return y - top >= (bottom - top) / 2 ? 'downstream' : 'upstream';
};

export const stopOfPoint = (
  index: PositionIndex,
  line: LineEntry,
  x: Mp,
  affinity: TextAffinity,
): CaretStopEntry | undefined => {
  const stops = stopsOfLine(index, line);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (first === undefined || last === undefined) return index.stopAt(line.start, affinity);
  if (x <= first.x) return first;
  if (x >= last.x) return last;
  let previous = first;
  for (const stop of stops) {
    if (stop.x > x) {
      return x < (previous.x + stop.x) / 2 ? previous : stop;
    }
    previous = stop;
  }
  return last;
};

export const hitTestPage = (
  index: PositionIndex,
  page: number,
  point: PagePoint,
): CaretHit | undefined => {
  const line = lineOfPoint(index, page, point.x, point.y);
  if (line === undefined) return undefined;
  const affinity = affinityOfPoint(line, point.y);
  const stop = stopOfPoint(index, line, point.x, affinity);
  if (stop === undefined) return undefined;
  return { pos: stop.pos, affinity: stop.affinity, page };
};

export const clientToPage = (
  page: PageFragment,
  sheet: SheetOffset,
  clientX: number,
  clientY: number,
  zoom: number,
): PagePoint => ({
  x: mp((page.page.x as number) + (fromCssPx(clientX - sheet.left, zoom) as number)),
  y: mp((page.page.y as number) + (fromCssPx(clientY - sheet.top, zoom) as number)),
});

export const pageToViewport = (
  page: PageFragment,
  sheet: SheetOffset,
  x: Mp,
  y: Mp,
  zoom: number,
): SheetOffset => ({
  left: sheet.left + toCssPx(mp(x - page.page.x), zoom),
  top: sheet.top + toCssPx(mp(y - page.page.y), zoom),
});

export const caretEntry = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  page?: number | undefined,
): CaretStopEntry | undefined =>
  index.stopAt(index.clamp(pos), affinity, page);

export const caretGeometryOf = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  page?: number | undefined,
): CaretGeometry | undefined => {
  const stop = caretEntry(index, pos, affinity, page);
  if (stop === undefined) return undefined;
  return {
    pos: stop.pos,
    page: stop.page,
    x: stop.x,
    y: mp(stop.baselineY - stop.height),
    height: stop.height,
    affinity: stop.affinity,
  };
};

export interface VerticalMove {
  readonly pos: DocPos;
  readonly affinity: TextAffinity;
  readonly goalX: Mp;
}

interface PlacedLine {
  readonly line: LineEntry;
  readonly cell: CellRef | undefined;
}

const placedLinesOf = (
  index: PositionIndex,
  span: ParagraphSpan,
  page: number | undefined,
): readonly PlacedLine[] =>
  index
    .linesOfSpan(span, page)
    .filter((line) => (line.box.height as number) > 0)
    .map((line) => ({ line, cell: span.cell }));

const sameLine = (first: LineEntry, second: LineEntry): boolean =>
  first.blockId === second.blockId && first.lineId === second.lineId && first.page === second.page;

const sameCell = (first: CellRef | undefined, second: CellRef | undefined): boolean =>
  first === second ||
  (first !== undefined &&
    second !== undefined &&
    first.table === second.table &&
    first.row === second.row &&
    first.column === second.column);

const centreOf = (line: LineEntry): number =>
  (line.box.x as number) + (line.box.width as number) / 2;

const cellDistance = (
  index: PositionIndex,
  cell: CellRef,
  line: LineEntry,
  x: number,
): number => {
  for (const table of index.result.pages[line.page]?.tables ?? []) {
    if (table.table !== cell.table) continue;
    for (const row of table.rows) {
      if (row.row !== cell.row) continue;
      const box = row.cells.find((entry) => entry.column === cell.column)?.box;
      if (box === undefined) continue;
      const left = box.x as number;
      const right = left + (box.width as number);
      return x < left ? left - x : x > right ? x - right : 0;
    }
  }
  return Math.abs(centreOf(line) - x);
};

const enterRow = (
  index: PositionIndex,
  first: PlacedLine,
  span: ParagraphSpan,
  page: number | undefined,
  x: number,
  delta: 1 | -1,
): LineEntry => {
  const cell = first.cell;
  if (cell === undefined) return first.line;
  let best = first.line;
  let bestDistance = cellDistance(index, cell, first.line, x);
  let last: CellRef | undefined = cell;
  for (
    let at = span.index + delta;
    at >= 0 && at < index.paragraphs.length;
    at += delta
  ) {
    const other = index.paragraphs[at];
    if (other === undefined || other.story !== span.story) break;
    const ref = other.cell;
    if (ref === undefined) break;
    if (ref.table !== cell.table) continue;
    if (ref.row !== cell.row) break;
    if (sameCell(ref, last)) continue;
    last = ref;
    const lines = placedLinesOf(index, other, page);
    const candidate = delta > 0 ? lines[0] : lines[lines.length - 1];
    if (candidate === undefined) continue;
    const distance = cellDistance(index, ref, candidate.line, x);
    if (distance < bestDistance) {
      best = candidate.line;
      bestDistance = distance;
    }
  }
  return best;
};

const beside = (from: LineEntry, to: LineEntry, delta: 1 | -1): boolean => {
  if (from.page !== to.page) return false;
  return delta > 0 ? lineTop(to) < lineBottom(from) : lineBottom(to) > lineTop(from);
};

const verticalNeighbour = (
  index: PositionIndex,
  line: LineEntry,
  page: number | undefined,
  x: number,
  delta: 1 | -1,
): LineEntry | undefined => {
  const origin = index.paragraphAt(line.start);
  if (origin === undefined) return undefined;
  const own = placedLinesOf(index, origin, page);
  const at = own.findIndex((entry) => sameLine(entry.line, line));
  const within = own[at + delta];
  if (at >= 0 && within !== undefined) return within.line;
  for (
    let next = origin.index + delta;
    next >= 0 && next < index.paragraphs.length;
    next += delta
  ) {
    const span = index.paragraphs[next];
    if (span === undefined || span.story !== origin.story) return undefined;
    const lines = placedLinesOf(index, span, page);
    const candidate = delta > 0 ? lines[0] : lines[lines.length - 1];
    if (candidate === undefined) continue;
    if (sameCell(span.cell, origin.cell)) return candidate.line;
    if (origin.cell !== undefined && span.cell?.table === origin.cell.table) {
      const below = delta > 0 ? span.cell.row > origin.cell.row : span.cell.row < origin.cell.row;
      if (!below) continue;
    } else if (origin.cell !== undefined && beside(line, candidate.line, delta)) {
      continue;
    }
    return enterRow(index, candidate, span, page, x, delta);
  }
  return undefined;
};

const verticalFrom = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  goalX: Mp | undefined,
  delta: number,
  page?: number | undefined,
): VerticalMove | undefined => {
  const start = index.lineAt(index.clamp(pos), affinity, page);
  if (start === undefined) return undefined;
  const x = goalX ?? index.stopAt(index.clamp(pos), affinity, page)?.x ?? mp(0);
  const step: 1 | -1 = delta > 0 ? 1 : -1;
  let target = start;
  for (let moved = 0; moved < Math.abs(delta); moved += 1) {
    const next = verticalNeighbour(index, target, page, x, step);
    if (next === undefined) return undefined;
    target = next;
  }
  const stop = stopOfPoint(index, target, x, delta > 0 ? 'downstream' : 'upstream');
  if (stop === undefined) return undefined;
  return { pos: stop.pos, affinity: stop.affinity, goalX: x };
};

export const downFrom = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  goalX?: Mp,
  page?: number | undefined,
): VerticalMove | undefined => verticalFrom(index, pos, affinity, goalX, 1, page);

export const linesFrom = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  goalX: Mp | undefined,
  delta: number,
  page?: number | undefined,
): VerticalMove | undefined => verticalFrom(index, pos, affinity, goalX, delta, page);

export const upFrom = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
  goalX?: Mp,
  page?: number | undefined,
): VerticalMove | undefined => verticalFrom(index, pos, affinity, goalX, -1, page);

export const caretRectOf = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity,
): { readonly x: Mp; readonly top: Mp; readonly height: Mp } | undefined => {
  const geometry = caretGeometryOf(index, pos, affinity);
  if (geometry === undefined) return undefined;
  return { x: geometry.x, top: geometry.y, height: geometry.height };
};

export { docPos };
