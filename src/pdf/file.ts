import { packageImageProvider } from '../api/package-images.js';
import { createFontSurvey } from '../fonts/used.js';
import type { FontLibrary } from '../fonts/library.js';
import { layoutDocument } from '../layout/pipeline.js';
import type { LayoutResult } from '../layout/types.js';
import { DocumentModel } from '../model/document.js';
import { DocxPackage } from '../ooxml/package.js';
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

const layoutWithFonts = async (model: DocumentModel, fonts: FontLibrary): Promise<LayoutResult> => {
  const newFontsIn = createFontSurvey();
  const lay = (): LayoutResult =>
    layoutDocument(model, fonts.measurer === undefined ? {} : { measurer: fonts.measurer });
  await fonts.load([]);
  let layout = lay();
  for (let wanted = newFontsIn(layout); wanted.length > 0; wanted = newFontsIn(layout)) {
    if (!(await fonts.load(wanted))) break;
    layout = lay();
  }
  return layout;
};

export const docxToPdf = async (
  docx: Uint8Array | ArrayBuffer,
  { fonts, ...options }: DocxToPdfOptions,
): Promise<DocxToPdfResult> => {
  const bytes = docx instanceof Uint8Array ? docx : new Uint8Array(docx);
  const model = await DocumentModel.load(await DocxPackage.open(bytes));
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
