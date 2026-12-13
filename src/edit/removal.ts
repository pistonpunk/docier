import type { DocPos, DocRange } from '../layout/index.js';
import { docPos } from '../layout/index.js';
import { childElements, createWElement, findOrderedChild, isWElement } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type { CellBlock } from './scope.js';
import { scopeOf, slotsWithin } from './scope.js';
import type { EditSelection } from './selection.js';
import { rangeAsDocRange } from './selection.js';
import type { EditSession, ParagraphSlot } from './session.js';
import { deleteRangeIn, joinParagraphInto, keepSection } from './mutation.js';

const detach = (element: XmlElement): void => {
  const parent = element.parent;
  if (parent === undefined) return;
  parent.children = parent.children.filter((child) => child !== element);
  element.parent = undefined;
  if (!isWElement(parent, 'sdtContent') || childElements(parent).length > 0) return;
  if (parent.parent !== undefined) detach(parent.parent);
};

const ensureParagraphIn = (container: XmlElement): XmlElement => {
  const blocks = childElements(container).filter(
    (child) => isWElement(child, 'p') || isWElement(child, 'tbl') || isWElement(child, 'sdt'),
  );
  const last = blocks[blocks.length - 1];
  if (last !== undefined && isWElement(last, 'p')) return last;
  const paragraph = createWElement(container, 'p');
  paragraph.parent = container;
  const section = container.children.findIndex(
    (child) => child.kind === 'element' && isWElement(child, 'sectPr'),
  );
  if (section < 0) container.children.push(paragraph);
  else container.children.splice(section, 0, paragraph);
  container.selfClosing = false;
  return paragraph;
};

const clearCell = (cell: XmlElement): void => {
  const kept = childElements(cell).filter((child) => isWElement(child, 'tcPr'));
  const first = findParagraph(cell);
  const properties = first === undefined ? undefined : findOrderedChild(first, 'pPr');
  const paragraph = createWElement(cell, 'p');
  paragraph.parent = cell;
  if (properties !== undefined) {
    properties.parent = paragraph;
    paragraph.children = [properties];
    paragraph.selfClosing = false;
  }
  cell.children = [...kept, paragraph];
  cell.selfClosing = false;
};

const findParagraph = (element: XmlElement): XmlElement | undefined => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'p')) return child;
    if (isWElement(child, 'sdt') || isWElement(child, 'sdtContent')) {
      const nested = findParagraph(child);
      if (nested !== undefined) return nested;
    }
  }
  return undefined;
};

export const clearCells = (session: EditSession, block: CellBlock): DocPos | undefined => {
  const roots = block.cells.map((entry) => entry.cell.element);
  const start = slotsWithin(session, new Set(roots))[0]?.start;
  for (const cell of roots) clearCell(cell);
  session.model.context.forgetSubtree(block.table.element);
  session.touched(block.story);
  session.relayout();
  return start;
};

export const removeTable = (session: EditSession, block: CellBlock): DocPos | undefined => {
  const table = block.table.element;
  const start = slotsWithin(session, new Set(block.cells.map((entry) => entry.cell.element)))[0]
    ?.start;
  const container = table.parent;
  detach(table);
  if (container !== undefined) {
    ensureParagraphIn(isWElement(container, 'sdtContent') ? containerOf(container) : container);
  }
  session.model.context.forgetSubtree(session.model.body().element);
  session.touched(block.story);
  session.relayout();
  return start;
};

const isContainer = (element: XmlElement): boolean =>
  isWElement(element, 'tc') ||
  isWElement(element, 'body') ||
  isWElement(element, 'hdr') ||
  isWElement(element, 'ftr') ||
  isWElement(element, 'footnote') ||
  isWElement(element, 'endnote');

const containerOf = (element: XmlElement): XmlElement => {
  let current = element;
  while (!isContainer(current) && current.parent !== undefined) current = current.parent;
  return current;
};

