import type { DocPos, DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import type { DocumentModel } from '../../model/index.js';
import {
  ParagraphProperties,
  childElements,
  createWElement,
  findOrderedChild,
  insertOrdered,
  isWElement,
} from '../../model/index.js';
import type { XmlElement, XmlNode } from '../../ooxml/xml/index.js';
import { cloneNode, indexOfChild, insertChild, removeChild } from '../../ooxml/xml/tree.js';
import { applyList } from '../list.js';
import {
  insertionPoint,
  keepSection,
  markRunPropertiesOf,
  paragraphLength,
  splitParagraphAt,
} from '../mutation.js';
import type { CellBlock } from '../scope.js';
import type { EditSession } from '../session.js';
import type { GridCell, TableGrid } from '../table/grid.js';
import { cellCovering, readGrid, totalWidth, writeGrid } from '../table/grid.js';
import { MAX_TABLE_DIMENSION, tableDepthAllowed } from '../tables.js';
import { insertColumns, insertRows } from '../table/structure.js';
import { adoptSlice, nestedCopy } from './adopt.js';
import type { ListMark, Slice } from './slice.js';
import { everyElement, isParagraph, isTable } from './slice.js';

export interface Placed {
  readonly range: DocRange;
  readonly cells?: readonly [XmlElement, XmlElement] | undefined;
}

const contentOf = (paragraph: XmlElement): XmlNode[] =>
  paragraph.children.filter((child) => !(child.kind === 'element' && isWElement(child, 'pPr')));

const adoptRunLook = (
  blocks: readonly XmlElement[],
  source: XmlNode | undefined,
  mode: Slice['inherits'],
): void => {
  if (mode === 'nothing' || source?.kind !== 'element') return;
  const wanted = childElements(source).filter(
    (child) => mode === 'all' || ['rFonts', 'sz', 'szCs', 'color', 'lang'].includes(child.localName),
  );
  for (const element of [...everyElement(blocks)]) {
    if (!isWElement(element, 'r') || inHeading(element)) continue;
    const properties = findOrderedChild(element, 'rPr') ?? createWElement(element, 'rPr');
    if (properties.parent !== element || !element.children.includes(properties)) {
      properties.parent = element;
      element.children.unshift(properties);
    }
    for (const child of wanted) {
      if (findOrderedChild(properties, child.localName) !== undefined) continue;
      insertOrdered(properties, cloneNode(child) as XmlElement);
    }
    if (properties.children.length === 0) removeChild(element, properties);
  }
};

const inHeading = (run: XmlElement): boolean => {
  let current = run.parent;
  while (current !== undefined && !isWElement(current, 'p')) current = current.parent;
  return current !== undefined && ParagraphProperties.inOwner(current).styleId !== undefined;
};

const adoptParagraphLook = (
  blocks: readonly XmlElement[],
  source: XmlElement,
  mode: Slice['inherits'],
): void => {
  if (mode === 'nothing') return;
  const properties = findOrderedChild(source, 'pPr');
  if (properties === undefined) return;
  for (const block of blocks) {
    if (!isParagraph(block)) continue;
    const own = findOrderedChild(block, 'pPr');
    if (mode === 'runs' && own !== undefined && findOrderedChild(own, 'pStyle') !== undefined) continue;
    const target = own ?? createWElement(block, 'pPr');
    if (own === undefined) {
      target.parent = block;
      block.children.unshift(target);
      block.selfClosing = false;
    }
    for (const child of childElements(properties)) {
      const name = child.localName;
      if (name === 'sectPr' || name === 'pageBreakBefore' || name === 'numPr' && mode !== 'all') continue;
      if (mode === 'runs' && name !== 'spacing' && name !== 'pStyle' && name !== 'contextualSpacing') continue;
      if (findOrderedChild(target, name) !== undefined) continue;
      insertOrdered(target, cloneNode(child) as XmlElement);
    }
  }
};

const flattened = (blocks: readonly XmlElement[]): readonly XmlElement[] =>
  blocks.flatMap((block) => {
    if (!isTable(block)) return [block];
    return [...everyElement([block])].filter((element) => isWElement(element, 'p'));
  });

const listMarked = (
  session: EditSession,
  slice: Slice,
  blocks: readonly XmlElement[],
): void => {
  if (slice.marks === undefined || slice.marks.size === 0) return;
  const groups = new Map<string, { mark: ListMark; elements: XmlElement[] }>();
  for (const [source, mark] of slice.marks) {
    const copy = nestedCopy(slice.blocks, blocks, source);
    if (copy === undefined || copy.parent === undefined) continue;
    const key = `${mark.group}/${mark.kind}`;
    const group = groups.get(key) ?? { mark, elements: [] };
    group.elements.push(copy);
    groups.set(key, group);
  }
  session.changeNumbering(() => {
    for (const { mark, elements } of groups.values()) {
      applyList(session.model, elements, {
        kind: mark.kind,
        ...(mark.preset === undefined ? {} : { preset: mark.preset }),
      });
    }
  });
};

const spotOf = (
  session: EditSession,
  element: XmlElement,
  offset: number,
): DocPos | undefined => {
  const slot = session.slots().find((entry) => entry.element === element);
  if (slot === undefined) return undefined;
  return docPos(slot.start + Math.max(0, Math.min(slot.length, offset)));
};

const placeInline = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  nodes: readonly XmlNode[],
): void => {
  const point = insertionPoint(model, paragraph, offset);
  if (point === undefined) return;
  let { index } = point;
  for (const node of nodes) {
    insertChild(point.parent, index, node);
    index += 1;
  }
  point.parent.selfClosing = false;
  model.context.forgetSubtree(paragraph);
};

