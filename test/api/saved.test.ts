import { afterEach, describe, expect, it } from 'vitest';
import { createEditor } from '../../src/api/editor.js';
import { openModel } from '../model/support.js';
import { bodyOf, disposeEditors, documentText, mountPoint, paragraphText } from './support.js';

afterEach(() => {
  disposeEditors();
});

const opened = async (): Promise<ReturnType<typeof createEditor>> =>
  createEditor(mountPoint(), undefined, {
    document: await openModel({ body: bodyOf(paragraphText('alpha')) }),
  });

const type = (handle: ReturnType<typeof createEditor>, text: string): Promise<unknown> =>
  handle.commands.execute('docier.command.edit.insertText', { text });

describe('what counts as saved', () => {
  it('counts edits made while the file was being stored as unsaved', async () => {
    const handle = await opened();
    expect(handle.changed).toBe(false);
    await type(handle, 'a');
    expect(handle.changed).toBe(true);
    const stored = handle.checkpoint();
    await type(handle, 'b');
    const seen: boolean[] = [];
    handle.events.on('docier:history:change', (event) => seen.push(event.savePoint));
    stored();
    expect(handle.changed).toBe(true);
    await handle.commands.execute('docier.command.history.undo');
    handle.checkpoint()();
    expect(handle.changed).toBe(false);
    expect(seen.at(0)).toBe(false);
    expect(seen.at(-1)).toBe(true);
  });

  it('starts clean, without undo, when another document is opened', async () => {
    const handle = await opened();
    await type(handle, 'x');
    await handle.load(await openModel({ body: bodyOf(paragraphText('beta')) }));
    expect(handle.changed).toBe(false);
    expect(handle.commands.isEnabled('docier.command.history.undo')).toBe(false);
    await handle.commands.execute('docier.command.history.undo');
    expect(documentText(handle)).toBe('beta');
  });
});
