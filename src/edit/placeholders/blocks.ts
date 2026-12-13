import type { DocRange } from '../../layout/index.js';
import { childElements, createWElement, isWElement } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { indexOfChild } from '../../ooxml/xml/tree.js';
import { isBlockKind, parsedControl } from '../../tokens/controls.js';
import { fillControl, nextSdtId } from '../../tokens/insert.js';
import { tokenTagOf } from '../../tokens/keys.js';
import { runSpans } from '../mutation.js';
import { cellTrailOf } from '../scope.js';
import type { EditSelection } from '../selection.js';
import { isCollapsed, rangeAsDocRange } from '../selection.js';
import type { EditSession, ParagraphSlot } from '../session.js';
import { contentOf, moveInto, unwrapInto, wrapInline } from '../wrap.js';
import type { PlaceholderBook } from './book.js';
import { controlIdOf } from './list.js';

export type BlockKind = 'loop' | 'if';
export type BlockSpan = 'rows' | 'paragraphs' | 'text';

export interface TemplateBlock {
  readonly id: number;
  readonly kind: BlockKind;
  readonly key: string;
  readonly name: string;
  readonly known: boolean;
  readonly span: BlockSpan;
  readonly range: DocRange;
}

interface PlacedBlock {
  readonly control: XmlElement;
  readonly kind: BlockKind;
  readonly key: string;
  readonly span: BlockSpan;
  range: DocRange;
}

const spanOf = (control: XmlElement): BlockSpan => {
  const content = contentOf(control);
  const first = content === undefined ? undefined : childElements(content)[0];
  if (first !== undefined && isWElement(first, 'tr')) return 'rows';
  if (control.parent !== undefined && isWElement(control.parent, 'p')) return 'text';
  return 'paragraphs';
};

const blockOf = (control: XmlElement): Omit<PlacedBlock, 'range'> | undefined => {
  const parsed = parsedControl(control);
  if (parsed === undefined || !isBlockKind(parsed.kind)) return undefined;
  return { control, kind: parsed.kind as BlockKind, key: parsed.key, span: spanOf(control) };
};

const placedBlocks = (session: EditSession): readonly PlacedBlock[] => {
  const found = new Map<XmlElement, PlacedBlock>();
  const reach = (element: XmlElement, range: DocRange): void => {
    let current = element.parent;
    while (current !== undefined) {
      const known = found.get(current);
      if (known !== undefined) {
        known.range = { start: known.range.start, end: range.end };
      } else {
        const block = blockOf(current);
        if (block !== undefined) found.set(current, { ...block, range });
      }
      current = current.parent;
    }
  };
  for (const slot of session.slots()) {
    reach(slot.element, { start: slot.start, end: slot.textEnd });
    for (const span of runSpans(session.model, slot.element)) {
      let current = span.element.parent;
      while (current !== undefined && current !== slot.element) {
        const block = blockOf(current);
        if (block !== undefined) {
          const start = (slot.start + span.start) as DocRange['start'];
          const end = (slot.start + span.end) as DocRange['end'];
          const known = found.get(current);
          if (known === undefined) found.set(current, { ...block, range: { start, end } });
          else known.range = { start: known.range.start, end };
        }
        current = current.parent;
      }
    }
  }
  return [...found.values()];
};

export const blocksOf = (session: EditSession, book: PlaceholderBook): readonly TemplateBlock[] =>
  placedBlocks(session).map((block) => ({
    id: controlIdOf(session, block.control),
    kind: block.kind,
    key: block.key,
    name: book.nameOf(block.key),
    known: book.isKnown(block.key),
    span: block.span,
    range: block.range,
  }));

const blockFor = (session: EditSession, id: number): PlacedBlock | undefined =>
  placedBlocks(session).find((block) => controlIdOf(session, block.control) === id);

export const blockControl = (session: EditSession, id: number): XmlElement | undefined =>
  blockFor(session, id)?.control;

export const blockAround = (
  session: EditSession,
  selection: EditSelection,
): number | undefined => {
  const range = rangeAsDocRange(selection);
  const inside = placedBlocks(session).filter(
    (block) => block.range.start <= range.start && block.range.end >= range.end,
  );
  inside.sort((a, b) => a.range.end - a.range.start - (b.range.end - b.range.start));
  const [nearest] = inside;
  return nearest === undefined ? undefined : controlIdOf(session, nearest.control);
};

