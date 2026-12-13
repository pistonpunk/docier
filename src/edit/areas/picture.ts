import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import type { DocPos } from '../../layout/index.js';
import { docPos } from '../../layout/types.js';
import { childElements, createWElement } from '../../model/index.js';
import { buildInlineDrawing } from '../../ooxml/drawing.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode, indexOfChild, insertChild, removeChild } from '../../ooxml/xml/tree.js';
import type { Mp } from '../../units/index.js';
import { mp, mpToTwip, twip, twipToEmu } from '../../units/index.js';
import { insertionPoint, setParagraphProperties } from '../mutation.js';
import { MIN_OBJECT_TWIPS } from '../object-resize.js';
import {
  clearObjectSelection,
  findObjectBox,
  objectSelectionOf,
  placedBlocksOf,
  selectObject,
} from '../objects.js';
import type { PictureAlign, PictureWrap } from '../picture/drawing.js';
import {
  PICTURE_ALIGNS,
  PICTURE_WRAPS,
  alignFloating,
  embedOf,
  makeFloating,
  makeInline,
  orderOf,
  placeFloating,
  pointAtMedia,
  setAlt,
  setExtent,
  wrapOfDrawing,
} from '../picture/drawing.js';
import type { TwipSize } from '../picture/size.js';
import { DEFAULT_PICTURE, fitInside, pixelSizeOf, twipsOfPixels } from '../picture/size.js';
import type { PictureTarget } from '../picture/target.js';
import {
  drawingsIn,
  nextDocPrId,
  pictureBoxOf,
  pictureIdOf,
  pictureTargetOf,
  roomAt,
  runOfDrawing,
} from '../picture/target.js';
import { caretSelection } from '../selection.js';
import type { ParagraphSlot } from '../session.js';
import type { AreaHost, AreaSpec } from './support.js';
import { areaCommand, writingAt } from './support.js';

export interface PictureArgs {
  readonly objectId?: string | undefined;
}

export interface PictureSelectArgs extends PictureArgs {
  readonly page?: number | undefined;
}

export interface PictureSizeArgs extends PictureArgs {
  readonly widthTwips?: number | undefined;
  readonly heightTwips?: number | undefined;
  readonly keepRatio?: boolean | undefined;
}

export interface PictureBytes {
  readonly bytes?: Uint8Array | undefined;
  readonly contentType?: string | undefined;
  readonly extension?: string | undefined;
}

export interface InsertImageArgs extends PictureBytes {
  readonly widthTwips?: number | undefined;
  readonly heightTwips?: number | undefined;
  readonly name?: string | undefined;
  readonly alt?: string | undefined;
}

export interface ChangeImageArgs extends PictureArgs, PictureBytes {
  readonly swapSides?: boolean | undefined;
}

export interface PictureWrapArgs extends PictureArgs {
  readonly wrap?: PictureWrap | undefined;
}

export interface PictureAlignArgs extends PictureArgs {
  readonly align?: PictureAlign | undefined;
}

export interface PictureAltArgs extends PictureArgs {
  readonly alt?: string | undefined;
}

export interface PictureMoveArgs extends PictureArgs {
  readonly page?: number | undefined;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
}

const NO_SELECTION: LocalizedString = 'Click a picture first';
const NO_PICTURE: LocalizedString = 'That picture is not in this document';
const BAD_SIZE: LocalizedString = 'Give the picture a width or a height of at least 1pt';
const NO_BYTES: LocalizedString = 'Choose a picture file';
const TOO_BIG: LocalizedString = 'Pictures can be up to 32 MB';
const NOT_FLOATING: LocalizedString = 'Only a picture that floats can be placed freely';
const BAD_CHOICE: LocalizedString = 'That option does not exist for pictures';

const MAX_BYTES = 32 * 1024 * 1024;

const MAX_TWIPS = 31680;

const emuOfTwips = (value: number): number => twipToEmu(twip(value));

const emuOfMp = (value: number): number => emuOfTwips(mpToTwip(mp(Math.round(value))));

const targetOf = (host: AreaHost, args: PictureArgs | undefined): PictureTarget | undefined =>
  pictureTargetOf(host.session, args?.objectId);

