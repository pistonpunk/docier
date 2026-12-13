import { LONG, expect, paragraph, test } from './editor.js';

test('F1 F2 the toolbar shows the live font, size and style, and mixed as empty', async ({ editor }) => {
  await editor.open(
    paragraph('Heading', '<w:pStyle w:val="Heading1"/>') +
      '<w:p><w:r><w:t xml:space="preserve">plain </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="29"/></w:rPr><w:t>fancy</w:t></w:r></w:p>',
  );
  const style = editor.page.locator('.dx-style-select');
  const font = editor.page.locator('.dx-font-select');
  const size = editor.page.locator('.dx-size');
  await editor.click('Heading');
  await expect(style).toHaveText('Heading 1');
  await expect(size).toHaveValue('16');
  await editor.click('plain');
  await expect(style).toHaveText('Normal');
  await expect(font).toHaveText('Calibri');
  await editor.click('fancy');
  await expect(font).toHaveText('Georgia');
  await expect(size).toHaveValue('14.5');
  await editor.press('Control+a');
  await expect(font).toHaveText('');
  await expect(size).toHaveValue('');
  await font.click();
  await editor.page.keyboard.type('cam');
  await editor.press('Enter');
  await expect(font).toHaveText('Cambria');
  expect(await editor.look('text.fontFamily')).toBe('Cambria');
});

test('F3 size buttons, typed sizes and half points', async ({ editor }) => {
  await editor.open(paragraph('alpha beta'));
  await editor.click('beta', 'middle', { count: 2 });
  await editor.tool('Larger text').click();
  await editor.settle();
  expect(await editor.look<number>('text.sizeHalfPoints')).toBeGreaterThan(22);
  await editor.tool('Smaller text').click();
  await editor.settle();
  expect(await editor.look('text.sizeHalfPoints')).toBe(22);
  await editor.page.locator('.dx-size').fill('10,5');
  await editor.press('Enter');
  expect(await editor.look('text.sizeHalfPoints')).toBe(21);
  expect((await editor.selected()).trim()).toBe('beta');
  expect((await editor.caret()).focused).toBe(true);
});

test('F4 F6 every character and alignment button toggles and shows its state', async ({ editor }) => {
  await editor.open(paragraph('alpha beta'));
  await editor.click('beta', 'middle', { count: 2 });
  for (const label of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Superscript', 'Subscript']) {
    const tool = editor.tool(label);
    await tool.click();
    await expect(tool, label).toHaveAttribute('aria-pressed', 'true');
    await tool.click();
    await expect(tool, label).toHaveAttribute('aria-pressed', 'false');
  }
  for (const label of ['Centre', 'Align right', 'Justify', 'Align left']) {
    await editor.tool(label).click();
    await expect(editor.tool(label), label).toHaveAttribute('aria-pressed', 'true');
  }
});

test('F5 W18 colours from the palette, by code and from the keyboard', async ({ editor }) => {
  await editor.open(paragraph('alpha beta'));
  await editor.click('beta', 'middle', { count: 2 });
  await editor.page.locator('.dx-toolbar [aria-label="Text colour: choose"]').click();
  const layer = editor.page.locator('.dx-colour-layer');
  await layer.locator('input.dx-input').fill('#1a7f37');
  await editor.press('Enter');
  expect(await editor.look('text.color')).toBe('1A7F37');
  await editor.click('alpha', 'middle', { count: 2 });
  await editor.tool('Text colour').first().click();
  await editor.settle();
  expect(await editor.look('text.color')).toBe('1A7F37');
  await editor.page.locator('.dx-toolbar [aria-label="Highlight colour: choose"]').click();
  await editor.press('ArrowRight', 'Enter');
  expect(await editor.look('text.highlight')).not.toBe('none');
});

test('F7 line and paragraph spacing', async ({ editor }) => {
  await editor.open(paragraph(LONG) + paragraph('next'));
  await editor.click('quick');
  const before = (await editor.spot('next')).y;
  await editor.tool('Line spacing').click();
  await editor.item('Double').click();
  await editor.settle();
  expect(await editor.look('paragraph.lineSpacing')).toBe(2);
  expect((await editor.spot('next')).y).toBeGreaterThan(before + 60);
});

