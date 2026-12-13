import type { DocPos, StoryId, TableFragment } from '../../layout/index.js';
import type { Mp } from '../../units/index.js';
import { mp } from '../../units/index.js';
import type { PositionIndex } from '../positions.js';
import type { CellBlock, SelectionScope } from '../scope.js';
import { scopeOf } from '../scope.js';
import { unitsIn } from '../removal.js';
import type { EditSelection } from '../selection.js';
import type { EditSession } from '../session.js';
import { isWElement } from '../../model/index.js';
import type { Geometry, PageView, SurfacePoint } from './geometry.js';
import { lineXAt } from './geometry.js';
import { tablesOf } from './hit.js';
import { caretBoxOf } from './caret-box.js';

export interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export const styleOf = (node: HTMLElement, values: Readonly<Record<string, string>>): void => {
  for (const [name, value] of Object.entries(values)) node.style.setProperty(name, value);
};

export const px = (value: number): string => `${String(Math.round(value * 100) / 100)}px`;

const LINE_END_PX = 5;
const BLINK_MS = 530;
const REST_MS = 600;
const CARET_WIDTH_PX = 2;
const ITALIC_SLANT_DEGREES = -11;

export interface CaretLayer {
  readonly element: HTMLElement;
  show(box: PixelBox, italic: boolean): void;
  hide(): void;
  setFocused(focused: boolean): void;
  restart(): void;
  dispose(): void;
}

export const createCaretLayer = (owner: Document): CaretLayer => {
  const element = owner.createElement('div');
  element.className = 'docier-caret';
  styleOf(element, {
    position: 'absolute',
    display: 'none',
    'background-color': 'var(--docier-caret, #111111)',
    'pointer-events': 'none',
    'transform-origin': '50% 100%',
  });
  const still = owner.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const blink =
    still || typeof element.animate !== 'function'
      ? undefined
      : element.animate(
          [
            { opacity: 1, offset: 0 },
            { opacity: 0, offset: 0 },
            { opacity: 0, offset: 0.5 },
            { opacity: 1, offset: 0.5 },
            { opacity: 1, offset: 1 },
          ],
          { duration: BLINK_MS * 2, delay: REST_MS, iterations: Number.POSITIVE_INFINITY },
        );
  blink?.cancel();
  let focused = false;
  let shown = false;

  const restart = (): void => {
    if (blink === undefined) return;
    blink.cancel();
    if (focused && shown) blink.play();
  };

  return {
    element,
    show: (box, italic) => {
      shown = true;
      styleOf(element, {
        display: 'block',
        left: px(box.left - CARET_WIDTH_PX / 2),
        top: px(box.top),
        width: px(CARET_WIDTH_PX),
        height: px(Math.max(8, box.height)),
        transform: italic ? `skewX(${String(ITALIC_SLANT_DEGREES)}deg)` : 'none',
      });
    },
    hide: () => {
      shown = false;
      element.style.display = 'none';
      blink?.cancel();
    },
    setFocused: (next) => {
      focused = next;
      element.style.opacity = next ? '1' : '0.35';
      element.setAttribute('data-docier-focused', next ? 'true' : 'false');
      restart();
    },
    restart,
    dispose: () => {
      blink?.cancel();
      element.remove();
    },
  };
};

interface PageRange {
  readonly from: number;
  readonly to: number;
}

const textBoxes = (
  index: PositionIndex,
  geometry: Geometry,
  page: PageView,
  story: StoryId,
  start: DocPos,
  end: DocPos,
  skip: (pos: DocPos) => boolean,
): readonly PixelBox[] => {
  const out: PixelBox[] = [];
  for (const line of index.linesOnPage(page.index, story)) {
    if (line.end < start || line.start > end || line.box.height <= 0) continue;
    if (line.fragment.caretStops.length === 0 || skip(line.start)) continue;
    const from = lineXAt(index, line, start, 'downstream');
    const to = lineXAt(index, line, end, 'upstream');
    const left = Math.min(from, to);
    const right = Math.max(from, to);
    const beyond = end > line.end;
    const width = geometry.px(mp(right - left)) + (beyond ? LINE_END_PX : 0);
    if (width <= 0) continue;
    const corner = geometry.place(page, mp(left), line.box.y);
    out.push({ ...corner, width, height: geometry.px(line.box.height) });
  }
  return out;
};

