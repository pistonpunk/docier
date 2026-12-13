import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { formatText, parseFormat, presentText } from '../../src/tokens/present.js';
import { parseTokenTag, tokenTagOf } from '../../src/tokens/keys.js';
import { textOfValue } from '../../src/tokens/values.js';

type Vector = readonly [text: string, format: string, locale: string, expected: string];

const vectors = JSON.parse(
  readFileSync(new URL('./formats.json', import.meta.url), 'utf8'),
) as readonly Vector[];

describe('placeholder formats', () => {
  it.each(vectors)('%s as "%s" in %s is %s', (text, format, locale, expected) => {
    expect(presentText(text, parseFormat(format), locale)).toBe(expected);
  });

  it('writes a format back the way it was read', () => {
    expect(formatText(parseFormat('upper,long'))).toBe('long,upper');
    expect(formatText({})).toBe('');
  });

  it('carries the format in the tag', () => {
    expect(tokenTagOf('field', 'birth_date', 'long')).toBe('docier:field:birth_date|long');
    expect(parseTokenTag('docier:field:birth_date|long')).toEqual({
      kind: 'field',
      key: 'birth_date',
      format: 'long',
    });
    expect(parseTokenTag('docier:field:a b')).toBeUndefined();
    expect(parseTokenTag('docier:other:a')).toBeUndefined();
    expect(parseTokenTag('something')).toBeUndefined();
  });

  it('turns any value into text', () => {
    expect(textOfValue(true, undefined, 'ro')).toBe('Da');
    expect(textOfValue(18500, 'number', 'en')).toBe('18,500');
    expect(textOfValue(undefined, undefined, 'en')).toBe('');
    expect(textOfValue('a\r\nb\u0000\ud800', undefined, 'en')).toBe('a\nb�');
    expect(textOfValue({ any: 1 }, undefined, 'en')).toBe('');
  });
});
