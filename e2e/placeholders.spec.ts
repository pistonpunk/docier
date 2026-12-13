import { expect, paragraph, table, test } from './editor.js';
import type { Editor } from './editor.js';

const TEMPLATE = 'template';

const keys = (editor: Editor): Promise<readonly string[]> =>
  editor.page.evaluate(() => window.docierDemo.handle.placeholders.list().map((entry) => entry.key));

const option = (editor: Editor, name: string) => editor.page.locator('.dx-suggest .dx-option', { hasText: name });

test('K1 typing {{ or / offers a searchable list', async ({ editor }) => {
  await editor.open(paragraph('Dear '), TEMPLATE);
  await editor.press('End');
  await editor.type('{{');
  await expect(option(editor, 'First name')).toBeVisible();
  await editor.type('last');
  await expect(editor.page.locator('.dx-suggest .dx-option')).toHaveCount(1);
  await editor.press('Enter');
  expect(await keys(editor)).toEqual(['last_name']);
  await editor.type(', welcome /');
  await editor.press('ArrowDown', 'Tab');
  expect(await keys(editor)).toEqual(['last_name', 'last_name']);
  await editor.type(' /');
  await editor.press('Escape');
  await expect(editor.page.locator('.dx-suggest')).toHaveCount(0);
  await editor.type('x');
  expect((await editor.paragraphs())[0]?.endsWith('/x')).toBe(true);
});

test('K2 the side panel inserts by click and by drag', async ({ editor }) => {
  await editor.open(paragraph('alpha') + paragraph('beta'), TEMPLATE);
  await editor.click('alpha', 'end');
  await editor.tool('Insert placeholder').click();
  await editor.settle();
  await editor.page.locator('.dx-side input[type="search"]').fill('salary');
  await editor.page.locator('.dx-field-item', { hasText: 'Monthly salary' }).click();
  await editor.settle();
  expect(await keys(editor)).toEqual(['salary']);
  await editor.page.locator('.dx-side input[type="search"]').fill('');
  const item = await editor.page.locator('.dx-field-item', { hasText: 'Company name' }).boundingBox();
  await editor.drag({ x: (item?.x ?? 0) + 50, y: (item?.y ?? 0) + 10 }, await editor.point('beta', 'end'));
  expect(await keys(editor)).toEqual(['salary', 'company_name']);
  expect((await editor.paragraphs())[1]?.startsWith('beta')).toBe(true);
});

test('K3 K4 K5 a placeholder is one unit', async ({ editor }) => {
  await editor.open(paragraph('A {{first_name}} B'), TEMPLATE);
  expect(await keys(editor)).toEqual(['first_name']);
  await editor.spot('First name');
  await editor.press('Home', 'ArrowRight', 'ArrowRight');
  const before = await editor.caret();
  await editor.press('ArrowRight');
  const after = await editor.caret();
  expect(after.x - before.x).toBeGreaterThan(40);
  expect(after.shown).toBe(true);
  await editor.type('x');
  expect(await keys(editor)).toEqual(['first_name']);
  await editor.press('Backspace', 'Backspace');
  expect(await keys(editor)).toEqual(['first_name']);
  expect(await editor.look('placeholder.key')).toBe('first_name');
  await editor.press('Backspace');
  expect(await keys(editor)).toEqual([]);
  expect((await editor.paragraphs())[0]?.replace(/\s+/g, ' ')).toBe('A B');
  await editor.press('Control+z');
  expect(await keys(editor)).toEqual(['first_name']);
});

test('K5 word delete and forward delete never cut into a placeholder', async ({ editor }) => {
  await editor.open(paragraph('A {{first_name}} B'), TEMPLATE);
  await editor.press('End', 'ArrowLeft');
  await editor.press('Control+Backspace');
  const left = await editor.page.evaluate(() => window.docierDemo.handle.placeholders.list().map((entry) => entry.range.end - entry.range.start));
  expect(left).toEqual(['First name'.length]);
  await editor.press('Home', 'ArrowRight', 'ArrowRight', 'Delete');
  expect(await keys(editor)).toEqual(['first_name']);
  await editor.press('Delete');
  expect(await keys(editor)).toEqual([]);
});