test('F8 W16 styles preview, change everywhere, follow the selection and can be created', async ({ editor }) => {
  await editor.open(
    paragraph('One', '<w:pStyle w:val="Heading1"/>') + paragraph('body') + paragraph('Two', '<w:pStyle w:val="Heading1"/>'),
  );
  await editor.click('body');
  await editor.page.locator('.dx-style-select').click();
  await editor.page.locator('.dx-style-apply', { hasText: 'Heading 2' }).click();
  await editor.settle();
  expect(await editor.look('paragraph.styleId')).toBe('Heading2');
  const height = (await editor.spot('Two')).height;
  await editor.click('One', 'middle', { count: 3 });
  await editor.page.locator('.dx-size').fill('40');
  await editor.press('Enter');
  expect((await editor.spot('Two')).height).toBe(height);
  await editor.page.locator('.dx-style-select').click();
  await editor.page.getByText('Update “Heading 1” to match the selection').click();
  await editor.settle(150);
  expect((await editor.spot('Two')).height).toBeGreaterThan(height * 2);
  await editor.page.locator('.dx-style-select').click();
  await editor.page.getByText('New style').click();
  await editor.field('Name').fill('Clause');
  await editor.finish('Done').catch(() => editor.page.locator('.dx-panel-foot .dx-primary').click());
  await editor.settle(150);
  await expect(editor.page.locator('.dx-style-select')).toHaveText('Clause');
  await editor.reopen();
  await editor.click('One');
  await expect(editor.page.locator('.dx-style-select')).toHaveText('Clause');
});

test('F9 W11 paragraph borders by clicking edges, and a horizontal line', async ({ editor }) => {
  await editor.open(paragraph('alpha') + paragraph('beta'));
  await editor.click('alpha');
  await editor.menu('Format', 'Paragraph borders and shading');
  await editor.page.locator('.dx-edge-bottom').click();
  await editor.settle();
  expect(await editor.look('paragraph.border')).toContain('bottom');
  await editor.finish('Done');
  await editor.click('beta', 'end');
  await editor.menu('Insert', 'Horizontal line');
  await editor.type('after the line');
  expect((await editor.paragraphs()).at(-1)).toBe('after the line');
  await editor.alive();
});

test('F10 paint format once and repeatedly, then clear', async ({ editor }) => {
  await editor.open(
    '<w:p><w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve">source </w:t></w:r><w:r><w:t>one two three</w:t></w:r></w:p>',
  );
  await editor.click('source', 'middle', { count: 2 });
  const brush = editor.page.locator('.dx-toolbar [aria-label^="Paint format"]');
  await brush.click();
  await editor.click('one', 'middle', { count: 2 });
  await editor.settle();
  expect(await editor.look('text.color')).toBe('C00000');
  await expect(brush).toHaveAttribute('aria-pressed', 'false');
  await brush.dblclick();
  await editor.click('two', 'middle', { count: 2 });
  await editor.click('three', 'middle', { count: 2 });
  expect(await editor.look('text.bold')).toBe(true);
  await editor.press('Escape');
  await expect(brush).toHaveAttribute('aria-pressed', 'false');
  await editor.press('Control+a');
  await editor.tool('Clear formatting').click();
  await editor.settle();
  expect(await editor.look('text.bold')).toBe(false);
  expect(await editor.look('text.color')).toBe('auto');
});

test('F11 W13 links: add, edit, remove', async ({ editor }) => {
  await editor.open(paragraph('see alpha here'));
  await editor.click('alpha', 'middle', { count: 2 });
  await editor.press('Control+k');
  await editor.type('example.com');
  await editor.press('Enter');
  expect(await editor.look('link.url')).toBe('https://example.com');
  await editor.click('alpha');
  await expect(editor.page.locator('.dx-link-url')).toHaveText('example.com');
  await editor.context('Edit link').click();
  await editor.page.locator('.dx-link-form input').last().fill('hr@example.com');
  await editor.press('Enter');
  expect(await editor.look('link.url')).toBe('mailto:hr@example.com');
  await editor.click('alpha');
  await editor.context('Remove link').click();
  await editor.settle();
  expect(await editor.look('link')).toBeUndefined();
  expect(await editor.paragraphs()).toEqual(['see alpha here']);
});

