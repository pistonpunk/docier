import type { ModelContext } from '../../model/context.js';
import {
  Table,
  TableCellProperties,
  TableRowProperties,
  childElements,
  createWElement,
  findOrderedChild,
  insertOrdered,
  isWElement,
  setWAttr,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode } from '../../ooxml/xml/index.js';
import { twip } from '../../units/index.js';

export interface GridCell {
  element: XmlElement;
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
}

export interface TableGrid {
  readonly table: XmlElement;
  rows: XmlElement[];
  widths: number[];
  cells: GridCell[];
}

const FALLBACK_COLUMN_TWIPS = 1440;

export const readGrid = (context: ModelContext, element: XmlElement): TableGrid => {
  const table = Table.of(context, element);
  const rows = table.rows();
  const cells: GridCell[] = [];
  const open = new Map<number, GridCell>();
  let columns = 0;
  rows.forEach((row, at) => {
    const seen = new Set<number>();
    for (const span of row.cellSpans()) {
      columns = Math.max(columns, span.start + span.span);
      seen.add(span.start);
      const above = open.get(span.start);
      if (span.isVerticalContinuation && above !== undefined && above.columnSpan === span.span) {
        above.rowSpan = at - above.row + 1;
        continue;
      }
      const cell: GridCell = {
        element: span.cell.element,
        row: at,
        column: span.start,
        rowSpan: 1,
        columnSpan: span.span,
      };
      cells.push(cell);
      if (span.isVerticalRestart) open.set(span.start, cell);
      else open.delete(span.start);
    }
    for (const start of [...open.keys()]) if (!seen.has(start)) open.delete(start);
  });
  const declared = table.columnWidths.map((width) =>
    width === undefined || width <= 0 ? undefined : Math.round(width),
  );
  const known = declared.filter((width): width is number => width !== undefined);
  const usual =
    known.length === 0
      ? FALLBACK_COLUMN_TWIPS
      : Math.round(known.reduce((sum, width) => sum + width, 0) / known.length);
  const widths = Array.from({ length: columns }, (_, at) => declared[at] ?? usual);
  return { table: element, rows: rows.map((row) => row.element), widths, cells };
};

export const cellCovering = (
  grid: TableGrid,
  row: number,
  column: number,
): GridCell | undefined =>
  grid.cells.find(
    (cell) =>
      row >= cell.row &&
      row < cell.row + cell.rowSpan &&
      column >= cell.column &&
      column < cell.column + cell.columnSpan,
  );

export const widthBetween = (grid: TableGrid, from: number, count: number): number =>
  grid.widths.slice(from, from + count).reduce((sum, width) => sum + width, 0);

export const totalWidth = (grid: TableGrid): number => widthBetween(grid, 0, grid.widths.length);

const DROPPED_CELL_PROPERTIES: ReadonlySet<string> = new Set([
  'tcW',
  'gridSpan',
  'vMerge',
  'hMerge',
  'cnfStyle',
]);

const copyOf = (element: XmlElement): XmlElement => cloneNode(element) as XmlElement;

const keptProperties = (cell: XmlElement): XmlElement | undefined => {
  const source = findOrderedChild(cell, 'tcPr');
  if (source === undefined) return undefined;
  const copy = copyOf(source);
  copy.children = copy.children.filter(
    (child) => child.kind !== 'element' || !DROPPED_CELL_PROPERTIES.has(child.localName),
  );
  return copy;
};

const paragraphLike = (owner: XmlElement, cell: XmlElement | undefined): XmlElement => {
  const paragraph = createWElement(owner, 'p');
  const source = cell === undefined ? undefined : findParagraph(cell);
  const properties = source === undefined ? undefined : findOrderedChild(source, 'pPr');
  if (properties === undefined) return paragraph;
  const copy = copyOf(properties);
  copy.children = copy.children.filter(
    (child) =>
      child.kind !== 'element' || (child.localName !== 'numPr' && child.localName !== 'sectPr'),
  );
  copy.parent = paragraph;
  paragraph.children = [copy];
  paragraph.selfClosing = false;
  return paragraph;
};

const findParagraph = (element: XmlElement): XmlElement | undefined => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'p')) return child;
    if (isWElement(child, 'sdt') || isWElement(child, 'sdtContent')) {
      const found = findParagraph(child);
      if (found !== undefined) return found;
    }
  }
  return undefined;
};

