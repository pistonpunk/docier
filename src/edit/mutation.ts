import { dissolveBreak } from './page/section-model.js';
import type { XmlElement, XmlNode } from '../ooxml/xml/index.js';
import { cloneNode, insertChild, indexOfChild } from '../ooxml/xml/tree.js';
import type { DocumentModel } from '../model/index.js';
import {
  Paragraph,
  ParagraphProperties,
  RunProperties,
  childElements,
  createWElement,
  findOrderedChild,
  insertOrdered,
  isWElement,
  removeElement,
  removeWAttr,
  runContentKindOf,
  selectAlternateContent,
  setElementText,
  setWAttr,
  textOfElement,
  wAttr,
} from '../model/index.js';
import { edgeOf, fieldDepthChange, openFieldIndex, tokenControlOf } from './inline-edge.js';
import { twip } from '../units/index.js';
import type { HalfPoint } from '../units/index.js';

export interface RunFormatPatch {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strike?: boolean;
  readonly allCaps?: boolean;
  readonly smallCaps?: boolean;
  readonly verticalAlign?: 'baseline' | 'superscript' | 'subscript';
  readonly fontFamily?: string;
  readonly sizeHalfPoints?: number;
  readonly color?: string;
  readonly highlight?: string;
  readonly clear?: boolean;
}

export interface ParagraphFormatPatch {
  readonly alignment?: 'left' | 'right' | 'center' | 'both' | 'distribute';
  readonly styleId?: string;
  readonly spaceBeforeTwips?: number;
  readonly spaceAfterTwips?: number;
  readonly indentLeftTwips?: number;
  readonly indentRightTwips?: number;
  readonly indentFirstLineTwips?: number;
  readonly keepNext?: boolean;
  readonly keepLines?: boolean;
  readonly pageBreakBefore?: boolean;
}

const RUN_PROPERTY_LOCAL_NAME = 'rPr';
const PARAGRAPH_PROPERTY_LOCAL_NAME = 'pPr';

const isTextElement = (element: XmlElement): boolean =>
  isWElement(element, 't') || isWElement(element, 'delText');

const contentLength = (element: XmlElement): number => {
  if (runContentKindOf(element) !== 'opaque') return ingestedLength(element);
  let total = 0;
  for (const child of childElements(element)) total += contentLength(child);
  return total;
};

const ingestedLength = (element: XmlElement): number => {
  switch (runContentKindOf(element)) {
    case 'text':
      return textOfElement(element).length;
    case 'tab':
    case 'break':
    case 'carriageReturn':
    case 'noBreakHyphen':
    case 'softHyphen':
    case 'drawing':
    case 'picture':
    case 'object':
    case 'noteReference':
      return 1;
    case 'symbol':
      return wAttr(element, 'char') === undefined ? 0 : 1;
    case 'alternateContent': {
      const chosen = selectAlternateContent(element).element;
      if (chosen === undefined) return 0;
      let total = 0;
      for (const child of childElements(chosen)) total += ingestedLength(child);
      return total;
    }
    default:
      return 0;
  }
};

export interface RunSpan {
  readonly element: XmlElement;
  readonly start: number;
  readonly end: number;
}

export const runSpans = (model: DocumentModel, paragraph: XmlElement): readonly RunSpan[] => {
  const spans: RunSpan[] = [];
  const view = Paragraph.of(model.context, paragraph);
  let offset = 0;
  for (const run of view.runs()) {
    if (model.resolveRunProperties(view, run.properties.element).hidden === true) {
      spans.push({ element: run.element, start: offset, end: offset });
      continue;
    }
    const length = contentLength(run.element);
    spans.push({ element: run.element, start: offset, end: offset + length });
    offset += length;
  }
  return spans;
};

export const paragraphLength = (model: DocumentModel, paragraph: XmlElement): number => {
  const spans = runSpans(model, paragraph);
  return spans[spans.length - 1]?.end ?? 0;
};

const OBJECT_PLACEHOLDER = '￼';