const isTableBeside = (element: XmlElement, step: -1 | 1): boolean => {
  const siblings = childElements(element.parent ?? element).filter(
    (child) => isWElement(child, 'p') || isWElement(child, 'tbl') || isWElement(child, 'sdt'),
  );
  const beside = siblings[siblings.indexOf(element) + step];
  return beside !== undefined && isWElement(beside, 'tbl');
};

export const insertSlice = (
  session: EditSession,
  at: DocPos,
  slice: Slice,
  here = false,
): Placed | undefined => {
  const { model } = session;
  const target = session.resolve(at);
  const parent = target?.slot.element.parent;
  if (target === undefined || parent === undefined || slice.blocks.length === 0) return undefined;
  const { slot } = target;
  const head = slot.element;
  const total = paragraphLength(model, head);
  const offset = Math.min(target.offset, total);
  const partName = model.story(slot.story)?.partName ?? model.package.mainDocumentPartName;
  const adopted = adoptSlice(session, partName, head, slice, here);
  const blocks = tableDepthAllowed(head) ? adopted : flattened(adopted);
  if (blocks.length === 0) return undefined;
  const look = insertionPoint(model, head, offset)?.properties ?? markRunPropertiesOf(head);
  adoptRunLook(blocks, look, slice.inherits);
  const first = blocks[0] as XmlElement;
  const last = blocks[blocks.length - 1] as XmlElement;
  const blank = total === 0;
  const single = blocks.length === 1 && isParagraph(first) && slice.openEnd;

  const done = (element: XmlElement, offsetIn: number): Placed | undefined => {
    model.context.forgetSubtree(parent);
    session.touched(slot.story);
    session.relayout();
    const end = spotOf(session, element, offsetIn);
    return end === undefined ? undefined : { range: { start: docPos(Math.min(at, end)), end } };
  };

  if (single && !(blank && slice.inherits === 'runs')) {
    placeInline(model, head, offset, contentOf(first));
    return done(head, paragraphLength(model, head) - (total - offset));
  }

  adoptParagraphLook(blocks, head, slice.inherits);
  const tail = splitParagraphAt(model, head, offset);
  if (tail === undefined) return undefined;
  const queue = [...blocks];
  const joinsHead = isParagraph(first) && offset > 0;
  if (joinsHead) {
    for (const node of contentOf(first)) {
      node.parent = head;
      head.children.push(node);
    }
    head.selfClosing = false;
    queue.shift();
  }
  const joinsTail = isParagraph(last) && slice.openEnd && queue.includes(last);
  let end: { element: XmlElement; offset: number } = { element: tail, offset: 0 };
  if (joinsTail) {
    const length = paragraphLength(model, last);
    if (offset >= total) {
      keepSection(last, tail);
      removeChild(parent, tail);
      end = { element: last, offset: length };
    } else {
      queue.pop();
      const properties = findOrderedChild(tail, 'pPr');
      let index = properties === undefined ? 0 : indexOfChild(tail, properties) + 1;
      for (const node of contentOf(last)) {
        insertChild(tail, index, node);
        index += 1;
      }
      tail.selfClosing = false;
      end = { element: tail, offset: length };
    }
  }
  let index = indexOfChild(parent, head) + 1;
  for (const block of queue) {
    insertChild(parent, index, block);
    index += 1;
  }
  if (offset === 0 && !(isTable(first) && isTableBeside(head, -1))) removeChild(parent, head);
  listMarked(session, slice, adopted);
  return done(end.element, end.offset);
};

