import type { Geometry } from '../view/geometry.js';
import { selectionBoxes } from '../view/paint.js';
import { selectionOf } from '../selection.js';
import type { EditSession } from '../session.js';
import type { TemplateBlock } from './blocks.js';

export const BLOCK_EVENT = 'docier-block';
export const BLOCK_ATTRIBUTE = 'data-docier-part';

const BAR_GAP_PX = 10;
const NEST_PX = 8;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const colourOf = (block: TemplateBlock): string =>
  block.known ? 'var(--docier-block, #7a5af8)' : 'var(--docier-danger, #c81e1e)';

const barBoxes = (
  session: EditSession,
  geometry: Geometry,
  block: TemplateBlock,
  pages: readonly number[],
): readonly Box[] => {
  const story = session.index.storyAt(block.range.start)?.id;
  if (story === undefined) return [];
  return pages.flatMap((index) => {
    const page = geometry.page(index);
    if (page === undefined) return [];
    const lines = session.index
      .linesOnPage(index, story)
      .filter((line) => line.end >= block.range.start && line.start <= block.range.end);
    if (lines.length === 0) return [];
    const top = Math.min(...lines.map((line) => line.box.y));
    const bottom = Math.max(...lines.map((line) => line.box.y + line.box.height));
    const at = geometry.place(page, page.fragment.contentBox.x, top as typeof page.fragment.contentBox.y);
    const height = geometry.px((bottom - top) as typeof page.fragment.contentBox.height);
    return [{ left: at.left, top: at.top, width: 0, height }];
  });
};

const depthOf = (block: TemplateBlock, all: readonly TemplateBlock[]): number =>
  all.filter(
    (other) =>
      other !== block &&
      other.span !== 'text' &&
      other.range.start >= block.range.start &&
      other.range.end <= block.range.end &&
      (other.range.end - other.range.start < block.range.end - block.range.start || other.id > block.id),
  ).length;

export const paintOutlines = (
  owner: Document,
  session: EditSession,
  geometry: Geometry,
  blocks: readonly TemplateBlock[],
  pages: { readonly from: number; readonly to: number },
): readonly HTMLElement[] => {
  const shown = geometry.pages().slice(pages.from, pages.to + 1).map((page) => page.index);
  const add = (css: string): HTMLElement => {
    const node = owner.createElement('div');
    node.style.cssText = `position:absolute;box-sizing:border-box;${css}`;
    return node;
  };
  return blocks.flatMap((block) => {
    const colour = colourOf(block);
    if (block.span === 'text') {
      const boxes = selectionBoxes(session, selectionOf(block.range.start, block.range.end), geometry, pages);
      return boxes.map((box) =>
        add(
          `left:${String(box.left)}px;top:${String(box.top)}px;width:${String(box.width)}px;height:${String(box.height)}px;border-bottom:2px dotted ${colour}`,
        ),
      );
    }
    const shift = BAR_GAP_PX + depthOf(block, blocks) * NEST_PX;
    return barBoxes(session, geometry, block, shown).flatMap((box, index) => {
      const bar = add(
        `left:${String(box.left - shift)}px;top:${String(box.top)}px;width:6px;height:${String(box.height)}px;border:2px solid ${colour};border-right:0;border-radius:4px 0 0 4px`,
      );
      if (index > 0) return [bar];
      const tag = add(
        `left:${String(box.left - shift - 6)}px;top:${String(box.top)}px;transform:translateX(-100%);max-width:96px;padding:1px 6px;border-radius:4px;background:${colour};color:#fff;font:500 11px/16px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:auto;cursor:pointer`,
      );
      tag.setAttribute(BLOCK_ATTRIBUTE, String(block.id));
      tag.title = block.name;
      tag.textContent = `${block.kind === 'loop' ? '↻' : '?'} ${block.name}`;
      tag.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        tag.dispatchEvent(
          new CustomEvent(BLOCK_EVENT, { bubbles: true, detail: { id: block.id } }),
        );
      });
      return [bar, tag];
    });
  });
};