const runContentText = (element: XmlElement): string => {
  switch (runContentKindOf(element)) {
    case 'text':
    case 'deletedText':
      return textOfElement(element);
    case 'tab':
      return '\t';
    case 'break':
    case 'carriageReturn':
      return '\n';
    case 'noBreakHyphen':
      return '‑';
    case 'softHyphen':
      return '­';
    case 'drawing':
    case 'picture':
    case 'object':
    case 'noteReference':
      return OBJECT_PLACEHOLDER;
    case 'symbol': {
      const code = wAttr(element, 'char');
      if (code === undefined) return '';
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : OBJECT_PLACEHOLDER;
    }
    case 'alternateContent': {
      const chosen = selectAlternateContent(element).element;
      if (chosen === undefined) return '';
      let out = '';
      for (const child of childElements(chosen)) out += runContentText(child);
      return out;
    }
    default:
      return '';
  }
};

const runText = (element: XmlElement): string => {
  if (runContentKindOf(element) !== 'opaque') return runContentText(element);
  let out = '';
  for (const child of childElements(element)) out += runText(child);
  return out;
};

export const paragraphTextOf = (model: DocumentModel, paragraph: XmlElement): string => {
  const view = Paragraph.of(model.context, paragraph);
  let out = '';
  for (const run of view.runs()) {
    if (model.resolveRunProperties(view, run.properties.element).hidden === true) continue;
    out += runText(run.element);
  }
  return out;
};

const runPropertiesOf = (run: XmlElement): XmlElement | undefined =>
  findOrderedChild(run, RUN_PROPERTY_LOCAL_NAME);

const partition = (
  parent: XmlElement,
  offset: number,
): { readonly left: readonly XmlNode[]; readonly right: readonly XmlNode[] } => {
  const left: XmlNode[] = [];
  const right: XmlNode[] = [];
  let at = 0;
  let split = false;
  for (const child of parent.children) {
    if (split) {
      right.push(child);
      continue;
    }
    if (child.kind !== 'element' || isWElement(child, RUN_PROPERTY_LOCAL_NAME)) {
      left.push(child);
      continue;
    }
    const length = contentLength(child);
    if (at + length <= offset) {
      left.push(child);
      at += length;
      continue;
    }
    if (at >= offset) {
      split = true;
      right.push(child);
      continue;
    }
    if (!isTextElement(child)) {
      const inner = partition(child, offset - at);
      if (inner.right.length === 0) {
        left.push(child);
        at += length;
        continue;
      }
      child.children = [...inner.left];
      for (const node of child.children) node.parent = child;
      const tail = cloneNode(child) as XmlElement;
      tail.children = [...inner.right];
      for (const node of tail.children) node.parent = tail;
      tail.selfClosing = false;
      left.push(child);
      right.push(tail);
      at += length;
      split = true;
      continue;
    }
    const text = textOfElement(child);
    const keep = offset - at;
    const tail = cloneNode(child) as XmlElement;
    setElementText(child, text.slice(0, keep));
    setElementText(tail, text.slice(keep));
    left.push(child);
    right.push(tail);
    at += length;
    split = true;
  }
  return { left, right };
};

const keepBefore = (parent: XmlElement, offset: number): void => {
  const split = partition(parent, offset);
  parent.children = [...split.left];
  for (const node of parent.children) node.parent = parent;
};

const detachAfter = (parent: XmlElement, offset: number): readonly XmlNode[] => {
  const split = partition(parent, offset);
  parent.children = [...split.left];
  for (const node of parent.children) node.parent = parent;
  return split.right;
};

export const splitRunAt = (run: XmlElement, offset: number): XmlElement | undefined => {
  const total = contentLength(run);
  if (offset <= 0 || offset >= total) return undefined;
  const parent = run.parent;
  if (parent === undefined) return undefined;
  const tail = createWElement(parent, 'r');
  const properties = runPropertiesOf(run);
  if (properties !== undefined) {
    const copy = cloneNode(properties) as XmlElement;
    copy.parent = tail;
    tail.children.push(copy);
  }
  for (const node of detachAfter(run, offset)) {
    node.parent = tail;
    tail.children.push(node);
  }
  tail.selfClosing = false;
  insertChild(parent, indexOfChild(parent, run) + 1, tail);
  return tail;
};

