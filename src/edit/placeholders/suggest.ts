import type { TokenCatalogueEntry, TokenKind, TokenValueType } from '../../tokens/types.js';
import type { PlaceholderBook } from './book.js';

export interface PlaceholderChoice {
  readonly key: string;
  readonly kind: TokenKind;
  readonly type: TokenValueType;
  readonly name: string;
  readonly group: string;
  readonly description: string;
  readonly sample: string | undefined;
}

const plain = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const scoreOf = (choice: PlaceholderChoice, words: readonly string[]): number => {
  const name = plain(choice.name);
  const rest = plain(`${choice.key} ${choice.group} ${choice.description}`);
  let score = 0;
  for (const word of words) {
    if (name.startsWith(word)) score += 8;
    else if (name.split(/[\s_.-]+/).some((part) => part.startsWith(word))) score += 5;
    else if (name.includes(word)) score += 3;
    else if (rest.includes(word)) score += 1;
    else return 0;
  }
  return score;
};

const choiceOf = (book: PlaceholderBook, entry: TokenCatalogueEntry): PlaceholderChoice => ({
  key: entry.key,
  kind: entry.kind,
  type: entry.type,
  name: book.nameOf(entry.key),
  group: book.groupOf(entry),
  description: book.describe(entry),
  sample: book.sampleOf(entry.key),
});

export const choicesOf = (
  book: PlaceholderBook,
  query = '',
  kinds: readonly TokenKind[] = ['field', 'image'],
): readonly PlaceholderChoice[] => {
  const order = (entry: TokenCatalogueEntry): number => entry.order ?? Number.MAX_SAFE_INTEGER;
  const entries = book.index.entries.filter(
    (entry) => kinds.includes(entry.kind) && entry.deprecated === undefined,
  );
  entries.sort((a, b) => order(a) - order(b));
  const choices = entries.map((entry) => choiceOf(book, entry));
  const words = plain(query).split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) {
    const groups = [...new Set(choices.map((choice) => choice.group))];
    return choices.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
  }
  const scored = choices
    .map((choice) => ({ choice, score: scoreOf(choice, words) }))
    .filter((entry) => entry.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.choice);
};
