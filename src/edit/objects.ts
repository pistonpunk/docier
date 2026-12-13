import type { BlockFragment, DocRange, PageFragment, Rect, StoryId } from '../layout/index.js';
import { docPos } from '../layout/types.js';
import type { Mp } from '../units/index.js';
import { objectBoxOf, pageOriginOf } from '../render/inline-object.js';
import type { EditSession } from './session.js';

export interface ObjectBox {
  readonly objectId: string;
  readonly page: number;
  readonly box: Rect;
  readonly frame: Rect;
  readonly floating: boolean;
  readonly behind: boolean;
  readonly range: DocRange;
}

export interface ObjectPoint {
  readonly x: Mp;
  readonly y: Mp;
}

interface ObjectSelection {
  readonly anchor: string;
  readonly page: number | undefined;
}

const selections = new WeakMap<EditSession, ObjectSelection>();

export const objectSelectionOf = (session: EditSession): string | undefined =>
  selections.get(session)?.anchor;

export const objectPageOf = (session: EditSession): number | undefined =>
  selections.get(session)?.page;

export const selectObject = (
  session: EditSession,
  objectId: string,
  options?: { readonly page?: number | undefined },
): void => {
  if (objectId === '') {
    selections.delete(session);
    return;
  }
  selections.set(session, {
    anchor: objectId,
    page: options?.page ?? selections.get(session)?.page,
  });
};

export const clearObjectSelection = (session: EditSession): boolean =>
  selections.delete(session);

export interface PlacedBlock {
  readonly block: BlockFragment;
  readonly region: boolean;
  readonly range: DocRange;
  readonly shift: number;
}

export const placedBlocksOf = (
  session: EditSession,
  page: PageFragment,
): readonly PlacedBlock[] => {
  const out: PlacedBlock[] = [];
  const add = (blocks: readonly BlockFragment[], story: StoryId | undefined): void => {
    const shift = story === undefined ? 0 : (session.index.storySpan(story)?.start ?? 0);
    for (const block of blocks) {
      out.push({
        block,
        region: story !== undefined,
        range: {
          start: docPos(block.docRange.start + shift),
          end: docPos(block.docRange.end + shift),
        },
        shift,
      });
    }
  };
  add(page.blocks, undefined);
  for (const region of [page.header, page.footer]) {
    if (region !== undefined) add(region.blocks, region.storyId);
  }
  return out;
};

export const objectsInPage = (session: EditSession, page: PageFragment): readonly ObjectBox[] => {
  const found: ObjectBox[] = [];
  for (const { block, shift } of placedBlocksOf(session, page)) {
    for (const line of block.lines) {
      for (const atom of line.atoms) {
        const object = atom.object;
        if (object === undefined || object.objectId === '') continue;
        if (object.relationshipId === undefined && object.children.length === 0) continue;
        const run = line.runs.find(
          (candidate) =>
            candidate.object === object ||
            (atom.source.start >= candidate.source.start &&
              atom.source.end <= candidate.source.end),
        );
        if (run === undefined) continue;
        found.push({
          objectId: object.objectId,
          page: page.index,
          box: objectBoxOf(line, run, atom, pageOriginOf(page, block)),
          frame: block.box,
          floating: object.anchor !== undefined,
          behind: object.anchor?.behind === true,
          range: {
            start: docPos(atom.source.start + shift),
            end: docPos(atom.source.end + shift),
          },
        });
      }
    }
  }
  return found;
};

export const findObjectBox = (
  session: EditSession,
  objectId: string,
  near?: number | undefined,
): ObjectBox | undefined => {
  const order = [...session.layout.pages].sort(
    (first, second) => Number(second.index === near) - Number(first.index === near),
  );
  for (const page of order) {
    const found = objectsInPage(session, page).find((entry) => entry.objectId === objectId);
    if (found !== undefined) return found;
  }
  return undefined;
};

const contains = (box: Rect, point: ObjectPoint): boolean =>
  point.x >= box.x &&
  point.x <= box.x + box.width &&
  point.y >= box.y &&
  point.y <= box.y + box.height;

export const objectBoxAt = (
  session: EditSession,
  page: PageFragment,
  point: ObjectPoint,
): ObjectBox | undefined => {
  const front = [...objectsInPage(session, page)].reverse();
  for (const candidate of front) {
    if (candidate.box.width <= 0 || candidate.box.height <= 0) continue;
    if (contains(candidate.box, point)) return candidate;
  }
  return undefined;
};