const insertRunAt = (
  parent: XmlElement,
  index: number,
  properties: XmlNode | undefined,
): XmlElement => {
  const run = createWElement(parent, 'r');
  if (properties !== undefined) {
    const copy = cloneNode(properties) as XmlElement;
    copy.parent = run;
    run.children.push(copy);
  }
  run.selfClosing = false;
  insertChild(parent, Math.max(0, Math.min(parent.children.length, index)), run);
  return run;
};

const appendText = (run: XmlElement, value: string): void => {
  if (value === '') return;
  const text = createWElement(run, 't');
  setElementText(text, value);
  insertOrdered(run, text);
  run.selfClosing = false;
};

const overwriteIn = (element: XmlElement, at: number, from: number, text: string): void => {
  let cursor = at;
  for (const child of childElements(element)) {
    if (isWElement(child, RUN_PROPERTY_LOCAL_NAME)) continue;
    const length = contentLength(child);
    const start = Math.max(from, cursor);
    const end = Math.min(from + text.length, cursor + length);
    if (end > start) {
      if (isTextElement(child)) {
        const current = textOfElement(child);
        setElementText(
          child,
          current.slice(0, start - cursor) +
            text.slice(start - from, end - from) +
            current.slice(end - cursor),
        );
      } else {
        overwriteIn(child, cursor, from, text);
      }
    }
    cursor += length;
  }
};

export const overwriteText = (
  model: DocumentModel,
  paragraph: XmlElement,
  from: number,
  text: string,
): void => {
  for (const span of runSpans(model, paragraph)) {
    if (span.end <= from || span.start >= from + text.length) continue;
    overwriteIn(span.element, span.start, from, text);
  }
  model.context.forgetSubtree(paragraph);
};

export interface InsertionPoint {
  readonly parent: XmlElement;
  readonly index: number;
  readonly properties: XmlNode | undefined;
}

const MARK_ONLY_PROPERTIES: ReadonlySet<string> = new Set(['ins', 'del', 'moveFrom', 'moveTo', 'rPrChange']);

const LINK_PROPERTIES: ReadonlySet<string> = new Set(['rStyle', 'color', 'u']);

