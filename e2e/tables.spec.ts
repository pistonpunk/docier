import { LONG, expect, paragraph, table, test } from './editor.js';
import type { Editor } from './editor.js';

const GRID = [
  ['a1', 'b1', 'c1'],
  ['a2', 'b2', 'c2'],
  ['a3', 'b3', 'c3'],
];

const size = async (editor: Editor): Promise<string> =>
  `${String(await editor.look('table.rows'))}x${String(await editor.look('table.columns'))}`;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const tableBoxes = (editor: Editor): Promise<readonly (Box & { readonly page: number; readonly inside: boolean })[]> =>
  editor.page.evaluate(() => {
    interface Rect {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
    const pages = window.docierDemo.handle.layout.pages as unknown as readonly {
      readonly index: number;
      readonly page: Rect;
      readonly tables: readonly { readonly box: Rect }[];
    }[];
    return pages.flatMap((page) =>
      page.tables.map(({ box }) => ({
        page: page.index,
        left: box.x,
        right: box.x + box.width,
        top: box.y,
        bottom: box.y + box.height,
        inside: box.y >= 0 && box.y + box.height <= page.page.height - 40_000 && box.x + box.width <= page.page.width,
      })),
    );
  });

test('B1 the size grid inserts a table with the caret in the first cell', async ({ editor }) => {
  await editor.open(paragraph('before') + paragraph('after'));
  await editor.click('before', 'end');
  await editor.tool('Insert table').click();
  await editor.page.locator('.dx-table-cell').nth(23).hover();
  await expect(editor.page.locator('.dx-table-caption')).toHaveText('3 × 4');
  await editor.page.locator('.dx-table-cell').nth(23).click();
  await editor.settle(120);
  await editor.alive();
  expect(await size(editor)).toBe('3x4');
  await editor.type('first');
  await editor.press('Tab');
  await editor.type('second');
  const text = await editor.paragraphs();
  expect(text.slice(0, 3)).toEqual(['before', 'first', 'second']);
  expect(text.at(-1)).toBe('after');
});

test('B2 B3 dragging selects a rectangle of cells and Delete clears it', async ({ editor }) => {
  await editor.open(table(GRID) + paragraph('after'));
  await editor.drag(await editor.point('a1'), await editor.point('b2'));
  expect(await editor.look('table.selectedCells')).toBe(4);
  await editor.press('Delete');
  expect(await editor.paragraphs()).toEqual(['', '', 'c1', '', '', 'c2', 'a3', 'b3', 'c3', 'after']);
  await editor.press('Control+z');
  expect((await editor.paragraphs())[0]).toBe('a1');
});

test('B4 B5 merge a rectangle and split it again', async ({ editor }) => {
  await editor.open(table(GRID) + paragraph('after'));
  await editor.drag(await editor.point('a1'), await editor.point('b2'));
  await editor.context('Merge cells').click();
  await editor.settle();
  expect(await editor.look('table.selectedCells')).toBe(1);
  expect((await editor.paragraphs()).slice(0, 4)).toEqual(['a1', 'b1', 'a2', 'b2']);
  await editor.context('Split cells').click();
  await editor.panel('Split cells').waitFor();
  await editor.field('Rows').fill('2');
  await editor.field('Columns').fill('2');
  await editor.page.locator('.dx-panel-foot .dx-primary').click();
  await editor.settle(150);
  await editor.click('c3');
  expect(await size(editor)).toBe('3x3');
});

test('B6 a row, a column and the whole table can be selected from the edges', async ({ editor }) => {
  await editor.open(paragraph('before') + table(GRID) + paragraph('after'));
  const cell = await editor.spot('a2');
  await editor.click('a2');
  await editor.page.mouse.move(cell.x, cell.y + 5);
  await editor.settle();
  const row = editor.page.locator('[data-grip="row"]');
  const column = editor.page.locator('[data-grip="column"]');
  const whole = editor.page.locator('[data-grip="table"]');
  await row.click();
  await editor.settle();
  expect(await editor.look('table.selectedCells')).toBe(3);
  expect(await editor.look('table.selectedRows')).toBe(1);
  await editor.page.mouse.move(cell.x, cell.y + 5);
  await column.click();
  await editor.settle();
  expect(await editor.look('table.selectedColumns')).toBe(1);
  expect(await editor.look('table.selectedCells')).toBe(3);
  await editor.page.mouse.move(cell.x, cell.y + 5);
  await whole.click();
  await editor.settle();
  expect(await editor.look('table.selectedCells')).toBe(9);
});

test('B7 plus controls add rows and columns in place', async ({ editor }) => {
  await editor.open(paragraph('before') + table(GRID) + paragraph('after'));
  const first = await editor.spot('a1');
  const second = await editor.spot('a2');
  const edge = (first.y + second.y + second.height) / 2;
  await editor.click('a1');
  await editor.page.mouse.move(first.x - 14, edge);
  await editor.settle();
  await editor.page.locator('[data-grip="add-row"]').click();
  await editor.settle();
  expect(await size(editor)).toBe('4x3');
  const across = await editor.spot('b1');
  await editor.page.mouse.move(across.x + 6, across.y + 6);
  await editor.page.mouse.move(across.x - 7, across.y - 14);
  await editor.settle();
  await editor.page.locator('[data-grip="add-column"]').click();
  await editor.settle();
  expect(await size(editor)).toBe('4x4');
});

test('B8 rows and columns are inserted and deleted', async ({ editor }) => {
  await editor.open(table(GRID) + paragraph('after'));
  await editor.click('b2');
  for (const [label, expected] of [
    ['Insert row above', '4x3'],
    ['Insert row below', '5x3'],
    ['Insert column left', '5x4'],
    ['Insert column right', '5x5'],
  ] as const) {
    await editor.click('b2');
    await editor.context(label).click();
    await editor.settle();
    expect(await size(editor), label).toBe(expected);
  }
  await editor.click('b2');
  await editor.context('Delete row').click();
  await editor.context('Delete column').click();
  await editor.settle();
  expect(await size(editor)).toBe('4x4');
  expect((await editor.paragraphs()).join()).not.toContain('b2');
  const [box] = await tableBoxes(editor);
  expect(box?.right).toBeLessThan(524_000);
});

test('B9 B10 dragging a column border moves only the neighbours', async ({ editor }) => {
  await editor.open(table(GRID) + paragraph('after'));
  const before = await tableBoxes(editor);
  const cell = await editor.spot('b1');
  await editor.drag({ x: cell.x - 7, y: cell.y + 8 }, { x: cell.x + 43, y: cell.y + 8 });
  expect(Math.round((await editor.spot('b1')).x - cell.x)).toBeGreaterThan(40);
  const after = await tableBoxes(editor);
  expect(after[0]?.right).toBe(before[0]?.right);
  await editor.press('Control+z');
  expect((await editor.spot('b1')).x).toBe(cell.x);
  const low = await editor.spot('a2');
  const high = await editor.spot('a1');
  const edge = (high.y + high.height + low.y) / 2;
  const line = await editor.page.evaluate(() => {
    const [page] = window.docierDemo.handle.layout.pages as unknown as readonly {
      readonly tables: readonly { readonly rows: readonly { readonly box: { readonly y: number; readonly height: number } }[] }[];
    }[];
    const row = page?.tables[0]?.rows[0]?.box;
    const top = document.querySelector('[data-docier-page="0"]')?.getBoundingClientRect().top ?? 0;
    return top + (((row?.y ?? 0) + (row?.height ?? 0)) / 1000) * (96 / 72);
  });
  expect(Math.abs(line - edge)).toBeLessThan(14);
  await editor.drag({ x: low.x + 30, y: line }, { x: low.x + 30, y: line + 40 });
  expect((await editor.spot('a2')).y - low.y).toBeGreaterThan(30);
});

test('B11 Tab walks the cells and adds a row at the end; arrows leave the table', async ({ editor }) => {
  await editor.open(table([['a1', 'b1']]) + paragraph('after'));
  await editor.click('a1');
  await editor.press('Tab', 'Tab');
  expect(await size(editor)).toBe('2x2');
  await editor.type('new');
  expect((await editor.paragraphs())[2]).toBe('new');
  await editor.press('Shift+Tab');
  await editor.type('B');
  expect((await editor.paragraphs())[1]).toContain('B');
  await editor.press('ArrowDown', 'ArrowDown', 'ArrowDown');
  expect(await editor.look('table')).toBeUndefined();
});

test('B16 cells copy and paste as cells', async ({ editor }) => {
  await editor.open(table(GRID) + paragraph('after'));
  await editor.drag(await editor.point('a1'), await editor.point('b2'));
  await editor.press('Control+c');
  await editor.click('b2');
  await editor.press('Control+v');
  expect(await editor.paragraphs()).toEqual(['a1', 'b1', 'c1', 'a2', 'a1', 'b1', 'a3', 'a2', 'b2', 'after']);
  expect(await size(editor)).toBe('3x3');
});

test('B17 a table inside a cell can be typed in, selected and resized', async ({ editor }) => {
  await editor.open(table([['', 'side']], 4500) + paragraph('after'));
  await editor.click('side');
  await editor.press('Shift+Tab');
  await editor.run('insert.table', { rows: 2, columns: 2 });
  await editor.type('inner');
  await editor.press('Tab');
  await editor.type('next');
  expect(await size(editor)).toBe('2x2');
  await editor.drag(await editor.point('inner'), await editor.point('next'));
  expect(await editor.look('table.selectedCells')).toBe(2);
  const before = await editor.spot('next');
  await editor.drag({ x: before.x - 7, y: before.y + 8 }, { x: before.x + 13, y: before.y + 8 });
  expect((await editor.spot('next')).x - before.x).toBeGreaterThan(12);
  await editor.click('side');
  expect(await size(editor)).toBe('1x2');
});

test('B18 the table tools never cover the table or the text', async ({ editor }) => {
  await editor.open(paragraph('before') + table(GRID) + paragraph('after'));
  await editor.click('b2');
  const bar = await editor.page.locator('.dx-float').boundingBox();
  const stage = await editor.page.locator('.dx-stage').boundingBox();
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThanOrEqual(stage?.y ?? 0);
});

test('B19 a table over several pages stays inside every page', async ({ editor }) => {
  const rows = Array.from({ length: 60 }, (_, at) => [`row ${String(at)}`, at % 7 === 0 ? LONG.slice(0, 300) : 'text', 'c']);
  await editor.open(paragraph('before') + table(rows) + paragraph('after'));
  expect(await editor.pages()).toBeGreaterThan(2);
  for (const box of await tableBoxes(editor)) expect(box.inside).toBe(true);
  await editor.press('Control+End', 'ArrowUp');
  await editor.alive();
  await editor.type('typed on the last page');
  expect((await editor.paragraphs()).join()).toContain('typed on the last page');
  for (let at = 0; at < 12; at += 1) await editor.run('table.insertRowsBelow');
  for (const box of await tableBoxes(editor)) expect(box.inside).toBe(true);
  await editor.alive();
  await editor.reopen();
  for (const box of await tableBoxes(editor)) expect(box.inside).toBe(true);
});

test('B20 deleting a table', async ({ editor }) => {
  await editor.open(paragraph('before') + table(GRID) + paragraph('after'));
  await editor.click('after', 'start');
  await editor.press('Backspace');
  expect(await editor.look('table.selectedCells')).toBe(9);
  await editor.press('Backspace');
  expect(await editor.paragraphs()).toEqual(['before', 'after']);
  await editor.press('Control+z');
  await editor.click('b2');
  await editor.context('Delete table').click();
  await editor.settle();
  expect(await editor.paragraphs()).toEqual(['before', 'after']);
  await editor.alive();
});

test('long words and long text wrap inside a cell', async ({ editor }) => {
  await editor.open(table([['x', 'y']], 2000) + paragraph('after'));
  await editor.click('x', 'end');
  await editor.type('Donaudampfschifffahrtsgesellschaftskapitaen and more text after it');
  const right = await editor.spot('y');
  const pieces = await editor.page.locator('.docier-run').evaluateAll((nodes) =>
    nodes.map((node) => ({ text: node.textContent, right: node.getBoundingClientRect().right })),
  );
  for (const piece of pieces) {
    if (piece.text !== 'y' && piece.text !== 'after') expect(piece.right, piece.text ?? '').toBeLessThanOrEqual(right.x);
  }
  expect((await editor.spot('y')).x).toBeCloseTo(right.x, 0);
});
