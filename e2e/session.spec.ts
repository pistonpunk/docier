import { insertPicture } from './picture.js';
import { LONG, expect, test } from './editor.js';
import type { Editor } from './editor.js';

interface Watch {
  readonly frames: number;
  readonly missing: number;
  readonly slow: number;
  readonly worst: number;
  readonly stuck: number;
}

const watch = async (editor: Editor, act: () => Promise<void>): Promise<Watch> => {
  await editor.page.evaluate(() => {
    const state = { on: true, frames: 0, missing: 0, stuck: 0, gaps: [] as number[] };
    (window as unknown as { watching: typeof state }).watching = state;
    let last = performance.now();
    let at = -1;
    let behind = 0;
    let place = '';
    const look = (): void => {
      const time = performance.now();
      state.gaps.push(time - last);
      last = time;
      state.frames += 1;
      const { anchor, focus } = window.docierDemo.handle.selection;
      const caret = document.querySelector<HTMLElement>('.docier-caret');
      const typing = document.activeElement?.classList.contains('docier-input') ?? false;
      const picture = document.querySelector<HTMLElement>('.docier-object-frame')?.offsetWidth ?? 0;
      if (typing && anchor === focus && picture === 0) {
        const box = caret?.getBoundingClientRect();
        if (caret === null || box === undefined || box.height === 0 || getComputedStyle(caret).display === 'none') state.missing += 1;
        const now = `${String(box?.x)},${String(box?.y)}`;
        behind = now !== place ? 0 : anchor !== at || behind > 0 ? behind + 1 : 0;
        if (behind > 2) state.stuck += 1;
        place = now;
        at = anchor;
      }
      if (state.on) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await act();
  return editor.page.evaluate(() => {
    const { watching } = window as unknown as {
      watching: { on: boolean; frames: number; missing: number; stuck: number; gaps: number[] };
    };
    watching.on = false;
    return {
      frames: watching.frames,
      missing: watching.missing,
      stuck: watching.stuck,
      slow: watching.gaps.filter((gap) => gap > 50).length,
      worst: Math.max(...watching.gaps.slice(1)),
    };
  });
};

test('a whole contract is written by hand without losing the caret or a frame', async ({ editor }, info) => {
  test.setTimeout(180_000);
  const { page } = editor;
  const shot = async (name: string): Promise<void> => {
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  const report: Record<string, Watch> = {};
  const during = async (name: string, act: () => Promise<void>): Promise<void> => {
    report[name] = await watch(editor, act);
  };
  const key = (text: string): Promise<void> => page.keyboard.type(text, { delay: 18 });

  await editor.open('<w:p/>');

  await during('typing', async () => {
    await page.locator('.dx-style-select').click();
    await page.locator('.dx-style-apply', { hasText: 'Title' }).first().click();
    await key('Employment contract');
    await page.keyboard.press('Enter');
    await key(`This contract is concluded between `);
    await page.keyboard.press('Control+b');
    await key('SRL Exemplu');
    await page.keyboard.press('Control+b');
    await key(` and the employee named below. ${LONG.slice(0, 260)}`);
    await page.keyboard.press('Enter');
  });
  await shot('1-typing');

  await during('list', async () => {
    await key('1. Work place');
    await page.keyboard.press('Enter');
    await key('Work time');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await key('Forty hours a week');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await key('Salary');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  });
  await shot('2-list');

  await during('table', async () => {
    await editor.tool('Insert table').click();
    await page.locator('.dx-table-cell').nth(22).hover();
    await page.locator('.dx-table-cell').nth(22).click();
    await key('Item');
    await page.keyboard.press('Tab');
    await key('Amount');
    await page.keyboard.press('Tab');
    await key('Notes');
    for (let row = 1; row <= 30; row += 1) {
      for (const cell of [`Row ${String(row)}`, `${String(row * 125)} MDL`, row % 5 === 0 ? 'A longer note that has to wrap inside its own narrow cell' : 'ok']) {
        await page.keyboard.press('Tab');
        await page.keyboard.type(cell, { delay: 4 });
      }
    }
  });
  await shot('3-table');
  expect(await editor.pages()).toBeGreaterThan(1);

  await page.evaluate(() => document.querySelector('[data-docier-page="0"]')?.scrollIntoView());
  await editor.settle(250);
  const amount = await editor.spot('Amount');
  await during('column drag', async () => {
    await page.mouse.move(amount.x - 7, amount.y + 8);
    await page.mouse.down();
    for (let at = 0; at <= 60; at += 1) await page.mouse.move(amount.x - 7 - at, amount.y + 8);
    await shot('4-column-drag');
    await page.mouse.up();
  });
  await editor.settle(150);
  expect((await editor.spot('Amount')).x).toBeLessThan(amount.x - 40);
  await shot('5-column-done');

  const from = await editor.point('concluded', 'start');
  const to = await editor.point('Forty', 'end');
  await during('selection drag', async () => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let at = 1; at <= 60; at += 1) await page.mouse.move(from.x + ((to.x - from.x) * at) / 60, from.y + ((to.y - from.y) * at) / 60);
    await page.mouse.up();
  });
  expect(await editor.selected()).toContain('Work place');
  await shot('6-selection');
  await page.keyboard.press('ArrowLeft');

  await editor.click('Salary', 'end');
  await page.keyboard.press('Enter');
  await insertPicture(editor, 900, 500);
  await editor.settle(200);
  const box = await page.locator('.docier-object-frame').boundingBox();
  if (box === null) throw new Error('no picture frame');
  await during('image resize', async () => {
    await page.mouse.move(box.x + box.width, box.y + box.height);
    await page.mouse.down();
    for (let at = 0; at <= 50; at += 1) await page.mouse.move(box.x + box.width - at * 5, box.y + box.height - at * 3);
    await page.mouse.up();
  });
  await editor.settle(150);
  await shot('7-image');
  expect((await page.locator('.docier-object-frame').boundingBox())?.width ?? 0).toBeLessThan(box.width - 150);

  await editor.menu('File', 'Page setup');
  await shot('8-page-setup');
  await editor.field('Paper size').click();
  await page.locator('.dx-option', { hasText: 'A5' }).click();
  await editor.finish('Done');
  await shot('9-a5');
  const small = await editor.pages();
  await page.keyboard.press('Control+z');
  await editor.settle(150);
  expect(await editor.pages()).toBeLessThan(small);
  await editor.click('Employment', 'end');

  await during('scrolling', async () => {
    await page.mouse.move(700, 500);
    for (let at = 0; at < 40; at += 1) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(16);
    }
  });
  await shot('10-end');

  await info.attach('frames', { body: JSON.stringify(report, null, 1), contentType: 'application/json' });
  console.log(JSON.stringify(report));
  for (const [name, seen] of Object.entries(report)) {
    expect(seen.missing, `${name}: frames without a caret`).toBe(0);
    expect(seen.stuck, `${name}: frames where the caret did not follow`).toBe(0);
    expect(seen.worst, `${name}: longest frame`).toBeLessThan(150);
  }
  await page.evaluate(() => document.querySelector('[data-docier-page="0"]')?.scrollIntoView());
  await editor.settle(150);
  await editor.click('Employment', 'end');
  await editor.alive();
});