export const markRunPropertiesOf = (paragraph: XmlElement): XmlElement | undefined => {
  const properties = findOrderedChild(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  const mark = properties === undefined ? undefined : findOrderedChild(properties, RUN_PROPERTY_LOCAL_NAME);
  if (mark === undefined) return undefined;
  return withoutProperties(mark, MARK_ONLY_PROPERTIES);
};

const withoutProperties = (
  properties: XmlElement,
  names: ReadonlySet<string>,
): XmlElement | undefined => {
  const copy = cloneNode(properties) as XmlElement;
  copy.children = copy.children.filter(
    (child) => child.kind === 'element' && !names.has(child.localName),
  );
  return copy.children.length === 0 ? undefined : copy;
};

const typedPropertiesAt = (
  previous: RunSpan | undefined,
  next: RunSpan | undefined,
): XmlNode | undefined => {
  if (previous === undefined) {
    return next === undefined ? undefined : runPropertiesOf(next.element);
  }
  const properties = runPropertiesOf(previous.element);
  if (edgeOf(previous.element, 'end')?.link !== true || properties === undefined) return properties;
  return withoutProperties(properties, LINK_PROPERTIES);
};

interface Boundary {
  readonly previous: RunSpan | undefined;
  readonly next: RunSpan | undefined;
}

const boundaryAt = (spans: readonly RunSpan[], at: number): Boundary => {
  let depth = 0;
  let fallback: Boundary | undefined;
  for (let index = 0; index <= spans.length; index += 1) {
    const previous = spans[index - 1];
    const next = spans[index];
    if (previous !== undefined) depth += fieldDepthChange(previous.element);
    const offset = previous?.end ?? 0;
    if (offset < at) continue;
    fallback = { previous, next };
    if (depth <= 0) return fallback;
  }
  return fallback ?? { previous: spans[spans.length - 1], next: undefined };
};

const pointBeside = (
  element: XmlElement,
  side: 'before' | 'after',
  properties: XmlNode | undefined,
): InsertionPoint | undefined => {
  const parent = element.parent;
  if (parent === undefined) return undefined;
  return { parent, index: indexOfChild(parent, element) + (side === 'after' ? 1 : 0), properties };
};

export const insertionPoint = (
  model: DocumentModel,
  paragraph: XmlElement,
  at: number,
): InsertionPoint | undefined => {
  const spans = runSpans(model, paragraph);
  if (spans.length === 0) {
    if (paragraph.parent === undefined) return undefined;
    return {
      parent: paragraph,
      index: paragraph.children.length,
      properties: markRunPropertiesOf(paragraph),
    };
  }
  for (const span of spans) {
    if (at <= span.start || at >= span.end) continue;
    const token = tokenControlOf(span.element);
    if (token !== undefined) return pointBeside(token, 'after', runPropertiesOf(span.element));
    splitRunAt(span.element, at - span.start);
    return pointBeside(span.element, 'after', runPropertiesOf(span.element));
  }
  const { previous, next } = boundaryAt(spans, at);
  const properties = typedPropertiesAt(previous, next);
  const before = previous === undefined ? undefined : edgeOf(previous.element, 'end');
  const after = next === undefined ? undefined : edgeOf(next.element, 'start');
  if (previous !== undefined && before === undefined) {
    return pointBeside(previous.element, 'after', properties);
  }
  if (next !== undefined && after === undefined) return pointBeside(next.element, 'before', properties);
  if (before !== undefined) return pointBeside(before.element, 'after', properties);
  return after === undefined ? undefined : pointBeside(after.element, 'before', properties);
};

const spliceText = (
  model: DocumentModel,
  paragraph: XmlElement,
  at: number,
  text: string,
): boolean => {
  const spans = runSpans(model, paragraph);
  const inside = spans.find((span) => at > span.start && at < span.end);
  const boundary = inside === undefined ? boundaryAt(spans, at) : undefined;
  const span = inside ?? boundary?.previous;
  if (span === undefined || (inside === undefined && span.end !== at)) return false;
  if (span.end <= span.start || tokenControlOf(span.element) !== undefined) return false;
  if (inside === undefined && edgeOf(span.element, 'end') !== undefined) return false;
  let offset = at - span.start;
  for (const child of childElements(span.element)) {
    const length = contentLength(child);
    if (length === 0) continue;
    if (isWElement(child, 't') && offset <= length && offset > 0) {
      const value = textOfElement(child);
      setElementText(child, value.slice(0, offset) + text + value.slice(offset));
      model.context.forgetSubtree(paragraph);
      return true;
    }
    if (offset <= length) return false;
    offset -= length;
  }
  return false;
};

export type RevisionEvent = 'ins' | 'del' | 'moveFrom' | 'moveTo';

export interface RevisionMark {
  readonly author: string;
  readonly date: string;
  readonly id: number;
  readonly event?: RevisionEvent | undefined;
}

const REVISION_KIND_ATTRIBUTE = 'author';

const revisionElement = (
  parent: XmlElement,
  kind: RevisionEvent,
  mark: RevisionMark,
): XmlElement => {
  const element = createWElement(parent, kind);
  setWAttr(element, 'id', String(mark.id));
  setWAttr(element, 'author', mark.author);
  setWAttr(element, 'date', mark.date);
  element.selfClosing = false;
  return element;
};

const sameAuthor = (element: XmlElement, mark: RevisionMark): boolean =>
  isWElement(element) && wAttr(element, REVISION_KIND_ATTRIBUTE) === mark.author;

const wrapInRevision = (
  parent: XmlElement,
  index: number,
  run: XmlElement,
  event: RevisionEvent,
  mark: RevisionMark,
): void => {
  const previous = parent.children[index - 1];
  if (
    previous !== undefined &&
    previous.kind === 'element' &&
    isWElement(previous, event) &&
    sameAuthor(previous, mark)
  ) {
    previous.children.push(run);
    run.parent = previous;
    removeFromParent(parent, run);
    return;
  }
  const wrapper = revisionElement(parent, event, mark);
  insertChild(parent, index, wrapper);
  wrapper.children.push(run);
  run.parent = wrapper;
  removeFromParent(parent, run);
};

const removeFromParent = (parent: XmlElement, child: XmlNode): void => {
  parent.children = parent.children.filter((node) => node !== child);
};

export const insertTextAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  text: string,
  patch?: RunFormatPatch,
  revision?: RevisionMark | undefined,
): boolean => {
  if (text === '' && patch === undefined) return false;
  const total = paragraphLength(model, paragraph);
  const at = Math.max(0, Math.min(total, offset));
  if (patch === undefined && revision === undefined && spliceText(model, paragraph, at, text)) {
    return true;
  }
  const point = insertionPoint(model, paragraph, at);
  if (point === undefined) return false;
  const run = insertRunAt(point.parent, point.index, point.properties);
  appendText(run, text);
  if (patch !== undefined) applyRunPatchToElement(run, patch);
  if (revision !== undefined) {
    wrapInRevision(point.parent, point.index, run, revision.event ?? 'ins', revision);
  }
  model.context.forgetSubtree(paragraph);
  return true;
};

