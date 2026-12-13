import { expect, paragraph, test } from './editor.js';

test('T1 formatting chosen without a selection applies to what is typed next', async ({ editor }) => {
  await editor.open(paragraph('alpha '));
  await editor.press('End', 'Control+b');
  await editor.type('bold');
  await editor.press('Control+b');
  await editor.type(' plain');
  await editor.click('bold');
  expect(await editor.look('text.bold')).toBe(true);
  await editor.click('plain');
  expect(await editor.look('text.bold')).toBe(false);
});

test('T2 undo takes back words, not letters and not everything', async ({ editor }) => {
  await editor.open(paragraph(''));
  await editor.page.keyboard.type('one two three four five', { delay: 25 });
  await editor.settle();
  await editor.press('Control+z');
  const once = (await editor.paragraphs())[0] ?? '';
  expect(once.length).toBeLessThan('one two three four five'.length - 1);
  expect(once.length).toBeGreaterThan(3);
  for (let at = 0; at < 8; at += 1) await editor.press('Control+z');
  expect(await editor.paragraphs()).toEqual(['']);
  for (let at = 0; at < 10; at += 1) await editor.press('Control+y');
  expect(await editor.paragraphs()).toEqual(['one two three four five']);
});

test('T3 Enter after a heading continues as normal text', async ({ editor }) => {
  await editor.open(paragraph('Heading', '<w:pStyle w:val="Heading1"/>'));
  await editor.press('End', 'Enter');
  expect(await editor.look('paragraph.styleId')).toBe('Normal');
  await editor.type('text');
  expect(await editor.paragraphs()).toEqual(['Heading', 'text']);
});

test('T4 Backspace at the start removes the list, then the indent, then joins', async ({ editor }) => {
  await editor.open(paragraph('above') + paragraph('below'));
  await editor.click('below', 'start');
  await editor.tool('Bulleted list').first().click();
  await editor.press('Home');
  expect(await editor.look('paragraph.list')).toBe('bullet');
  await editor.press('Backspace');
  expect(await editor.look('paragraph.list')).toBeUndefined();
  for (let at = 0; at < 3 && (await editor.paragraphs()).length === 2; at += 1) await editor.press('Backspace');
  expect(await editor.paragraphs()).toEqual(['abovebelow']);
});

test('T5 Tab types a tab, and indents when several paragraphs are selected', async ({ editor }) => {
  await editor.open(paragraph('alpha beta') + paragraph('second'));
  await editor.click('beta', 'start');
  await editor.press('Tab');
  expect((await editor.paragraphs())[0]).toBe('alpha \tbeta');
  await editor.press('Control+z', 'Control+a', 'Tab');
  expect(await editor.look('paragraph.leftTwips')).toBeGreaterThan(0);
  expect((await editor.paragraphs())[0]).toBe('alpha beta');
  await editor.press('Shift+Tab');
  expect(await editor.look('paragraph.leftTwips')).toBe(0);
});

test('T6 line breaks, page breaks and non-breaking characters', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.press('End', 'Shift+Enter');
  await editor.type('same');
  expect((await editor.paragraphs()).length).toBe(1);
  expect((await editor.spot('same')).y).toBeGreaterThan((await editor.spot('alpha')).y + 5);
  await editor.press('Control+Shift+Space');
  expect((await editor.paragraphs())[0]).toContain(' ');
  await editor.press('Control+Enter');
  await editor.type('next page');
  expect(await editor.pages()).toBe(2);
  await editor.press('Home', 'Backspace', 'Backspace');
  expect(await editor.pages()).toBe(1);
});

test('T7 the usual shortcuts work', async ({ editor }) => {
  await editor.open(paragraph('alpha beta'));
  await editor.press('Control+a');
  for (const [keys, path, value] of [
    ['Control+b', 'text.bold', true],
    ['Control+i', 'text.italic', true],
    ['Control+u', 'text.underline', true],
    ['Control+e', 'paragraph.alignment', 'center'],
    ['Control+r', 'paragraph.alignment', 'right'],
    ['Control+j', 'paragraph.alignment', 'justify'],
    ['Control+l', 'paragraph.alignment', 'left'],
    ['Control+Alt+1', 'paragraph.styleId', 'Heading1'],
    ['Control+Alt+0', 'paragraph.styleId', 'Normal'],
    ['Control+Shift+8', 'paragraph.list', 'bullet'],
    ['Control+Shift+7', 'paragraph.list', 'number'],
  ] as const) {
    await editor.press(keys);
    expect(await editor.look(path), keys).toBe(value);
  }
  const size = await editor.look<number>('text.sizeHalfPoints');
  await editor.press('Control+Shift+Period');
  expect(await editor.look('text.sizeHalfPoints')).toBeGreaterThan(size);
  await editor.press('Control+Shift+Comma');
  expect(await editor.look('text.sizeHalfPoints')).toBe(size);
  await editor.press('Control+f');
  await expect(editor.page.locator('.dx-find')).toBeVisible();
});

test('T8 find and replace', async ({ editor }) => {
  await editor.open(paragraph('Cat cat catalogue') + paragraph('a cat'));
  await editor.press('Control+h');
  await editor.type('cat');
  const count = editor.page.locator('.dx-find-count');
  await expect(count).toContainText('/ 4');
  await editor.page.locator('.dx-find [aria-label="Match case"]').click();
  await expect(count).toContainText('/ 3');
  await editor.page.locator('.dx-find [aria-label="Whole words only"]').click();
  await expect(count).toContainText('/ 2');
  await editor.page.locator('.dx-find [aria-label="Replace with"]').fill('dog');
  await editor.page.locator('.dx-find').getByText('Replace all').click();
  await editor.settle();
  expect(await editor.paragraphs()).toEqual(['Cat dog catalogue', 'a dog']);
  await editor.press('Escape', 'Control+z');
  expect(await editor.paragraphs()).toEqual(['Cat cat catalogue', 'a cat']);
});
