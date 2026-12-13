import type { DocPos, Rect, TableFragment } from '../layout/types.js';
import { toCssPx } from '../units/index.js';
import type { Ui } from './context.js';
import { el } from './dom.js';
import { icon } from './icons.js';

const STRIP_PX = 12;
const GAP_PX = 3;
const REACH_PX = STRIP_PX + GAP_PX + 4;
const BOUNDARY_PX = 9;
const PLUS_PX = 18;

interface Spot {
  readonly table: TableFragment;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly columns: readonly number[];
  readonly rows: readonly { readonly row: number; readonly top: number; readonly bottom: number }[];
}

type Act = () => void;

const within = (spot: Spot, x: number, y: number, reach: number): boolean =>
  x >= spot.left - reach && x <= spot.right + reach && y >= spot.top - reach && y <= spot.bottom + reach;

export const createTableGrips = (ui: Ui, stage: HTMLElement): HTMLElement => {
  const grip = (kind: string): HTMLElement =>
    el('div', { class: `dx-cell-grip dx-cell-grip-${kind}`, 'data-grip': kind, hidden: true });
  const column = grip('column');
  const row = grip('row');
  const whole = grip('table');
  const plus = el('button', { class: 'dx-cell-plus', type: 'button', tabindex: '-1', hidden: true }, icon('plus', 12));
  const line = el('div', { class: 'dx-cell-line', hidden: true });
  const layer = el('div', { class: 'dx-cell-grips', 'aria-hidden': 'true' }, line, column, row, whole, plus);
  const nodes = [column, row, whole, plus, line];
  const acts = new Map<HTMLElement, Act>();
  let spot: Spot | undefined;

  const hide = (): void => {
    for (const node of nodes) node.hidden = true;
    spot = undefined;
  };

  const spotsAt = (x: number, y: number): readonly Spot[] => {
    const { handle, zoom } = ui;
    const { layout } = handle;
    if (layout === undefined) return [];
    const sheet = [...handle.root.querySelectorAll<HTMLElement>('[data-docier-page]')].find((node) => {
      const box = node.getBoundingClientRect();
      return y >= box.top && y <= box.bottom && x >= box.left && x <= box.right;
    });
    const page = layout.pages.find((entry) => String(entry.index) === sheet?.getAttribute('data-docier-page'));
    if (sheet === undefined || page === undefined) return [];
    const region = ui.look()?.region;
    const tables = (region === undefined ? page : page[region.kind])?.tables ?? [];
    const origin = sheet.getBoundingClientRect();
    const across = (value: number): number => origin.left + toCssPx(value as Rect['x'], zoom);
    const down = (value: number): number => origin.top + toCssPx(value as Rect['y'], zoom);
    return tables.map((table) => {
      const { box } = table;
      let edge = box.x as number;
      return {
        table,
        left: across(box.x),
        top: down(box.y),
        right: across(box.x + box.width),
        bottom: down(box.y + box.height),
        columns: [box.x as number, ...table.columns.map((width) => (edge += width))].map(across),
        rows: table.rows
          .filter((entry) => !entry.repeat)
          .map((entry) => ({ row: entry.row, top: down(entry.box.y), bottom: down(entry.box.y + entry.box.height) })),
      };
    });
  };

  const anchorAt = (table: TableFragment, at: { readonly row?: number; readonly column?: number }): DocPos | undefined => {
    const slots = ui.handle.session?.slots() ?? [];
    const cells = table.rows
      .filter((entry) => !entry.repeat && (at.row === undefined || entry.row === at.row))
      .flatMap((entry) => entry.cells.map((cell) => ({ cell, row: entry.row })))
      .filter(
        ({ cell }) =>
          at.column === undefined || (cell.column <= at.column && cell.column + cell.columnSpan > at.column),
      )
      .sort((a, b) => a.cell.columnSpan - b.cell.columnSpan);
    for (const { cell, row: at } of cells) {
      const slot = slots.find(
        (entry) => entry.cell?.table === table.table && entry.cell.row === at && entry.cell.column === cell.column,
      );
      if (slot !== undefined) return slot.start;
    }
    return undefined;
  };

  const place = (node: HTMLElement, left: number, top: number, width: number, height: number): void => {
    const box = stage.getBoundingClientRect();
    node.hidden = false;
    node.style.transform = `translate(${String(Math.round(left - box.left))}px, ${String(Math.round(top - box.top))}px)`;
    node.style.width = `${String(Math.round(width))}px`;
    node.style.height = `${String(Math.round(height))}px`;
  };

  const command = (name: string, at: { readonly row?: number; readonly column?: number }): Act => {
    const table = spot?.table;
    return () => {
      const anchor = table === undefined ? undefined : anchorAt(table, at);
      if (anchor !== undefined) void ui.run(`table.${name}`, { anchor });
      hide();
    };
  };

  const show = (found: Spot, x: number, y: number): void => {
    spot = found;
    const { left, top, right, bottom, columns, rows } = found;
    plus.hidden = true;
    line.hidden = true;
    place(whole, left - STRIP_PX - GAP_PX, top - STRIP_PX - GAP_PX, STRIP_PX, STRIP_PX);
    acts.set(whole, command('selectTable', {}));

    const at = Math.max(0, Math.min(columns.length - 2, columns.findLastIndex((edge) => edge <= x)));
    const from = columns[at] ?? left;
    const to = columns[at + 1] ?? right;
    place(column, from + 1, top - STRIP_PX - GAP_PX, to - from - 2, STRIP_PX);
    acts.set(column, command('selectColumn', { column: at }));

    const over = rows.findLast((entry) => entry.top <= y) ?? rows[0];
    if (over === undefined) row.hidden = true;
    else {
      place(row, left - STRIP_PX - GAP_PX, over.top + 1, STRIP_PX, over.bottom - over.top - 2);
      acts.set(row, command('selectRow', { row: over.row }));
    }

    const half = PLUS_PX / 2;
    const strip = STRIP_PX / 2 + GAP_PX;
    if (y < top) {
      const edge = columns.findIndex((value) => Math.abs(value - x) <= BOUNDARY_PX);
      const spotX = columns[edge];
      if (spotX === undefined) return;
      place(plus, spotX - half, top - strip - half, PLUS_PX, PLUS_PX);
      place(line, spotX - 1, top, 2, bottom - top);
      plus.setAttribute('data-grip', 'add-column');
      acts.set(plus, edge === 0 ? command('insertColumnsLeft', { column: 0 }) : command('insertColumnsRight', { column: edge - 1 }));
    } else if (x < left) {
      const edges = [rows[0]?.top, ...rows.map((entry) => entry.bottom)];
      const edge = edges.findIndex((value) => value !== undefined && Math.abs(value - y) <= BOUNDARY_PX);
      const spotY = edges[edge];
      if (spotY === undefined) return;
      const before = rows[edge - 1];
      place(plus, left - strip - half, spotY - half, PLUS_PX, PLUS_PX);
      place(line, left, spotY - 1, right - left, 2);
      plus.setAttribute('data-grip', 'add-row');
      acts.set(
        plus,
        before === undefined
          ? command('insertRowsAbove', { row: rows[0]?.row ?? 0 })
          : command('insertRowsBelow', { row: before.row }),
      );
    }
  };

  const onMove = (event: PointerEvent): void => {
    if (event.buttons !== 0 || event.pointerType === 'touch' || ui.painting) {
      hide();
      return;
    }
    const { clientX: x, clientY: y } = event;
    if (!ui.enabled('edit.insertText', { text: 'a' })) return;
    const inside = spotsAt(x, y).filter((entry) => within(entry, x, y, 0));
    const inner = inside.sort((a, b) => a.right - a.left - (b.right - b.left))[0];
    const held = spot;
    const near =
      inner ??
      (held === undefined
        ? undefined
        : spotsAt(x, y).find((entry) => entry.table.table === held.table.table && within(entry, x, y, REACH_PX)));
    if (near === undefined) hide();
    else show(near, x, y);
  };
  const onPress = (event: PointerEvent): void => {
    const node = nodes.find((entry) => entry.contains(event.target as Node));
    if (node === undefined || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    acts.get(node)?.();
  };

  layer.addEventListener('pointerdown', onPress);
  layer.addEventListener('mousedown', (event) => event.preventDefault());
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerleave', hide);
  ui.handle.root.addEventListener('scroll', hide, { passive: true });
  ui.onDispose(() => ui.handle.root.removeEventListener('scroll', hide));
  return layer;
};