export const insertBreakAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  kind: 'line' | 'page' | 'column' = 'line',
): boolean => {
  const total = paragraphLength(model, paragraph);
  const at = Math.max(0, Math.min(total, offset));
  const point = insertionPoint(model, paragraph, at);
  if (point === undefined) return false;
  const run = insertRunAt(point.parent, point.index, point.properties);
  const br = createWElement(run, 'br');
  if (kind !== 'line') setWAttr(br, 'type', kind);
  br.parent = run;
  run.children.push(br);
  run.selfClosing = false;
  model.context.forgetSubtree(paragraph);
  return true;
};

export const insertTabAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
): boolean => {
  const total = paragraphLength(model, paragraph);
  const at = Math.max(0, Math.min(total, offset));
  const point = insertionPoint(model, paragraph, at);
  if (point === undefined) return false;
  const run = insertRunAt(point.parent, point.index, point.properties);
  const tab = createWElement(run, 'tab');
  tab.parent = run;
  run.children.push(tab);
  run.selfClosing = false;
  model.context.forgetSubtree(paragraph);
  return true;
};

const deleteFromRun = (run: XmlElement, start: number, end: number): void => {
  const total = contentLength(run);
  const from = Math.max(0, Math.min(total, start));
  const to = Math.max(from, Math.min(total, end));
  if (to <= from) return;
  if (from === 0 && to >= total) {
    removeElement(run);
    return;
  }
  const tail = detachAfter(run, to);
  keepBefore(run, from);
  for (const node of tail) {
    if (node.kind === 'element' && isWElement(node, RUN_PROPERTY_LOCAL_NAME)) continue;
    node.parent = run;
    run.children.push(node);
  }
  if (run.children.length === 0) removeElement(run);
};

const markRunDeleted = (run: XmlElement, mark: RevisionMark): void => {
  const parent = run.parent;
  if (parent === undefined) return;
  const index = indexOfChild(parent, run);
  for (const child of run.children) {
    if (child.kind !== 'element' || !isWElement(child, 't')) continue;
    const value = textOfElement(child);
    const replacement = createWElement(run, 'delText');
    setElementText(replacement, value);
    replacement.parent = run;
    run.children[run.children.indexOf(child)] = replacement;
  }
  if (run.children.length === 0) return;
  const wrapper = revisionElement(parent, mark.event ?? 'del', mark);
  insertChild(parent, index, wrapper);
  wrapper.children.push(run);
  run.parent = wrapper;
  removeFromParent(parent, run);
};

const isOwnInsertion = (run: XmlElement, mark: RevisionMark): boolean => {
  const parent = run.parent;
  return parent !== undefined && isWElement(parent, 'ins') && sameAuthor(parent, mark);
};

export const deleteRangeIn = (
  model: DocumentModel,
  paragraph: XmlElement,
  start: number,
  end: number,
  revision?: RevisionMark | undefined,
): boolean => {
  if (end <= start) return false;
  const spans = [...runSpans(model, paragraph)];
  let changed = false;
  for (const span of spans) {
    const from = Math.max(span.start, start);
    const to = Math.min(span.end, end);
    if (to <= from) continue;
    if (revision === undefined) {
      deleteFromRun(span.element, from - span.start, to - span.start);
      changed = true;
      continue;
    }
    if (isOwnInsertion(span.element, revision)) {
      deleteFromRun(span.element, from - span.start, to - span.start);
      changed = true;
      continue;
    }
    recordDeletionIn(span.element, from - span.start, to - span.start, revision);
    changed = true;
  }
  if (changed) model.context.forgetSubtree(paragraph);
  return changed;
};

