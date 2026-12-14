import { buildInlineDrawing } from '../../ooxml/drawing.js';
import {
  A_NAMESPACE,
  A_STRICT_NAMESPACE,
  WP_NAMESPACE,
  WP_STRICT_NAMESPACE,
} from '../../ooxml/namespaces.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import {
  createElement,
  getAttributeValue,
  removeAttribute,
  setAttribute,
} from '../../ooxml/xml/index.js';
import { childElements } from '../../model/index.js';

export type PictureWrap = 'inline' | 'square' | 'topAndBottom' | 'behind' | 'front';

export type PictureAlign = 'left' | 'center' | 'right';

export const PICTURE_WRAPS: readonly PictureWrap[] = [
  'inline',
  'square',
  'topAndBottom',
  'behind',
  'front',
];

export const PICTURE_ALIGNS: readonly PictureAlign[] = ['left', 'center', 'right'];

const WRAP_NAMES = ['wrapNone', 'wrapSquare', 'wrapTight', 'wrapThrough', 'wrapTopAndBottom'];

const TEXT_GAP_EMU = 114300;

const BASE_HEIGHT = 251658240;

const isWp = (element: XmlElement): boolean =>
  element.uri === WP_NAMESPACE || element.uri === WP_STRICT_NAMESPACE;

const isA = (element: XmlElement): boolean =>
  element.uri === A_NAMESPACE || element.uri === A_STRICT_NAMESPACE;

const descendants = function* (element: XmlElement): Generator<XmlElement> {
  for (const child of childElements(element)) {
    yield child;
    yield* descendants(child);
  }
};

const wpChild = (parent: XmlElement, name: string): XmlElement | undefined =>
  childElements(parent).find((child) => isWp(child) && child.localName === name);

export const holderOf = (drawing: XmlElement): XmlElement | undefined =>
  childElements(drawing).find(
    (child) => isWp(child) && (child.localName === 'inline' || child.localName === 'anchor'),
  );

export const blipOf = (drawing: XmlElement): XmlElement | undefined => {
  for (const element of descendants(drawing)) {
    if (isA(element) && element.localName === 'blip') return element;
  }
  return undefined;
};

export const embedOf = (drawing: XmlElement): string | undefined => {
  const blip = blipOf(drawing);
  return blip?.attributes.find((attribute) => attribute.localName === 'embed')?.value;
};

export const wrapOfDrawing = (drawing: XmlElement): PictureWrap => {
  const holder = holderOf(drawing);
  if (holder === undefined || holder.localName === 'inline') return 'inline';
  const wrap = childElements(holder).find((child) => WRAP_NAMES.includes(child.localName));
  if (wrap?.localName === 'wrapTopAndBottom') return 'topAndBottom';
  if (wrap !== undefined && wrap.localName !== 'wrapNone') return 'square';
  const behind = getAttributeValue(holder, '', 'behindDoc');
  return behind === '1' || behind === 'true' ? 'behind' : 'front';
};

export const altOf = (drawing: XmlElement): string => {
  const holder = holderOf(drawing);
  const properties = holder === undefined ? undefined : wpChild(holder, 'docPr');
  return (properties === undefined ? undefined : getAttributeValue(properties, '', 'descr')) ?? '';
};

export const setAlt = (drawing: XmlElement, alt: string): void => {
  const holder = holderOf(drawing);
  const properties = holder === undefined ? undefined : wpChild(holder, 'docPr');
  if (properties === undefined) return;
  if (alt === '') removeAttribute(properties, '', 'descr');
  else setAttribute(properties, 'descr', alt);
};

export const setDrawingId = (drawing: XmlElement, id: number): void => {
  const holder = holderOf(drawing);
  const properties = holder === undefined ? undefined : wpChild(holder, 'docPr');
  if (properties !== undefined) setAttribute(properties, 'id', String(id));
};

export const extentOf = (drawing: XmlElement): { readonly cx: number; readonly cy: number } | undefined => {
  const holder = holderOf(drawing);
  const extent = holder === undefined ? undefined : wpChild(holder, 'extent');
  if (extent === undefined) return undefined;
  const [cx, cy] = ['cx', 'cy'].map((name) => Number(getAttributeValue(extent, '', name)));
  return cx !== undefined && cy !== undefined && cx > 0 && cy > 0 ? { cx, cy } : undefined;
};

export const setExtent = (drawing: XmlElement, cx: number, cy: number): void => {
  const holder = holderOf(drawing);
  const extent = holder === undefined ? undefined : wpChild(holder, 'extent');
  if (extent === undefined) return;
  const write = (element: XmlElement): void => {
    setAttribute(element, 'cx', String(cx));
    setAttribute(element, 'cy', String(cy));
  };
  write(extent);
  for (const element of descendants(drawing)) {
    if (!isA(element) || element.localName !== 'xfrm') continue;
    const size = childElements(element).find((child) => isA(child) && child.localName === 'ext');
    if (size !== undefined) write(size);
    return;
  }
};

const element = (
  holder: XmlElement,
  name: string,
  attributes: Readonly<Record<string, string>> = {},
): XmlElement => {
  const created = createElement(name, holder.prefix, holder.uri);
  for (const [key, value] of Object.entries(attributes)) setAttribute(created, key, value);
  created.parent = holder;
  return created;
};

const withText = (target: XmlElement, value: string): XmlElement => {
  target.selfClosing = false;
  target.children = [{ kind: 'text', value, parent: target }];
  return target;
};

export interface Place {
  readonly x: number;
  readonly y: number;
}

