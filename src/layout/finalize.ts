import { mp, roundHalfEven } from '../units/index.js';
import type { Mp } from '../units/index.js';
import type { LaidLine } from './assembly.js';
import type { Atom } from './atoms.js';
import type { PageState, PaginateBlock, PlacedPiece } from './paginate.js';
import type { PlacedRow, PlacedTable } from './table-flow.js';
import { buildIndices } from './indices.js';
import type { LineNumbering, SectionVerticalAlignment } from './sections.js';
import type { LineRef } from './indices.js';
import { frozenMapOf } from './frozen-map.js';
import { tableFragmentsOf } from './table-fragments.js';
import type { PlacedAtom } from './line-geometry.js';
import { caretStopsOfPlaced, runsOfPlaced } from './line-geometry.js';
import { pageOrigins } from './page-geometry.js';
import type {
  AtomPlacement,
  BlockFragment,
  LineNumberMark,
  BorderSet,
  CaretStop,
  CellFragment,
  CellRef,
  DocPos,
  FragmentSplit,
  FootnoteAreaFragment,
  HeaderFooterFragment,
  LayoutDiagnostic,
  LayoutResult,
  LineFragment,
  LineMark,
  LineRun,
  PageFragment,
  Rect,
  RunPaint,
  StoryId,
  StoryLayout,
} from './types.js';
import { LAYOUT_RESULT_VERSION, docPos } from './types.js';
import { deepFreeze, deferKeys } from './freeze.js';
import { unchangedPagesOf } from './same-page.js';
import { emptyBorderSet } from './table-borders.js';

const EMPTY_PAGE_BORDERS = emptyBorderSet();

export interface PageHeaderFooter {
  readonly header: HeaderFooterFragment | undefined;
  readonly footer: HeaderFooterFragment | undefined;
  readonly footnotes: FootnoteAreaFragment | undefined;
}

export interface FinalizeInput {
  readonly blocks: readonly (PaginateBlock | undefined)[];
  readonly rows: readonly PlacedRow[];
  readonly tables: readonly PlacedTable[];
  readonly pieces: readonly PlacedPiece[];
  readonly pages: readonly PageState[];
  readonly paint: readonly RunPaint[];
  readonly diagnostics: readonly LayoutDiagnostic[];
  readonly hash: string;
  readonly storyId: StoryId;
  readonly storyKind: string;
  readonly blockCount: number;
  readonly headerFooters: readonly PageHeaderFooter[];
  readonly objectText: ReadonlyMap<string, readonly BlockFragment[]>;
  readonly flowWidth: Mp | undefined;
  readonly stories: readonly StoryLayout[];
  readonly lineIdBase: number;
  readonly marks: boolean;
  readonly pageBorders: ReadonlyMap<number, BorderSet>;
  readonly columnBoxes: ReadonlyMap<number, readonly Rect[]>;
  readonly lineNumbering: ReadonlyMap<number, LineNumbering | undefined>;
  readonly verticalAlignment: ReadonlyMap<number, SectionVerticalAlignment>;
}

const atomsOf = (
  placed: readonly PlacedAtom[],
  shift: Mp,
  base: number,
): readonly AtomPlacement[] =>
  placed.map((item) => {
    const atom = item.measured.atom;
    const placed = {
      atomId: atom.id,
      kind: atom.kind,
      paint: atom.paint,
      x: mp(item.x + shift),
      width: item.width,
      size: atom.face.size,
      object: atom.object,
      text: atom.text,
      source: {
        start: docPos((atom.source.start as number) + base),
        end: docPos((atom.source.end as number) + base),
      },
      level: atom.level,
    };
    // only a mirrored line resolves a direction, so the field is absent rather
    // than undefined everywhere else
    return item.rightToLeft === undefined ? placed : { ...placed, rightToLeft: item.rightToLeft };
  });

const lineEndOf = (line: LaidLine, fallback: DocPos, base: number): DocPos => {
  const last = line.placed[line.placed.length - 1];
  return last === undefined ? fallback : docPos((last.measured.atom.source.end as number) + base);
};

const cellKey = (table: number, row: number, column: number): string => `${table}:${row}:${column}`;

const MARK_KINDS: Readonly<Record<string, LineMark['kind']>> = {
  space: 'space',
  tab: 'tab',
  break: 'break',
};

