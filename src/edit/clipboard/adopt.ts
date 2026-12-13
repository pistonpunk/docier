import type { DocumentModel } from '../../model/index.js';
import {
  ParagraphProperties,
  childElements,
  findOrderedChild,
  insertOrdered,
  isWElement,
  setWAttr,
  wAttr,
} from '../../model/index.js';
import { R_NAMESPACE } from '../../ooxml/index.js';
import type { XmlElement, XmlNode } from '../../ooxml/xml/index.js';
import { declareNamespace } from '../../ooxml/xml/index.js';
import { cloneNode } from '../../ooxml/xml/tree.js';
import { embedOf, setDrawingId } from '../picture/drawing.js';
import { nextDocPrId } from '../picture/target.js';
import type { EditSession } from '../session.js';
import type { Slice } from './slice.js';
import { everyElement } from './slice.js';

const DROPPED: ReadonlySet<string> = new Set([
  'sectPr', 'commentRangeStart', 'commentRangeEnd', 'commentReference', 'del', 'moveFrom',
  'moveFromRangeStart', 'moveFromRangeEnd', 'moveToRangeStart', 'moveToRangeEnd', 'pPrChange',
  'rPrChange', 'tblPrChange', 'trPrChange', 'tcPrChange', 'tblGridChange', 'proofErr',
  'lastRenderedPageBreak', 'object', 'pict',
]);

const UNWRAPPED: ReadonlySet<string> = new Set(['ins', 'moveTo', 'smartTag', 'customXml']);

const NOTES: ReadonlyMap<string, 'footnote' | 'endnote'> = new Map([
  ['footnoteReference', 'footnote'],
  ['endnoteReference', 'endnote'],
]);

const TRACKING = /^(rsid\w*|paraId|textId)$/;

const replaceChildren = (
  element: XmlElement,
  visit: (child: XmlElement) => readonly XmlNode[],
): void => {
  element.children = element.children.flatMap((child) =>
    child.kind === 'element' ? visit(child) : [child],
  );
  for (const child of element.children) child.parent = element;
};

const cleaned = (model: DocumentModel, element: XmlElement, linkedAbove: boolean): void => {
  element.attributes = element.attributes.filter((attribute) => !TRACKING.test(attribute.localName));
  const linked = linkedAbove || isWElement(element, 'hyperlink');
  replaceChildren(element, (child) => {
    const own = isWElement(child);
    if (own && DROPPED.has(child.localName)) return [];
    const note = own ? NOTES.get(child.localName) : undefined;
    if (note !== undefined && !hasNote(model, note, wAttr(child, 'id'))) return [];
    cleaned(model, child, linked);
    const loose =
      own && (UNWRAPPED.has(child.localName) || (linked && child.localName === 'hyperlink'));
    return loose ? childElements(child).filter((inner) => !inner.localName.endsWith('Pr')) : [child];
  });
};

const hasNote = (
  model: DocumentModel,
  kind: 'footnote' | 'endnote',
  id: string | undefined,
): boolean =>
  model
    .storiesOfKind(kind)
    .some((story) => wAttr(story.element, 'id') === id);

const relationIds = (
  session: EditSession,
  partName: string,
  slice: Slice,
): ReadonlyMap<string, string> => {
  const pkg = session.model.package;
  const ids = new Map<string, string>();
  for (const entry of slice.media) {
    const placed = pkg.addMediaPartNow(partName, entry.bytes, entry.contentType, entry.extension);
    ids.set(entry.id, placed.relationship.id);
  }
  for (const link of slice.links) {
    const known = pkg
      .getRelationships(partName, link.type)
      .find((entry) => entry.target === link.target && entry.targetMode === 'External');
    const relationship =
      known ??
      pkg.addRelationship(partName, {
        type: link.type,
        target: link.target,
        targetMode: 'External',
      });
    ids.set(link.id, relationship.id);
  }
  return ids;
};

