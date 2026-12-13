import type {
  BlockFragment,
  BorderSet,
  FootnoteAreaFragment,
  HeaderFooterFragment,
  LayoutResult,
  PageFragment,
  Rect,
  Shading,
  TableFragment,
} from './types.js';
import { originOfFragment } from './finalize.js';

type Same<T> = (left: T, right: T) => boolean;

const sameList = <T>(left: readonly T[], right: readonly T[], same: Same<T>): boolean => {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined || !same(a, b)) return false;
  }
  return true;
};

const sameOptional = <T>(left: T | undefined, right: T | undefined, same: Same<T>): boolean =>
  left === right || (left !== undefined && right !== undefined && same(left, right));

const sameRect = (left: Rect, right: Rect): boolean =>
  left === right ||
  (left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height);

const sameBorders = (left: BorderSet, right: BorderSet): boolean => {
  if (left === right) return true;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const a = left[side];
    const b = right[side];
    if (a === b) continue;
    if (a === undefined || b === undefined) return false;
    if (a.style !== b.style || a.width !== b.width || a.color !== b.color || a.space !== b.space) {
      return false;
    }
  }
  return true;
};

const sameShading = (left: Shading, right: Shading): boolean =>
  left.fill === right.fill && left.pattern === right.pattern && left.color === right.color;

const sameBlock = (left: BlockFragment, right: BlockFragment): boolean => {
  if (left === right) return true;
  const a = originOfFragment(left);
  const b = originOfFragment(right);
  if (a === undefined || b === undefined) return false;
  return (
    a.lines === b.lines &&
    a.lineStart === b.lineStart &&
    a.lineEnd === b.lineEnd &&
    a.shift === b.shift &&
    (left.cell === undefined) === (right.cell === undefined) &&
    sameRect(left.box, right.box) &&
    sameBorders(left.borders, right.borders) &&
    sameOptional(left.shading, right.shading, sameShading)
  );
};

const sameTable = (left: TableFragment, right: TableFragment): boolean =>
  sameRect(left.box, right.box) &&
  sameOptional(left.shading, right.shading, sameShading) &&
  sameList(
    left.rows,
    right.rows,
    (a, b) =>
      a.row === b.row &&
      sameRect(a.box, b.box) &&
      sameList(
        a.cells,
        b.cells,
        (c, d) =>
          c === d ||
          (c.column === d.column &&
            c.rotation === d.rotation &&
            c.blocks.length === d.blocks.length &&
            sameRect(c.box, d.box) &&
            sameRect(c.contentBox, d.contentBox) &&
            sameOptional(c.clip, d.clip, sameRect) &&
            sameBorders(c.borders, d.borders) &&
            sameOptional(c.shading, d.shading, sameShading)),
      ),
  );

const sameRegion = (left: HeaderFooterFragment, right: HeaderFooterFragment): boolean =>
  left.section === right.section &&
  left.variant === right.variant &&
  sameRect(left.box, right.box) &&
  sameList(left.blocks, right.blocks, sameBlock) &&
  sameList(left.tables, right.tables, sameTable);

const sameNotes = (left: FootnoteAreaFragment, right: FootnoteAreaFragment): boolean =>
  left.separatorY === right.separatorY &&
  sameRect(left.box, right.box) &&
  sameList(left.noteIds, right.noteIds, (a, b) => a === b) &&
  sameList(left.blocks, right.blocks, sameBlock);

const samePage = (left: PageFragment, right: PageFragment): boolean =>
  left === right ||
  (left.kind === right.kind &&
    sameRect(left.page, right.page) &&
    sameRect(left.contentBox, right.contentBox) &&
    sameBorders(left.pageBorders, right.pageBorders) &&
    sameRect(left.pageBorderBox, right.pageBorderBox) &&
    left.background === right.background &&
    sameList(left.blocks, right.blocks, sameBlock) &&
    sameList(left.tables, right.tables, sameTable) &&
    sameOptional(left.header, right.header, sameRegion) &&
    sameOptional(left.footer, right.footer, sameRegion) &&
    sameOptional(left.footnotes, right.footnotes, sameNotes) &&
    sameList(
      left.lineNumbers,
      right.lineNumbers,
      (a, b) =>
        a.number === b.number && a.x === b.x && a.baselineY === b.baselineY && a.paint === b.paint,
    ));

const comparable = (left: LayoutResult, right: LayoutResult): boolean => {
  if (left.paint.length > right.paint.length) return false;
  for (let index = 0; index < left.paint.length; index += 1) {
    if (left.paint[index] !== right.paint[index]) return false;
  }
  if (left.objectText.size !== right.objectText.size) return false;
  for (const [id, blocks] of left.objectText) {
    const other = right.objectText.get(id);
    if (other === undefined || !sameList(blocks, other, sameBlock)) return false;
  }
  return true;
};

const NOTHING: ReadonlySet<number> = new Set();

export const unchangedPagesOf = (
  previous: LayoutResult,
  next: LayoutResult,
): ReadonlySet<number> => {
  if (!comparable(previous, next)) return NOTHING;
  const out = new Set<number>();
  next.pages.forEach((page, index) => {
    const before = previous.pages[index];
    if (before !== undefined && samePage(before, page)) out.add(index);
  });
  return out;
};