const lineEndOfPlaced = (line: LaidLine): Mp => {
  const last = line.placed[line.placed.length - 1];
  return last === undefined ? line.textOrigin : mp(last.x + last.width);
};

const marksOfPlaced = (
  line: LaidLine,
  baselineY: Mp,
  lastOfBlock: boolean,
): readonly LineMark[] => {
  const marks: LineMark[] = [];
  for (const item of line.placed) {
    const atom = item.measured.atom;
    const kind = MARK_KINDS[atom.kind];
    if (kind === undefined) continue;
    marks.push({ kind, x: item.x, width: item.width, baselineY });
  }
  if (!lastOfBlock) return marks;
  const tail = lineEndOfPlaced(line);
  marks.push({ kind: 'paragraph', x: tail, width: mp(0), baselineY });
  return marks;
};

export interface BlockFragmentRequest {
  readonly block: PaginateBlock;
  readonly id: number;
  readonly page: number;
  readonly column: number;
  readonly x: Mp;
  readonly width: Mp;
  readonly boxTop: Mp;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly split: FragmentSplit;
  readonly cell: CellRef | undefined;
  readonly lineIdStart: number;
  readonly collect: boolean;
  readonly marks: boolean;
}

export interface FragmentOrigin {
  readonly lines: readonly LaidLine[];
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly shift: Mp;
  readonly decoration: object;
  readonly base: BlockFragment | undefined;
}

const origins = new WeakMap<BlockFragment, FragmentOrigin>();
const lineRefs = new WeakMap<BlockFragment, () => readonly LineRef[]>();

export const originOfFragment = (fragment: BlockFragment): FragmentOrigin | undefined =>
  origins.get(fragment);

const LINE_KEYS: ReadonlySet<string> = new Set(['lines']);

const topAndBottomAnchors = new WeakMap<readonly LaidLine[], boolean>();

const hasTopAndBottom = (lines: readonly LaidLine[]): boolean => {
  const known = topAndBottomAnchors.get(lines);
  if (known !== undefined) return known;
  const found = lines.some((line) =>
    line.placed.some((item) => {
      const anchor = item.measured.atom.object?.anchor;
      return anchor !== undefined && anchor.wrap === 'topAndBottom' && anchor.vertical === 'paragraph';
    }),
  );
  topAndBottomAnchors.set(lines, found);
  return found;
};

const bandsOf = (request: BlockFragmentRequest): readonly Rect[] => {
  const lines = request.block.lines;
  if (!hasTopAndBottom(lines)) return [];
  const bands: Rect[] = [];
  for (const line of lines) {
    for (const item of line.placed) {
      const object = item.measured.atom.object;
      const anchor = object?.anchor;
      if (object === undefined || anchor === undefined || anchor.wrap !== 'topAndBottom') continue;
      if (anchor.vertical !== 'paragraph') continue;
      bands.push({
        x: request.x,
        y: mp(request.boxTop + anchor.y),
        width: request.width,
        height: object.height,
      });
    }
  }
  return bands;
};

const mirroredPlacement = (line: LaidLine): readonly PlacedAtom[] => {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const item of line.placed) {
    min = Math.min(min, item.x as number);
    max = Math.max(max, (item.x as number) + (item.width as number));
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return line.placed;

  const groups: { readonly atoms: PlacedAtom[]; readonly rtl: boolean; width: number }[] = [];
  let rtl = true;
  for (let index = 0; index < line.placed.length; index += 1) {
    const item = line.placed[index];
    if (item === undefined) continue;
    const direction = resolvedDirection(line.placed, index, rtl);
    if (direction !== undefined) rtl = direction;
    const current = groups[groups.length - 1];
    if (current === undefined || current.rtl !== rtl) {
      groups.push({ atoms: [item], rtl, width: item.width as number });
      continue;
    }
    current.atoms.push(item);
    current.width += item.width as number;
  }

  const out: PlacedAtom[] = [];
  let cursor = max;
  for (const group of groups) {
    const start = cursor - group.width;
    if (group.rtl) {
      let at = cursor;
      for (const item of group.atoms) {
        at -= item.width as number;
        out.push({
          measured: {
            ...item.measured,
            offsets: item.measured.offsets.map((offset) =>
              mp((item.width as number) - (offset as number)),
            ),
          },
          x: mp(at),
          width: item.width,
          rightToLeft: true,
        });
      }
    } else {
      let at = start;
      for (const item of group.atoms) {
        out.push({ measured: item.measured, x: mp(at), width: item.width, rightToLeft: false });
        at += item.width as number;
      }
    }
    cursor = start;
  }
  return out;
};