const relink = (element: XmlElement, ids: ReadonlyMap<string, string>, here: boolean): void => {
  replaceChildren(element, (child) => {
    if (child.localName === 'drawing') {
      const embed = embedOf(child);
      if (embed !== undefined && !ids.has(embed)) return here ? [child] : [];
    }
    relink(child, ids, here);
    let broken = false;
    child.attributes = child.attributes.filter((attribute) => {
      if (attribute.uri !== R_NAMESPACE) return true;
      const id = ids.get(attribute.value);
      if (id === undefined) {
        broken = true;
        return false;
      }
      attribute.value = id;
      return true;
    });
    const dead = broken && isWElement(child, 'hyperlink') && wAttr(child, 'anchor') === undefined;
    return dead ? child.children : [child];
  });
};

const adoptStyles = (session: EditSession, slice: Slice, blocks: readonly XmlElement[]): void => {
  const styles = session.model.styles;
  session.changeStyles(() => {
    for (const style of slice.styles) {
      const id = wAttr(style, 'styleId');
      if (styles === undefined || id === undefined || styles.hasStyle(id)) continue;
      const copy = cloneNode(style) as XmlElement;
      copy.attributes = copy.attributes.filter((attribute) => attribute.localName !== 'default');
      insertOrdered(styles.element, copy);
      styles.invalidate();
    }
    for (const element of everyElement(blocks)) {
      if (isWElement(element, 'pStyle')) styles?.ensure(wAttr(element, 'val') ?? '');
    }
  });
  for (const element of everyElement(blocks)) {
    for (const name of ['pStyle', 'rStyle', 'tblStyle']) {
      const owner = findOrderedChild(element, name);
      if (owner === undefined || !isWElement(owner, name)) continue;
      if (styles?.hasStyle(wAttr(owner, 'val') ?? '') === true) continue;
      element.children = element.children.filter((child) => child !== owner);
    }
  }
};

const adoptLists = (
  session: EditSession,
  slice: Slice,
  blocks: readonly XmlElement[],
  here: boolean,
): void => {
  const { model } = session;
  const ids = new Map<number, number>();
  session.changeNumbering(() => {
    for (const list of slice.lists) {
      if (here && model.numbering?.instance(list.numId) !== undefined) {
        ids.set(list.numId, list.numId);
        continue;
      }
      const numbering = model.ensureNumbering();
      const abstract = numbering.createAbstractNumbering();
      for (const child of childElements(list.abstract)) {
        if (['nsid', 'styleLink', 'numStyleLink'].includes(child.localName)) continue;
        const copy = cloneNode(child) as XmlElement;
        replaceChildren(copy, (inner) =>
          inner.localName === 'lvlPicBulletId' || inner.localName === 'pStyle' ? [] : [inner],
        );
        insertOrdered(abstract.element, copy);
      }
      ids.set(list.numId, numbering.createInstance(abstract.abstractNumId).numId);
    }
  });
  for (const element of everyElement(blocks)) {
    if (!isWElement(element, 'numPr')) continue;
    const id = findOrderedChild(element, 'numId');
    const old = Number(id === undefined ? 0 : wAttr(id, 'val'));
    if (id === undefined || old === 0) continue;
    const next = ids.get(old);
    if (next !== undefined) setWAttr(id, 'val', String(next));
    else if (element.parent !== undefined) {
      element.parent.children = element.parent.children.filter((child) => child !== element);
    }
  }
};

