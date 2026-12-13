import type { TextMeasurer } from '../measure/index.js';
import type { DocumentModel, Paragraph } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { ShadowStore } from '../ooxml/xml/index.js';
import { FontResolver } from './fonts.js';
import type { IngestedCell } from './table-ingest.js';
import type { ParagraphIngest } from './ingest.js';
import { PaintRegistry } from './paint.js';
import type { PreparedCore } from './paragraph-blocks.js';
import type { PageFieldType } from './fields.js';
import type { CachedRegion } from './header-footer.js';

export interface CachedIngest {
  readonly view: Paragraph;
  readonly shadow: number;
  readonly context: string;
  readonly fields: string;
  readonly ingested: ParagraphIngest;
}

export interface CachedCore {
  readonly numbering: string;
  readonly core: PreparedCore;
}

export type CellShell = Omit<IngestedCell, 'blocks' | 'docStart' | 'docEnd' | 'gridStart'>;

export interface CachedCell {
  readonly key: string;
  readonly shell: CellShell;
}

export interface LayoutEnvironment {
  readonly measurer: TextMeasurer;
  readonly defaultFontFamily: string;
  readonly defaultTabStop: number;
  readonly marks: boolean;
}

export class LayoutCache {
  readonly shadows: ShadowStore;
  fonts: FontResolver | undefined = undefined;
  paint = new PaintRegistry();
  ingests = new WeakMap<XmlElement, CachedIngest>();
  cores = new WeakMap<ParagraphIngest, CachedCore>();
  cells = new WeakMap<XmlElement, CachedCell>();
  fieldTypes = new Map<string, { readonly shadow: number; readonly types: readonly PageFieldType[] }>();
  regions = new Map<string, CachedRegion>();
  private used = new Map<string, CachedRegion>();
  private signature = '';
  private measurer: TextMeasurer | undefined = undefined;

  constructor(shadows: ShadowStore = new ShadowStore()) {
    this.shadows = shadows;
  }

  begin(model: DocumentModel, environment: LayoutEnvironment): FontResolver {
    const signature = [
      this.shadows.idOf(model.styles?.element),
      this.shadows.idOf(model.numbering?.element),
      this.shadows.idOf(model.theme?.element),
      environment.defaultFontFamily,
      environment.defaultTabStop,
      environment.marks,
    ].join('|');
    if (
      this.fonts === undefined ||
      signature !== this.signature ||
      environment.measurer !== this.measurer
    ) {
      this.signature = signature;
      this.measurer = environment.measurer;
      this.fonts = new FontResolver(environment.measurer);
      this.paint = new PaintRegistry();
      this.ingests = new WeakMap();
      this.cores = new WeakMap();
      this.cells = new WeakMap();
      this.fieldTypes = new Map();
      this.regions = new Map();
    }
    this.used = new Map();
    return this.fonts;
  }

  region(key: string): CachedRegion | undefined {
    const found = this.used.get(key) ?? this.regions.get(key);
    if (found !== undefined) this.used.set(key, found);
    return found;
  }

  keepRegion(key: string, region: CachedRegion): void {
    this.used.set(key, region);
  }

  finish(): void {
    this.regions = this.used;
  }
}