interface LineTops {
  readonly tops: readonly Mp[];
  readonly bottom: Mp;
  readonly count: number;
}

const lineTopsOf = (request: BlockFragmentRequest): LineTops => {
  const bands = bandsOf(request);
  const tops: Mp[] = [];
  let y = request.boxTop;
  let count = 0;
  for (let index = request.lineStart; index < request.lineEnd; index += 1) {
    const geometry = request.block.lines[index]?.geometry;
    if (geometry === undefined) {
      tops.push(y);
      continue;
    }
    count += 1;
    if (bands.length > 0) {
      const lineBottom = mp(y + geometry.height);
      let pushed = y;
      for (const band of bands) {
        const bottom = mp(band.y + band.height);
        if (bottom <= pushed || band.y >= lineBottom || band.width < geometry.width) continue;
        pushed = bottom;
      }
      y = pushed;
    }
    tops.push(y);
    y = mp(y + geometry.height);
  }
  return { tops, bottom: y, count };
};

interface BuiltLines {
  readonly lines: readonly LineFragment[];
  readonly refs: readonly LineRef[];
}

const buildLines = (request: BlockFragmentRequest, tops: readonly Mp[]): BuiltLines => {
  const block = request.block;
  const base = block.docRange.start as number;
  const shift = mp(request.x - block.originX);
  const mirrored = block.format.direction === 'rtl';
  const limit = mp(request.x + request.width);
  const lines: LineFragment[] = [];
  const refs: LineRef[] = [];
  let lineId = request.lineIdStart;

  const heldInside = (stop: CaretStop): CaretStop =>
    stop.x <= request.x || stop.x >= limit
      ? { ...stop, x: mp(Math.min(Math.max(stop.x, request.x), limit)) }
      : stop;
  const shifted = (run: LineRun): LineRun => (shift === 0 ? run : { ...run, x: mp(run.x + shift) });

  for (let index = request.lineStart; index < request.lineEnd; index += 1) {
    const line = block.lines[index];
    if (line === undefined) continue;
    const y = tops[index - request.lineStart] ?? request.boxTop;
    const geometry = line.geometry;
    const baselineY = mp(y + geometry.aboveBaseline);
    const last = index === block.lines.length - 1;
    const end = lineEndOf(line, docPos((block.docRange.end as number) - 1), base);
    const placed = mirrored ? mirroredPlacement(line) : line.placed;
    const rawStops = request.collect
      ? caretStopsOfPlaced(
          placed,
          baselineY,
          end,
          !last || line.breakAfter !== 'none',
          mp(line.textOrigin + shift),
          base,
        )
      : [];
    const marks = request.marks
      ? marksOfPlaced(line, baselineY, last).map((mark) =>
          shift === 0 ? mark : { ...mark, x: mp(mark.x + shift) },
        )
      : [];
    const stops = request.cell === undefined ? rawStops : rawStops.map(heldInside);
    const runs = [...runsOfPlaced(line.prefix, base), ...runsOfPlaced(placed, base)].map(shifted);
    lines.push({
      id: lineId,
      box: { x: request.x, y, width: geometry.width, height: geometry.height },
      baselineY,
      ascent: geometry.aboveBaseline,
      descent: geometry.belowBaseline,
      lineHeight: geometry.height,
      atoms: atomsOf(placed, shift, base),
      runs,
      caretStops: stops,
      justified: line.justified,
      bidiLevels: [],
      breakAfter: line.breakAfter,
      marks,
    });
    lineId += 1;
    if (!request.collect) continue;
    const first = runs[0];
    const firstAtom = line.placed[0];
    refs.push({
      start:
        firstAtom === undefined
          ? end
          : docPos((firstAtom.measured.atom.source.start as number) + base),
      end,
      page: request.page,
      block: request.id,
      line: index,
      paint: first?.paint ?? 0,
      x: first?.x ?? request.x,
      baselineY,
      caretStops: stops,
    });
  }
  return { lines, refs };
};

export interface BlockFragmentResult {
  readonly fragment: BlockFragment;
  readonly nextLineId: number;
}

