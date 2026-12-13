import { afterEach, describe, expect, it } from 'vitest';

import type { EditorHandle } from '../../src/api/editor.js';
import { catalogueOf, field } from '../tokens/support.js';
import { bodyOf, disposeEditors, documentText, editorOf, paragraphText, pos } from './support.js';

const catalogue = catalogueOf(
  [
    field('name', { label: 'First name', sampleValue: 'Ana' }),
    field('salary', { label: 'Salary', type: 'number', sampleValue: '18500' }),
    field('kid', { label: 'Child name' }),
    { key: 'kids', kind: 'loop', type: 'rows', label: 'Children', loop: { rowType: 'object', fields: ['kid'] } },
  ],
  { defaultLocale: 'en' },
);

const templateOf = async (...lines: readonly string[]): Promise<EditorHandle> => {
  const handle = await editorOf(bodyOf(...lines.map((line) => paragraphText(line))));
  handle.placeholders.update({ catalogue, mode: 'names' });
  return handle;
};

const run = async (handle: EditorHandle, id: string, args?: unknown): Promise<void> => {
  const result = await handle.commands.execute(`docier.command.${id}`, args);
  expect(result.status, id).toBe('ok');
};

const select = (handle: EditorHandle, start: number, end = start): Promise<void> =>
  run(handle, 'selection.setRange', { anchor: pos(start), focus: pos(end) });

const keysOf = (handle: EditorHandle): readonly string[] =>
  handle.placeholders.list().map((entry) => entry.key);

const painted = (handle: EditorHandle): string =>
  (handle.layout?.pages ?? [])
    .flatMap((page) => page.blocks)
    .flatMap((block) => block.lines)
    .flatMap((line) => line.runs)
    .map((entry) => entry.text)
    .join('');

afterEach(() => {
  disposeEditors();
});

describe('placeholders', () => {
  it('inserts at the caret, replaces the typed trigger and undoes as one step', async () => {
    const handle = await templateOf('Dear {{na');
    await select(handle, 9);
    const trigger = handle.placeholders.trigger();
    expect(trigger?.query).toBe('na');
    await run(handle, 'placeholder.insert', { key: 'name', replace: trigger?.range });
    expect(documentText(handle)).toBe('Dear First name');
    expect(handle.selection.focus).toBe(15);
    await run(handle, 'history.undo');
    expect(documentText(handle)).toBe('Dear {{na');
  });

  it('offers a slash only at the start of a word', async () => {
    const handle = await templateOf('and/or /sal');
    await select(handle, 6);
    expect(handle.placeholders.trigger()).toBeUndefined();
    await select(handle, 11);
    expect(handle.placeholders.trigger()?.query).toBe('sal');
    expect(handle.placeholders.choices('sal').map((choice) => choice.key)).toEqual(['salary']);
  });

  it('shows names, samples and values without changing the document', async () => {
    const handle = await templateOf('Hi ');
    await select(handle, 3);
    await run(handle, 'placeholder.insert', { key: 'salary' });
    await select(handle, 3, 9);
    await run(handle, 'placeholder.setFormat', { number: 'number2' });
    expect(painted(handle)).toBe('Hi Salary');
    handle.placeholders.update({ mode: 'samples' });
    expect(painted(handle)).toBe('Hi 18,500.00');
    handle.placeholders.update({ mode: 'data', data: { salary: 12 } });
    expect(painted(handle)).toBe('Hi 12.00');
    expect(handle.placeholders.list()[0]).toMatchObject({ filled: true, known: true });
    expect(documentText(handle)).toBe('Hi Salary');
  });

  it('repeats a table row and moves between placeholders', async () => {
    const handle = await templateOf('Start');
    await select(handle, 5);
    await run(handle, 'insert.table', { rows: 2, columns: 1 });
    await run(handle, 'table.navigate', { direction: 'next' });
    await run(handle, 'placeholder.insert', { key: 'kid' });
    await run(handle, 'placeholder.repeat', { key: 'kids' });
    const [block] = handle.placeholders.blocks();
    expect(block).toMatchObject({ kind: 'loop', key: 'kids', span: 'rows' });
    expect(handle.placeholders.list()[0]?.repeatedBy).toBe('kids');
    expect(handle.placeholders.selectedBlock()).toBe(block?.id);
    await run(handle, 'placeholder.next');
    expect(handle.placeholders.selected()?.key).toBe('kid');
    await run(handle, 'placeholder.replace', { key: 'name' });
    expect(keysOf(handle)).toEqual(['name']);
    await run(handle, 'placeholder.removeBlock', { id: block?.id });
    expect(handle.placeholders.blocks()).toHaveLength(0);
    expect(keysOf(handle)).toEqual(['name']);
    await run(handle, 'history.undo');
    expect(handle.placeholders.blocks()).toHaveLength(1);
  });

  it('puts a condition on part of a line or on whole lines', async () => {
    const handle = await templateOf('one two', 'three', 'four');
    await select(handle, 4, 7);
    await run(handle, 'placeholder.condition', { key: 'name' });
    expect(handle.placeholders.blocks()[0]).toMatchObject({ span: 'text', range: { start: 4, end: 7 } });
    await select(handle, 9, 16);
    await run(handle, 'placeholder.condition', { key: 'salary' });
    expect(handle.placeholders.blocks()).toHaveLength(2);
    expect(handle.placeholders.blocks()[1]).toMatchObject({ key: 'salary', span: 'paragraphs' });
    expect(documentText(handle).split('\n').slice(0, 3)).toEqual(['one two', 'three', 'four']);
  });
});

describe('a space at the end of a paragraph', () => {
  it('keeps the caret on the line, after the space', async () => {
    const handle = await templateOf('Dear', 'next');
    await select(handle, 4);
    await run(handle, 'edit.insertText', { text: '  ' });
    const [line] = handle.layout?.pages[0]?.blocks[0]?.lines ?? [];
    const stops = line?.caretStops ?? [];
    expect(stops.map((stop) => stop.docPos)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(stops[6]?.x ?? 0).toBeGreaterThan(stops[4]?.x ?? 0);
  });
});