const positioned = (
  holder: XmlElement,
  axis: 'positionH' | 'positionV',
  relativeFrom: string,
  child: 'posOffset' | 'align',
  value: string,
): XmlElement => {
  const position = element(holder, axis, { relativeFrom });
  position.selfClosing = false;
  position.children = [withText(element(position, child), value)];
  return position;
};

const replaceChild = (holder: XmlElement, next: XmlElement): void => {
  const at = holder.children.findIndex(
    (child) => child.kind === 'element' && child.localName === next.localName,
  );
  if (at >= 0) holder.children[at] = next;
};

const wrapElement = (holder: XmlElement, wrap: PictureWrap): XmlElement => {
  if (wrap === 'square') return element(holder, 'wrapSquare', { wrapText: 'bothSides' });
  if (wrap === 'topAndBottom') return element(holder, 'wrapTopAndBottom');
  return element(holder, 'wrapNone');
};

const keepOnly = (holder: XmlElement, names: readonly string[]): void => {
  holder.attributes = holder.attributes.filter(
    (attribute) => attribute.prefix === 'xmlns' || names.includes(attribute.localName),
  );
};

const applyWrap = (holder: XmlElement, wrap: PictureWrap): void => {
  const gap = wrap === 'square' ? String(TEXT_GAP_EMU) : '0';
  setAttribute(holder, 'distL', gap);
  setAttribute(holder, 'distR', gap);
  setAttribute(holder, 'behindDoc', wrap === 'behind' ? '1' : '0');
  holder.children = holder.children.filter(
    (child) => child.kind !== 'element' || !WRAP_NAMES.includes(child.localName),
  );
  const before = holder.children.findIndex(
    (child) => child.kind === 'element' && child.localName === 'docPr',
  );
  holder.children.splice(Math.max(0, before), 0, wrapElement(holder, wrap));
};

export const makeInline = (drawing: XmlElement): boolean => {
  const holder = holderOf(drawing);
  if (holder === undefined || holder.localName === 'inline') return false;
  holder.localName = 'inline';
  keepOnly(holder, ['distT', 'distB', 'distL', 'distR']);
  setAttribute(holder, 'distL', '0');
  setAttribute(holder, 'distR', '0');
  holder.children = holder.children.filter(
    (child) =>
      child.kind !== 'element' ||
      ![...WRAP_NAMES, 'simplePos', 'positionH', 'positionV', 'sizeRelH', 'sizeRelV'].includes(
        child.localName,
      ),
  );
  return true;
};

export const makeFloating = (
  drawing: XmlElement,
  wrap: Exclude<PictureWrap, 'inline'>,
  place: Place,
  order: number,
): boolean => {
  const holder = holderOf(drawing);
  if (holder === undefined) return false;
  if (holder.localName === 'inline') {
    holder.localName = 'anchor';
    const defaults: Readonly<Record<string, string>> = {
      distT: '0',
      distB: '0',
      distL: '0',
      distR: '0',
      simplePos: '0',
      relativeHeight: String(BASE_HEIGHT + order),
      behindDoc: '0',
      locked: '0',
      layoutInCell: '1',
      allowOverlap: '1',
    };
    for (const [key, value] of Object.entries(defaults)) setAttribute(holder, key, value);
    holder.children.unshift(
      element(holder, 'simplePos', { x: '0', y: '0' }),
      positioned(holder, 'positionH', 'column', 'posOffset', String(place.x)),
      positioned(holder, 'positionV', 'paragraph', 'posOffset', String(place.y)),
    );
  }
  applyWrap(holder, wrap);
  return true;
};

export const placeFloating = (drawing: XmlElement, place: Place): boolean => {
  const holder = holderOf(drawing);
  if (holder === undefined || holder.localName !== 'anchor') return false;
  replaceChild(holder, positioned(holder, 'positionH', 'column', 'posOffset', String(place.x)));
  replaceChild(holder, positioned(holder, 'positionV', 'paragraph', 'posOffset', String(place.y)));
  return true;
};

export const alignFloating = (drawing: XmlElement, align: PictureAlign): boolean => {
  const holder = holderOf(drawing);
  if (holder === undefined || holder.localName !== 'anchor') return false;
  replaceChild(holder, positioned(holder, 'positionH', 'column', 'align', align));
  return true;
};

export const pointAtMedia = (drawing: XmlElement, relationshipId: string): boolean => {
  const blip = blipOf(drawing);
  const embed = blip?.attributes.find((attribute) => attribute.localName === 'embed');
  if (blip === undefined) return false;
  if (embed === undefined) {
    const prefixed = buildInlineDrawing({
      relationshipId,
      cx: 1,
      cy: 1,
      docPrId: 1,
      name: '',
      alt: '',
    });
    const donor = blipOf(prefixed);
    if (donor === undefined) return false;
    blip.attributes.push(...donor.attributes);
  } else {
    embed.value = relationshipId;
  }
  blip.attributes = blip.attributes.filter((attribute) => attribute.localName !== 'link');
  blip.children = blip.children.filter(
    (child) => child.kind !== 'element' || child.localName !== 'extLst',
  );
  const fill = blip.parent;
  if (fill !== undefined) {
    fill.children = fill.children.filter(
      (child) => child.kind !== 'element' || child.localName !== 'srcRect',
    );
  }
  return true;
};

export const orderOf = (drawing: XmlElement): number => {
  const holder = holderOf(drawing);
  const raw = holder === undefined ? undefined : getAttributeValue(holder, '', 'relativeHeight');
  const value = raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value - BASE_HEIGHT : 0;
};
