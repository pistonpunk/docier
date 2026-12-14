import { LONG, expect, paragraph, table, test } from './editor.js';
import { insertPicture } from './picture.js';

test('G1 G2 G3 W3 W7 page setup previews, cancels and applies', async ({ editor }) => {
  await editor.open(paragraph(LONG));
  await editor.menu('File', 'Page setup');
  const size = editor.field('Paper size');
  await expect(size).toContainText('A4');
  await expect(editor.field('Left')).toHaveValue('2.54');
  await editor.field('Left').fill('4,5 cm');
  await editor.settle(150);
  expect(await editor.look('page.margins.left')).toBe(2551);
  await editor.page.locator('.dx-panel .dx-segment', { hasText: 'Landscape' }).click();
  await editor.settle(150);
  expect(await editor.look('page.width')).toBe(16838);
  await editor.finish('Cancel');
  expect(await editor.look('page.margins.left')).toBe(1440);
  expect(await editor.look('page.width')).toBe(11906);
  await editor.menu('File', 'Page setup');
  await editor.field('Paper size').click();
  await editor.page.locator('.dx-option', { hasText: 'A5' }).click();
  await editor.finish('Done');
  expect(await editor.look('page.width')).toBe(8391);
  await editor.press('Control+z');
  expect(await editor.look('page.width')).toBe(11906);
  await editor.menu('Format', 'Margins');
  await editor.item('Narrow').click();
  await editor.settle(120);
  expect(await editor.look('page.margins.left')).toBe(720);
  await editor.reopen();
  expect(await editor.look('page.margins.left')).toBe(720);
});

test('G4 G5 the rulers set margins, indents and tab stops', async ({ editor }) => {
  await editor.open(paragraph(LONG));
  await editor.click('quick', 'start');
  const pull = async (name: string, dx: number, dy: number): Promise<void> => {
    const box = await editor.page.locator(`.dx-grip-${name}`).first().boundingBox();
    if (box === null) throw new Error(name);
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await editor.drag(from, { x: from.x + dx, y: from.y + dy }, async () => {
      await expect(editor.page.locator('.dx-guide')).toBeVisible();
    });
  };
  await pull('left', 38, 0);
  expect(await editor.look('page.margins.left')).toBeGreaterThan(1800);
  await pull('right', -38, 0);
  expect(await editor.look('page.margins.right')).toBeGreaterThan(1800);
  await pull('top', 0, 38);
  expect(await editor.look('page.margins.top')).toBeGreaterThan(1800);
  await pull('first', 38, 0);
  expect(await editor.look('paragraph.firstLineTwips')).toBe(567);
  await pull('indent', 38, 0);
  expect(await editor.look('paragraph.leftTwips')).toBe(567);
  await pull('end', -38, 0);
  expect(await editor.look('paragraph.rightTwips')).toBe(567);
  const ruler = await editor.page.locator('.dx-ruler-x').boundingBox();
  await editor.page.mouse.click((ruler?.x ?? 0) + (ruler?.width ?? 0) / 2, (ruler?.y ?? 0) + 8);
  await editor.settle();
  expect(await editor.look<readonly unknown[]>('paragraph.tabs')).toHaveLength(1);
  await pull('tab', 0, 70);
  expect(await editor.look<readonly unknown[]>('paragraph.tabs')).toHaveLength(0);
  await editor.alive();
});

test('G6 G7 a section can turn landscape on its own', async ({ editor }) => {
  await editor.open(paragraph('portrait part') + paragraph('landscape part'));
  await editor.click('landscape', 'start');
  await editor.menu('File', 'Page setup');
  await editor.page.locator('.dx-panel .dx-segment', { hasText: 'From here on' }).click();
  await editor.page.locator('.dx-panel .dx-segment', { hasText: 'Landscape' }).click();
  await editor.settle(150);
  await editor.finish('Done');
  const widths = await editor.page.locator('[data-docier-page]').evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().width)),
  );
  expect(widths).toHaveLength(2);
  expect(widths[1]).toBeGreaterThan(widths[0] ?? 0);
  await editor.reopen();
  expect(await editor.pages()).toBe(2);
});

