import { LONG, expect, paragraph, table, test } from './editor.js';

test('C1 clicking the grey area keeps typing alive', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.click('alpha', 'end');
  await editor.page.mouse.click(80, 600);
  await editor.settle();
  await editor.type('!');
  await editor.alive();
  expect((await editor.paragraphs()).join()).toContain('!');
});

test('C2 Esc from a menu returns the caret', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.click('alpha', 'end');
  await editor.menu('Insert');
  await editor.press('Escape');
  await editor.type('!');
  expect(await editor.paragraphs()).toEqual(['alpha!']);
});

test('C4 the caret dims when the editor loses focus', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.alive();
  const look = (): Promise<string> =>
    editor.page.locator('.docier-caret').evaluate((node) => {
      const style = getComputedStyle(node);
      return `${style.opacity}|${style.backgroundColor}|${style.animationName}|${style.display}`;
    });
  const focused = await look();
  await editor.page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await editor.settle();
  expect(await look()).not.toBe(focused);
});

test('C5 the caret stays solid while typing', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  const visible = async (): Promise<boolean> =>
    editor.page.locator('.docier-caret').evaluate((node) => Number(getComputedStyle(node).opacity) > 0.9 && getComputedStyle(node).visibility === 'visible');
  for (const letter of 'typing without a blink') {
    await editor.page.keyboard.type(letter);
    await editor.page.waitForTimeout(60);
    expect(await visible()).toBe(true);
  }
});

test('C6 the caret is always there while paging through a long document', async ({ editor }) => {
  await editor.open(Array.from({ length: 40 }, (_, at) => paragraph(`${String(at)} ${LONG}`)).join(''));
  expect(await editor.pages()).toBeGreaterThan(5);
  await editor.press('Control+End');
  await editor.alive();
  await editor.press('Control+Home');
  await editor.alive();
  for (let at = 0; at < 12; at += 1) {
    await editor.press('PageDown');
    await editor.alive();
    const caret = await editor.caret();
    expect(caret.y).toBeGreaterThan(100);
    expect(caret.y + caret.height).toBeLessThan(880);
  }
});

test('C7 caret height follows the text', async ({ editor }) => {
  await editor.open(
    `<w:p><w:r><w:t>small</w:t></w:r><w:r><w:rPr><w:sz w:val="72"/></w:rPr><w:t>LARGE</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:rPr><w:sz w:val="72"/></w:rPr></w:pPr></w:p>`,
  );
  await editor.click('small', 'middle');
  const small = (await editor.caret()).height;
  await editor.click('LARGE', 'middle');
  const large = (await editor.caret()).height;
  expect(large).toBeGreaterThan(small * 2.5);
  await editor.press('ArrowDown');
  expect((await editor.caret()).height).toBeGreaterThan(small * 2.5);
});

test('C9 composition is visible while composing and commits once', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.press('End');
  const client = await editor.page.context().newCDPSession(editor.page);
  await client.send('Input.imeSetComposition', { text: 'șc', selectionStart: 2, selectionEnd: 2 });
  await editor.settle();
  expect(await editor.page.locator('.docier-pages').innerText()).toContain('alphașc');
  await client.send('Input.insertText', { text: 'școală' });
  await editor.settle();
  expect(await editor.paragraphs()).toEqual(['alphașcoală']);
  await editor.type(' ăâîșț Привет');
  expect(await editor.paragraphs()).toEqual(['alphașcoală ăâîșț Привет']);
  await editor.alive();
});

test('C10 toolbar actions keep the selection and the focus', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma'));
  await editor.click('beta', 'middle', { count: 2 });
  for (const label of ['Bold', 'Italic', 'Underline', 'Centre', 'Bulleted list', 'Increase indent', 'Clear formatting']) {
    const tool = editor.tool(label).first();
    if ((await tool.count()) === 0) throw new Error(`no ${label}`);
    await tool.click();
    await editor.settle();
    expect((await editor.selected()).trim()).toBe('beta');
    expect((await editor.caret()).focused).toBe(true);
  }
  await editor.type('X');
  expect(await editor.paragraphs()).toEqual(['alpha X gamma']);
});

test('C11 no scroll jump when the caret is already visible', async ({ editor }) => {
  await editor.open(Array.from({ length: 30 }, (_, at) => paragraph(`line ${String(at)}`)).join(''));
  const top = (): Promise<number> => editor.page.locator('.docier-editor').evaluate((node) => node.scrollTop);
  const before = await top();
  await editor.click('line 5');
  await editor.type('abc');
  expect(await top()).toBe(before);
  await editor.press('Control+End');
  const caret = await editor.caret();
  expect(caret.y + caret.height).toBeLessThan(870);
});

test('C11 the view stays put when something away from the caret changes', async ({ editor }) => {
  await editor.open(table([['a1', 'b1'], ['a2', 'b2']]) + Array.from({ length: 70 }, (_, at) => paragraph(`line ${String(at)}`)).join(''));
  const pane = editor.page.locator('.docier-editor');
  const top = (): Promise<number> => pane.evaluate((node) => node.scrollTop);
  const away = async (): Promise<void> => {
    await editor.press('Control+End');
    expect(await top()).toBeGreaterThan(500);
    await pane.evaluate((node) => {
      node.scrollTop = 0;
    });
    await editor.settle(120);
  };
  await away();
  const cell = await editor.spot('b1');
  await editor.drag({ x: cell.x - 7, y: cell.y + 8 }, { x: cell.x + 43, y: cell.y + 8 }, async () => {
    expect(await top()).toBe(0);
  });
  expect((await editor.spot('b1')).x).toBeGreaterThan(cell.x + 40);
  expect(await top()).toBe(0);
  await editor.tool('Bold').click();
  await editor.settle();
  expect(await top()).toBe(0);
  await editor.type('typed');
  expect(await top()).toBeGreaterThan(500);
  await away();
  await editor.press('Control+z');
  expect(await top()).toBeGreaterThan(500);
});

test('C12 C13 arrows walk through tables and wrapped lines and keep the column', async ({ editor }) => {
  await editor.open(paragraph('before the table here') + table([['one', 'two'], ['three', 'four']]) + paragraph('after the table here'));
  await editor.click('before the', 'end');
  const start = (await editor.caret()).x;
  const seen: string[] = [];
  for (let at = 0; at < 3; at += 1) {
    await editor.press('ArrowDown');
    await editor.alive();
    seen.push(String(Math.round((await editor.caret()).y)));
  }
  expect(new Set(seen).size).toBe(3);
  expect(Math.abs((await editor.caret()).x - start)).toBeLessThan(8);
  await editor.press('Control+Home');
  const total = (await editor.paragraphs()).join('\n').length;
  let last = -1;
  for (let at = 0; at < total; at += 1) {
    await editor.page.keyboard.press('ArrowRight');
    const focus = await editor.page.evaluate(() => window.docierDemo.handle.selection.focus);
    expect(focus).toBeGreaterThanOrEqual(last);
    last = focus;
  }
  await editor.type('!');
  expect((await editor.paragraphs()).at(-1)).toBe('after the table here!');
});

test('C14 typing is possible before and after a table at the edges of the document', async ({ editor }) => {
  await editor.open(table([['one', 'two']]) + paragraph(''));
  await editor.press('Control+End');
  await editor.type('after');
  expect((await editor.paragraphs()).at(-1)).toBe('after');
  await editor.click('one', 'start');
  await editor.press('Home', 'Enter');
  const paragraphs = await editor.paragraphs();
  expect(paragraphs.length).toBeGreaterThanOrEqual(4);
  await editor.alive();
});