export const blockFragmentOf = (request: BlockFragmentRequest): BlockFragmentResult => {
  const block = request.block;
  const placedTops = lineTopsOf(request);
  let built: BuiltLines | undefined;
  const build = (): BuiltLines => {
    if (built === undefined) {
      const created = buildLines(request, placedTops.tops);
      deepFreeze(created.lines);
      built = created;
    }
    return built;
  };
  const fragment: BlockFragment = {
    id: request.id,
    kind: 'paragraph',
    box: {
      x: request.x,
      y: request.boxTop,
      width: request.width,
      height: mp(placedTops.bottom - request.boxTop),
    },
    page: request.page,
    column: request.column,
    docRange: block.docRange,
    split: request.split,
    get lines(): readonly LineFragment[] {
      return build().lines;
    },
    borders: block.format.borders,
    shading: block.format.shading,
    cell: request.cell,
  };
  deferKeys(fragment, LINE_KEYS);
  origins.set(fragment, {
    lines: block.lines,
    lineStart: request.lineStart,
    lineEnd: request.lineEnd,
    shift: mp(request.x - block.originX),
    decoration: block.format,
    base: undefined,
  });
  if (request.collect) lineRefs.set(fragment, () => build().refs);
  return { fragment, nextLineId: request.lineIdStart + placedTops.count };
};

export const lineCountOf = (fragment: BlockFragment): number => {
  const origin = origins.get(fragment);
  return origin === undefined ? fragment.lines.length : origin.lineEnd - origin.lineStart;
};

export interface FragmentMove {
  readonly dy: Mp;
  readonly id: number;
  readonly page: number;
  readonly lineId: number;
}

export const movedFragment = (source: BlockFragment, move: FragmentMove): BlockFragment => {
  const { dy } = move;
  let built: readonly LineFragment[] | undefined;
  const build = (): readonly LineFragment[] =>
    deepFreeze(
      source.lines.map(
        (line, at): LineFragment => ({
          ...line,
          id: move.lineId - at,
          box: { ...line.box, y: mp(line.box.y + dy) },
          baselineY: mp(line.baselineY + dy),
          caretStops: line.caretStops.map((stop) => ({
            ...stop,
            baselineY: mp(stop.baselineY + dy),
          })),
          marks: line.marks.map((mark) => ({ ...mark, baselineY: mp(mark.baselineY + dy) })),
        }),
      ),
    );
  const fragment: BlockFragment = {
    id: move.id,
    kind: source.kind,
    box: { ...source.box, y: mp(source.box.y + dy) },
    page: move.page,
    column: source.column,
    docRange: source.docRange,
    split: source.split,
    get lines(): readonly LineFragment[] {
      built ??= build();
      return built;
    },
    borders: source.borders,
    shading: source.shading,
    cell: source.cell,
  };
  deferKeys(fragment, LINE_KEYS);
  const origin = origins.get(source);
  if (origin !== undefined) origins.set(fragment, { ...origin, base: source });
  return fragment;
};

export const STRONG_RTL = /[\u0590-\u05ff\u0600-\u06ff\u0700-\u074f\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufdff\ufdf0-\ufeff]/;
export const STRONG_LTR = /[A-Za-z\u00c0-\u024f\u0370-\u058f]/;

// a character with no direction of its own takes the one around it, and when
// its neighbours disagree it takes the paragraph's, which is the rule that puts
// a full stop after a number on the left of it in right to left text
const resolvedDirection = (
  placed: readonly PlacedAtom[],
  index: number,
  previous: boolean,
): boolean | undefined => {
  const item = placed[index];
  if (item === undefined) return undefined;
  const own = directionOfAtom(item.measured.atom);
  if (own !== undefined) return own;
  for (let ahead = index + 1; ahead < placed.length; ahead += 1) {
    const next = placed[ahead];
    if (next === undefined) break;
    const following = directionOfAtom(next.measured.atom);
    if (following === undefined) continue;
    return following === previous ? previous : true;
  }
  return undefined;
};

const directionOfAtom = (atom: Atom): boolean | undefined => {
  const text = atom.text;
  if (text === '') return undefined;
  if (STRONG_RTL.test(text)) return true;
  if (STRONG_LTR.test(text)) return false;
  if (/[0-9]/.test(text)) return false;
  return undefined;
};