test('G8 text flows to the next page while typing and back while deleting', async ({ editor }) => {
  await editor.open(Array.from({ length: 27 }, (_, at) => paragraph(`line ${String(at)}`)).join(''));
  expect(await editor.pages()).toBe(1);
  await editor.press('Control+End');
  for (let at = 0; at < 12 && (await editor.pages()) === 1; at += 1) await editor.press('Enter');
  expect(await editor.pages()).toBe(2);
  await editor.alive();
  await editor.type('on page two');
  const spot = await editor.spot('on page two');
  const second = await editor.page.locator('[data-docier-page="1"]').boundingBox();
  expect(spot.y).toBeGreaterThan(second?.y ?? Infinity);
  for (let at = 0; at < 24; at += 1) await editor.page.keyboard.press('Backspace');
  await editor.settle();
  expect(await editor.pages()).toBe(1);
});

test('G10 G11 page colour, border, watermark and columns', async ({ editor }) => {
  await editor.open(paragraph(LONG));
  await editor.menu('Format', 'Page colour, border and watermark');
  await editor.page.locator('.dx-panel input[aria-label="Watermark"]').fill('DRAFT');
  await editor.settle(200);
  await editor.finish('Done');
  await expect(editor.page.locator('.docier-pages').getByText('DRAFT')).toHaveCount(1);
  await editor.menu('Format', 'Columns');
  await editor.item('2').click();
  await editor.settle(150);
  expect(await editor.look('page.columns')).toBe(2);
  await editor.reopen();
  expect(await editor.look('page.columns')).toBe(2);
  await expect(editor.page.locator('.docier-pages').getByText('DRAFT')).toHaveCount(1);
});

test('H1 H4 H5 headers open on double-click and differ on the first page', async ({ editor }) => {
  await editor.open(Array.from({ length: 8 }, () => paragraph(LONG)).join(''));
  expect(await editor.pages()).toBeGreaterThan(1);
  const page = await editor.page.locator('[data-docier-page="0"]').boundingBox();
  await editor.page.mouse.dblclick((page?.x ?? 0) + 200, (page?.y ?? 0) + 45);
  await editor.settle(150);
  expect(await editor.look('region.kind')).toBe('header');
  await editor.type('Every page');
  await expect(editor.page.locator('.docier-pages').getByText('Every page')).not.toHaveCount(0);
  await editor.context('Options').click();
  await editor.page.locator('.dx-panel .dx-checkbox', { hasText: 'Different first page' }).locator('input').check();
  await editor.settle(150);
  await editor.finish('Done');
  await editor.page.locator('.docier-editor').evaluate((node) => node.scrollTo(0, 0));
  await editor.page.mouse.dblclick((page?.x ?? 0) + 200, (page?.y ?? 0) + 45);
  await editor.settle(150);
  await editor.type('Only first');
  await editor.press('Escape');
  expect(await editor.look('region')).toBeUndefined();
  await editor.alive();
  const pages = await editor.page.locator('[data-docier-page]').allInnerTexts();
  expect(pages[0]).toContain('Only first');
  expect(pages[0]).not.toContain('Every page');
  expect(pages[1]).toContain('Every page');
  await editor.reopen();
  expect((await editor.page.locator('[data-docier-page="0"]').innerText())).toContain('Only first');
});