const recordDeletionIn = (
  run: XmlElement,
  start: number,
  end: number,
  mark: RevisionMark,
): void => {
  const total = contentLength(run);
  const from = Math.max(0, Math.min(total, start));
  const to = Math.max(from, Math.min(total, end));
  if (to <= from) return;
  splitRunAt(run, to);
  const target = from === 0 ? run : splitRunAt(run, from);
  if (target === undefined) return;
  markRunDeleted(target, mark);
};

export const wrapRangeAsRevision = (
  model: DocumentModel,
  paragraph: XmlElement,
  start: number,
  end: number,
  mark: RevisionMark,
): boolean => {
  const event = mark.event ?? 'ins';
  const covered: XmlElement[] = [];
  for (const span of runSpans(model, paragraph)) {
    const from = Math.max(span.start, start);
    const to = Math.min(span.end, end);
    if (to <= from) continue;
    if (from <= span.start && to >= span.end) {
      covered.push(span.element);
      continue;
    }
    const piece = from <= span.start ? span.element : splitRunAt(span.element, from - span.start);
    if (piece === undefined) continue;
    if (to - from < contentLength(piece)) splitRunAt(piece, to - from);
    covered.push(piece);
  }
  let changed = false;
  for (const run of covered) {
    const parent = run.parent;
    if (parent === undefined || isWElement(parent, event)) continue;
    wrapInRevision(parent, indexOfChild(parent, run), run, event, mark);
    changed = true;
  }
  if (changed) model.context.forgetSubtree(paragraph);
  return changed;
};

