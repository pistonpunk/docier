import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createBlankDocument, createFontLibrary } from '../../src/index.js';
import { docxToPdf } from '../../src/pdf/index.js';

const library = (): ReturnType<typeof createFontLibrary> =>
  createFontLibrary({
    base: new URL('../../example/public/fonts/', import.meta.url).pathname,
    read: async (path) => new Uint8Array(await readFile(path)),
  });

describe('docxToPdf', () => {
  it('turns a file into a PDF with the fonts of the document', async () => {
    const contract = new Uint8Array(await readFile(new URL('../../example/public/contract.docx', import.meta.url)));
    const result = await docxToPdf(contract, { fonts: library() });
    expect(new TextDecoder().decode(result.bytes.slice(0, 5))).toBe('%PDF-');
    expect(result.pages).toBeGreaterThan(0);
    expect(result.fonts.length).toBeGreaterThan(0);
    expect(result.losses.filter((loss) => loss.code.startsWith('font'))).toEqual([]);
  });

  it('gives the same bytes every time', async () => {
    const blank = createBlankDocument();
    const [first, second] = [await docxToPdf(blank, { fonts: library() }), await docxToPdf(blank, { fonts: library() })];
    expect(second.bytes).toEqual(first.bytes);
  });
});