const shiftRect = (rect: Rect, delta: Mp): Rect =>
  delta === 0 ? rect : { ...rect, y: mp(rect.y + delta) };

const shiftRow = (row: PlacedRow, delta: Mp): PlacedRow =>
  delta === 0
    ? row
    : {
        ...row,
        box: shiftRect(row.box, delta),
        cells: row.cells.map((cell) => ({
          ...cell,
          box: shiftRect(cell.box, delta),
          contentBox: shiftRect(cell.contentBox, delta),
          clip: cell.clip === undefined ? undefined : shiftRect(cell.clip, delta),
        })),
      };

const blockHeightOf = (block: PaginateBlock | undefined, piece: PlacedPiece): Mp => {
  if (block === undefined) return mp(0);
  let total = piece.spaceBefore as number;
  for (let index = piece.lineStart; index < piece.lineEnd; index += 1) {
    total += block.lines[index]?.geometry.height ?? 0;
  }
  if (piece.split === 'end' || piece.split === 'whole') {
    total += block.format.spaceAfter as number;
  }
  return mp(total);
};

interface VerticalShift {
  readonly pieces: readonly Mp[];
  readonly rows: readonly Mp[];
  readonly moved: boolean;
};

const stillShift = (pieces: number, rows: number): VerticalShift => ({
  pieces: Array.from({ length: pieces }, () => mp(0)),
  rows: Array.from({ length: rows }, () => mp(0)),
  moved: false,
});

const columnIndexAt = (columns: readonly Rect[], x: number, width: number): number => {
  const centre = x + width / 2;
  for (let index = 0; index < columns.length; index += 1) {
    const box = columns[index] as Rect;
    if (centre >= (box.x as number) && centre <= ((box.x as number) + (box.width as number))) {
      return index;
    }
  }
  return 0;
};

const verticalShiftOf = (
  alignment: SectionVerticalAlignment,
  page: PageState,
  columns: readonly Rect[],
  pieces: readonly PlacedPiece[],
  rows: readonly PlacedRow[],
  blocks: readonly (PaginateBlock | undefined)[],
): VerticalShift => {
  const pieceCount = pieces.length;
  const rowCount = rows.length;
  if (alignment === 'top') return stillShift(pieceCount, rowCount);

  const columnOfPiece = (index: number): number => {
    const column = (pieces[index] as PlacedPiece).column;
    return column >= 0 && column < columns.length ? column : 0;
  };
  const columnOfRow = (index: number): number => {
    const row = rows[index] as PlacedRow;
    return columnIndexAt(columns, row.box.x as number, row.box.width as number);
  };

  const tops = columns.map(() => Number.POSITIVE_INFINITY);
  const bottoms = columns.map(() => Number.NEGATIVE_INFINITY);
  for (let index = 0; index < pieceCount; index += 1) {
    const column = columnOfPiece(index);
    const piece = pieces[index] as PlacedPiece;
    const height = blockHeightOf(blocks[piece.block], piece);
    tops[column] = Math.min(tops[column] as number, piece.boxTop as number);
    bottoms[column] = Math.max(
      bottoms[column] as number,
      (piece.boxTop as number) + (height as number),
    );
  }
  const roomOf = (column: number): Mp => {
    const top = tops[column] as number;
    const bottom = bottoms[column] as number;
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) return mp(0);
    const box = columns[column] ?? page.contentBox;
    const room = mp((box.height as number) - (bottom - top));
    return room > 0 ? room : mp(0);
  };

  const pieceOffsets = pieces.map(() => mp(0));
  const rowOffsets = rows.map(() => mp(0));

  if (alignment === 'both') {
    const items: {
      readonly column: number;
      readonly top: number;
      readonly piece: number | undefined;
      readonly row: number | undefined;
    }[] = [];
    for (let index = 0; index < pieceCount; index += 1) {
      if ((pieces[index] as PlacedPiece).cell !== undefined) continue;
      items.push({
        column: columnOfPiece(index),
        top: (pieces[index] as PlacedPiece).boxTop as number,
        piece: index,
        row: undefined,
      });
    }
    for (let index = 0; index < rowCount; index += 1) {
      items.push({
        column: columnOfRow(index),
        top: (rows[index] as PlacedRow).box.y as number,
        piece: undefined,
        row: index,
      });
    }
    const byColumn = new Map<number, typeof items>();
    for (const item of items) {
      const list = byColumn.get(item.column);
      if (list === undefined) byColumn.set(item.column, [item]);
      else list.push(item);
    }
    const rowOffsetOf = new Map<string, Mp>();
    for (const [column, list] of byColumn) {
      list.sort((left, right) => left.top - right.top);
      const room = roomOf(column);
      if (list.length < 2 || room <= 0) continue;
      const gaps = list.length - 1;
      for (let index = 0; index < list.length; index += 1) {
        const offset = mp(Math.round((index * (room as number)) / gaps));
        const item = list[index];
        if (item === undefined) continue;
        if (item.piece !== undefined) pieceOffsets[item.piece] = offset;
        if (item.row !== undefined) {
          const row = rows[item.row] as PlacedRow;
          rowOffsets[item.row] = offset;
          rowOffsetOf.set(`${String(row.table)}:${String(row.row)}`, offset);
        }
      }
    }
    pieces.forEach((piece, index) => {
      if (piece.cell === undefined) return;
      pieceOffsets[index] =
        rowOffsetOf.get(`${String(piece.cell.table)}:${String(piece.cell.row)}`) ?? mp(0);
    });
    const moved = pieceOffsets.some((offset) => offset !== 0);
    return { pieces: pieceOffsets, rows: rowOffsets, moved };
  }

  const drops = columns.map((_box, column) => {
    const room = roomOf(column);
    if (room <= 0) return mp(0);
    return alignment === 'center' ? mp(roundHalfEven(room / 2)) : room;
  });
  pieces.forEach((_piece, index) => {
    pieceOffsets[index] = drops[columnOfPiece(index)] ?? mp(0);
  });
  rows.forEach((_row, index) => {
    rowOffsets[index] = drops[columnOfRow(index)] ?? mp(0);
  });
  return { pieces: pieceOffsets, rows: rowOffsets, moved: drops.some((drop) => drop !== 0) };
};