test('K6 K8 formatting, copying and dragging keep the placeholder whole', async ({ editor }) => {
  await editor.open(paragraph('A {{first_name}} B'), TEMPLATE);
  await editor.press('Control+a', 'Control+b');
  expect(await editor.look('text.bold')).toBe(true);
  await editor.press('Control+c', 'Control+End', 'Enter', 'Control+v');
  expect(await keys(editor)).toEqual(['first_name', 'first_name']);
  await editor.reopen();
  expect(await keys(editor)).toEqual(['first_name', 'first_name']);
});

test('K7 K15 W17 the card names it, replaces it and sets a format', async ({ editor }) => {
  await editor.open(paragraph('Born {{birth_date}} end'), TEMPLATE);
  await editor.click('Date of birth');
  const card = editor.page.locator('.dx-chip-card');
  await expect(card).toContainText('Date of birth');
  await card.locator('.dx-select').click();
  await editor.page.locator('.dx-option').nth(2).click();
  await editor.settle(120);
  expect(await editor.look('placeholder.format')).toBeTruthy();
  await editor.reopen();
  await editor.click('Date of birth');
  expect(await editor.look('placeholder.format')).toBeTruthy();
  await card.getByRole('button', { name: 'Replace with another' }).click();
  await editor.page.locator('.dx-layer .dx-option', { hasText: 'Start date' }).click();
  await editor.settle(120);
  expect(await keys(editor)).toEqual(['start_date']);
  await card.getByRole('button', { name: 'Remove' }).click();
  await editor.settle(120);
  expect(await keys(editor)).toEqual([]);
  await editor.alive();
});

test('K9 unknown placeholders are flagged and can be fixed', async ({ editor }) => {
  await editor.open(paragraph('Old {{no_such_field}} end'), TEMPLATE);
  await editor.tool('Insert placeholder').click();
  const problems = editor.page.locator('.dx-problems');
  await expect(problems).toContainText('1');
  await problems.click();
  await editor.settle();
  const card = editor.page.locator('.dx-chip-card');
  await expect(card.locator('[data-bad]')).toBeVisible();
  await card.getByRole('button', { name: 'Replace with another' }).click();
  await editor.page.locator('.dx-layer .dx-option', { hasText: 'First name' }).click();
  await editor.settle(120);
  expect(await keys(editor)).toEqual(['first_name']);
});

test('K10 old {{key}} text becomes placeholders, also when split over runs and in tables', async ({ editor }) => {
  await editor.open(
    '<w:p><w:r><w:t>{{first_</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>name}}</w:t></w:r></w:p>' +
      table([['{{last_name}}', '{{salary}}']]) +
      paragraph('{{ company_name }}'),
    TEMPLATE,
  );
  expect(await keys(editor)).toEqual(['first_name', 'last_name', 'salary', 'company_name']);
});

test('K11 K12 filling in updates the page, shows what is left and moves with Tab', async ({ editor }) => {
  await editor.open(paragraph('Dear {{first_name}} {{last_name}}, pay {{salary}}'), `${TEMPLATE}&mode=fill`);
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('0 of 3 filled');
  await editor.page.locator('.dx-fill-field input').first().click();
  await editor.page.keyboard.type('Ana');
  await editor.press('Tab');
  await editor.page.keyboard.type('Popescu');
  await editor.settle(200);
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('2 of 3 filled');
  await editor.spot('Ana');
  await editor.spot('Popescu');
  await editor.page.locator('.dx-fill-head button').click();
  await editor.page.keyboard.type('18500');
  await editor.settle(200);
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('3 of 3 filled');
  expect(await editor.page.locator('.dx-toolbar').count()).toBe(0);
});

test('K13 names, examples and values', async ({ editor }) => {
  await editor.open(paragraph('Dear {{first_name}}'), TEMPLATE);
  await editor.tool('Insert placeholder').click();
  await editor.spot('First name');
  await editor.page.locator('.dx-side-foot .dx-segment', { hasText: 'Examples' }).click();
  await editor.settle(150);
  await editor.spot('Ana');
  await editor.page.locator('.dx-side-foot .dx-segment', { hasText: 'Names' }).click();
  await editor.settle(150);
  await editor.spot('First name');
});

