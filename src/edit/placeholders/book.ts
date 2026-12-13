import type { LocaleCode } from '../../api/types.js';
import type { PlaceholderView, ShownPlaceholder } from '../../layout/placeholders.js';
import type { RenderImageSource } from '../../render/images.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import type { CatalogueIndex } from '../../tokens/catalogue.js';
import { createCatalogueIndex, entryLabelOf, labelOf } from '../../tokens/catalogue.js';
import { blocksAround, parsedControl } from '../../tokens/controls.js';
import { pictureDrawing, readyImageBytes } from '../../tokens/picture.js';
import { rowsFor } from '../../tokens/regions.js';
import type { TokenCatalogue, TokenCatalogueEntry, TokenData } from '../../tokens/types.js';
import { hasValue, textOfValue } from '../../tokens/values.js';

export type PlaceholderMode = 'stored' | 'names' | 'samples' | 'data';

export interface PlaceholderSettings {
  readonly catalogue: TokenCatalogue | undefined;
  readonly mode: PlaceholderMode;
  readonly data: TokenData;
  readonly locale: LocaleCode;
}

interface Picture {
  readonly value: unknown;
  readonly drawing: XmlElement;
  readonly source: RenderImageSource;
}

export const PICTURE_PREFIX = 'placeholder:';

export class PlaceholderBook implements PlaceholderView {
  private current: PlaceholderSettings;
  private known: CatalogueIndex;
  private changes = 0;
  private readonly pictures = new Map<string, Picture>();

  constructor(locale: LocaleCode) {
    this.current = { catalogue: undefined, mode: 'stored', data: {}, locale };
    this.known = createCatalogueIndex(null);
  }

  get revision(): number {
    return this.changes;
  }

  get settings(): PlaceholderSettings {
    return this.current;
  }

  get index(): CatalogueIndex {
    return this.known;
  }

  update(patch: Partial<PlaceholderSettings>): boolean {
    const next = { ...this.current, ...patch };
    const keys = Object.keys(next) as (keyof PlaceholderSettings)[];
    if (keys.every((key) => next[key] === this.current[key])) return false;
    if (next.catalogue !== this.current.catalogue) {
      this.known = createCatalogueIndex(next.catalogue ?? null);
    }
    this.current = next;
    this.changes += 1;
    return true;
  }

  entryOf(key: string): TokenCatalogueEntry | undefined {
    return this.known.entryOf(key);
  }

  isKnown(key: string): boolean {
    return this.known.catalogue === undefined || this.entryOf(key) !== undefined;
  }

  nameOf(key: string): string {
    const entry = this.entryOf(key);
    const { locale } = this.current;
    return entry === undefined ? key : entryLabelOf(entry, locale, this.fallback);
  }

  groupOf(entry: TokenCatalogueEntry): string {
    return labelOf(entry.group, this.current.locale, this.fallback, '');
  }

  describe(entry: TokenCatalogueEntry): string {
    return labelOf(entry.description, this.current.locale, this.fallback, '');
  }

  valueOf(control: XmlElement, key: string): unknown {
    let data = this.current.data;
    for (const block of [...blocksAround(control)].reverse()) {
      const parsed = parsedControl(block);
      if (parsed?.kind !== 'loop') continue;
      const row = rowsFor(data[parsed.key], this.entryOf(parsed.key)?.loop)?.[0];
      if (row !== undefined) data = { ...data, ...row };
    }
    return data[key];
  }

  sampleOf(key: string): string | undefined {
    const sample = this.entryOf(key)?.sampleValue;
    if (!hasValue(sample) || typeof sample === 'object') return undefined;
    return textOfValue(sample, undefined, this.current.locale);
  }

  show(control: XmlElement): ShownPlaceholder | undefined {
    const { mode } = this.current;
    const parsed = mode === 'stored' ? undefined : parsedControl(control);
    if (parsed === undefined) return undefined;
    const name = this.nameOf(parsed.key);
    if (!this.isKnown(parsed.key)) return { text: name, state: 'unknown' };
    if (mode === 'names') return { text: name, state: 'name' };
    const { locale } = this.current;
    if (mode === 'samples') {
      const sample = this.entryOf(parsed.key)?.sampleValue;
      const text = textOfValue(sample, parsed.format, locale);
      return text === '' ? { text: name, state: 'name' } : { text, state: 'value' };
    }
    const value = this.valueOf(control, parsed.key);
    if (!hasValue(value)) return { text: name, state: 'missing' };
    const picture = this.pictureOf(parsed.key, value, parsed.format);
    if (picture !== undefined) return { text: name, state: 'value', drawing: picture.drawing };
    const text = textOfValue(value, parsed.format, locale);
    return text === '' ? { text: name, state: 'missing' } : { text, state: 'value' };
  }

  pictureSource(id: string): RenderImageSource | undefined {
    return this.pictures.get(id)?.source;
  }

  private get fallback(): LocaleCode {
    return this.known.catalogue?.defaultLocale ?? 'en-US';
  }

  private pictureOf(key: string, value: unknown, format: string | undefined): Picture | undefined {
    const id = `${PICTURE_PREFIX}${key}|${format ?? ''}`;
    const cached = this.pictures.get(id);
    if (cached?.value === value) return cached;
    const bytes = readyImageBytes(value);
    if (bytes === undefined) return undefined;
    const picture: Picture = {
      value,
      source: { id, bytes: bytes.bytes, mimeType: bytes.mimeType },
      drawing: pictureDrawing({ bytes, value, relationshipId: id, name: this.nameOf(key), id: 1, format }),
    };
    this.pictures.set(id, picture);
    return picture;
  }
}
