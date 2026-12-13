import type {
  CellFragment,
  PageFragment,
  Rect,
  StoryId,
  TableFragment,
} from '../../layout/index.js';
import type { CaretHit, PagePoint } from '../caret.js';
import { affinityOfPoint, stopOfPoint } from '../caret.js';
import type { LineEntry, PositionIndex } from '../positions.js';

export interface CellHit {
  readonly table: TableFragment;
  readonly row: number;
  readonly cell: CellFragment;
}

const contains = (box: Rect, point: PagePoint): boolean =>
  point.x >= box.x &&
  point.x < box.x + box.width &&
  point.y >= box.y &&
  point.y < box.y + box.height;

const within = (line: Rect, box: Rect): boolean =>
  line.y + line.height / 2 >= box.y &&
  line.y + line.height / 2 <= box.y + box.height &&
  line.x >= box.x - 1 &&
  line.x <= box.x + box.width;

export const tablesOf = (
  page: PageFragment,
  story: StoryId,
  bodyStory: StoryId,
): readonly TableFragment[] => {
  if (story === bodyStory) return page.tables;
  if (page.header?.storyId === story) return page.header.tables;
  if (page.footer?.storyId === story) return page.footer.tables;
  return [];
};

export const cellAtPoint = (
  tables: readonly TableFragment[],
  point: PagePoint,
): CellHit | undefined => {
  let best: CellHit | undefined;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const table of tables) {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        if (cell.merge === 'continue' || !contains(cell.box, point)) continue;
        const area = cell.box.width * cell.box.height;
        if (area >= bestArea) continue;
        best = { table, row: row.row, cell };
        bestArea = area;
      }
    }
  }
  return best;
};

const gap = (from: number, size: number, at: number): number =>
  at < from ? from - at : at > from + size ? at - (from + size) : 0;

const nearestLine = (lines: readonly LineEntry[], point: PagePoint): LineEntry | undefined => {
  let best: LineEntry | undefined;
  let bestY = Number.POSITIVE_INFINITY;
  let bestX = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const dy = gap(line.box.y, line.box.height, point.y);
    const dx = gap(line.box.x, line.box.width, point.x);
    if (dy > bestY || (dy === bestY && dx >= bestX)) continue;
    best = line;
    bestY = dy;
    bestX = dx;
  }
  return best;
};

const inColumn = (
  page: PageFragment,
  lines: readonly LineEntry[],
  point: PagePoint,
): readonly LineEntry[] => {
  if (page.columnBoxes.length < 2) return lines;
  let best: Rect | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const box of page.columnBoxes) {
    const distance = gap(box.x, box.width, point.x);
    if (distance >= bestDistance) continue;
    best = box;
    bestDistance = distance;
  }
  if (best === undefined) return lines;
  const box = best;
  const own = lines.filter((line) => line.box.x >= box.x - 1 && line.box.x <= box.x + box.width);
  return own.length === 0 ? lines : own;
};

export const lineAtPoint = (
  index: PositionIndex,
  page: PageFragment,
  point: PagePoint,
  story: StoryId,
): LineEntry | undefined => {
  const lines = index
    .linesOnPage(page.index, story)
    .filter((line) => line.box.height > 0 && line.fragment.caretStops.length > 0);
  const body = index.stories[0]?.id ?? 'body';
  const cell = cellAtPoint(tablesOf(page, story, body), point);
  if (cell !== undefined) {
    const own = lines.filter((line) => within(line.box, cell.cell.box));
    const found = nearestLine(own, point);
    if (found !== undefined) return found;
  }
  return nearestLine(story === body ? inColumn(page, lines, point) : lines, point);
};

export const hitAt = (
  index: PositionIndex,
  page: PageFragment,
  point: PagePoint,
  story: StoryId,
): CaretHit | undefined => {
  const line = lineAtPoint(index, page, point, story);
  if (line === undefined) return undefined;
  const stop = stopOfPoint(index, line, point.x, affinityOfPoint(line, point.y));
  if (stop === undefined) return undefined;
  return { pos: stop.pos, affinity: stop.affinity, page: page.index };
};