const reasonOf = (host: AreaHost, args: PictureArgs | undefined): LocalizedString =>
  (args?.objectId ?? objectSelectionOf(host.session)) === undefined ? NO_SELECTION : NO_PICTURE;

const editing = (
  host: AreaHost,
  args: PictureArgs | undefined,
  edit: (target: PictureTarget) => boolean,
): boolean => {
  const target = targetOf(host, args);
  if (target === undefined) return false;
  const changed = writingAt(host, () => {
    if (!edit(target)) return false;
    host.session.model.context.forgetSubtree(target.slot.element);
    return true;
  });
  if (changed) selectObject(host.session, target.id);
  return changed;
};

const clampTwips = (value: number): number =>
  Math.min(MAX_TWIPS, Math.max(MIN_OBJECT_TWIPS, Math.round(value)));

const sideOf = (value: number | undefined): number | undefined =>
  value === undefined || !Number.isFinite(value) || value <= 0 ? undefined : clampTwips(value);

const currentSize = (host: AreaHost, target: PictureTarget): TwipSize | undefined => {
  const box = pictureBoxOf(host.session, target.id);
  return box === undefined
    ? undefined
    : { widthTwips: mpToTwip(box.box.width), heightTwips: mpToTwip(box.box.height) };
};

const requestedSize = (args: PictureSizeArgs | undefined, now: TwipSize): TwipSize | undefined => {
  const width = sideOf(args?.widthTwips);
  const height = sideOf(args?.heightTwips);
  if (width === undefined && height === undefined) return undefined;
  if (args?.keepRatio === true) {
    const scale =
      width !== undefined
        ? width / Math.max(1, now.widthTwips)
        : (height ?? 1) / Math.max(1, now.heightTwips);
    return {
      widthTwips: clampTwips(now.widthTwips * scale),
      heightTwips: clampTwips(now.heightTwips * scale),
    };
  }
  return { widthTwips: width ?? now.widthTwips, heightTwips: height ?? now.heightTwips };
};

const setSizeSpec: AreaSpec<PictureSizeArgs> = {
  id: 'docier.command.object.setSize',
  label: 'Picture size',
  category: 'object',
  permissions: ['format'],
  enabledIn: (host, args) => {
    const target = targetOf(host, args);
    if (target === undefined) return false;
    return (sideOf(args?.widthTwips) ?? sideOf(args?.heightTwips)) !== undefined;
  },
  reason: (host, args) => (targetOf(host, args) === undefined ? reasonOf(host, args) : BAD_SIZE),
  run: (host, args) =>
    editing(host, args, (target) => {
      const now = currentSize(host, target);
      const next = now === undefined ? undefined : requestedSize(args, now);
      if (now === undefined || next === undefined) return false;
      if (next.widthTwips === now.widthTwips && next.heightTwips === now.heightTwips) return false;
      setExtent(target.drawing, emuOfTwips(next.widthTwips), emuOfTwips(next.heightTwips));
      return true;
    }),
};

const storedBytes = (host: AreaHost, target: PictureTarget): Uint8Array | undefined => {
  const pkg = host.session.model.package;
  const id = embedOf(target.drawing);
  const relationship = pkg.getRelationships(target.partName).find((entry) => entry.id === id);
  if (relationship === undefined || relationship.targetMode !== 'Internal') return undefined;
  try {
    return pkg.getPart(relationship.resolvedTarget)?.toBytes();
  } catch {
    return undefined;
  }
};

const naturalSize = (bytes: Uint8Array | undefined): TwipSize | undefined => {
  const pixels = bytes === undefined ? undefined : pixelSizeOf(bytes);
  return pixels === undefined ? undefined : twipsOfPixels(pixels);
};

const resetSizeSpec: AreaSpec<PictureArgs> = {
  id: 'docier.command.object.resetSize',
  label: 'Original size',
  category: 'object',
  permissions: ['format'],
  enabledIn: (host, args) => targetOf(host, args) !== undefined,
  reason: reasonOf,
  run: (host, args) =>
    editing(host, args, (target) => {
      const natural = naturalSize(storedBytes(host, target));
      if (natural === undefined) return false;
      const size = fitInside(natural, roomAt(host.session, target.slot.start));
      setExtent(target.drawing, emuOfTwips(size.widthTwips), emuOfTwips(size.heightTwips));
      return true;
    }),
};

