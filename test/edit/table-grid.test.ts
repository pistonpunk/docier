import { afterEach, describe, expect, it } from 'vitest';
import type { EditorHandle } from '../../src/api/editor.js';
import { readGrid } from '../../src/edit/table/grid.js';
import type { TableGrid } from '../../src/edit/table/grid.js';
import { bodyOf, disposeEditors, editorOf, paragraphText } from './support.js';

afterEach(disposeEditors);

const tableBody = (rows: number, columns: number): string => {
  const grid = Array.from({ length: columns }, () => '<w:gridCol w:w="2000"/>').join('');
  const body = Array.from(
    { length: rows },
    (_, row) =>
      `<w:tr>${Array.from(
        { length: columns },
        (__, column) =>
          `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${paragraphText(`r${String(row)}c${String(column)}`)}</w:tc>`,
      ).join('')}</w:tr>`,
  ).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
};

const tableOf = (handle: EditorHandle) => handle.document!.tables()[0]!;

const gridOf = (handle: EditorHandle): TableGrid =>
  readGrid(handle.document!.context, tableOf(handle).element);

const startOf = (handle: EditorHandle, text: string): number => {
  const session = handle.session!;
  const slot = session
    .slots()
    .find((entry) => session.textOf({ start: entry.start, end: entry.textEnd }) === text);
  if (slot === undefined) throw new Error(`no cell ${text}`);
  return slot.start;
};

const run = async (handle: EditorHandle, name: string, args?: object): Promise<string> =>
  (await handle.commands.execute(`docier.command.${name}`, args)).status;

const select = async (handle: EditorHandle, from: string, to: string): Promise<void> => {
  await run(handle, 'selection.setRange', { anchor: startOf(handle, from), focus: startOf(handle, to) });
};

const caret = async (handle: EditorHandle, text: string): Promise<void> => {
  await run(handle, 'selection.setCaret', { pos: startOf(handle, text) });
};

const expectTiled = (handle: EditorHandle): void => {
  const grid = gridOf(handle);
  const seen = new Set<string>();
  for (const cell of grid.cells) {
    for (let row = cell.row; row < cell.row + cell.rowSpan; row += 1) {
      for (let column = cell.column; column < cell.column + cell.columnSpan; column += 1) {
        const key = `${String(row)}:${String(column)}`;
        expect(seen.has(key), `${key} is covered twice`).toBe(false);
        seen.add(key);
      }
    }
  }
  expect(seen.size).toBe(grid.rows.length * grid.widths.length);
  expect(tableOf(handle).isGridConsistent).toBe(true);
};

const shape = (handle: EditorHandle): readonly [number, number] => {
  const grid = gridOf(handle);
  return [grid.rows.length, grid.widths.length];
};

const fresh = async (rows = 3, columns = 3): Promise<EditorHandle> =>
  editorOf(bodyOf(tableBody(rows, columns), paragraphText('after')));