const ancestorsOf = (element: XmlElement): readonly XmlElement[] => {
  const out: XmlElement[] = [];
  let current: XmlElement | undefined = element;
  while (current !== undefined) {
    out.push(current);
    current = current.parent;
  }
  return out;
};

interface Siblings {
  readonly parent: XmlElement;
  readonly first: XmlElement;
  readonly last: XmlElement;
}

const isBlockHolder = (element: XmlElement): boolean => {
  if (['body', 'tc', 'hdr', 'ftr', 'txbxContent'].some((name) => isWElement(element, name))) return true;
  return isWElement(element, 'sdtContent') && !childElements(element).some((child) => isWElement(child, 'tr') || isWElement(child, 'r'));
};

const siblingsOf = (
  first: XmlElement,
  last: XmlElement,
  holds: (element: XmlElement) => boolean,
): Siblings | undefined => {
  const path = ancestorsOf(first);
  const other = ancestorsOf(last);
  for (const parent of path) {
    const at = other.indexOf(parent);
    if (at < 1 || !holds(parent)) continue;
    const from = path[path.indexOf(parent) - 1];
    const to = other[at - 1];
    if (from !== undefined && to !== undefined) return { parent, first: from, last: to };
  }
  return undefined;
};

const rowOf = (slot: ParagraphSlot): XmlElement | undefined =>
  ancestorsOf(slot.element).find((element) => isWElement(element, 'tr'));

const innerTable = (slot: ParagraphSlot): XmlElement | undefined =>
  cellTrailOf(slot.element).at(-1)?.table;

const rowSiblings = (first: ParagraphSlot, last: ParagraphSlot): Siblings | undefined => {
  const from = rowOf(first);
  const to = rowOf(last);
  if (from === undefined || to === undefined || innerTable(first) !== innerTable(last)) return undefined;
  return siblingsOf(from, to, (element) =>
    childElements(element).some((child) => isWElement(child, 'tr')),
  );
};

export interface WrapRequest {
  readonly kind: BlockKind;
  readonly key: string;
  readonly name: string;
}

const isLastBlock = (parent: XmlElement, control: XmlElement): boolean => {
  const after = parent.children.slice(indexOfChild(parent, control) + 1);
  return !after.some(
    (child) => child.kind === 'element' && (isWElement(child, 'p') || isWElement(child, 'tbl')),
  );
};

const addParagraphAfter = (control: XmlElement): void => {
  const { parent } = control;
  if (parent === undefined || !isLastBlock(parent, control)) return;
  const paragraph = createWElement(parent, 'p');
  paragraph.parent = parent;
  parent.children.splice(indexOfChild(parent, control) + 1, 0, paragraph);
};

export const wrapSelection = (
  session: EditSession,
  selection: EditSelection,
  request: WrapRequest,
): XmlElement | undefined => {
  const { model } = session;
  const range = rangeAsDocRange(selection);
  const slots = session
    .slots()
    .filter((slot) =>
      range.start === range.end
        ? slot.start <= range.start && slot.end > range.start
        : slot.end > range.start && slot.start < range.end,
    );
  const first = slots[0];
  const last = slots.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const names = {
    label: request.name,
    tag: tokenTagOf(request.kind, request.key),
    id: nextSdtId(model),
  };
  const fill = (control: XmlElement): XmlElement => fillControl(control, names);
  const partial =
    first === last &&
    !isCollapsed(selection) &&
    (range.start > first.start || range.end < first.textEnd);
  if (partial && request.kind === 'if') {
    return wrapInline(model, first.element, range.start - first.start, range.end - first.start, 'sdt', fill);
  }
  const acrossCells = innerTable(first) !== undefined && first.element.parent !== last.element.parent;
  const rows = request.kind === 'loop' || acrossCells ? rowSiblings(first, last) : undefined;
  const found = rows ?? siblingsOf(first.element, last.element, isBlockHolder);
  if (found === undefined) return undefined;
  const from = indexOfChild(found.parent, found.first);
  const to = indexOfChild(found.parent, found.last) + 1;
  const control = moveInto(found.parent, from, to, 'sdt', fill);
  if (rows === undefined) addParagraphAfter(control);
  model.context.forgetSubtree(found.parent);
  return control;
};

export const removeBlock = (session: EditSession, id: number): boolean => {
  const control = blockControl(session, id);
  const content = control === undefined ? undefined : contentOf(control);
  if (control === undefined || content === undefined) return false;
  unwrapInto(session.model, control, content);
  return true;
};
