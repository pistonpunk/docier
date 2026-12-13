import type { LocaleCode } from '../api/types.js';
import { DocumentModel } from '../model/document.js';
import { DocxPackage } from '../ooxml/package.js';
import { createCatalogueIndex, entryLabelOf, labelOf } from './catalogue.js';
import type { FillReport } from './fill.js';
import { fillDocument, flattenControl } from './fill.js';
import { prepareTemplate } from './markers.js';
import type { EnclosingBlock } from './scan.js';
import { enclosingBlock, scanTokens } from './scan.js';
import type { TokenCatalogue, TokenData, TokenKind } from './types.js';

export interface FillTemplateOptions {
  readonly template: Uint8Array | ArrayBuffer;
  readonly data: TokenData;
  readonly catalogue?: TokenCatalogue | null;
  readonly locale?: LocaleCode;
  readonly maxImageWidthPx?: number;
}

export interface FillTemplateResult extends FillReport {
  readonly bytes: Uint8Array;
}

export interface ListedToken {
  readonly key: string;
  readonly kind: TokenKind;
  readonly label: string;
  readonly group: string | undefined;
  readonly known: boolean;
  readonly fields?: readonly string[];
  readonly region?: EnclosingBlock;
}

export const openTemplate = async (template: Uint8Array | ArrayBuffer): Promise<DocumentModel> => {
  const bytes = template instanceof Uint8Array ? template : new Uint8Array(template);
  return DocumentModel.load(await DocxPackage.open(bytes));
};

export const listTemplateTokens = async (
  template: Uint8Array | ArrayBuffer,
  catalogue?: TokenCatalogue | null,
  locale: LocaleCode = 'en-US',
): Promise<readonly ListedToken[]> => {
  const model = await openTemplate(template);
  prepareTemplate(model);
  const index = createCatalogueIndex(catalogue ?? null);
  const fallback = index.catalogue?.defaultLocale ?? 'en-US';
  return scanTokens(model).map((token) => {
    const entry = index.entryOf(token.key);
    const region = enclosingBlock(token.control);
    const fields = token.kind === 'loop' ? entry?.loop?.fields : undefined;
    return {
      key: token.key,
      kind: token.kind,
      label: entry === undefined ? token.key : entryLabelOf(entry, locale, fallback),
      group: labelOf(entry?.group, locale, fallback, '') || undefined,
      known: entry !== undefined,
      ...(fields === undefined ? {} : { fields }),
      ...(region === undefined ? {} : { region }),
    };
  });
};

export const fillTemplate = async (options: FillTemplateOptions): Promise<FillTemplateResult> => {
  const model = await openTemplate(options.template);
  const index = createCatalogueIndex(options.catalogue ?? null);
  const report = await fillDocument({
    model,
    data: options.data,
    index,
    locale: options.locale ?? index.catalogue?.defaultLocale ?? 'en-US',
    maxImageWidthPx: options.maxImageWidthPx,
  });
  return { ...report, bytes: await model.save() };
};

export const flattenTemplate = async (template: Uint8Array | ArrayBuffer): Promise<Uint8Array> => {
  const model = await openTemplate(template);
  for (const token of scanTokens(model)) flattenControl(model, token.control);
  return model.save();
};
