import type { DocPos, TableFragment } from '../../layout/index.js';
import type { Table } from '../../model/index.js';
import { Table as TableClass, TableProperties } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { mpToTwip, twip } from '../../units/index.js';
import type { AreaHost } from '../areas/support.js';
import type { CellBlock } from '../scope.js';
import { blockBetween, cellBlockOf, cellTrailOf } from '../scope.js';
import { caretSelection, selectionOf } from '../selection.js';
import type { ParagraphSlot } from '../session.js';
import type { TableGrid } from './grid.js';
import { readGrid, totalWidth, writeGrid } from './grid.js';

export interface TableTarget {
  readonly slot: ParagraphSlot;
  readonly table: Table;
  readonly element: XmlElement;
  readonly block: CellBlock;
  readonly chosen: boolean;
}

export const tableTargetOf = (host: AreaHost, anchor?: DocPos): TableTarget | undefined => {
  if (!host.loaded) return undefined;
  const session = host.session;
  if (anchor === undefined) {
    const block = cellBlockOf(session, host.selection);
    if (block !== undefined) {
      const slot = session.resolve(host.selection.focus)?.slot;
      if (slot === undefined) return undefined;
      return { slot, table: block.table, element: block.table.element, block, chosen: true };
    }
  }
  const slot = session.resolve(anchor ?? host.selection.focus)?.slot;
  if (slot === undefined) return undefined;
  const trail = cellTrailOf(slot.element);
  const spot = trail[trail.length - 1];
  if (spot === undefined) return undefined;
  const block = blockBetween(session, spot.table, spot.cell, spot.cell, slot.story);
  if (block === undefined) return undefined;
  const table = TableClass.of(session.model.context, spot.table);
  return { slot, table, element: spot.table, block, chosen: false };
};

export const fragmentsOf = (host: AreaHost, tableId: number | undefined): readonly TableFragment[] => {
  if (tableId === undefined) return [];
  const out: TableFragment[] = [];
  for (const page of host.session.layout.pages) {
    for (const tables of [page.tables, page.header?.tables ?? [], page.footer?.tables ?? []]) {
      for (const table of tables) if (table.table === tableId) out.push(table);
    }
  }
  return out;
};

export const gridFor = (host: AreaHost, target: TableTarget): TableGrid => {
  const grid = readGrid(host.session.model.context, target.element);
  const seen = fragmentsOf(host, target.block.tableId)[0];
  if (target.table.properties.layout !== 'fixed' && seen?.columns.length === grid.widths.length) {
    grid.widths = seen.columns.map((width) => Math.round(mpToTwip(width)));
  }
  return grid;
};

export const roomFor = (host: AreaHost, target: TableTarget): number => {
  const trail = cellTrailOf(target.slot.element);
  const outer = trail[trail.length - 2];
  const id = target.block.tableId;
  for (const page of host.session.layout.pages) {
    const lists = [page.tables, page.header?.tables ?? [], page.footer?.tables ?? []];
    for (const tables of lists) {
      const own = tables.find((table) => table.table === id);
      if (own === undefined) continue;
      if (outer === undefined) {
        const column =
          page.columnBoxes.find(
            (box) => own.box.x < box.x + box.width && own.box.x + own.box.width > box.x,
          ) ?? page.contentBox;
        return Math.round(mpToTwip(column.width));
      }
      let best: number | undefined;
      for (const table of tables) {
        if (table === own) continue;
        for (const row of table.rows) {
          for (const cell of row.cells) {
            const inside =
              own.box.x >= cell.box.x - 1 &&
              own.box.x < cell.box.x + cell.box.width &&
              own.box.y >= cell.box.y - 1 &&
              own.box.y < cell.box.y + cell.box.height;
            if (inside) best = Math.min(best ?? Infinity, Math.round(mpToTwip(cell.contentBox.width)));
          }
        }
      }
      if (best !== undefined) return best;
    }
  }
  return Number.POSITIVE_INFINITY;
};

const slotsIn = (host: AreaHost, root: XmlElement): readonly ParagraphSlot[] =>
  host.session.slots().filter((slot) => {
    let current: XmlElement | undefined = slot.element;
    while (current !== undefined) {
      if (current === root) return true;
      current = current.parent;
    }
    return false;
  });

export const caretAt = (host: AreaHost, root: XmlElement | undefined): void => {
  if (root === undefined) return;
  host.session.relayout();
  const slot = slotsIn(host, root)[0];
  if (slot !== undefined) host.setSelection(caretSelection(slot.start, 'downstream'), 'set');
};

export const selectCells = (host: AreaHost, first: XmlElement, last: XmlElement): boolean => {
  const from = slotsIn(host, first)[0];
  const inside = slotsIn(host, last);
  const to = inside[inside.length - 1];
  if (from === undefined || to === undefined) return false;
  host.setSelection(selectionOf(from.start, to.textEnd), 'set');
  return true;
};

export const fixWidths = (element: XmlElement, total: number): void => {
  const properties = TableProperties.inOwner(element);
  properties.ensure();
  properties.layout = 'fixed';
  properties.width.type = 'dxa';
  properties.width.twips = twip(total);
};

export const commitGrid = (host: AreaHost, target: TableTarget, grid: TableGrid): void => {
  writeGrid(host.session.model.context, grid);
  host.session.touched(target.block.story);
};

export const commitShape = (host: AreaHost, target: TableTarget, grid: TableGrid): void => {
  fixWidths(grid.table, totalWidth(grid));
  commitGrid(host, target, grid);
};