const lineNumbersFor = (
  page: PageState,
  blocks: readonly BlockFragment[],
  numbering: LineNumbering | undefined,
): readonly LineNumberMark[] => {
  if (numbering === undefined || numbering.countBy < 1) return [];
  const marks: LineNumberMark[] = [];
  let lines = 0;
  for (const block of blocks) {
    for (const line of block.lines) {
      lines += 1;
      if ((lines - 1) % numbering.countBy !== 0) continue;
      const paint = line.runs[0]?.paint;
      if (paint === undefined) continue;
      marks.push({
        lineId: line.id,
        number: numbering.start + Math.floor((lines - 1) / numbering.countBy),
        x: mp(page.contentBox.x - numbering.distance),
        baselineY: line.baselineY,
        paint,
      });
    }
  }
  return marks;
};

const groupByPage = <T extends { readonly page: number }>(
  items: readonly T[],
): ReadonlyMap<number, readonly T[]> => {
  const out = new Map<number, T[]>();
  for (const item of items) {
    const list = out.get(item.page);
    if (list === undefined) out.set(item.page, [item]);
    else list.push(item);
  }
  return out;
};

const flowedHeight = (page: PageState, blocks: readonly BlockFragment[]): Mp => {
  let bottom = page.contentBox.y as number;
  for (const block of blocks) {
    bottom = Math.max(bottom, (block.box.y + block.box.height) as number);
  }
  return mp(Math.max(1, Math.round(bottom - (page.contentBox.y as number))));
};

const flowedPage = (page: PageState, width: Mp, blocks: readonly BlockFragment[]): Rect => ({
  x: page.page.x,
  y: page.page.y,
  width,
  height: flowedHeight(page, blocks),
});