const containersOf = (slot: ParagraphSlot): readonly XmlElement[] => {
  const out: XmlElement[] = [];
  let current = slot.element.parent;
  while (current !== undefined) {
    if (isContainer(current)) out.push(current);
    current = current.parent;
  }
  return out;
};

interface Unit {
  readonly table: XmlElement | undefined;
  readonly rows: XmlElement[];
  readonly slot: ParagraphSlot;
}

const unitOf = (slot: ParagraphSlot, container: XmlElement): Unit => {
  let table: XmlElement | undefined;
  let row: XmlElement | undefined;
  let candidate: XmlElement | undefined;
  let current = slot.element.parent;
  while (current !== undefined && current !== container) {
    if (isWElement(current, 'tr')) candidate = current;
    if (isWElement(current, 'tbl')) {
      table = current;
      row = candidate;
    }
    current = current.parent;
  }
  return { table, rows: row === undefined ? [] : [row], slot };
};

export const unitsIn = (session: EditSession, range: DocRange): readonly Unit[] => {
  const slots = session
    .slots()
    .filter((slot) => slot.end > range.start && slot.start < range.end);
  const first = slots[0];
  const last = slots[slots.length - 1];
  if (first === undefined || last === undefined) return [];
  const shared = new Set(containersOf(last));
  const container = containersOf(first).find((element) => shared.has(element));
  if (container === undefined) return [];
  const units: Unit[] = [];
  for (const slot of slots) {
    const unit = unitOf(slot, container);
    const previous = units[units.length - 1];
    if (unit.table !== undefined && previous?.table === unit.table) {
      for (const row of unit.rows) if (!previous.rows.includes(row)) previous.rows.push(row);
      continue;
    }
    units.push(unit);
  }
  return units;
};

const removeRows = (table: XmlElement, rows: readonly XmlElement[]): void => {
  const all = childElements(table).filter((child) => isWElement(child, 'tr'));
  if (all.every((row) => rows.includes(row))) {
    detach(table);
    return;
  }
  for (const row of rows) detach(row);
};

const removeAcross = (session: EditSession, range: DocRange): DocPos | undefined => {
  const model = session.model;
  const units = unitsIn(session, range);
  const first = units[0];
  const last = units[units.length - 1];
  if (first === undefined || last === undefined) return undefined;
  const head = first.table === undefined ? first.slot : undefined;
  const tail = last.table === undefined && last !== first ? last.slot : undefined;
  if (head !== undefined) {
    const from = Math.max(0, range.start - head.start);
    deleteRangeIn(model, head.element, from, Math.min(head.length, range.end - head.start));
  }
  if (tail !== undefined) {
    deleteRangeIn(model, tail.element, 0, Math.min(tail.length, range.end - tail.start));
  }
  const container = containerOf(first.slot.element);
  const outer = first.table === undefined ? container : containerOf(first.table);
  for (const unit of units) {
    if (unit.table !== undefined) removeRows(unit.table, unit.rows);
    else if (unit !== first && unit !== last) {
      if (head !== undefined) keepSection(head.element, unit.slot.element);
      detach(unit.slot.element);
    }
  }
  if (head !== undefined && tail !== undefined && tail.element.parent === head.element.parent) {
    joinParagraphInto(model, head.element, tail.element);
  }
  ensureParagraphIn(outer);
  model.context.forgetSubtree(outer);
  session.touched(first.slot.story);
  session.relayout();
  return range.start;
};

export const removeSelected = (
  session: EditSession,
  selection: EditSelection,
  mode: 'content' | 'structure' = 'content',
): DocPos | undefined => {
  const scope = scopeOf(session, selection);
  if (scope.kind === 'caret') return scope.pos;
  if (scope.kind === 'cells') {
    return mode === 'structure' && scope.block.whole
      ? removeTable(session, scope.block)
      : clearCells(session, scope.block);
  }
  const range = rangeAsDocRange(selection);
  if (scope.kind === 'mixed') return removeAcross(session, range);
  return session.deleteRange(range) ? docPos(range.start) : undefined;
};
