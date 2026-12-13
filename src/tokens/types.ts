import type { LocaleCode, LocalizedString } from '../api/types.js';

export type { LocaleCode, LocalizedString };

export type TokenKind = 'field' | 'image' | 'if' | 'loop' | 'agg';
export type TokenValueType =
  | 'text'
  | 'number'
  | 'date'
  | 'boolean'
  | 'currency'
  | 'image'
  | 'rows';

export type TokenData = Readonly<Record<string, unknown>>;

export interface LoopSpec {
  readonly rowType: 'object' | 'scalar';
  readonly fields: readonly string[];
  readonly maxRows?: number;
  readonly sort?: {
    readonly key: string;
    readonly direction: 'asc' | 'desc';
  };
}

export interface TokenDeprecation {
  readonly since: string;
  readonly replacement?: string;
}

export interface TokenCatalogueEntry {
  readonly key: string;
  readonly kind: TokenKind;
  readonly label: LocalizedString;
  readonly description?: LocalizedString;
  readonly group?: LocalizedString;
  readonly order?: number;
  readonly type: TokenValueType;
  readonly required?: boolean;
  readonly readOnly?: boolean;
  readonly sampleValue?: unknown;
  readonly loop?: LoopSpec;
  readonly deprecated?: TokenDeprecation;
  readonly [extra: string]: unknown;
}

export interface TokenCatalogue {
  readonly version: string;
  readonly revision: number;
  readonly generatedAt: string;
  readonly defaultLocale: LocaleCode;
  readonly tokens: readonly TokenCatalogueEntry[];
  readonly [extra: string]: unknown;
}

export type ImageSource =
  | { readonly kind: 'blob'; readonly blob: Blob | Uint8Array; readonly mimeType: string }
  | { readonly kind: 'dataUri'; readonly uri: string };

export interface ImageValue {
  readonly kind: 'image';
  readonly source: ImageSource;
  readonly maxWidthPx?: number;
  readonly alt?: string;
}
