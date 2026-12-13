import { packageImageProvider } from '../api/package-images.js';
import type { FontLibrary } from '../fonts/library.js';
import { layoutWithFonts } from '../layout/with-fonts.js';
import { openTemplate } from '../tokens/headless.js';
import { buildPdf } from './document.js';
import { resolvePdfOptions } from './options.js';
import type { PdfExportResult, PdfOptions } from './types.js';

export interface DocxToPdfOptions
  extends Omit<PdfOptions, 'fonts' | 'fontProvider' | 'measurer' | 'imageProvider'> {
  readonly fonts: FontLibrary;
}

export interface DocxToPdfResult extends PdfExportResult {
  readonly pages: number;
}

export const docxToPdf = async (
  docx: Uint8Array | ArrayBuffer,
  { fonts, ...options }: DocxToPdfOptions,
): Promise<DocxToPdfResult> => {
  const model = await openTemplate(docx);
  const layout = await layoutWithFonts(model, fonts);
  const result = await buildPdf(
    layout,
    resolvePdfOptions({
      fontMissing: 'fallback',
      ...options,
      imageProvider: await packageImageProvider(model),
      fontProvider: fonts.provide,
      ...(fonts.measurer === undefined ? {} : { measurer: fonts.measurer }),
    }),
  );
  return { ...result, pages: layout.pages.length };
};
