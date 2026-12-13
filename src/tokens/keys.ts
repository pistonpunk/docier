import type { TokenKind } from './types.js';

export const TOKEN_TAG_PREFIX = 'docier:';
export const TOKEN_TAG_SEPARATOR = ':';
export const TOKEN_FORMAT_SEPARATOR = '|';
export const MAX_TOKEN_KEY_LENGTH = 128;
export const TOKEN_KEY_PATTERN = /^[A-Za-z0-9_.[\]-]+$/;
export const TOKEN_KINDS: readonly TokenKind[] = ['field', 'image', 'if', 'loop', 'agg'];

export interface ParsedTag {
  readonly kind: TokenKind;
  readonly key: string;
  readonly format: string | undefined;
}

export const isValidTokenKey = (key: string): boolean =>
  key.length > 0 && key.length <= MAX_TOKEN_KEY_LENGTH && TOKEN_KEY_PATTERN.test(key);

export const tokenTagOf = (kind: TokenKind, key: string, format?: string): string =>
  `${TOKEN_TAG_PREFIX}${kind}${TOKEN_TAG_SEPARATOR}${key}${
    format === undefined || format === '' ? '' : `${TOKEN_FORMAT_SEPARATOR}${format}`
  }`;

export const parseTokenTag = (tag: string | undefined): ParsedTag | undefined => {
  if (tag === undefined || !tag.startsWith(TOKEN_TAG_PREFIX)) return undefined;
  const [name = '', format] = tag.slice(TOKEN_TAG_PREFIX.length).split(TOKEN_FORMAT_SEPARATOR, 2);
  const at = name.indexOf(TOKEN_TAG_SEPARATOR);
  const kind = at < 0 ? 'field' : TOKEN_KINDS.find((entry) => entry === name.slice(0, at));
  const key = name.slice(at + 1);
  if (kind === undefined || !isValidTokenKey(key)) return undefined;
  return { kind, key, format: format === '' ? undefined : format };
};

export const isTokenTag = (tag: string | undefined): boolean => parseTokenTag(tag) !== undefined;