test('F12 symbols', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.press('End');
  await editor.tool('Symbol').click();
  await editor.page.locator('.dx-symbol', { hasText: '№' }).click();
  await editor.settle();
  expect(await editor.paragraphs()).toEqual(['alpha№']);
  await editor.alive();
});

test('W1 W2 W8 the paragraph dialog opens with real values and applies as one undo step', async ({ editor }) => {
  await editor.open(paragraph(LONG, '<w:spacing w:before="240" w:after="120" w:line="360" w:lineRule="auto"/><w:ind w:left="567" w:hanging="283"/><w:jc w:val="both"/>') + paragraph('other'));
  await editor.click('quick');
  await editor.menu('Format', 'Paragraph settings');
  await expect(editor.field('Before')).toHaveValue('12');
  await expect(editor.field('After')).toHaveValue('6');
  await expect(editor.field('Left')).toHaveValue('1');
  await expect(editor.field('Line spacing')).toHaveValue('1.5');
  await editor.field('Before').fill('30');
  await editor.field('After').fill('30');
  await editor.field('Left').fill('2 cm');
  await editor.press('Enter');
  await expect(editor.panel()).toHaveCount(0);
  await editor.alive();
  expect(await editor.look('paragraph.beforePoints')).toBe(30);
  await editor.press('Control+z');
  expect(await editor.look('paragraph.beforePoints')).toBe(12);
  expect(await editor.look('paragraph.leftTwips')).toBe(567);
  await editor.press('Control+a');
  await editor.menu('Format', 'Paragraph settings');
  await expect(editor.field('Before')).toHaveValue('');
  await editor.press('Escape');
  await expect(editor.panel()).toHaveCount(0);
});

test('W5 W6 numbers step with the arrows, and a dialog can be dragged', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await editor.menu('Format', 'Paragraph settings');
  const field = editor.field('After');
  await field.click();
  await editor.press('ArrowUp');
  await expect(field).toHaveValue('9');
  await editor.press('ArrowDown', 'ArrowDown');
  await expect(field).toHaveValue('7');
  const head = await editor.page.locator('.dx-panel-head').boundingBox();
  const at = { x: (head?.x ?? 0) + 60, y: (head?.y ?? 0) + 12 };
  await editor.drag(at, { x: 5, y: 5 });
  const moved = await editor.page.locator('.dx-panel').boundingBox();
  expect(moved?.x).toBeGreaterThanOrEqual(0);
  expect(moved?.x).toBeLessThan(40);
  await editor.finish('Cancel');
  expect(await editor.look('paragraph.afterPoints')).toBe(8);
});

test('W9 text dialog', async ({ editor }) => {
  await editor.open(paragraph('alpha beta'));
  await editor.click('beta', 'middle', { count: 2 });
  await editor.menu('Format', 'Text', 'Text settings');
  await editor.field('Letter spacing').fill('2');
  await editor.page.locator('.dx-panel .dx-checkbox', { hasText: 'Small caps' }).locator('input').check();
  await editor.settle(150);
  await editor.finish('Done');
  expect(await editor.look('text.letterSpacingTwips')).toBe(40);
  expect(await editor.look('text.smallCaps')).toBe(true);
});

test('W10 W11 table dialogs show and change the real values', async ({ editor }) => {
  await editor.open(paragraph('before'));
  await editor.run('insert.table', { rows: 3, columns: 3 });
  await editor.context('Table settings').click();
  await editor.field('Width').first().fill('10');
  await editor.settle(150);
  expect(Math.abs((await editor.look<number>('table.widthTwips')) - 5669)).toBeLessThan(6);
  await editor.page.locator('.dx-panel .dx-checkbox', { hasText: 'Repeat as header row' }).locator('input').check();
  await editor.settle();
  await editor.finish('Done');
  expect(await editor.look('table.header')).toBe(true);
  await editor.context('Table borders').click();
  const edge = editor.page.locator('.dx-edge-insideV');
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await edge.click();
  await expect(edge).toHaveAttribute('aria-pressed', 'false');
  await editor.finish('Cancel');
  await editor.context('Table borders').click();
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await editor.finish('Done');
});