const cellBoxes = (
  geometry: Geometry,
  page: PageView,
  tables: readonly TableFragment[],
  block: CellBlock,
): readonly PixelBox[] => {
  const out: PixelBox[] = [];
  const covered = new Set(
    block.cells.map((entry) => `${String(entry.row)}:${String(entry.column)}`),
  );
  for (const table of tables) {
    if (table.table !== block.tableId) continue;
    for (const row of table.rows) {
      for (const cell of row.cells) {
        if (cell.merge === 'continue' || !covered.has(`${String(row.row)}:${String(cell.column)}`)) {
          continue;
        }
        const corner = geometry.place(page, cell.box.x, cell.box.y);
        out.push({
          ...corner,
          width: geometry.px(cell.box.width),
          height: geometry.px(cell.box.height),
        });
      }
    }
  }
  return out;
};

const rowBoxes = (
  geometry: Geometry,
  page: PageView,
  tables: readonly TableFragment[],
  rows: ReadonlyMap<number, ReadonlySet<number>>,
): readonly PixelBox[] => {
  const out: PixelBox[] = [];
  for (const table of tables) {
    const wanted = rows.get(table.table);
    if (wanted === undefined) continue;
    for (const row of table.rows) {
      if (!wanted.has(row.row)) continue;
      const corner = geometry.place(page, row.box.x, row.box.y);
      out.push({ ...corner, width: geometry.px(row.box.width), height: geometry.px(row.box.height) });
    }
  }
  return out;
};

const coveredRows = (
  session: EditSession,
  scope: SelectionScope,
): ReadonlyMap<number, ReadonlySet<number>> => {
  const out = new Map<number, Set<number>>();
  if (scope.kind !== 'mixed') return out;
  for (const unit of unitsIn(session, scope.range)) {
    if (unit.table === undefined || unit.slot.cell === undefined) continue;
    const all = unit.table.children.filter(
      (child) => child.kind === 'element' && isWElement(child, 'tr'),
    );
    out.set(unit.slot.cell.table, new Set(unit.rows.map((row) => all.indexOf(row))));
  }
  return out;
};

export const selectionBoxes = (
  session: EditSession,
  selection: EditSelection,
  geometry: Geometry,
  range: PageRange,
): readonly PixelBox[] => {
  const index = session.index;
  const scope = scopeOf(session, selection);
  if (scope.kind === 'caret') return [];
  const story = index.storyAt(selection.anchor);
  if (story === undefined) return [];
  const body = index.stories[0]?.id ?? 'body';
  const rows = coveredRows(session, scope);
  const inCoveredRow = (pos: DocPos): boolean => {
    const cell = index.paragraphAt(pos)?.cell;
    return cell !== undefined && rows.size > 0;
  };
  const out: PixelBox[] = [];
  const pages = geometry.pages();
  for (let at = range.from; at <= range.to; at += 1) {
    const page = pages[at];
    if (page === undefined) continue;
    if (story.id !== body && selection.page !== undefined && selection.page !== page.index) continue;
    const tables = tablesOf(page.fragment, story.id, body);
    if (scope.kind === 'cells') {
      out.push(...cellBoxes(geometry, page, tables, scope.block));
      continue;
    }
    out.push(...rowBoxes(geometry, page, tables, rows));
    out.push(
      ...textBoxes(index, geometry, page, story.id, scope.range.start, scope.range.end, inCoveredRow),
    );
  }
  return out;
};

export interface PlacedCaret {
  readonly page: PageView;
  readonly box: PixelBox;
  readonly italic: boolean;
}

export const placedCaret = (
  session: EditSession,
  geometry: Geometry,
  pos: DocPos,
  affinity: EditSelection['affinity'],
  page: number | undefined,
): PlacedCaret | undefined => {
  const index = session.index;
  const stop = index.stopAt(index.clamp(pos), affinity, page) ?? index.stopAt(index.documentStart, 'downstream');
  if (stop === undefined) return undefined;
  const view = geometry.page(stop.page);
  if (view === undefined) return undefined;
  const caret = caretBoxOf(index, stop);
  const corner: SurfacePoint = geometry.place(view, caret.x, caret.y);
  return {
    page: view,
    box: { ...corner, width: 0, height: geometry.px(caret.height as Mp) },
    italic: caret.italic,
  };
};
