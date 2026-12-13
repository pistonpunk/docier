import { LONG, expect, paragraph, table, test } from './editor.js';

const SIZES = [
  [360, 700],
  [430, 900],
  [768, 1000],
  [1024, 768],
  [1440, 900],
  [2560, 1300],
] as const;

for (const [width, height] of SIZES) {
  test(`U3 U17 nothing overflows at ${String(width)} px`, async ({ editor }) => {
    await editor.page.setViewportSize({ width, height });
    await editor.open(paragraph('alpha') + table([['a', 'b']]) + paragraph('omega'));
    const overflow = await editor.page.evaluate(() => {
      const root = document.querySelector('.dx-root') as HTMLElement;
      const bar = document.querySelector('.dx-toolbar') as HTMLElement;
      return [root.scrollWidth - root.clientWidth, bar.scrollWidth - bar.clientWidth, document.documentElement.scrollWidth - innerWidth];
    });
    expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
    for (const name of ['File', 'Edit', 'View', 'Insert', 'Format', 'Table']) {
      await editor.menu(name);
      const box = await editor.page.locator('.dx-layer').boundingBox();
      expect(box?.x, name).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0), name).toBeLessThanOrEqual(width);
      expect((box?.y ?? 0) + (box?.height ?? 0), name).toBeLessThanOrEqual(height);
      await editor.press('Escape');
    }
    const more = editor.page.locator('.dx-toolbar .dx-more');
    if (await more.isVisible()) {
      await more.click();
      const box = await editor.page.locator('.dx-spill-layer').boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await editor.press('Escape');
    }
    await editor.click('a', 'middle', { nth: 1 }).catch(() => undefined);
    await editor.alive();
  });
}

test('U1 tooltips name the button and its shortcut', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.tool('Bold').hover();
  await expect(editor.page.locator('.dx-tip')).toContainText('Bold');
  await expect(editor.page.locator('.dx-tip')).toContainText('Ctrl+B');
  await editor.page.mouse.move(700, 600);
  await expect(editor.page.locator('.dx-tip')).toHaveCount(0);
});

test('U2 U14 the menus work from the keyboard alone', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.menu('File');
  await editor.press('ArrowRight', 'ArrowRight', 'ArrowDown', 'End', 'ArrowRight');
  await expect(editor.item('Horizontal line')).toBeVisible();
  for (let at = 0; at < 12; at += 1) {
    const text = await editor.page.evaluate(() => document.activeElement?.textContent ?? '');
    if (text.startsWith('Breaks')) break;
    await editor.press('ArrowDown');
  }
  await editor.press('ArrowRight');
  await expect(editor.item('Page break')).toBeVisible();
  await editor.press('Enter');
  expect(await editor.pages()).toBe(2);
  await editor.alive();
});

test('U6 U7 the right-click menu closes on Esc, on a click away and on scroll', async ({ editor }) => {
  await editor.open(Array.from({ length: 12 }, () => paragraph(LONG)).join(''));
  const menu = editor.page.locator('.dx-menu-layer');
  const open = async (): Promise<void> => {
    await editor.click('quick', 'middle', { button: 'right' });
    await expect(menu).toHaveCount(1);
  };
  await open();
  await editor.press('Escape');
  await expect(menu).toHaveCount(0);
  await editor.alive();
  await open();
  await editor.page.mouse.click(700, 600);
  await expect(menu).toHaveCount(0);
  await open();
  await editor.page.mouse.move(700, 600);
  await editor.page.mouse.wheel(0, 300);
  await expect(menu).toHaveCount(0);
});

test('U8 no menu entry is a dead end', async ({ editor }) => {
  await editor.open(paragraph('alpha beta') + table([['a', 'b']]));
  await editor.click('beta', 'middle', { count: 2 });
  for (const name of ['File', 'Edit', 'View', 'Insert', 'Format']) {
    await editor.menu(name);
    const off = await editor.page.locator('.dx-menu-item[aria-disabled="true"]').allInnerTexts();
    expect(off.map((text) => text.split('\n')[0]).filter((text) => !/^(Undo|Redo|Cut|Copy)/.test(text ?? '')), name).toEqual([]);
    await editor.press('Escape');
  }
});