export const cellLike = (owner: XmlElement, source: XmlElement | undefined): XmlElement => {
  const cell = createWElement(owner, 'tc');
  cell.selfClosing = false;
  const properties = source === undefined ? undefined : keptProperties(source);
  const paragraph = paragraphLike(cell, source);
  cell.children = properties === undefined ? [paragraph] : [properties, paragraph];
  for (const child of cell.children) child.parent = cell;
  return cell;
};

export const rowLike = (owner: XmlElement, source: XmlElement | undefined): XmlElement => {
  const row = createWElement(owner, 'tr');
  row.selfClosing = false;
  const properties = source === undefined ? undefined : findOrderedChild(source, 'trPr');
  if (properties === undefined) return row;
  const copy = copyOf(properties);
  const dropped = new Set(['tblHeader', 'gridBefore', 'gridAfter', 'wBefore', 'wAfter', 'ins', 'del']);
  copy.children = copy.children.filter(
    (child) => child.kind !== 'element' || !dropped.has(child.localName),
  );
  copy.parent = row;
  row.children = [copy];
  return row;
};

const outerIn = (element: XmlElement, ancestor: XmlElement): XmlElement => {
  let current = element;
  while (current.parent !== undefined && current.parent !== ancestor) current = current.parent;
  return current;
};

const isCellHolder = (child: XmlElement): boolean => {
  if (isWElement(child, 'tc')) return true;
  if (!isWElement(child, 'sdt')) return false;
  const content = childElements(child).find((inner) => isWElement(inner, 'sdtContent'));
  return content !== undefined && childElements(content).some(isCellHolder);
};

const CONTINUATION_PROPERTIES = ['tcBorders', 'shd', 'tcMar'] as const;

const mirrorProperties = (from: XmlElement, to: XmlElement): void => {
  const source = findOrderedChild(from, 'tcPr');
  const target = TableCellProperties.inOwner(to).ensure();
  for (const name of CONTINUATION_PROPERTIES) {
    target.children = target.children.filter(
      (child) => child.kind !== 'element' || child.localName !== name,
    );
    const own = source === undefined ? undefined : findOrderedChild(source, name);
    if (own !== undefined) insertOrdered(target, copyOf(own));
  }
};

const writeColumns = (grid: TableGrid): void => {
  const { table } = grid;
  let element = childElements(table).find((child) => isWElement(child, 'tblGrid'));
  if (element === undefined) {
    element = createWElement(table, 'tblGrid');
    insertOrdered(table, element);
  }
  const owner = element;
  owner.children = grid.widths.map((width) => {
    const column = createWElement(owner, 'gridCol');
    setWAttr(column, 'w', String(Math.max(0, Math.round(width))));
    column.parent = owner;
    return column;
  });
  owner.selfClosing = false;
};

const writeRows = (grid: TableGrid): void => {
  const { table } = grid;
  const wanted = new Set(grid.rows);
  const holders = (parent: XmlElement): void => {
    for (const child of childElements(parent)) {
      if (isWElement(child, 'tr')) {
        if (wanted.has(child)) continue;
        parent.children = parent.children.filter((entry) => entry !== child);
        child.parent = undefined;
        continue;
      }
      if (!isWElement(child, 'sdt')) continue;
      const content = childElements(child).find((inner) => isWElement(inner, 'sdtContent'));
      if (content === undefined) continue;
      holders(content);
      if (childElements(content).length > 0) continue;
      parent.children = parent.children.filter((entry) => entry !== child);
      child.parent = undefined;
    }
  };
  holders(table);
  const placed = new Set(rowsUnder(table));
  grid.rows.forEach((row, at) => {
    if (placed.has(row)) return;
    const before = grid.rows[at - 1];
    const after = grid.rows.slice(at + 1).find((entry) => placed.has(entry));
    if (before !== undefined && after !== undefined && before.parent === after.parent) {
      insertAfter(before, row);
    } else if (before !== undefined) {
      insertAfter(outerIn(before, table), row);
    } else if (after !== undefined) {
      insertBefore(outerIn(after, table), row);
    } else {
      row.parent = table;
      table.children.push(row);
    }
    placed.add(row);
  });
  table.selfClosing = false;
};

