import type { Mp } from '../units/index.js';
import { emu, emuToMp, maxMp, mp, roundHalfEven } from '../units/index.js';
import { isXmlElement } from '../ooxml/xml/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import {
  A_NAMESPACE,
  A_STRICT_NAMESPACE,
  WP_NAMESPACE,
  WP_STRICT_NAMESPACE,
} from '../ooxml/namespaces.js';
import type {
  AnchorAlign,
  ObjectChild,
  AnchorRelativeTo,
  ObjectAnchor,
  ObjectPlacement,
  ObjectShape,
  ObjectWrap,
  Rect,
} from './types.js';

const DEGREES_60000THS = 60000;
const MILLI_DEGREES_PER_DEGREE = 1000;
const CROP_UNITS_PER_FRACTION = 100000;

const inNamespaces = (element: XmlElement, namespaces: readonly string[]): boolean =>
  namespaces.includes(element.uri);

const isWp = (element: XmlElement): boolean =>
  inNamespaces(element, [WP_NAMESPACE, WP_STRICT_NAMESPACE]);

const isA = (element: XmlElement): boolean =>
  inNamespaces(element, [A_NAMESPACE, A_STRICT_NAMESPACE]);

const childrenOf = (element: XmlElement): readonly XmlElement[] =>
  element.children.filter(isXmlElement);

const descendantIn = (
  element: XmlElement,
  matches: (candidate: XmlElement) => boolean,
): XmlElement | undefined => {
  for (const child of childrenOf(element)) {
    if (matches(child)) return child;
    const nested = descendantIn(child, matches);
    if (nested !== undefined) return nested;
  }
  return undefined;
};

const attributeValue = (element: XmlElement, localName: string): string | undefined =>
  element.attributes.find((attribute) => attribute.localName === localName)?.value;