const bytesReason = (args: PictureBytes | undefined): LocalizedString | undefined => {
  const bytes = args?.bytes;
  if (bytes === undefined || bytes.byteLength === 0) return NO_BYTES;
  if (bytes.byteLength > MAX_BYTES) return TOO_BIG;
  return (args?.contentType ?? '') === '' || (args?.extension ?? '') === '' ? NO_BYTES : undefined;
};

const insertedSize = (args: InsertImageArgs, room: TwipSize): TwipSize => {
  const natural = naturalSize(args.bytes) ?? DEFAULT_PICTURE;
  return fitInside(
    {
      widthTwips: sideOf(args.widthTwips) ?? natural.widthTwips,
      heightTwips: sideOf(args.heightTwips) ?? natural.heightTwips,
    },
    room,
  );
};

const putDrawing = (
  host: AreaHost,
  slot: ParagraphSlot,
  offset: number,
  drawing: XmlElement,
): boolean => {
  const point = insertionPoint(host.session.model, slot.element, offset);
  if (point === undefined) return false;
  const run = createWElement(point.parent, 'r');
  run.selfClosing = false;
  if (point.properties !== undefined) {
    const copy = cloneNode(point.properties) as XmlElement;
    copy.parent = run;
    run.children.push(copy);
  }
  run.children.push(drawing);
  drawing.parent = run;
  insertChild(point.parent, point.index, run);
  host.session.model.context.forgetSubtree(slot.element);
  return true;
};

const insertImageSpec: AreaSpec<InsertImageArgs> = {
  id: 'docier.command.object.insertImage',
  label: 'Picture',
  category: 'object',
  permissions: ['insert'],
  enabledIn: (_host, args) => bytesReason(args) === undefined,
  reason: (_host, args) => bytesReason(args) ?? NO_BYTES,
  run: (host, args) => {
    const { bytes, contentType, extension } = args;
    if (bytes === undefined || contentType === undefined || extension === undefined) return false;
    const session = host.session;
    const at = session.resolve(host.selection.focus);
    const partName = at === undefined ? undefined : session.model.story(at.slot.story)?.partName;
    if (at === undefined || partName === undefined) return false;
    const size = insertedSize(args, roomAt(session, at.slot.start));
    const media = session.model.package.addMediaPartNow(partName, bytes, contentType, extension);
    const docPrId = nextDocPrId(session.model);
    const drawing = buildInlineDrawing({
      relationshipId: media.relationship.id,
      cx: emuOfTwips(size.widthTwips),
      cy: emuOfTwips(size.heightTwips),
      docPrId,
      name: args.name ?? 'Picture',
      alt: args.alt ?? '',
    });
    if (!writingAt(host, () => putDrawing(host, at.slot, at.offset, drawing))) return false;
    const id = pictureIdOf(session, at.slot, String(docPrId));
    selectObject(session, id);
    const placed = findObjectBox(session, id);
    const after = placed?.range.end ?? docPos((host.selection.focus as number) + 1);
    host.setSelection(caretSelection(session.index.clamp(after), 'upstream'), 'input');
    return true;
  },
};

const changeImageSpec: AreaSpec<ChangeImageArgs> = {
  id: 'docier.command.object.changeImage',
  label: 'Replace picture',
  category: 'object',
  permissions: ['insert'],
  enabledIn: (host, args) =>
    targetOf(host, args) !== undefined && bytesReason(args) === undefined,
  reason: (host, args) =>
    targetOf(host, args) === undefined ? reasonOf(host, args) : (bytesReason(args) ?? NO_BYTES),
  run: (host, args) => {
    const { bytes, contentType, extension } = args;
    if (bytes === undefined || contentType === undefined || extension === undefined) return false;
    return editing(host, args, (target) => {
      const pkg = host.session.model.package;
      const media = pkg.addMediaPartNow(target.partName, bytes, contentType, extension);
      const now = currentSize(host, target);
      const natural = naturalSize(bytes);
      if (!pointAtMedia(target.drawing, media.relationship.id)) return false;
      if (now === undefined) return true;
      const wide = args.swapSides === true ? now.heightTwips : now.widthTwips;
      const tall =
        args.swapSides === true
          ? now.widthTwips
          : natural === undefined
            ? now.heightTwips
            : Math.round((wide * natural.heightTwips) / natural.widthTwips);
      const size = fitInside(
        { widthTwips: wide, heightTwips: tall },
        roomAt(host.session, target.slot.start),
      );
      setExtent(target.drawing, emuOfTwips(size.widthTwips), emuOfTwips(size.heightTwips));
      return true;
    });
  },
};