describe('the shape of a table after structural edits', () => {
  it('merges any rectangle and splits it back', async () => {
    const handle = await fresh();
    await select(handle, 'r0c0', 'r1c1');
    expect(await run(handle, 'table.mergeCells')).toBe('ok');
    expectTiled(handle);
    const merged = gridOf(handle).cells[0]!;
    expect([merged.rowSpan, merged.columnSpan]).toEqual([2, 2]);
    expect(await run(handle, 'table.splitCells')).toBe('ok');
    expectTiled(handle);
    expect(gridOf(handle).cells.length).toBe(9);
  });

  it('keeps every text when cells are merged', async () => {
    const handle = await fresh();
    await select(handle, 'r0c0', 'r1c1');
    await run(handle, 'table.mergeCells');
    const text = handle.session!.textOf({ start: 0 as never, end: handle.session!.index.documentEnd });
    for (const word of ['r0c0', 'r0c1', 'r1c0', 'r1c1']) expect(text).toContain(word);
  });

  it('inserts through a merged cell by growing it', async () => {
    const handle = await fresh();
    await select(handle, 'r0c0', 'r1c0');
    await run(handle, 'table.mergeCells');
    await caret(handle, 'r0c1');
    await run(handle, 'table.insertRowsBelow');
    expectTiled(handle);
    expect(shape(handle)).toEqual([4, 3]);
    expect(gridOf(handle).cells.find((cell) => cell.column === 0)?.rowSpan).toBe(3);
  });

  it('deletes the first row of a merged cell without losing the rest of it', async () => {
    const handle = await fresh();
    await select(handle, 'r0c0', 'r1c0');
    await run(handle, 'table.mergeCells');
    await caret(handle, 'r0c1');
    await run(handle, 'table.deleteRow');
    expectTiled(handle);
    expect(shape(handle)).toEqual([2, 3]);
    expect(startOf(handle, 'r1c1')).toBeGreaterThanOrEqual(0);
    expect(startOf(handle, 'r0c0')).toBeGreaterThanOrEqual(0);
  });

  it('splits an ordinary cell into rows and columns', async () => {
    const handle = await fresh(2, 2);
    await caret(handle, 'r0c0');
    await run(handle, 'table.splitCells', { rows: 3, columns: 2 });
    expectTiled(handle);
    expect(gridOf(handle).cells.length).toBe(9);
  });

  it('keeps the width of the table when a column is added to a full one', async () => {
    const handle = await fresh(2, 6);
    const before = gridOf(handle).widths.reduce((sum, width) => sum + width, 0);
    await caret(handle, 'r0c2');
    await run(handle, 'table.insertColumnsRight');
    const widths = gridOf(handle).widths;
    expect(widths.length).toBe(7);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeLessThanOrEqual(before + 1);
    expectTiled(handle);
  });

  it('removes the table when every row or column is deleted', async () => {
    const handle = await fresh(2, 2);
    await select(handle, 'r0c0', 'r1c0');
    await run(handle, 'table.deleteRow');
    expect(handle.document!.tables().length).toBe(0);
    await run(handle, 'history.undo');
    expect(handle.document!.tables().length).toBe(1);
    expectTiled(handle);
  });

  it('stays a full grid through a long run of random edits', async () => {
    let seed = 7;
    const random = (limit: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    const handle = await fresh(4, 4);
    const steps = [
      'insertRowsAbove',
      'insertRowsBelow',
      'insertColumnsLeft',
      'insertColumnsRight',
      'mergeCells',
      'mergeCells',
      'splitCells',
      'deleteRow',
      'deleteColumn',
    ];
    for (let step = 0; step < 120; step += 1) {
      const slots = handle.session!.slots().filter((slot) => slot.cell !== undefined);
      if (slots.length === 0) break;
      const anchor = slots[random(slots.length)]!;
      const focus = slots[random(slots.length)]!;
      const name = steps[random(steps.length)]!;
      const wide = name === 'mergeCells';
      await run(handle, 'selection.setRange', {
        anchor: anchor.start,
        focus: wide ? focus.start : anchor.start,
      });
      const grid = gridOf(handle);
      if (name.startsWith('insert') && grid.rows.length * grid.widths.length > 80) continue;
      if (name.startsWith('delete') && grid.rows.length * grid.widths.length < 8) continue;
      await run(handle, `table.${name}`, name === 'splitCells' ? { rows: 1 + random(2), columns: 2 } : undefined);
      if (handle.document!.tables().length === 0) break;
      expectTiled(handle);
    }
  });
});

describe('the look of a table', () => {
  it('draws no line on a cell whose borders are cleared while the table keeps its own', async () => {
    const handle = await fresh(2, 2);
    await select(handle, 'r0c0', 'r1c1');
    await run(handle, 'table.setBorders', { preset: 'all' });
    await caret(handle, 'r0c0');
    await run(handle, 'table.setBorders', { preset: 'none' });
    const rows = handle.layout!.pages[0]!.tables[0]!.rows;
    const cell = rows[0]!.cells[0]!;
    expect(cell.borders).toMatchObject({ top: undefined, left: undefined, right: undefined, bottom: undefined });
    expect(rows[0]!.cells[1]!.borders.left).toBeUndefined();
    expect(rows[0]!.cells[1]!.borders.top).toBeDefined();
  });

  it('colours the chosen cells and no others', async () => {
    const handle = await fresh(2, 2);
    await select(handle, 'r0c0', 'r0c1');
    await run(handle, 'table.setShading', { fill: 'ffcc00' });
    const rows = handle.layout!.pages[0]!.tables[0]!.rows;
    expect(rows[0]!.cells.map((cell) => cell.shading?.fill)).toEqual(['FFCC00', 'FFCC00']);
    expect(rows[1]!.cells.map((cell) => cell.shading?.fill)).toEqual([undefined, undefined]);
  });

  it('keeps the selection while formatting', async () => {
    const handle = await fresh(2, 2);
    await select(handle, 'r0c0', 'r1c0');
    const before = [handle.selection.anchor, handle.selection.focus];
    await run(handle, 'table.alignCenter');
    expect([handle.selection.anchor, handle.selection.focus]).toEqual(before);
  });

  it('selects a row, a column and the whole table', async () => {
    const handle = await fresh(3, 3);
    await caret(handle, 'r1c1');
    await run(handle, 'table.selectRow');
    const text = (): string => {
      const { anchor, focus } = handle.selection;
      return handle.session!.textOf({ start: Math.min(anchor, focus) as never, end: Math.max(anchor, focus) as never });
    };
    expect(text()).toBe('r1c0\nr1c1\nr1c2');
    await caret(handle, 'r1c1');
    await run(handle, 'table.selectColumn');
    await run(handle, 'edit.deleteSelection');
    expect(() => startOf(handle, 'r0c1')).toThrow();
    expect(startOf(handle, 'r0c0')).toBeGreaterThanOrEqual(0);
  });
});
