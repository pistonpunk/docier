import { deflateSync } from 'node:zlib';

import { expect, paragraph, test } from './editor.js';
import type { Editor } from './editor.js';

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) === 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

const chunk = (name: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = (crcTable[(crc ^ byte) & 255] ?? 0) ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
};

const png = (width: number, height: number): Buffer => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 120)]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const insert = async (editor: Editor, width = 300, height = 200): Promise<void> => {
  const choosing = editor.page.waitForEvent('filechooser');
  await editor.tool('Insert image').click();
  await (await choosing).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png(width, height) });
  await expect.poll(() => editor.look('picture.widthTwips')).toBeTruthy();
  await editor.settle();
};

const frame = async (editor: Editor): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await editor.page.locator('.docier-object-frame').boundingBox();
  if (box === null) throw new Error('no frame');
  return box;
};

test('M1 M7 an inserted photo is selected and fits the text area', async ({ editor }) => {
  await editor.open(paragraph('alpha') + paragraph('beta'));
  await editor.click('alpha', 'end');
  await insert(editor, 3000, 2000);
  expect(await editor.look<number>('picture.widthTwips')).toBeLessThanOrEqual(9026);
  expect(await editor.look<number>('picture.heightTwips')).toBeGreaterThan(5900);
  await editor.press('ArrowRight');
  await editor.type('after');
  expect((await editor.paragraphs())[0]).toContain('after');
  await editor.alive();
});

test('M2 resizing from a corner keeps the proportions', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await insert(editor);
  const box = await frame(editor);
  await editor.drag({ x: box.x + box.width, y: box.y + box.height }, { x: box.x + box.width + 90, y: box.y + box.height + 60 });
  const width = await editor.look<number>('picture.widthTwips');
  const height = await editor.look<number>('picture.heightTwips');
  expect(width).toBeGreaterThan(5200);
  expect(width / height).toBeCloseTo(1.5, 1);
  await editor.press('Control+z');
  expect(await editor.look('picture.widthTwips')).toBe(4500);
});

test('M3 M4 wrap, align and move', async ({ editor }) => {
  await editor.open(paragraph('word '.repeat(160)) + paragraph('end'));
  await editor.click('word', 'start');
  await insert(editor, 200, 150);
  for (const [label, wrap] of [
    ['Text on the side', 'square'],
    ['Text above and below', 'topAndBottom'],
    ['Behind text', 'behind'],
    ['In front of text', 'front'],
    ['In line with text', 'inline'],
    ['Text on the side', 'square'],
  ] as const) {
    await editor.context(label).click();
    await editor.settle(120);
    expect(await editor.look('picture.wrap'), label).toBe(wrap);
  }
  await editor.context('Right').click();
  await editor.settle(120);
  const box = await frame(editor);
  expect(box.x).toBeGreaterThan(700);
  await editor.drag({ x: box.x + 40, y: box.y + 40 }, { x: box.x - 160, y: box.y + 90 });
  const moved = await frame(editor);
  expect(moved.x).toBeLessThan(box.x - 100);
  await editor.reopen();
  const picture = await editor.page.locator('.docier-pages img').boundingBox();
  expect(Math.abs((picture?.x ?? 0) - moved.x)).toBeLessThan(6);
});

test('M5 W12 exact size, description, replace, original size, delete', async ({ editor }) => {
  await editor.open(paragraph('alpha'));
  await insert(editor);
  await editor.context('Image settings').click();
  await editor.field('Width').fill('5');
  await editor.settle(150);
  expect(await editor.look('picture.widthTwips')).toBe(2835);
  expect(await editor.look('picture.heightTwips')).toBe(1890);
  await editor.field('Description').fill('A grey box');
  await editor.finish('Done');
  expect(await editor.look('picture.alt')).toBe('A grey box');
  const choosing = editor.page.waitForEvent('filechooser');
  await editor.context('Replace image').click();
  await (await choosing).setFiles({ name: 'other.png', mimeType: 'image/png', buffer: png(100, 100) });
  await expect.poll(() => editor.look('picture.heightTwips')).toBe(2835);
  await editor.context('Delete image').click();
  await editor.settle();
  expect(await editor.look('picture')).toBeUndefined();
  await editor.alive();
  await editor.press('Control+z');
  await expect(editor.page.locator('.docier-pages img')).toHaveCount(1);
});