const topOrder = (host: AreaHost): number => {
  let top = 0;
  for (const slot of host.session.slots()) {
    for (const content of drawingsIn(host.session.model, slot.element)) {
      top = Math.max(top, orderOf(content.element));
    }
  }
  return top;
};

const setWrapSpec: AreaSpec<PictureWrapArgs> = {
  id: 'docier.command.object.setWrap',
  label: 'Text wrap',
  category: 'object',
  permissions: ['format'],
  enabledIn: (host, args) =>
    targetOf(host, args) !== undefined &&
    (args?.wrap === undefined || PICTURE_WRAPS.includes(args.wrap)),
  reason: (host, args) =>
    targetOf(host, args) === undefined ? reasonOf(host, args) : BAD_CHOICE,
  run: (host, args) =>
    editing(host, args, (target) => {
      const wrap = args.wrap;
      if (wrap === undefined || wrapOfDrawing(target.drawing) === wrap) return false;
      if (wrap === 'inline') return makeInline(target.drawing);
      const box = pictureBoxOf(host.session, target.id);
      const place =
        box === undefined
          ? { x: 0, y: 0 }
          : { x: emuOfMp(box.box.x - box.frame.x), y: emuOfMp(box.box.y - box.frame.y) };
      return makeFloating(target.drawing, wrap, place, topOrder(host) + 1);
    }),
};

const alignSpec: AreaSpec<PictureAlignArgs> = {
  id: 'docier.command.object.align',
  label: 'Align picture',
  category: 'object',
  permissions: ['format'],
  enabledIn: (host, args) =>
    targetOf(host, args) !== undefined &&
    (args?.align === undefined || PICTURE_ALIGNS.includes(args.align)),
  reason: (host, args) =>
    targetOf(host, args) === undefined ? reasonOf(host, args) : BAD_CHOICE,
  run: (host, args) =>
    editing(host, args, (target) => {
      const align = args.align;
      if (align === undefined) return false;
      if (wrapOfDrawing(target.drawing) !== 'inline') return alignFloating(target.drawing, align);
      setParagraphProperties(target.slot.element, { alignment: align });
      return true;
    }),
};

const altSpec: AreaSpec<PictureAltArgs> = {
  id: 'docier.command.object.setAlt',
  label: 'Alternative text',
  category: 'object',
  permissions: ['format'],
  enabledIn: (host, args) => targetOf(host, args) !== undefined,
  reason: reasonOf,
  run: (host, args) =>
    editing(host, args, (target) => {
      if (args.alt === undefined) return false;
      setAlt(target.drawing, args.alt.trim());
      return true;
    }),
};

interface Landing {
  readonly slot: ParagraphSlot;
  readonly x: number;
  readonly y: number;
}

const landingOf = (
  host: AreaHost,
  target: PictureTarget,
  pageIndex: number,
  x: Mp,
  y: Mp,
): Landing | undefined => {
  const session = host.session;
  const page = session.layout.pages.find((entry) => entry.index === pageIndex);
  if (page === undefined) return undefined;
  let best: Landing | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const { block, range } of placedBlocksOf(session, page)) {
    const slot = session.resolve(range.start)?.slot;
    if (slot === undefined || slot.story !== target.slot.story) continue;
    if (slot.element !== target.slot.element) {
      if (block.cell !== undefined || block.split === 'middle' || block.split === 'end') continue;
    }
    const away = y >= block.box.y ? y - block.box.y : (block.box.y - y) * 4;
    if (away >= distance) continue;
    distance = away;
    best = { slot, x: x - block.box.x, y: y - block.box.y };
  }
  return best;
};

