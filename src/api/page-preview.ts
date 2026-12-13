import type { FontLibrary } from '../fonts/library.js';
import { layoutWithFonts } from '../layout/with-fonts.js';
import { renderDocument } from '../render/document.js';
import { openTemplate } from '../tokens/headless.js';
import { prepareTemplate } from '../tokens/markers.js';
import { toCssPx } from '../units/index.js';
import { packageImageProvider } from './package-images.js';

export interface PagePreviewOptions {
  readonly fonts: FontLibrary;
  readonly width: number;
  readonly page?: number | undefined;
}

export const renderPagePreview = async (
  target: HTMLElement,
  docx: Uint8Array | ArrayBuffer,
  options: PagePreviewOptions,
): Promise<{ readonly pages: number }> => {
  const model = await openTemplate(docx);
  prepareTemplate(model);
  const layout = await layoutWithFonts(model, options.fonts);
  const page = layout.pages[options.page ?? 0];
  if (page === undefined) return { pages: 0 };
  renderDocument({ ...layout, pages: [page] }, target, {
    zoom: options.width / toCssPx(page.page.width, 1),
    pageShadow: false,
    pageGapPx: 0,
    imageProvider: await packageImageProvider(model),
  });
  return { pages: layout.pages.length };
};