test('K14 a table row repeats for each child', async ({ editor }) => {
  await editor.open(paragraph('Children') + table([['{{child_name}}', '{{child_birth}}']]), TEMPLATE);
  await editor.click('Child name');
  await editor.page.mouse.click((await editor.point('Child name')).x, (await editor.point('Child name')).y, { button: 'right' });
  await editor.settle(120);
  await editor.item('Repeat for each').click();
  await editor.page.locator('.dx-option', { hasText: 'Children' }).click();
  await editor.settle(150);
  const blocks = await editor.page.evaluate(() => window.docierDemo.handle.placeholders.blocks().map((block) => `${block.kind}:${block.key}`));
  expect(blocks).toEqual(['loop:children']);
  await editor.tool('Insert placeholder').click();
  await editor.page.locator('.dx-side-foot .dx-segment', { hasText: 'Examples' }).click();
  await editor.settle(200);
  await editor.spot('Matei');
  await editor.reopen();
  const kept = await editor.page.evaluate(() => window.docierDemo.handle.placeholders.blocks().length);
  expect(kept).toBe(1);
});

test('M8 an image placeholder keeps the chosen width when it is filled', async ({ editor }) => {
  const logo = `data:image/png;base64,${'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'}`;
  await editor.open(paragraph('Logo '), TEMPLATE);
  await editor.press('End');
  await editor.run('placeholder.insert', { key: 'company_logo' });
  await editor.press('ArrowLeft');
  await editor.click('Company logo');
  await editor.page.locator('.dx-chip-card .dx-select').click();
  await editor.page.locator('.dx-option', { hasText: '4 cm wide' }).click();
  await editor.settle();
  expect(await editor.look('placeholder.format')).toEqual({ widthMm: 40 });
  await editor.page.evaluate((uri) => {
    const { placeholders } = window.docierDemo.handle as unknown as { placeholders: { update(next: unknown): void } };
    placeholders.update({ mode: 'data', data: { company_logo: { kind: 'image', source: { kind: 'dataUri', uri } } } });
  }, logo);
  await editor.settle(200);
  const box = await editor.page.locator('.docier-pages img').first().boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(Math.round((40 / 25.4) * 96));
  expect(Math.round(box?.height ?? 0)).toBe(Math.round((40 / 25.4) * 96));
});

test('K11 the form follows values set by the page, keeps automatic fields closed and takes a picture', async ({ editor }) => {
  await editor.open(paragraph('{{first_name}} {{company_name}} {{company_logo}}'), `${TEMPLATE}&mode=fill`);
  const input = (name: string) => editor.page.locator('.dx-fill-field', { hasText: name }).locator('input');
  await input('First name').fill('Ana');
  await editor.page.evaluate(() => {
    const { placeholders } = window.docierDemo.handle as unknown as {
      placeholders: { settings: { catalogue: { tokens: { key: string }[] } }; update(next: unknown): void };
    };
    const { catalogue } = placeholders.settings;
    placeholders.update({
      data: { first_name: 'Ion' },
      catalogue: {
        ...catalogue,
        tokens: catalogue.tokens.map((entry) => (entry.key === 'company_name' ? { ...entry, readOnly: true } : entry)),
      },
    });
  });
  await editor.settle(200);
  await expect(input('First name')).toHaveValue('Ion');
  await expect(input('Company name')).toBeDisabled();
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('2 of 3 filled');
  const choosing = editor.page.waitForEvent('filechooser');
  await editor.page.locator('.dx-fill-image button').click();
  await (await choosing).setFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
      'base64',
    ),
  });
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('3 of 3 filled');
  await expect(editor.page.locator('.docier-pages img').first()).toBeVisible();
  await editor.page.locator('.dx-fill-image button').last().click();
  await expect(editor.page.locator('.dx-fill-progress')).toHaveText('2 of 3 filled');
});

test('K11 a picture value pointing at a web address is never requested', async ({ editor }) => {
  const asked: string[] = [];
  editor.page.on('request', (request) => {
    if (request.url().includes('outside.invalid')) asked.push(request.url());
  });
  await editor.open(paragraph('{{company_logo}}'), `${TEMPLATE}&mode=fill`);
  await editor.page.evaluate(() => {
    const { placeholders } = window.docierDemo.handle as unknown as { placeholders: { update(next: unknown): void } };
    const uri = 'https://outside.invalid/pixel.png';
    placeholders.update({ data: { company_logo: { kind: 'image', source: { kind: 'dataUri', uri } } } });
  });
  await editor.settle(300);
  expect(asked).toEqual([]);
});
