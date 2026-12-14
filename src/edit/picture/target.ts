import type { BlockFragment, DocPos, PageFragment, Rect } from '../../layout/index.js';
import { objectIdOfDrawing, readScopedId, scopedId } from '../../layout/objects.js';
import type { DocumentModel } from '../../model/index.js';
import {
  AlternateContentContent,
  DrawingContent,
  Paragraph,
  childElements,
  isWElement,
  resolvedRunContents,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { mpToTwip } from '../../units/index.js';
import type { ObjectBox } from '../objects.js';
import { findObjectBox, objectPageOf, objectSelectionOf, placedBlocksOf } from '../objects.js';
import type { EditSession, ParagraphSlot } from '../session.js';
import type { PictureAlign, PictureWrap } from './drawing.js';
import { altOf, embedOf, wrapOfDrawing } from './drawing.js';
import type { TwipSize } from './size.js';

export interface PictureTarget {
  readonly id: string;
  readonly drawing: XmlElement;
  readonly slot: ParagraphSlot;
  readonly partName: string;
}

const paragraphOf = (model: DocumentModel, element: XmlElement): Paragraph => {
  const known = model.context.peek(element);
  return known instanceof Paragraph
    ? known
    : model.context.view(element, (id, target) => new Paragraph(id, target, model.context));
};

export const drawingsIn = (model: DocumentModel, element: XmlElement): readonly DrawingContent[] => {
  const out: DrawingContent[] = [];
  for (const run of paragraphOf(model, element).runs()) {
    for (const content of run.contents()) {
      const resolved =
        content instanceof AlternateContentContent
          ? resolvedRunContents(model.context, [content])
          : [content];
      for (const entry of resolved) if (entry instanceof DrawingContent) out.push(entry);
    }
  }
  return out;
};

export const pictureTargetOf = (
  session: EditSession,
  objectId: string | undefined = objectSelectionOf(session),
): PictureTarget | undefined => {
  if (objectId === undefined || objectId === '') return undefined;
  const { scope, id } = readScopedId(objectId);
  for (const slot of session.slots()) {
    const story = session.model.story(slot.story);
    if (story === undefined) continue;
    if (scope === undefined ? story.kind !== 'body' : story.partName !== scope) continue;
    for (const content of drawingsIn(session.model, slot.element)) {
      const own = objectIdOfDrawing(content.element, content.id);
      if (own !== id && own !== objectId) continue;
      return { id: objectId, drawing: content.element, slot, partName: story.partName };
    }
  }
  return undefined;
};

export const pictureIdOf = (session: EditSession, slot: ParagraphSlot, id: string): string => {
  const story = session.model.story(slot.story);
  return story === undefined || story.kind === 'body' ? id : scopedId(story.partName, id);
};

export const pictureBoxOf = (session: EditSession, id: string): ObjectBox | undefined =>
  findObjectBox(session, id, objectPageOf(session));

const DOC_PR_IDS = new Set(['docPr']);

export const nextDocPrId = (model: DocumentModel): number => {
  let highest = 0;
  const visit = (element: XmlElement): void => {
    for (const child of childElements(element)) {
      if (DOC_PR_IDS.has(child.localName)) {
        const value = Number(child.attributes.find((entry) => entry.localName === 'id')?.value ?? '');
        if (Number.isSafeInteger(value) && value > highest && value < 0x7fffffff) highest = value;
      }
      visit(child);
    }
  };
  for (const story of model.stories()) visit(story.element);
  return highest + 1;
};

interface Holder {
  readonly page: PageFragment;
  readonly block: BlockFragment;
  readonly region: boolean;
}

export const blockAt = (session: EditSession, pos: DocPos): Holder | undefined => {
  for (const page of session.layout.pages) {
    for (const { block, region, range } of placedBlocksOf(session, page)) {
      if (pos >= range.start && pos < range.end) return { page, block, region };
    }
  }
  return undefined;
};

const REGION_ROOM_TWIPS = 1417;

const indentsAt = (session: EditSession, pos: DocPos): number => {
  const slot = session.slotOf(pos);
  if (slot === undefined) return 0;
  const resolved = session.model.resolveParagraphProperties(paragraphOf(session.model, slot.element));
  return Math.max(0, resolved.indentStart ?? 0) + Math.max(0, resolved.indentEnd ?? 0);
};

export const roomAt = (session: EditSession, pos: DocPos): TwipSize => {
  const holder = blockAt(session, pos);
  const page = holder?.page ?? session.layout.pages[0];
  const box = holder?.block.box ?? page?.contentBox;
  if (page === undefined || box === undefined) return { widthTwips: 9000, heightTwips: 12000 };
  return {
    widthTwips: Math.max(200, mpToTwip(box.width) - indentsAt(session, pos)),
    heightTwips:
      holder?.region === true
        ? REGION_ROOM_TWIPS
        : Math.max(200, Math.round(mpToTwip(page.contentBox.height) * 0.95)),
  };
};

export interface PictureState {
  readonly objectId: string;
  readonly wrap: PictureWrap;
  readonly align: PictureAlign | undefined;
  readonly widthTwips: number;
  readonly heightTwips: number;
  readonly alt: string;
  readonly page: number;
  readonly box: Rect;
  readonly partName: string;
  readonly relationshipId: string | undefined;
}

const PARAGRAPH_ALIGN: Readonly<Record<string, PictureAlign>> = {
  left: 'left',
  start: 'left',
  both: 'left',
  center: 'center',
  right: 'right',
  end: 'right',
};

const alignOf = (session: EditSession, target: PictureTarget, box: ObjectBox): PictureAlign | undefined => {
  if (wrapOfDrawing(target.drawing) === 'inline') {
    const resolved = session.model.resolveParagraphProperties(
      paragraphOf(session.model, target.slot.element),
    );
    return PARAGRAPH_ALIGN[resolved.justification ?? 'left'] ?? 'left';
  }
  const near = (value: number): boolean => Math.abs(value) < 500;
  const left = box.box.x - box.frame.x;
  const right = box.frame.x + box.frame.width - (box.box.x + box.box.width);
  if (near(left)) return 'left';
  if (near(right)) return 'right';
  return near(left - right) ? 'center' : undefined;
};

export const pictureStateOf = (session: EditSession): PictureState | undefined => {
  const target = pictureTargetOf(session);
  const box = target === undefined ? undefined : pictureBoxOf(session, target.id);
  if (target === undefined || box === undefined) return undefined;
  return {
    objectId: target.id,
    wrap: wrapOfDrawing(target.drawing),
    align: alignOf(session, target, box),
    widthTwips: mpToTwip(box.box.width),
    heightTwips: mpToTwip(box.box.height),
    alt: altOf(target.drawing),
    page: box.page,
    box: box.box,
    partName: target.partName,
    relationshipId: embedOf(target.drawing),
  };
};

export const runOfDrawing = (drawing: XmlElement): XmlElement | undefined => {
  let current = drawing.parent;
  while (current !== undefined && !isWElement(current, 'r')) {
    if (isWElement(current, 'p')) return undefined;
    current = current.parent;
  }
  return current;
};