const ensureParagraphProperties = (paragraph: XmlElement): XmlElement => {
  const existing = findOrderedChild(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  if (existing !== undefined) return existing;
  const created = createWElement(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  created.parent = paragraph;
  paragraph.children.unshift(created);
  paragraph.selfClosing = false;
  return created;
};

export const setMarkRunProperties = (paragraph: XmlElement, properties: XmlNode | undefined): void => {
  const existing = findOrderedChild(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  const mark = existing === undefined ? undefined : findOrderedChild(existing, RUN_PROPERTY_LOCAL_NAME);
  if (mark !== undefined) removeElement(mark);
  if (properties === undefined || properties.kind !== 'element') return;
  const copy = withoutProperties(properties, MARK_ONLY_PROPERTIES);
  if (copy !== undefined) insertOrdered(ensureParagraphProperties(paragraph), copy);
};

const takeProperty = (properties: XmlElement | undefined, name: string): XmlElement | undefined => {
  const found = properties === undefined ? undefined : findOrderedChild(properties, name);
  if (found !== undefined) removeElement(found);
  return found;
};

const styleAfter = (model: DocumentModel, paragraph: XmlElement): string | undefined => {
  const styles = model.styles;
  const styleId = ParagraphProperties.inOwner(paragraph).styleId;
  if (styles === undefined || styleId === undefined) return undefined;
  const style = styles.style(styleId);
  const declared = style?.next;
  if (declared !== undefined && declared !== styleId) return declared;
  if (declared === undefined && /^(heading|title|subtitle)/i.test(style?.name ?? styleId)) {
    return styles.defaultStyle('paragraph')?.styleId ?? 'Normal';
  }
  return undefined;
};

export const splitParagraphAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
): XmlElement | undefined => {
  const parent = paragraph.parent;
  if (parent === undefined) return undefined;
  const total = paragraphLength(model, paragraph);
  const at = Math.max(0, Math.min(total, offset));
  const spans = runSpans(model, paragraph);
  const carriedMark =
    at === total && total > 0 ? typedPropertiesAt(boundaryAt(spans, at).previous, undefined) : undefined;
  const followingStyle = at === total && total > 0 ? styleAfter(model, paragraph) : undefined;
  const tail = createWElement(parent, 'p');
  const properties = findOrderedChild(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  if (properties !== undefined) {
    const copy = cloneNode(properties) as XmlElement;
    copy.parent = tail;
    tail.children.push(copy);
    takeProperty(properties, 'sectPr');
    if (at > 0) takeProperty(copy, 'pageBreakBefore');
    if (followingStyle !== undefined) {
      copy.children = copy.children.filter(
        (child) => child.kind === 'element' && (child.localName === 'sectPr' || child.localName === 'bidi'),
      );
      ParagraphProperties.inOwner(tail).styleId = followingStyle;
    }
  }
  const moved = [...detachAfter(paragraph, at)];
  const kept = paragraph.children.filter((child): child is XmlElement => child.kind === 'element');
  const open = openFieldIndex(kept);
  if (open !== undefined) {
    const first = kept[open];
    const from = first === undefined ? paragraph.children.length : paragraph.children.indexOf(first);
    moved.unshift(...paragraph.children.splice(from));
  }
  for (const node of moved) {
    node.parent = tail;
    tail.children.push(node);
  }
  tail.selfClosing = false;
  if (at === total && total > 0 && followingStyle === undefined) {
    setMarkRunProperties(tail, carriedMark);
  }
  insertChild(parent, indexOfChild(parent, paragraph) + 1, tail);
  model.context.forgetSubtree(paragraph);
  model.context.forgetSubtree(tail);
  return tail;
};

export const joinParagraphInto = (
  model: DocumentModel,
  previous: XmlElement,
  paragraph: XmlElement,
): boolean => {
  if (paragraph.parent === undefined) return false;
  dissolveBreak(model, previous);
  const carried = paragraph.children.filter(
    (child) => !(child.kind === 'element' && isWElement(child, PARAGRAPH_PROPERTY_LOCAL_NAME)),
  );
  for (const node of carried) {
    node.parent = previous;
    previous.children.push(node);
  }
  paragraph.children = paragraph.children.filter((child) => !carried.includes(child));
  keepSection(previous, paragraph);
  removeElement(paragraph);
  previous.selfClosing = false;
  model.context.forgetSubtree(previous);
  return true;
};

export const keepSection = (target: XmlElement, removed: XmlElement): void => {
  const section = takeProperty(findOrderedChild(removed, PARAGRAPH_PROPERTY_LOCAL_NAME), 'sectPr');
  if (section === undefined) return;
  const properties = ensureParagraphProperties(target);
  takeProperty(properties, 'sectPr');
  insertOrdered(properties, section);
};

const writeOnOff = (properties: XmlElement, localName: string, value: boolean): void => {
  const existing = findOrderedChild(properties, localName);
  if (existing === undefined) {
    const element = createWElement(properties, localName);
    if (!value) setWAttr(element, 'val', '0');
    insertOrdered(properties, element);
    return;
  }
  if (value) removeWAttr(existing, 'val');
  else setWAttr(existing, 'val', '0');
};

export const applyRunPatchToProperties = (properties: XmlElement, patch: RunFormatPatch): void => {
  if (patch.clear === true) properties.children = [];
  const props = RunProperties.of(properties);
  if (patch.bold !== undefined) writeOnOff(properties, 'b', patch.bold);
  if (patch.italic !== undefined) writeOnOff(properties, 'i', patch.italic);
  if (patch.strike !== undefined) writeOnOff(properties, 'strike', patch.strike);
  if (patch.allCaps !== undefined) writeOnOff(properties, 'caps', patch.allCaps);
  if (patch.smallCaps !== undefined) writeOnOff(properties, 'smallCaps', patch.smallCaps);
  if (patch.underline !== undefined) props.underline.style = patch.underline ? 'single' : 'none';
  if (patch.verticalAlign !== undefined) props.verticalAlign = patch.verticalAlign;
  if (patch.color !== undefined) props.color = patch.color;
  if (patch.highlight !== undefined) props.highlight = patch.highlight;
  if (patch.sizeHalfPoints !== undefined) props.size = patch.sizeHalfPoints as HalfPoint;
  if (patch.fontFamily !== undefined) {
    const fonts = props.fonts;
    fonts.ascii = patch.fontFamily;
    fonts.hAnsi = patch.fontFamily;
    fonts.cs = patch.fontFamily;
  }
};

export const applyRunPatchToElement = (run: XmlElement, patch: RunFormatPatch): void =>
  applyRunPatchToProperties(RunProperties.inOwner(run).ensure(), patch);

export const clearRunPropertiesElement = (properties: XmlElement): boolean => removeElement(properties);

export const clearRunProperties = (run: XmlElement): boolean => {
  const properties = runPropertiesOf(run);
  if (properties === undefined) return false;
  return removeElement(properties);
};

const splitBoundary = (model: DocumentModel, paragraph: XmlElement, at: number): void => {
  let split = false;
  for (const span of runSpans(model, paragraph)) {
    if (at > span.start && at < span.end) {
      splitRunAt(span.element, at - span.start);
      split = true;
    }
  }
  if (split) model.context.forgetSubtree(paragraph);
};

export const setRunPropertiesOnRange = (
  model: DocumentModel,
  paragraph: XmlElement,
  start: number,
  end: number,
  patch: RunFormatPatch,
): boolean => {
  if (end <= start) return false;
  splitBoundary(model, paragraph, start);
  splitBoundary(model, paragraph, end);
  const covered: XmlElement[] = [];
  for (const span of runSpans(model, paragraph)) {
    if (span.start >= start && span.end <= end && span.end > span.start) covered.push(span.element);
  }
  for (const run of covered) applyRunPatchToElement(run, patch);
  model.context.forgetSubtree(paragraph);
  return covered.length > 0;
};

export const clearRunFormattingOnRange = (
  model: DocumentModel,
  paragraph: XmlElement,
  start: number,
  end: number,
): boolean => {
  if (end <= start) return false;
  splitBoundary(model, paragraph, start);
  splitBoundary(model, paragraph, end);
  let changed = false;
  for (const span of runSpans(model, paragraph)) {
    if (span.start >= start && span.end <= end && span.end > span.start) {
      if (clearRunProperties(span.element)) changed = true;
    }
  }
  if (changed) model.context.forgetSubtree(paragraph);
  return changed;
};

export const clearParagraphProperties = (paragraph: XmlElement): boolean => {
  const properties = findOrderedChild(paragraph, PARAGRAPH_PROPERTY_LOCAL_NAME);
  if (properties === undefined) return false;
  return removeElement(properties);
};

const caretRun = (model: DocumentModel, paragraph: XmlElement, at: number): XmlElement | undefined => {
  const spans = runSpans(model, paragraph);
  for (const span of spans) {
    if (at > span.start && at <= span.end) return span.element;
  }
  return spans[0]?.element;
};

export const setRunPropertiesAtCaret = (
  model: DocumentModel,
  paragraph: XmlElement,
  at: number,
  patch: RunFormatPatch,
): boolean => {
  const run = caretRun(model, paragraph, at);
  if (run === undefined) return false;
  applyRunPatchToElement(run, patch);
  model.context.forgetSubtree(paragraph);
  return true;
};

export const clearRunFormattingAtCaret = (
  model: DocumentModel,
  paragraph: XmlElement,
  at: number,
): boolean => {
  const run = caretRun(model, paragraph, at);
  if (run === undefined) return false;
  const changed = clearRunProperties(run);
  if (changed) model.context.forgetSubtree(paragraph);
  return changed;
};

export const setParagraphProperties = (paragraph: XmlElement, patch: ParagraphFormatPatch): void => {
  const props = ParagraphProperties.inOwner(paragraph);
  if (patch.alignment !== undefined) props.justification = patch.alignment;
  if (patch.styleId !== undefined) props.styleId = patch.styleId;
  if (patch.spaceBeforeTwips !== undefined) props.spacing.before = twip(patch.spaceBeforeTwips);
  if (patch.spaceAfterTwips !== undefined) props.spacing.after = twip(patch.spaceAfterTwips);
  if (patch.indentLeftTwips !== undefined) props.indentation.left = twip(patch.indentLeftTwips);
  if (patch.indentRightTwips !== undefined) props.indentation.right = twip(patch.indentRightTwips);
  if (patch.indentFirstLineTwips !== undefined) props.indentation.firstLine = twip(patch.indentFirstLineTwips);
  if (patch.keepNext !== undefined) props.keepNext = patch.keepNext;
  if (patch.keepLines !== undefined) props.keepLines = patch.keepLines;
  if (patch.pageBreakBefore !== undefined) props.pageBreakBefore = patch.pageBreakBefore;
};