test('H6 H7 W15 page numbers and unlinked sections', async ({ editor }) => {
  await editor.open(Array.from({ length: 8 }, () => paragraph(LONG)).join(''));
  await editor.menu('Insert', 'Page numbers');
  await editor.page.locator('.dx-panel .dx-segment', { hasText: 'Page 1 of 5' }).click();
  await editor.field('Start at').fill('4');
  await editor.settle(150);
  await editor.finish('Done');
  const total = await editor.pages();
  const pages = await editor.page.locator('[data-docier-page]').allInnerTexts();
  expect(pages[0]?.replace(/\s+/g, ' ')).toContain(`Page 4 of ${String(total)}`);
  expect(pages[1]?.replace(/\s+/g, ' ')).toContain(`Page 5 of ${String(total)}`);
  await editor.press('Control+End');
  await editor.menu('Insert', 'Breaks', 'New section on the next page');
  await editor.menu('Insert', 'Header and footer', 'Footer');
  await editor.context('Options').click();
  const link = editor.page.locator('.dx-panel .dx-checkbox', { hasText: 'Same as the previous section' }).locator('input');
  await expect(link).toBeChecked();
  await link.uncheck();
  await editor.settle(150);
  await editor.finish('Done');
  expect(await editor.look('region.linked')).toBe(false);
  await editor.press('Control+a');
  await editor.type('Own footer');
  await editor.press('Escape');
  const last = await editor.page.locator('[data-docier-page]').last().innerText();
  expect(last).toContain('Own footer');
  expect(await editor.page.locator('[data-docier-page="0"]').innerText()).not.toContain('Own footer');
});

test('G1 G3 B9 M4 tables and pictures follow the paper, the margins and the columns', async ({ editor }) => {
  const nested = table([['inner', 'cell']], 1200).replace('</w:tbl>', `</w:tbl>${paragraph('tail')}`);
  await editor.open(
    paragraph('Top') +
      table([['left', 'middle', 'right'], ['a', 'b', 'c']], 3008) +
      paragraph('Between') +
      table([['small', 'one']], 1000) +
      paragraph('Again') +
      table([['holder', 'other']], 4513).replace(paragraph('holder'), paragraph('holder') + nested) +
      paragraph('Picture here'),
  );
  await editor.click('Picture here', 'end');
  await insertPicture(editor, 900, 300);
  await editor.settle(300);
  const boxes = (): Promise<{ sheet: number; tables: number[]; picture: number }> =>
    editor.page.evaluate(() => {
      interface Wide {
        readonly width: number;
      }
      const pages = window.docierDemo.handle.layout.pages as unknown as readonly {
        readonly contentBox: Wide;
        readonly tables: readonly { readonly box: Wide }[];
      }[];
      const content = pages[0]?.contentBox;
      const picture = document.querySelector<HTMLElement>('.docier-editor img')?.getBoundingClientRect().width ?? 0;
      return {
        sheet: content?.width ?? 0,
        tables: pages.flatMap((page) => page.tables.map((entry) => entry.box.width)),
        picture,
      };
    });
  const before = await boxes();
  expect(before.tables).toHaveLength(4);
  expect(before.picture).toBeGreaterThan(590);
  const paper = async (name: string): Promise<void> => {
    await editor.field('Paper size').click();
    await editor.page.locator('.dx-option', { hasText: name }).click();
    await editor.settle(250);
  };
  await editor.menu('File', 'Page setup');
  await paper('A5');
  const small = await boxes();
  const share = small.sheet / before.sheet;
  expect(share).toBeLessThan(0.7);
  expect(small.tables[0] ?? 0).toBeLessThanOrEqual(small.sheet + 1000);
  expect((small.tables[0] ?? 0) / small.sheet).toBeGreaterThan(0.98);
  expect(small.tables).toContain(before.tables[1]);
  for (const width of small.tables) expect(width).toBeLessThanOrEqual(small.sheet + 1000);
  expect(small.picture / before.picture).toBeCloseTo(share, 1);
  await paper('A4');
  expect(await boxes()).toEqual(before);
  await paper('A5');
  await editor.finish('Done');
  expect(await boxes()).toEqual(small);
  await editor.press('Control+z');
  expect(await boxes()).toEqual(before);
  await editor.press('Control+y');
  expect(await boxes()).toEqual(small);
  await editor.reopen();
  expect(await boxes()).toEqual(small);
});
