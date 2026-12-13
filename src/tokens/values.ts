import type { LocaleCode } from '../api/types.js';
import { parseFormat, presentText } from './present.js';
import type { ImageSource, ImageValue } from './types.js';

export const hasValue = (value: unknown): boolean => {
  if (value === undefined || value === null || value === '') return false;
  return !Array.isArray(value) || value.length > 0;
};

export const imageValueOf = (value: unknown): ImageValue | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { readonly kind?: unknown; readonly source?: Partial<ImageSource> };
  if (record.kind !== 'image') return undefined;
  const kind = record.source?.kind;
  return kind === 'blob' || kind === 'dataUri' ? (value as ImageValue) : undefined;
};

const YES_NO: Readonly<Record<string, readonly [string, string]>> = {
  en: ['Yes', 'No'],
  ro: ['Da', 'Nu'],
  ru: ['Да', 'Нет'],
};

const plainText = (value: unknown, locale: LocaleCode): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') {
    const [yes, no] = YES_NO[locale.slice(0, 2).toLowerCase()] ?? ['Yes', 'No'];
    return value ? yes : no;
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (Array.isArray(value)) return value.map((entry) => plainText(entry, locale)).join(', ');
  return typeof value === 'object' ? '' : String(value as string | number | bigint);
};

const isControl = (code: number): boolean =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f);

const cleaned = (text: string): string =>
  [...text.replace(/\r\n?/g, '\n').replace(/\p{Surrogate}/gu, '\ufffd')]
    .filter((character) => !isControl(character.codePointAt(0) ?? 0))
    .join('');

export const textOfValue = (
  value: unknown,
  format: string | undefined,
  locale: LocaleCode,
): string => presentText(cleaned(plainText(value, locale)), parseFormat(format), locale);

export type TextSegment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'break' }
  | { readonly kind: 'tab' };

export const segmentsOf = (text: string): readonly TextSegment[] =>
  text
    .split(/(\n|\t)/)
    .filter((part) => part !== '')
    .map((part): TextSegment => {
      if (part === '\n') return { kind: 'break' };
      return part === '\t' ? { kind: 'tab' } : { kind: 'text', text: part };
    });
