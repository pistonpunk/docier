import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';

import { ACTIONS } from '../../src/ui/actions.js';
import { STRINGS } from '../../src/ui/strings.js';
import { bodyOf, disposeEditors, editorOf, paragraphText } from '../edit/support.js';

const sources = (folder: string): readonly string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(`${folder}/${entry.name}`)
      : [readFileSync(`${folder}/${entry.name}`, 'utf8')],
  );

afterEach(() => {
  disposeEditors();
});

describe('the interface', () => {
  it('only uses commands that exist', async () => {
    const handle = await editorOf(bodyOf(paragraphText('one')));
    const known = new Set<string>(handle.commands.list().map((command) => command.id));
    const named = sources('src/ui').flatMap((text) =>
      [...text.matchAll(/(?:ui\.run|ui\.enabled|preview\.run|panel\.apply|\bsend|panel\.preview\.run)\(\s*'([a-zA-Z.]+)'/g)].map(
        (match) => match[1] ?? '',
      ),
    );
    const used = new Set([...named, ...Object.values(ACTIONS).map((action) => action.command)]);
    expect(used.size).toBeGreaterThan(80);
    expect([...used].filter((name) => !known.has(`docier.command.${name}`))).toEqual([]);
  });

  it('has every word in three languages', () => {
    for (const [key, words] of Object.entries(STRINGS)) {
      expect(words, key).toHaveLength(3);
      const holes = words.map((word) => [...word.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join());
      expect(new Set(holes).size, key).toBe(1);
      expect(words.every((word) => word.trim() !== ''), key).toBe(true);
    }
  });
});
