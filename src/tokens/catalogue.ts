import { resolveLocalized } from '../api/localize.js';
import type { LocaleCode, LocalizedString } from '../api/types.js';
import { isValidTokenKey, TOKEN_KINDS } from './keys.js';
import type { TokenCatalogue, TokenCatalogueEntry } from './types.js';

export interface CatalogueIndex {
  readonly catalogue: TokenCatalogue | undefined;
  readonly entries: readonly TokenCatalogueEntry[];
  entryOf(key: string): TokenCatalogueEntry | undefined;
}

const usable = (entry: Partial<TokenCatalogueEntry> | undefined): entry is TokenCatalogueEntry =>
  typeof entry?.key === 'string' &&
  isValidTokenKey(entry.key) &&
  entry.kind !== undefined &&
  TOKEN_KINDS.includes(entry.kind) &&
  entry.label !== undefined;

export const createCatalogueIndex = (
  catalogue: TokenCatalogue | null | undefined,
): CatalogueIndex => {
  const byKey = new Map<string, TokenCatalogueEntry>();
  for (const entry of catalogue?.tokens ?? []) {
    if (usable(entry) && !byKey.has(entry.key)) byKey.set(entry.key, entry);
  }
  return {
    catalogue: catalogue ?? undefined,
    entries: [...byKey.values()],
    entryOf: (key) => byKey.get(key),
  };
};

export const labelOf = (
  value: LocalizedString | undefined,
  locale: LocaleCode,
  fallbackLocale: LocaleCode,
  fallback = '',
): string => resolveLocalized(value, locale, fallbackLocale) ?? fallback;

export const entryLabelOf = (
  entry: TokenCatalogueEntry,
  locale: LocaleCode,
  fallbackLocale: LocaleCode,
): string => labelOf(entry.label, locale, fallbackLocale, entry.key);
