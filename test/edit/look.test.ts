import { afterEach, describe, expect, it } from 'vitest';

import type { EditorHandle } from '../../src/api/editor.js';
import { stylesXml } from '../model/support.js';
import { bodyOf, disposeEditors, documentText, editorOf, editorOfSpec, paragraphText, pos } from './support.js';

const editor = (...lines: readonly string[]): Promise<EditorHandle> =>
  editorOf(bodyOf(...lines.map((line) => paragraphText(line))));

const run = async (handle: EditorHandle, id: string, args?: unknown): Promise<void> => {
  const result = await handle.commands.execute(`docier.command.${id}`, args);
  expect(result.status, id).toBe('ok');
};

const select = (handle: EditorHandle, start: number, end = start): Promise<void> =>
  run(handle, 'selection.setRange', { anchor: pos(start), focus: pos(end) });

afterEach(() => {
  disposeEditors();
});

describe('what the toolbar shows', () => {
  it('reports shared values and leaves mixed ones empty', async () => {
    const handle = await editor('one two');
    await select(handle, 0, 3);
    await run(handle, 'format.bold');
    await run(handle, 'format.setFontSize', { sizeHalfPoints: 30 });
    expect(handle.look()?.text).toMatchObject({ bold: true, sizeHalfPoints: 30 });
    await select(handle, 0, 7);
    expect(handle.look()?.text.bold).toBeUndefined();
    expect(handle.look()?.text.sizeHalfPoints).toBeUndefined();
    expect(handle.look()?.text.italic).toBe(false);
  });

  it('reports the table at the caret', async () => {
    const handle = await editor('one');
    await select(handle, 3);
    await run(handle, 'insert.table', { rows: 3, columns: 2 });
    expect(handle.look()?.table).toMatchObject({ rows: 3, columns: 2, selectedCells: 1, fixed: true });
  });
});

describe('find and replace', () => {
  it('finds, replaces one and replaces all in one undo step', async () => {
    const handle = await editor('Ana and ana', 'banana');
    expect(handle.find({ text: 'ana' })).toHaveLength(3);
    expect(handle.find({ text: 'ana', wholeWord: true })).toHaveLength(2);
    expect(handle.find({ text: 'ana', matchCase: true })).toHaveLength(2);
    await run(handle, 'edit.replace', { text: 'ana', by: 'Maria', index: 0 });
    expect(documentText(handle)).toBe('Maria and ana\nbanana');
    await run(handle, 'edit.replace', { text: 'an', by: '', matchCase: true });
    expect(documentText(handle)).toBe('Maria d a\nba');
    await run(handle, 'history.undo');
    expect(documentText(handle)).toBe('Maria and ana\nbanana');
  });
});

describe('styles and formats', () => {
  it('paints a copied format', async () => {
    const handle = await editor('one', 'two');
    await select(handle, 0, 3);
    await run(handle, 'format.bold');
    await run(handle, 'format.alignCenter');
    const copied = handle.copiedFormat();
    await select(handle, 4, 7);
    await run(handle, 'format.paint', copied);
    expect(handle.look()).toMatchObject({ text: { bold: true }, paragraph: { alignment: 'center' } });
  });

  it('changes a style from the selection and everything that uses it', async () => {
    const body = bodyOf(paragraphText('one'), paragraphText('two'));
    const handle = await editorOfSpec({ body, styles: stylesXml('') });
    await run(handle, 'edit.selectAll');
    await run(handle, 'style.apply', { styleId: 'Heading1' });
    await select(handle, 0, 3);
    await run(handle, 'format.setFontSize', { sizeHalfPoints: 50 });
    await run(handle, 'style.define', { styleId: 'Heading1', fromSelection: true });
    await select(handle, 5);
    expect(handle.look()?.text.sizeHalfPoints).toBe(50);
  });

  it('previews a change and takes it back', async () => {
    const handle = await editor('one');
    const before = handle.look()?.page?.margins;
    const preview = handle.preview();
    expect(await preview.run('doc.setMargins', { leftTwips: 720 })).toBe(true);
    expect(await preview.run('doc.setMargins', { leftTwips: 900 })).toBe(true);
    expect(handle.look()?.page?.margins.left).toBe(900);
    preview.cancel();
    expect(handle.look()?.page?.margins).toEqual(before);
    expect(handle.commands.isEnabled('docier.command.history.redo')).toBe(false);
  });

  it('draws a line under the text and continues below it', async () => {
    const handle = await editor('one');
    await select(handle, 3);
    await run(handle, 'insert.horizontalLine');
    expect(handle.look()?.paragraph.border).toBe('');
    await select(handle, 1);
    expect(handle.look()?.paragraph.border).toBe('bottom');
  });
});