const renumber = (model: DocumentModel, blocks: readonly XmlElement[]): void => {
  let sdtId = 0;
  let bookmarkId = 0;
  const names = new Set<string>();
  for (const element of everyElement(model.stories().map((story) => story.element))) {
    if (element.localName === 'sdtPr') {
      const id = findOrderedChild(element, 'id');
      sdtId = Math.max(sdtId, Number(id === undefined ? 0 : wAttr(id, 'val')) || 0);
    }
    if (element.localName !== 'bookmarkStart') continue;
    bookmarkId = Math.max(bookmarkId, Number(wAttr(element, 'id')) || 0);
    names.add(wAttr(element, 'name') ?? '');
  }
  if (sdtId > 0x7fff0000) sdtId = 0;
  const bookmarks = new Map<string, string>();
  let docPrId = nextDocPrId(model);
  for (const element of [...everyElement(blocks)]) {
    if (isWElement(element, 'sdtPr')) {
      const id = findOrderedChild(element, 'id');
      sdtId += 1;
      if (id !== undefined) setWAttr(id, 'val', String(sdtId));
    }
    if (element.localName === 'drawing') {
      setDrawingId(element, docPrId);
      docPrId += 1;
    }
    if (!isWElement(element, 'bookmarkStart') && !isWElement(element, 'bookmarkEnd')) continue;
    const id = wAttr(element, 'id') ?? '';
    if (element.localName === 'bookmarkStart' && !names.has(wAttr(element, 'name') ?? '')) {
      bookmarkId += 1;
      bookmarks.set(id, String(bookmarkId));
    }
    const next = bookmarks.get(id);
    if (next !== undefined) setWAttr(element, 'id', next);
    else if (element.parent !== undefined) {
      element.parent.children = element.parent.children.filter((child) => child !== element);
    }
  }
};

const bindNamespaces = (root: XmlElement, blocks: readonly XmlElement[]): void => {
  let top = root;
  while (top.parent !== undefined) top = top.parent;
  const declaredOn = (element: XmlElement): readonly (readonly [string, string])[] =>
    element.attributes
      .filter((attribute) => attribute.prefix === 'xmlns')
      .map((attribute) => [attribute.localName, attribute.value] as const);
  const missing = (
    element: XmlElement,
    above: ReadonlyMap<string, string>,
    out: Map<string, string>,
  ): void => {
    const bound = new Map([...above, ...declaredOn(element)]);
    for (const { prefix, uri } of [element, ...element.attributes]) {
      if (prefix === '' || prefix === 'xml' || prefix === 'xmlns' || uri === '') continue;
      if (bound.get(prefix) !== uri) out.set(prefix, uri);
    }
    for (const child of childElements(element)) missing(child, bound, out);
  };
  const known = new Map(declaredOn(top));
  for (const block of blocks) {
    const out = new Map<string, string>();
    missing(block, known, out);
    for (const [prefix, uri] of out) declareNamespace(block, prefix, uri);
  }
};

export const adoptSlice = (
  session: EditSession,
  partName: string,
  root: XmlElement,
  slice: Slice,
  here: boolean,
): readonly XmlElement[] => {
  const copies = new Map<XmlElement, XmlElement>();
  const blocks = slice.blocks.map((block) => {
    const copy = cloneNode(block) as XmlElement;
    copies.set(block, copy);
    cleaned(session.model, copy, false);
    return copy;
  });
  const ids = relationIds(session, partName, slice);
  for (const block of blocks) relink(block, ids, here);
  adoptStyles(session, slice, blocks);
  adoptLists(session, slice, blocks, here);
  renumber(session.model, blocks);
  bindNamespaces(root, blocks);
  for (const [source, mark] of slice.marks ?? []) {
    const copy = copies.get(source) ?? nestedCopy(slice.blocks, blocks, source);
    if (copy === undefined) continue;
    ParagraphProperties.inOwner(copy).numbering.level = mark.level;
  }
  return blocks;
};

export const nestedCopy = (
  sources: readonly XmlElement[],
  copies: readonly XmlElement[],
  wanted: XmlElement,
): XmlElement | undefined => {
  const path: number[] = [];
  let current = wanted;
  while (!sources.includes(current)) {
    const parent = current.parent;
    if (parent === undefined) return undefined;
    path.unshift(childElements(parent).indexOf(current));
    current = parent;
  }
  let found = copies[sources.indexOf(current)];
  for (const at of path) found = found === undefined ? undefined : childElements(found)[at];
  return found;
};
