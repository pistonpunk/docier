import { chordMatches, chordOf } from '../edit/view/keys.js';

export const UI_KEYS = {
  find: 'Ctrl+F',
  replace: 'Ctrl+H',
  save: 'Ctrl+S',
  print: 'Ctrl+P',
  link: 'Ctrl+K',
} as const;

export type UiKey = keyof typeof UI_KEYS;

const CHORDS = Object.entries(UI_KEYS).map(([name, text]) => ({ name: name as UiKey, chord: chordOf(text) }));

export const uiKeyFor = (event: KeyboardEvent): UiKey | undefined =>
  CHORDS.find(({ chord }) => chordMatches(chord, event))?.name;