const insertAfter = (reference: XmlElement, element: XmlElement): void => {
  const parent = reference.parent;
  if (parent === undefined) return;
  element.parent = parent;
  parent.children.splice(parent.children.indexOf(reference) + 1, 0, element);
};

const insertBefore = (reference: XmlElement, element: XmlElement): void => {
  const parent = reference.parent;
  if (parent === undefined) return;
  element.parent = parent;
  parent.children.splice(parent.children.indexOf(reference), 0, element);
};

const rowsUnder = (parent: XmlElement): readonly XmlElement[] => {
  const out: XmlElement[] = [];
  for (const child of childElements(parent)) {
    if (isWElement(child, 'tr')) out.push(child);
    else if (isWElement(child, 'sdt') || isWElement(child, 'sdtContent')) out.push(...rowsUnder(child));
  }
  return out;
};

export const writeGrid = (context: ModelContext, grid: TableGrid): void => {
  const spare = new Map<XmlElement, XmlElement[]>();
  for (const row of grid.rows) {
    spare.set(
      row,
      childElements(row).filter(
        (child) =>
          isWElement(child, 'tc') && TableCellProperties.inOwner(child).verticalMerge.isContinuation,
      ),
    );
  }
  const masters = new Set(grid.cells.map((cell) => cell.element));
  writeColumns(grid);
  writeRows(grid);
  grid.rows.forEach((row, at) => {
    const covering = grid.cells
      .filter((cell) => at >= cell.row && at < cell.row + cell.rowSpan)
      .sort((a, b) => a.column - b.column);
    const others = row.children.filter(
      (child) => child.kind !== 'element' || !isCellHolder(child),
    );
    const next: XmlElement[] = [];
    const first = covering[0]?.column ?? 0;
    let column = first;
    for (const cell of covering) {
      while (column < cell.column) {
        const filler = cellLike(row, undefined);
        dress(filler, 1, grid.widths[column] ?? 0, undefined);
        next.push(filler);
        column += 1;
      }
      const width = widthBetween(grid, cell.column, cell.columnSpan);
      if (cell.row === at) {
        next.push(outerOf(cell.element, masters));
        dress(cell.element, cell.columnSpan, width, cell.rowSpan > 1 ? 'restart' : undefined);
      } else {
        const reuse = spare.get(row)?.shift();
        const element = reuse ?? cellLike(row, undefined);
        mirrorProperties(cell.element, element);
        dress(element, cell.columnSpan, width, 'continue');
        next.push(element);
      }
      column = cell.column + cell.columnSpan;
    }
    for (const cell of next) cell.parent = row;
    const properties = others.filter(
      (child) => child.kind === 'element' && (child.localName === 'trPr' || child.localName === 'tblPrEx'),
    );
    row.children = [
      ...properties,
      ...next,
      ...others.filter((child) => !properties.includes(child)),
    ];
    row.selfClosing = false;
    const before = first;
    const after = Math.max(0, grid.widths.length - column);
    const holder = TableRowProperties.inOwner(row);
    if (before > 0 || holder.gridBefore !== undefined) holder.gridBefore = before > 0 ? before : undefined;
    if (after > 0 || holder.gridAfter !== undefined) holder.gridAfter = after > 0 ? after : undefined;
  });
  context.forgetSubtree(grid.table);
};

const outerOf = (cell: XmlElement, masters: ReadonlySet<XmlElement>): XmlElement => {
  let current = cell;
  while (
    current.parent !== undefined &&
    (isWElement(current.parent, 'sdt') || isWElement(current.parent, 'sdtContent')) &&
    childElements(current.parent).filter((child) => masters.has(child)).length <= 1
  ) {
    current = current.parent;
  }
  return current;
};

const dress = (
  cell: XmlElement,
  columns: number,
  width: number,
  merge: 'restart' | 'continue' | undefined,
): void => {
  const properties = TableCellProperties.inOwner(cell);
  properties.ensure();
  properties.gridSpan = columns > 1 ? columns : undefined;
  if (merge === 'restart') properties.verticalMerge.restart();
  else if (merge === 'continue') properties.verticalMerge.continueMerge();
  else properties.verticalMerge.remove();
  properties.width.type = 'dxa';
  properties.width.twips = twip(Math.max(0, Math.round(width)));
};
