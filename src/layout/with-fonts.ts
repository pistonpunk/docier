import type { FontLibrary } from '../fonts/library.js';
import { createFontSurvey } from '../fonts/used.js';
import type { DocumentModel } from '../model/document.js';
import { layoutDocument } from './pipeline.js';
import type { LayoutResult } from './types.js';

export const layoutWithFonts = async (model: DocumentModel, fonts: FontLibrary): Promise<LayoutResult> => {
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