const integerAttribute = (element: XmlElement, localName: string): number | undefined => {
  const raw = attributeValue(element, localName);
  if (raw === undefined) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const numberAttribute = (element: XmlElement, localName: string): number | undefined => {
  const raw = attributeValue(element, localName);
  if (raw === undefined) return undefined;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const cropInset = (value: number | undefined, extent: Mp): Mp =>
  value === undefined ? mp(0) : mp(roundHalfEven((value * extent) / CROP_UNITS_PER_FRACTION));

const cropOf = (srcRect: XmlElement, width: Mp, height: Mp): Rect => {
  const left = cropInset(numberAttribute(srcRect, 'l'), width);
  const top = cropInset(numberAttribute(srcRect, 't'), height);
  const right = cropInset(numberAttribute(srcRect, 'r'), width);
  const bottom = cropInset(numberAttribute(srcRect, 'b'), height);
  return {
    x: left,
    y: top,
    width: maxMp(mp(width - left - right), mp(0)),
    height: maxMp(mp(height - top - bottom), mp(0)),
  };
};

const rotationOf = (element: XmlElement): number => {
  const transform = descendantIn(
    element,
    (candidate) => isA(candidate) && candidate.localName === 'xfrm',
  );
  if (transform === undefined) return 0;
  const raw = numberAttribute(transform, 'rot');
  if (raw === undefined) return 0;
  return roundHalfEven((raw * MILLI_DEGREES_PER_DEGREE) / DEGREES_60000THS);
};

const relationshipIdOf = (blip: XmlElement | undefined): string | undefined => {
  if (blip === undefined) return undefined;
  return attributeValue(blip, 'embed') ?? attributeValue(blip, 'link');
};

export const drawingObjectIdOf = (element: XmlElement): string | undefined => {
  const docPr = descendantIn(
    element,
    (candidate) => isWp(candidate) && candidate.localName === 'docPr',
  );
  if (docPr === undefined) return undefined;
  const raw = attributeValue(docPr, 'id');
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
};

export const objectIdOfDrawing = (
  element: XmlElement,
  fallbackId?: string | number,
): string => {
  const declared = drawingObjectIdOf(element);
  if (declared !== undefined) return declared;
  return fallbackId === undefined ? '' : `#${String(fallbackId)}`;
};

const RELATIVE_TO: Readonly<Record<string, AnchorRelativeTo>> = {
  page: 'page',
  margin: 'margin',
  column: 'column',
  character: 'column',
  paragraph: 'paragraph',
  line: 'paragraph',
  text: 'paragraph',
};

const WRAP_MODES: Readonly<Record<string, ObjectWrap>> = {
  wrapNone: 'none',
  wrapSquare: 'square',
  wrapTight: 'tight',
  wrapThrough: 'through',
  wrapTopAndBottom: 'topAndBottom',
};

const wrapOf = (anchor: XmlElement): ObjectWrap => {
  for (const child of childrenOf(anchor)) {
    if (!isWp(child)) continue;
    const mode = WRAP_MODES[child.localName];
    if (mode !== undefined) return mode;
  }
  return 'none';
};

interface OffsetAxis {
  readonly value: Mp;
  readonly relative: AnchorRelativeTo;
  readonly align: AnchorAlign | undefined;
}

const textOf = (element: XmlElement): string =>
  element.children
    .filter((child) => child.kind === 'text')
    .map((child) => child.value)
    .join('')
    .trim();

const alignValueOf = (element: XmlElement): string | undefined => {
  const text = textOf(element);
  if (text !== '') return text;
  return attributeValue(element, 'val');
};

const offsetOf = (
  anchor: XmlElement,
  axis: 'positionH' | 'positionV',
  align: (value: string) => AnchorAlign | undefined,
): OffsetAxis => {
  const holder = childrenOf(anchor).find(
    (child) => isWp(child) && child.localName === axis,
  );
  if (holder === undefined) return { value: mp(0), relative: 'column', align: undefined };
  const relative = RELATIVE_TO[attributeValue(holder, 'relativeFrom') ?? ''] ?? 'column';
  const offset = childrenOf(holder).find(
    (child) => isWp(child) && child.localName === 'posOffset',
  );
  const raw = offset === undefined ? undefined : textOf(offset);
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number.parseInt(raw, 10);
  const emuOffset = Number.isFinite(parsed) ? parsed : undefined;
  if (emuOffset !== undefined) return { value: emuToMp(emu(emuOffset)), relative, align: undefined };
  const alignElement = childrenOf(holder).find(
    (child) => isWp(child) && child.localName === 'align',
  );
  const named = alignElement === undefined ? undefined : alignValueOf(alignElement);
  const resolved = named === undefined ? undefined : align(named);
  return { value: mp(0), relative, align: resolved };
};

const horizontalAlign = (value: string): AnchorAlign | undefined => {
  if (value === 'left' || value === 'inside') return 'start';
  if (value === 'right' || value === 'outside') return 'end';
  if (value === 'center') return 'center';
  return undefined;
};

const verticalAlign = (value: string): AnchorAlign | undefined => {
  if (value === 'top' || value === 'inside') return 'start';
  if (value === 'bottom' || value === 'outside') return 'end';
  if (value === 'center') return 'center';
  return undefined;
};

const anchorOf = (anchor: XmlElement): ObjectAnchor => {
  const horizontal = offsetOf(anchor, 'positionH', horizontalAlign);
  const vertical = offsetOf(anchor, 'positionV', verticalAlign);
  return {
    x: horizontal.value,
    y: vertical.value,
    alignX: horizontal.align,
    alignY: vertical.align,
    horizontal: horizontal.relative,
    vertical: vertical.relative,
    behind:
      attributeValue(anchor, 'behindDoc') === '1' ||
      attributeValue(anchor, 'behindDoc') === 'true',
    wrap: wrapOf(anchor),
    gap: emuToMp(
      emu(Math.max(integerAttribute(anchor, 'distL') ?? 0, integerAttribute(anchor, 'distR') ?? 0)),
    ),
    relativeHeight: integerAttribute(anchor, 'relativeHeight') ?? 0,
  };
};

export const scopedId = (scope: string | undefined, id: string): string =>
  scope === undefined || id === '' ? id : `${scope}#${id}`;

export interface ScopedId {
  readonly scope: string | undefined;
  readonly id: string;
}

export const readScopedId = (value: string): ScopedId => {
  const at = value.lastIndexOf('#');
  return at <= 0 ? { scope: undefined, id: value } : { scope: value.slice(0, at), id: value.slice(at + 1) };
};

export const objectPlacementOf = (
  element: XmlElement,
  fallbackId?: string | number,
  scope?: string | undefined,
): ObjectPlacement | undefined => {
  const placement = placementOf(element, fallbackId);
  if (placement === undefined || scope === undefined) return placement;
  const scoped = (id: string | undefined): string | undefined =>
    id === undefined ? undefined : scopedId(scope, id);
  return {
    ...placement,
    objectId: scopedId(scope, placement.objectId),
    relationshipId: scoped(placement.relationshipId),
    children: placement.children.map((child) => ({
      ...child,
      relationshipId: scoped(child.relationshipId),
    })),
  };
};

const placementOf = (
  element: XmlElement,
  fallbackId: string | number | undefined,
): ObjectPlacement | undefined => {
  const inline = childrenOf(element).find(
    (child) => isWp(child) && (child.localName === 'inline' || child.localName === 'anchor'),
  );
  if (inline === undefined) return undefined;
  const extent = childrenOf(inline).find((child) => isWp(child) && child.localName === 'extent');
  if (extent === undefined) return undefined;
  const cx = integerAttribute(extent, 'cx');
  const cy = integerAttribute(extent, 'cy');
  if (cx === undefined || cy === undefined) return undefined;
  const width = emuToMp(emu(cx));
  const height = emuToMp(emu(cy));
  if (width <= 0 || height <= 0) return undefined;
  const blip = descendantIn(
    element,
    (candidate) => isA(candidate) && candidate.localName === 'blip',
  );
  const srcRect = descendantIn(
    element,
    (candidate) => isA(candidate) && candidate.localName === 'srcRect',
  );
  const children = groupChildrenOf(element);
  return {
    objectId: objectIdOfDrawing(element, fallbackId),
    shape: shapeOf(element),
    children,
    relationshipId: children.length > 0 ? undefined : relationshipIdOf(blip),
    width,
    height,
    crop: srcRect === undefined ? undefined : cropOf(srcRect, width, height),
    rotationMilliDegrees: rotationOf(element),
    anchor:
      inline.localName === 'anchor' ? anchorOf(inline) : undefined,
  };
};

const WPS_NAMESPACE = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';

const isWps = (element: XmlElement): boolean => element.uri === WPS_NAMESPACE;

const colourOfFill = (element: XmlElement | undefined): string | undefined => {
  if (element === undefined) return undefined;
  const colour = descendantIn(
    element,
    (candidate) =>
      isA(candidate) && (candidate.localName === 'srgbClr' || candidate.localName === 'sysClr'),
  );
  if (colour === undefined) return undefined;
  return attributeValue(colour, 'val') ?? attributeValue(colour, 'lastClr');
};

const shapeOf = (element: XmlElement): ObjectShape | undefined => {
  const wsp = descendantIn(
    element,
    (candidate) => isWps(candidate) && candidate.localName === 'wsp',
  );
  if (wsp === undefined) return undefined;
  const geometry = descendantIn(wsp, (candidate) => isA(candidate) && candidate.localName === 'prstGeom');
  const preset = geometry === undefined ? undefined : attributeValue(geometry, 'prst');
  if (preset === undefined) return undefined;
  const line = descendantIn(wsp, (candidate) => isA(candidate) && candidate.localName === 'ln');
  const width = line === undefined ? undefined : integerAttribute(line, 'w');
  return {
    preset,
    fill: colourOfFill(descendantIn(wsp, (candidate) => isA(candidate) && candidate.localName === 'solidFill')),
    outline: colourOfFill(line),
    outlineWidthMp: width === undefined ? mp(0) : emuToMp(emu(width)),
  };
};

const WPG_NAMESPACE = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';

const isWpg = (element: XmlElement): boolean =>
  element.uri === WPG_NAMESPACE || element.uri === WPG_NAMESPACE.replace('/2010/', '/2009/');

const groupChildrenOf = (element: XmlElement): readonly ObjectChild[] => {
  const group = descendantIn(element, (candidate) => isWpg(candidate) && candidate.localName === 'wgp');
  if (group === undefined) return [];
  const groupTransform = descendantIn(
    group,
    (candidate) => isA(candidate) && candidate.localName === 'xfrm',
  );
  const groupOff = groupTransform === undefined ? undefined : aChild(groupTransform, 'off');
  const groupExt = groupTransform === undefined ? undefined : aChild(groupTransform, 'ext');
  const childOff = groupTransform === undefined ? undefined : aChild(groupTransform, 'chOff');
  const childExt = groupTransform === undefined ? undefined : aChild(groupTransform, 'chExt');
  const groupBox = rectOf(groupOff, groupExt);
  const childBox = rectOf(childOff, childExt);
  if (groupBox === undefined || childBox === undefined) return [];

  const children: ObjectChild[] = [];
  const visit = (holder: XmlElement): void => {
    for (const child of childrenOf(holder)) {
      if (!isWpg(child)) continue;
      if (child.localName === 'grpSp') {
        visit(child);
        continue;
      }
      if (child.localName !== 'sp' && child.localName !== 'pic') continue;
      const transform = descendantIn(
        child,
        (candidate) => isA(candidate) && candidate.localName === 'xfrm',
      );
      const box = rectOf(
        transform === undefined ? undefined : aChild(transform, 'off'),
        transform === undefined ? undefined : aChild(transform, 'ext'),
      );
      if (box === undefined) continue;
      const scaleX = groupBox.width / childBox.width;
      const scaleY = groupBox.height / childBox.height;
      const blip = descendantIn(child, (candidate) => isA(candidate) && candidate.localName === 'blip');
      children.push({
        x: mp((box.x - childBox.x) * scaleX),
        y: mp((box.y - childBox.y) * scaleY),
        width: mp(box.width * scaleX),
        height: mp(box.height * scaleY),
        rotationMilliDegrees: rotationOf(child),
        relationshipId: relationshipIdOf(blip),
      });
    }
  };
  visit(group);
  return children;
};

const aChild = (element: XmlElement, localName: string): XmlElement | undefined =>
  childrenOf(element).find((child) => isA(child) && child.localName === localName);

const rectOf = (
  offset: XmlElement | undefined,
  extent: XmlElement | undefined,
): Rect | undefined => {
  const x = offset === undefined ? undefined : integerAttribute(offset, 'x');
  const y = offset === undefined ? undefined : integerAttribute(offset, 'y');
  const cx = extent === undefined ? undefined : integerAttribute(extent, 'cx');
  const cy = extent === undefined ? undefined : integerAttribute(extent, 'cy');
  if (x === undefined || y === undefined || cx === undefined || cy === undefined) return undefined;
  if (cx <= 0 || cy <= 0) return undefined;
  return {
    x: emuToMp(emu(x)),
    y: emuToMp(emu(y)),
    width: emuToMp(emu(cx)),
    height: emuToMp(emu(cy)),
  };
};

export const textBoxElementOf = (element: XmlElement): XmlElement | undefined =>
  descendantIn(
    element,
    (candidate) =>
      candidate.localName === 'txbxContent' &&
      candidate.uri === 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  );