test('U10 zoom with the wheel keeps the point under the cursor', async ({ editor }) => {
  await editor.open(Array.from({ length: 10 }, (_, at) => paragraph(`${String(at)}. ${LONG}`)).join(''));
  const before = await editor.spot('2. The');
  const value = editor.page.locator('.dx-zoom-value');
  const was = await value.innerText();
  await editor.page.mouse.move(before.x + 10, before.y + 8);
  await editor.page.keyboard.down('Control');
  for (let at = 0; at < 4; at += 1) await editor.page.mouse.wheel(0, -100);
  await editor.page.keyboard.up('Control');
  await editor.settle(200);
  expect(await value.innerText()).not.toBe(was);
  const after = await editor.spot('2. The');
  expect(Math.abs(after.y - before.y)).toBeLessThan(40);
  await value.click();
  await editor.item('100%').click();
  await expect(value).toHaveText('100%');
  await value.click();
  await editor.item('Fit width').click();
  await editor.settle(150);
  const sheet = await editor.page.locator('[data-docier-page="0"]').boundingBox();
  expect(sheet?.width).toBeGreaterThan(1200);
});

test('U11 W19 page indicator, word count and outline', async ({ editor }) => {
  await editor.open(
    paragraph('Intro', '<w:pStyle w:val="Heading1"/>') +
      Array.from({ length: 10 }, () => paragraph(LONG)).join('') +
      paragraph('Ending', '<w:pStyle w:val="Heading2"/>'),
  );
  const status = editor.page.locator('.dx-status-page');
  await expect(status).toHaveText(/Page 1 of \d/);
  await editor.menu('View', 'Document outline');
  const outline = editor.page.locator('.dx-outline-item');
  await expect(outline).toHaveText(['Intro', 'Ending']);
  await outline.nth(1).click();
  await editor.settle(300);
  await expect(status).not.toHaveText(/Page 1 of/);
  await editor.spot('Ending');
  await editor.page.locator('.dx-status-words').click();
  await expect(editor.page.locator('.dx-count')).toContainText('Words');
});

for (const [language, words] of [
  ['ro', ['Fișier', 'Editare', 'Configurarea paginii']],
  ['ru', ['Файл', 'Правка', 'Параметры страницы']],
] as const) {
  test(`U12 the interface speaks ${language}`, async ({ editor }) => {
    await editor.open(paragraph('alpha'), `lang=${language}`);
    const menus = await editor.page.locator('.dx-menu-button').allInnerTexts();
    expect(menus[0]).toBe(words[0]);
    expect(menus[1]).toBe(words[1]);
    await editor.page.locator('.dx-menu-button').first().click();
    await editor.page.locator('.dx-menu-item').last().click();
    await expect(editor.page.locator('.dx-panel-title')).toHaveText(words[2]);
    const left = await editor.page.locator('.dx-panel input').nth(0).inputValue();
    expect(left).toMatch(/^\d+(,\d+)?$/);
  });
}

test('U13 dark theme changes the interface and leaves the paper white', async ({ editor }) => {
  await editor.open(paragraph('alpha'), 'theme=dark');
  const colour = (selector: string): Promise<string> =>
    editor.page.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await colour('.dx-top')).toBe('rgb(32, 35, 37)');
  expect(await colour('[data-docier-page]')).toBe('rgb(255, 255, 255)');
});

test('U14 every control has a name', async ({ editor }) => {
  await editor.open(paragraph('alpha'), 'template');
  await editor.tool('Insert placeholder').click();
  await editor.menu('Format', 'Paragraph settings');
  const unnamed = await editor.page.locator('.dx-root :is(button,input,textarea):not([aria-hidden="true"]):not([aria-hidden="true"] *)').evaluateAll((nodes) =>
    nodes
      .filter((node) => (node as HTMLElement).offsetParent !== null)
      .filter((node) => {
        const label = node.getAttribute('aria-label') ?? node.textContent ?? '';
        return label.trim() === '' && node.closest('label') === null && !node.getAttribute('placeholder');
      })
      .map((node) => node.outerHTML.slice(0, 120)),
  );
  expect(unnamed).toEqual([]);
});

test('U16 reading mode cannot change the document', async ({ editor }) => {
  await editor.open(paragraph('alpha'), 'mode=view');
  await expect(editor.page.locator('.dx-toolbar')).toHaveCount(0);
  await editor.click('alpha');
  await editor.type('xyz');
  await editor.press('Backspace', 'Enter', 'Control+v');
  expect(await editor.paragraphs()).toEqual(['alpha']);
  expect((await editor.caret()).shown).toBe(false);
  await editor.click('alpha', 'middle', { count: 2 });
  expect(await editor.selected()).toBe('alpha');
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 860 } });
  test('U15 tap places the caret and a long press selects a word', async ({ editor }) => {
    await editor.open(paragraph('alpha beta gamma') + table([['a1', 'b1']]));
    const at = await editor.point('beta');
    await editor.page.touchscreen.tap(at.x, at.y);
    await editor.settle(150);
    await editor.alive();
    const client = await editor.page.context().newCDPSession(editor.page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await editor.settle(700);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await editor.settle(150);
    expect((await editor.selected()).trim()).toBe('beta');
  });
});