export const finalize = (input: FinalizeInput): LayoutResult => {
  const collected: BlockFragment[] = [];
  const pages: PageFragment[] = [];
  const piecesByPage = groupByPage(input.pieces);
  const rowsByPage = groupByPage(input.rows);

  const tableById = new Map<number, PlacedTable>();
  const tableOrder = new Map<number, number>();
  for (const table of input.tables) {
    tableById.set(table.table, table);
    tableOrder.set(table.table, tableOrder.size);
  }
  const orderOf = (id: number): number => tableOrder.get(id) ?? Number.MAX_SAFE_INTEGER;
  const firstPageOf = new Map<number, number>();
  const origins = pageOrigins(input.pages);
  let lineId = input.lineIdBase;

  for (const page of input.pages) {
    const alignment = input.verticalAlignment.get(page.section) ?? 'top';
    const unshiftedPieces = piecesByPage.get(page.index) ?? [];
    const unshiftedRows = rowsByPage.get(page.index) ?? [];
    const shift = verticalShiftOf(
      alignment,
      page,
      input.columnBoxes.get(page.section) ?? [page.contentBox],
      unshiftedPieces,
      unshiftedRows,
      input.blocks,
    );
    const pagePieces = shift.moved
      ? unshiftedPieces.map((piece, index) => ({
          ...piece,
          boxTop: mp(piece.boxTop + (shift.pieces[index] ?? mp(0))),
        }))
      : unshiftedPieces;
    const pageRows = shift.moved
      ? unshiftedRows.map((row, index) => shiftRow(row, shift.rows[index] ?? mp(0)))
      : unshiftedRows;
    const cellFragments = new Map<string, CellFragment>();
    for (const row of pageRows) {
      for (const cell of row.cells) {
        cellFragments.set(cellKey(row.table, row.row, cell.column), cell);
      }
    }

    const blocks: BlockFragment[] = [];

    for (const piece of pagePieces) {
      const block = input.blocks[piece.block];
      if (block === undefined) continue;
      const container = piece.cell === undefined
        ? undefined
        : cellFragments.get(cellKey(piece.cell.table, piece.cell.row, piece.cell.column));
      const column =
        (input.columnBoxes.get(page.section) ?? [page.contentBox])[piece.column] ?? page.contentBox;
      const x = container === undefined ? column.x : container.contentBox.x;
      const width = container === undefined ? column.width : container.contentBox.width;
      const result = blockFragmentOf({
        block,
        id: piece.block,
        page: page.index,
        column: piece.column,
        x,
        width,
        boxTop: piece.boxTop,
        lineStart: piece.lineStart,
        lineEnd: piece.lineEnd,
        split: piece.split,
        cell: piece.cell,
        lineIdStart: lineId,
        collect: !piece.repeat,
        marks: input.marks,
      });
      if (!piece.repeat) collected.push(result.fragment);
      lineId = result.nextLineId;
      blocks.push(result.fragment);
    }

    const tables = tableFragmentsOf(
      pageRows,
      tableById,
      (id) => {
        const seen = firstPageOf.get(id);
        if (seen === undefined) firstPageOf.set(id, page.index);
        return seen !== undefined && seen !== page.index;
      },
      orderOf,
    );

    const regions = input.headerFooters[page.index];
    pages.push({
      index: page.index,
      kind: page.kind,
      page: input.flowWidth === undefined ? page.page : flowedPage(page, input.flowWidth, blocks),
      contentBox:
        input.flowWidth === undefined
          ? page.contentBox
          : { ...page.contentBox, height: flowedHeight(page, blocks) },
      origin: origins[pages.length] ?? { x: mp(0), y: mp(0) },
      footnotes: regions?.footnotes,
      column: page.column,
      columnBoxes: input.columnBoxes.get(page.section) ?? [page.contentBox],
      section: page.section,
      header: regions?.header,
      footer: regions?.footer,
      blocks,
      tables,
      lineNumbers: lineNumbersFor(page, blocks, input.lineNumbering.get(page.section)),
      pageBorders: input.pageBorders.get(page.section) ?? EMPTY_PAGE_BORDERS,
    });
  }

  const stories = frozenMapOf<StoryId, StoryLayout>([
    [
      input.storyId,
      {
        id: input.storyId,
        kind: input.storyKind,
        laidOut: true,
        blockCount: input.blockCount,
      },
    ],
    ...input.stories.map(
      (story): readonly [StoryId, StoryLayout] => [story.id, story],
    ),
  ]);

  const result: LayoutResult = {
    version: LAYOUT_RESULT_VERSION,
    documentHash: input.hash,
    pages,
    stories,
    paint: input.paint,
    objectText: input.objectText,
    indices: buildIndices({
      lines: () => collected.flatMap((fragment) => lineRefs.get(fragment)?.() ?? []),
      pageCount: pages.length,
    }),
    diagnostics: input.diagnostics,
    unchangedSince: (previous) => unchangedPagesOf(previous, result),
  };
  return deepFreeze(result);
};
