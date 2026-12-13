import { LONG, expect, paragraph, table, test } from './editor.js';
import type { Editor } from './editor.js';

test.describe.configure({ mode: 'serial' });

const chapter = (at: number): string =>
  paragraph(`Chapter ${String(at)}`, '<w:pStyle w:val="Heading1"/>') +
  Array.from({ length: 3 }, () => paragraph(LONG)).join('') +
  table([
    ['Name', 'Value'],
    ['Salary', '18 500'],
    ['Start', '1 March'],
  ]);

const bodyOf = (chapters: number): string => Array.from({ length: chapters }, (_, at) => chapter(at + 1)).join('');

const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

const timed = (editor: Editor, command: string, args: unknown, times: number): Promise<readonly number[]> =>
  editor.page.evaluate(
    async ([id, input, count]) => {
      const { handle } = window.docierDemo;
      const taken: number[] = [];
      for (let at = 0; at < count; at += 1) {
        const started = performance.now();
        await handle.commands.execute(`docier.command.${id}`, input);
        taken.push(performance.now() - started);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return taken;
    },
    [command, args, times] as const,
  );

for (const [chapters, budget] of [
  [1, 8],
  [20, 12],
  [60, 20],
  [130, 36],
] as const) {
  test(`P typing in ${String(chapters)} chapters stays under ${String(budget)} ms`, async ({ editor }) => {
    test.setTimeout(90_000);
    await editor.open(bodyOf(chapters));
    const pages = await editor.pages();
    await editor.click('quick');
    await timed(editor, 'edit.insertText', { text: 'a' }, 10);
    const typed = median(await timed(editor, 'edit.insertText', { text: 'a' }, 40));
    await editor.click('Salary');
    const inTable = median(await timed(editor, 'edit.insertText', { text: 'a' }, 30));
    const undone = Math.max(...(await timed(editor, 'history.undo', undefined, 2)));
    const redone = Math.max(...(await timed(editor, 'history.redo', undefined, 2)));
    console.log(
      `${String(pages)} pages: type ${typed.toFixed(1)}, in table ${inTable.toFixed(1)}, undo ${undone.toFixed(1)}, redo ${redone.toFixed(1)} ms`,
    );
    expect(typed).toBeLessThan(budget);
    expect(inTable).toBeLessThan(budget);
    expect(undone).toBeLessThan(50);
    expect(redone).toBeLessThan(50);
  });
}

test('P no key is lost at 15 keys a second on a long document', async ({ editor }) => {
  test.setTimeout(90_000);
  await editor.open(bodyOf(60));
  await editor.click('Chapter 1', 'end');
  const typed = 'the quick brown fox jumps over the lazy dog';
  const before = await editor.page.evaluate(() => scrollY);
  await editor.page.keyboard.type(typed, { delay: 1000 / 15 });
  await editor.settle();
  expect((await editor.paragraphs())[0]).toBe(`Chapter 1${typed}`);
  expect(await editor.page.evaluate(() => scrollY)).toBe(before);
  await editor.alive();
});
