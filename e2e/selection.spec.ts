import { LONG, expect, paragraph, table, test } from './editor.js';

test('S1 S2 double-click selects a word, triple-click a paragraph', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma') + paragraph('second'));
  await editor.click('beta', 'middle', { count: 2 });
  expect((await editor.selected()).trim()).toBe('beta');
  await editor.click('beta', 'middle', { count: 3 });
  expect((await editor.selected()).trim()).toBe('alpha beta gamma');
});

test('S3 dragging after a double-click extends by words', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma delta'));
  const from = await editor.point('alpha');
  const to = await editor.point('gamma');
  const { mouse } = editor.page;
  await mouse.move(from.x, from.y);
  await mouse.down({ clickCount: 1 });
  await mouse.up({ clickCount: 1 });
  await mouse.down({ clickCount: 2 });
  await mouse.move(to.x, to.y, { steps: 6 });
  await mouse.up({ clickCount: 2 });
  await editor.settle();
  expect((await editor.selected()).trim()).toBe('alpha beta gamma');
});

test('S4 holding a drag at the edge keeps scrolling', async ({ editor }) => {
  await editor.open(Array.from({ length: 30 }, (_, at) => paragraph(`${String(at)} ${LONG}`)).join(''));
  const from = await editor.point('0 The', 'end');
  const top = (): Promise<number> => editor.page.locator('.docier-editor').evaluate((node) => node.scrollTop);
  await editor.page.mouse.move(from.x, from.y);
  await editor.page.mouse.down();
  await editor.page.mouse.move(from.x + 60, 868, { steps: 5 });
  await editor.page.waitForTimeout(300);
  const first = await top();
  await editor.page.waitForTimeout(500);
  const second = await top();
  await editor.page.mouse.up();
  expect(first).toBeGreaterThan(0);
  expect(second).toBeGreaterThan(first);
  expect((await editor.selected()).length).toBeGreaterThan(1000);
});

test('S5 dragging over the margins and the grey keeps selecting', async ({ editor }) => {
  await editor.open(paragraph('first line') + paragraph('second line') + paragraph('third line'));
  const from = await editor.point('first', 'start');
  await editor.drag(from, { x: 1380, y: (await editor.point('third')).y + 300 });
  expect(await editor.selected()).toContain('second line');
  expect(await editor.selected()).toContain('third line');
});

test('S6 shift+click extends from the anchor', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma') + paragraph('second line'));
  await editor.click('beta', 'start');
  await editor.click('second', 'end', { shift: true });
  expect(await editor.selected()).toMatch(/^beta gamma\s+second$/);
  await editor.click('gamma', 'end', { shift: true });
  expect(await editor.selected()).toBe('beta gamma');
});

test('S7 the highlight covers every selected line', async ({ editor }) => {
  await editor.open(paragraph(LONG) + paragraph('') + paragraph(LONG, '<w:jc w:val="both"/>'));
  await editor.press('Control+a');
  const boxes = await editor.page
    .locator('.docier-selection')
    .evaluateAll((nodes) =>
      nodes
        .flatMap((node) => (node.childElementCount === 0 ? [node] : [...node.children]))
        .map((node) => node.getBoundingClientRect())
        .filter((box) => box.height > 0)
        .map((box) => [Math.round(box.top), Math.round(box.bottom)] as const)
        .sort((a, b) => a[0] - b[0]),
    );
  expect(boxes.length).toBeGreaterThan(8);
  let reach = boxes[0]?.[1] ?? 0;
  for (const [top, bottom] of boxes) {
    expect(top - reach).toBeLessThan(16);
    reach = Math.max(reach, bottom);
  }
});

test('S8 text can be moved and copied by dragging', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma'));
  await editor.click('alpha', 'middle', { count: 2 });
  await editor.drag(await editor.point('alpha'), await editor.point('gamma', 'end'), async () => {
    await expect(editor.page.locator('.docier-drop-caret')).toBeVisible();
  });
  expect((await editor.paragraphs())[0]?.replace(/\s+/g, '')).toBe('betagammaalpha');
  await editor.press('Control+z');
  expect(await editor.paragraphs()).toEqual(['alpha beta gamma']);
  await editor.click('alpha', 'middle', { count: 2 });
  await editor.page.keyboard.down('Control');
  await editor.drag(await editor.point('alpha'), await editor.point('gamma', 'end'));
  await editor.page.keyboard.up('Control');
  expect((await editor.paragraphs())[0]?.match(/alpha/g)).toHaveLength(2);
});

test('S9 right-click keeps a selection inside it and moves the caret outside it', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma'));
  await editor.click('beta', 'middle', { count: 2 });
  await editor.click('beta', 'middle', { button: 'right' });
  expect((await editor.selected()).trim()).toBe('beta');
  await editor.press('Escape');
  await editor.click('gamma', 'middle', { button: 'right' });
  expect(await editor.selected()).toBe('');
});

test('S10 the left margin selects lines', async ({ editor }) => {
  await editor.open(paragraph(LONG) + paragraph('next'));
  const line = await editor.point('The quick', 'start');
  await editor.page.mouse.click(line.x - 40, line.y);
  await editor.settle();
  const one = await editor.selected();
  expect(one.startsWith('The quick')).toBe(true);
  expect(one.length).toBeLessThan(140);
  await editor.drag({ x: line.x - 40, y: line.y }, { x: line.x - 40, y: line.y + 60 });
  expect((await editor.selected()).length).toBeGreaterThan(one.length * 1.5);
});

test('S11 typing, Delete and Enter replace any selection', async ({ editor }) => {
  const body = paragraph('before text') + table([['one', 'two'], ['three', 'four']]) + paragraph('after text');
  for (const key of ['x', 'Delete', 'Enter', 'Backspace']) {
    await editor.open(body);
    const from = await editor.point('before', 'end');
    await editor.drag(from, await editor.point('after', 'end'));
    await editor.press(key);
    const text = (await editor.paragraphs()).join('|');
    expect(text, key).not.toContain('three');
    expect(text, key).toContain('before');
    expect(text, key).toContain(' text');
    await editor.alive();
    await editor.press('Control+z');
    expect((await editor.paragraphs()).join('|'), key).toBe('before text|one|two|three|four|after text');
  }
});

test('S12 the selection survives formatting and undo', async ({ editor }) => {
  await editor.open(paragraph('alpha beta gamma'));
  await editor.click('beta', 'middle', { count: 2 });
  await editor.press('Control+b');
  expect((await editor.selected()).trim()).toBe('beta');
  expect(await editor.look('text.bold')).toBe(true);
  await editor.press('Control+z');
  expect((await editor.selected()).trim()).toBe('beta');
  expect(await editor.look('text.bold')).toBe(false);
});
