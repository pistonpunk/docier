import { expect, paragraph, test } from './editor.js';

const markers = (text: string): string => text;

test('L1 L2 L3 lists start by typing and end with Enter or Backspace', async ({ editor }) => {
  await editor.open(paragraph(''));
  await editor.type('- ');
  expect(await editor.look('paragraph.list')).toBe('bullet');
  await editor.type('one');
  await editor.press('Enter');
  await editor.type('two');
  await editor.press('Enter', 'Enter');
  expect(await editor.look('paragraph.list')).toBeUndefined();
  await editor.type('1. ');
  expect(await editor.look('paragraph.list')).toBe('number');
  await editor.type('first');
  await editor.press('Home', 'Backspace');
  expect(await editor.look('paragraph.list')).toBeUndefined();
  expect(await editor.paragraphs()).toEqual(['one', 'two', 'first']);
});

test('L4 L6 toolbar lists toggle, and Tab changes the level', async ({ editor }) => {
  await editor.open(paragraph('one') + paragraph('two') + paragraph('three'));
  await editor.press('Control+a');
  await editor.tool('Numbered list').first().click();
  await editor.settle();
  for (const mark of ['1.', '2.', '3.']) await editor.spot(markers(mark));
  await editor.click('two', 'start');
  await editor.press('Home', 'Tab');
  expect(await editor.look('paragraph.listLevel')).toBe(1);
  await editor.spot('2.');
  await expect(editor.spot('3.')).rejects.toThrow();
  await editor.press('Shift+Tab');
  expect(await editor.look('paragraph.listLevel')).toBe(0);
  await editor.press('Control+a');
  await editor.tool('Numbered list').first().click();
  await editor.settle();
  expect(await editor.look('paragraph.list')).toBeUndefined();
});

test('L5 L7 W14 the list dialog changes the format and the start', async ({ editor }) => {
  await editor.open(paragraph('one') + paragraph('two'));
  await editor.press('Control+a');
  await editor.tool('Numbered list').nth(0).click();
  await editor.menu('Format', 'Lists', 'List settings');
  await editor.panel('List settings').waitFor();
  await editor.field('Start at').fill('5');
  await editor.settle(150);
  await editor.spot('5.');
  await editor.spot('6.');
  await editor.finish('Cancel');
  await editor.spot('1.');
  await editor.menu('Format', 'Lists', 'List settings');
  await editor.field('Start at').fill('3');
  await editor.field('Text after').fill(')');
  await editor.finish('Done');
  await editor.spot('3)');
  await editor.reopen();
  await editor.spot('4)');
});

test('L8 numbers follow edits', async ({ editor }) => {
  await editor.open(paragraph('one') + paragraph('two') + paragraph('three'));
  await editor.press('Control+a');
  await editor.tool('Numbered list').first().click();
  await editor.click('one', 'end');
  await editor.press('Enter');
  await editor.type('inserted');
  await editor.spot('4.');
  await editor.press('Control+z', 'Control+z');
  await expect(editor.spot('4.')).rejects.toThrow();
});