const fillCell = (cell: GridCell, source: GridCell): void => {
  const kept = cell.element.children.filter(
    (child) => child.kind === 'element' && isWElement(child, 'tcPr'),
  );
  const content = source.element.children
    .filter((child) => !(child.kind === 'element' && isWElement(child, 'tcPr')))
    .map(cloneNode);
  cell.element.children = [...kept, ...content];
  for (const child of cell.element.children) child.parent = cell.element;
  cell.element.selfClosing = false;
};

export const fillCells = (
  session: EditSession,
  block: CellBlock,
  chosen: boolean,
  slice: Slice,
  room: number,
  grid: TableGrid = readGrid(session.model.context, block.table.element),
  here = false,
): Placed | undefined => {
  const { model } = session;
  const partName = model.story(block.story)?.partName ?? model.package.mainDocumentPartName;
  const adopted = adoptSlice(session, partName, block.table.element, slice, here);
  const table = adopted[0];
  if (!isTable(table)) return undefined;
  const source = readGrid(model.context, table);
  const rows = source.rows.length;
  const columns = source.widths.length;
  if (rows === 0 || columns === 0) return undefined;
  const tall = block.bottom - block.top + 1;
  const wide = block.right - block.left + 1;
  const repeats = chosen && tall % rows === 0 && wide % columns === 0;
  const height = repeats ? tall : rows;
  const width = repeats ? wide : columns;
  const missingRows = block.top + height - grid.rows.length;
  const missingColumns = block.left + width - grid.widths.length;
  if (grid.rows.length + missingRows > MAX_TABLE_DIMENSION * 8) return undefined;
  if (missingRows > 0) insertRows(grid, grid.rows.length, missingRows, grid.rows.length - 1);
  if (missingColumns > 0 && grid.widths.length + missingColumns <= MAX_TABLE_DIMENSION) {
    insertColumns(
      grid,
      grid.widths.length,
      missingColumns,
      grid.widths.length - 1,
      Math.max(room, totalWidth(grid)),
    );
  }
  const filled = new Set<GridCell>();
  let corner: GridCell | undefined;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const from = cellCovering(source, row % rows, column % columns);
      const to = cellCovering(grid, block.top + row, block.left + column);
      if (from === undefined || to === undefined) continue;
      if (from.row !== row % rows || from.column !== column % columns || filled.has(to)) continue;
      fillCell(to, from);
      filled.add(to);
      corner = to;
    }
  }
  writeGrid(model.context, grid);
  const start = cellCovering(grid, block.top, block.left);
  if (start === undefined || corner === undefined) return undefined;
  model.context.forgetSubtree(block.table.element);
  session.touched(block.story);
  session.relayout();
  const inside = session.slots().filter((slot) => {
    let current = slot.element.parent;
    while (current !== undefined) {
      if (current === corner.element) return true;
      current = current.parent;
    }
    return false;
  });
  const caret = inside[inside.length - 1];
  if (caret === undefined) return undefined;
  return {
    range: { start: caret.textEnd, end: caret.textEnd },
    cells: [start.element, corner.element],
  };
};