const takeOut = (drawing: XmlElement): XmlElement | undefined => {
  const run = runOfDrawing(drawing);
  const parent = run?.parent;
  if (run === undefined || parent === undefined) return undefined;
  const holder = drawing.parent?.localName === 'r' ? drawing : choiceOf(drawing, run);
  const rest = childElements(run).filter(
    (child) => child !== holder && child.localName !== 'rPr',
  );
  if (rest.length === 0) {
    removeChild(parent, run);
    return run;
  }
  removeChild(run, holder);
  const alone = createWElement(run, 'r');
  alone.selfClosing = false;
  alone.children.push(holder);
  holder.parent = alone;
  return alone;
};

const choiceOf = (drawing: XmlElement, run: XmlElement): XmlElement => {
  let current = drawing;
  while (current.parent !== undefined && current.parent !== run) current = current.parent;
  return current;
};

const moveSpec: AreaSpec<PictureMoveArgs> = {
  id: 'docier.command.object.move',
  label: 'Move picture',
  category: 'object',
  permissions: ['edit'],
  enabledIn: (host, args) => {
    const target = targetOf(host, args);
    return target !== undefined && wrapOfDrawing(target.drawing) !== 'inline';
  },
  reason: (host, args) =>
    targetOf(host, args) === undefined ? reasonOf(host, args) : NOT_FLOATING,
  run: (host, args) =>
    editing(host, args, (target) => {
      const { page, x, y } = args;
      if (page === undefined || x === undefined || y === undefined) return false;
      if (![page, x, y].every(Number.isFinite)) return false;
      const landing = landingOf(host, target, page, mp(Math.round(x)), mp(Math.round(y)));
      if (landing === undefined) return false;
      placeFloating(target.drawing, { x: emuOfMp(landing.x), y: emuOfMp(landing.y) });
      if (landing.slot.element === target.slot.element) return true;
      const run = takeOut(target.drawing);
      if (run === undefined) return false;
      const paragraph = landing.slot.element;
      const properties = childElements(paragraph).find((child) => child.localName === 'pPr');
      insertChild(
        paragraph,
        properties === undefined ? 0 : indexOfChild(paragraph, properties) + 1,
        run,
      );
      paragraph.selfClosing = false;
      host.session.model.context.forgetSubtree(paragraph);
      return true;
    }),
};

const selectSpec: AreaSpec<PictureSelectArgs> = {
  id: 'docier.command.object.select',
  label: 'Select picture',
  category: 'object',
  layer: 'chrome',
  undoable: false,
  chrome: true,
  enabledIn: (host, args) =>
    args?.objectId === undefined || findObjectBox(host.session, args.objectId) !== undefined,
  reason: (): LocalizedString => NO_PICTURE,
  run: (host, args) => {
    const id = args?.objectId;
    if (id === undefined) {
      clearObjectSelection(host.session);
      return true;
    }
    const box = findObjectBox(host.session, id, args.page);
    if (box === undefined) return false;
    selectObject(host.session, id, { page: args.page });
    host.setSelection(caretSelection(box.range.end, 'upstream'), 'set');
    return true;
  },
};

const deleteSpec: AreaSpec<PictureArgs> = {
  id: 'docier.command.object.delete',
  label: 'Delete picture',
  category: 'object',
  permissions: ['edit'],
  enabledIn: (host, args) => targetOf(host, args) !== undefined,
  reason: reasonOf,
  run: (host, args) => {
    const target = targetOf(host, args);
    if (target === undefined) return false;
    const at: DocPos =
      pictureBoxOf(host.session, target.id)?.range.start ?? target.slot.start;
    const changed = writingAt(host, () => {
      if (takeOut(target.drawing) === undefined) return false;
      host.session.model.context.forgetSubtree(target.slot.element);
      return true;
    });
    if (!changed) return false;
    clearObjectSelection(host.session);
    host.setSelection(caretSelection(host.session.index.clamp(at), 'downstream'), 'input');
    return true;
  },
};

export const pictureCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand(host, insertImageSpec),
  areaCommand(host, changeImageSpec),
  areaCommand(host, selectSpec),
  areaCommand(host, setSizeSpec),
  areaCommand(host, resetSizeSpec),
  areaCommand(host, setWrapSpec),
  areaCommand(host, alignSpec),
  areaCommand(host, altSpec),
  areaCommand(host, moveSpec),
  areaCommand(host, deleteSpec),
];
