import { describe, expect, it } from 'vitest';
import { createBlankDocument, createFontLibrary, renderPagePreview } from '../../src/index.js';

describe('a picture of one page', () => {
  it('draws one page at the asked width and reports how many there are', async () => {
    const target = document.createElement('div');
    const fonts = createFontLibrary({ base: 'about:blank/', read: () => Promise.reject(new Error('none')) });
    const { pages } = await renderPagePreview(target, createBlankDocument(), { fonts, width: 200 });
    expect(pages).toBe(1);
    expect(target.querySelectorAll('[data-docier-page]').length).toBe(1);
    expect(Number.parseFloat(target.querySelector<HTMLElement>('.docier-surface')?.style.width ?? '0')).toBeCloseTo(200, 0);
  });
});
