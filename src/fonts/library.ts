import { createFontMeasurer } from '../measure/index.js';
import type { FontFaceSpec, TextMeasurer } from '../measure/index.js';
import type { PdfFontFace, PdfFontRequest } from '../pdf/types.js';

export type FontKind = 'sans' | 'serif' | 'mono';

export interface FontFiles {
  readonly regular: string;
  readonly bold?: string | undefined;
  readonly italic?: string | undefined;
  readonly boldItalic?: string | undefined;
}

export interface FontFamilySource {
  readonly family: string;
  readonly kind: FontKind;
  readonly files: FontFiles;
  readonly covers?: readonly string[] | undefined;
  readonly offered?: readonly string[] | undefined;
}

export interface FontLibraryOptions {
  readonly base: string;
  readonly families?: readonly FontFamilySource[] | undefined;
  readonly fallback?: string | undefined;
  readonly read?: ((url: string) => Promise<Uint8Array | undefined>) | undefined;
}

export interface FontWanted {
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
}

export interface FontLibrary {
  readonly measurer: TextMeasurer | undefined;
  readonly offered: readonly string[];
  load(wanted: Iterable<FontWanted>): Promise<boolean>;
  provide(request: PdfFontRequest): Promise<PdfFontFace | undefined>;
}

const liberation = (name: string): FontFiles => ({
  regular: `Liberation${name}-Regular.ttf`,
  bold: `Liberation${name}-Bold.ttf`,
  italic: `Liberation${name}-Italic.ttf`,
  boldItalic: `Liberation${name}-BoldItalic.ttf`,
});

const crosextra = (name: string): FontFiles => ({
  regular: `${name}-Regular.ttf`,
  bold: `${name}-Bold.ttf`,
  italic: `${name}-Italic.ttf`,
  boldItalic: `${name}-BoldItalic.ttf`,
});

const dejavu = (name: string, slant: string): FontFiles => ({
  regular: `DejaVu${name}.ttf`,
  bold: `DejaVu${name}-Bold.ttf`,
  italic: `DejaVu${name}-${slant}.ttf`,
  boldItalic: `DejaVu${name}-Bold${slant}.ttf`,
});

export const OPEN_FONTS: readonly FontFamilySource[] = [
  {
    family: 'Carlito',
    kind: 'sans',
    files: crosextra('Carlito'),
    covers: ['Calibri', 'Calibri Light', 'Aptos', 'Candara', 'Corbel', 'Segoe UI'],
    offered: ['Calibri'],
  },
  {
    family: 'Caladea',
    kind: 'serif',
    files: crosextra('Caladea'),
    covers: ['Cambria', 'Georgia', 'Constantia'],
    offered: ['Cambria'],
  },
  {
    family: 'Liberation Sans',
    kind: 'sans',
    files: liberation('Sans'),
    covers: ['Arial', 'Helvetica', 'Arial Unicode MS'],
    offered: ['Arial'],
  },
  {
    family: 'Liberation Serif',
    kind: 'serif',
    files: liberation('Serif'),
    covers: ['Times New Roman', 'Times', 'Garamond', 'Book Antiqua', 'Palatino Linotype'],
    offered: ['Times New Roman'],
  },
  {
    family: 'Liberation Mono',
    kind: 'mono',
    files: liberation('Mono'),
    covers: ['Courier New', 'Courier', 'Consolas', 'Menlo', 'Monaco'],
    offered: ['Courier New'],
  },
  {
    family: 'DejaVu Sans',
    kind: 'sans',
    files: dejavu('Sans', 'Oblique'),
    covers: ['Verdana', 'Tahoma', 'DejaVuSans', 'Symbol'],
    offered: ['Verdana'],
  },
  { family: 'DejaVu Serif', kind: 'serif', files: dejavu('Serif', 'Italic'), covers: ['DejaVuSerif'] },
  { family: 'DejaVu Sans Mono', kind: 'mono', files: dejavu('SansMono', 'Oblique'), covers: ['DejaVuSansMono'] },
];

const TIMEOUT_MS = 15_000;
const SFNT_VERSIONS: readonly number[] = [0x00010000, 0x74727565, 0x4f54544f];

const isFont = (bytes: Uint8Array): boolean =>
  bytes.byteLength > 12 &&
  SFNT_VERSIONS.includes(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0));

const readUrl = async (url: string): Promise<Uint8Array | undefined> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) return undefined;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return isFont(bytes) ? bytes : undefined;
};

const fold = (family: string): string => family.trim().toLowerCase();

const guessKind = (family: string): FontKind => {
  if (/mono|courier|consol|code/.test(family)) return 'mono';
  if (/sans|gothic/.test(family)) return 'sans';
  return /serif|times|roman|georgia|garamond|book|antiqua|palatino|minion|baskerville/.test(family) ? 'serif' : 'sans';
};

const fileOf = (files: FontFiles, bold: boolean, italic: boolean): string =>
  (bold && italic ? (files.boldItalic ?? files.bold) : bold ? files.bold : italic ? files.italic : undefined) ??
  files.regular;

const styleKey = (wanted: FontWanted): string =>
  `${fold(wanted.family)}|${wanted.bold ? 'b' : ''}${wanted.italic ? 'i' : ''}`;

export const createFontLibrary = (options: FontLibraryOptions): FontLibrary => {
  const families = options.families ?? OPEN_FONTS;
  const fallback = options.fallback ?? 'DejaVu Sans';
  const base = options.base === '' || options.base.endsWith('/') ? options.base : `${options.base}/`;
  const read = options.read ?? readUrl;
  const byName = new Map<string, FontFamilySource>();
  for (const source of families) byName.set(fold(source.family), source);
  for (const source of families) {
    for (const name of source.covers ?? []) if (!byName.has(fold(name))) byName.set(fold(name), source);
  }

  const files = new Map<string, Promise<Uint8Array | undefined>>();
  const faces = new Map<string, FontFaceSpec>();
  const tried = new Set<string>();
  let measurer: TextMeasurer | undefined;

  const sourceOf = (family: string): FontFamilySource | undefined => {
    const name = fold(family);
    const kind = guessKind(name);
    return byName.get(name) ?? families.find((source) => source.kind === kind) ?? families[0];
  };

  const bytesOf = (file: string): Promise<Uint8Array | undefined> => {
    const known = files.get(file);
    if (known !== undefined) return known;
    const loading = read(`${base}${file}`).catch(() => undefined);
    files.set(file, loading);
    void loading.then((bytes) => {
      if (bytes === undefined) files.delete(file);
    });
    return loading;
  };

  const resolve = async (wanted: FontWanted): Promise<Uint8Array | undefined> => {
    const source = sourceOf(wanted.family);
    const own = source === undefined ? undefined : await bytesOf(fileOf(source.files, wanted.bold, wanted.italic));
    if (own !== undefined) return own;
    const spare = byName.get(fold(fallback));
    return spare === undefined ? undefined : bytesOf(fileOf(spare.files, wanted.bold, wanted.italic));
  };

  const showOnScreen = async (spec: FontFaceSpec): Promise<void> => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
    const face = new FontFace(spec.family, spec.bytes as Uint8Array<ArrayBuffer>, {
      weight: spec.bold ? 'bold' : 'normal',
      style: spec.italic ? 'italic' : 'normal',
    });
    document.fonts.add(await face.load());
  };

  const add = async (wanted: FontWanted): Promise<boolean> => {
    const key = styleKey(wanted);
    if (tried.has(key)) return false;
    tried.add(key);
    const bytes = await resolve(wanted);
    if (bytes === undefined) {
      tried.delete(key);
      return false;
    }
    const spec: FontFaceSpec = { family: wanted.family.trim(), bold: wanted.bold, italic: wanted.italic, bytes };
    await showOnScreen(spec).catch(() => undefined);
    faces.set(key, spec);
    return true;
  };

  const load = async (wanted: Iterable<FontWanted>): Promise<boolean> => {
    const all = new Map<string, FontWanted>();
    const want = (entry: FontWanted): void => void all.set(styleKey(entry), entry);
    want({ family: fallback, bold: false, italic: false });
    for (const entry of wanted) {
      if (entry.family.trim() === '') continue;
      want({ family: entry.family, bold: false, italic: false });
      want(entry);
    }
    const added = await Promise.all([...all.values()].map(add));
    if (!added.includes(true)) return false;
    measurer = createFontMeasurer({ faces: [...faces.values()], fallbackFamily: fallback });
    return true;
  };

  return {
    get measurer(): TextMeasurer | undefined {
      return measurer;
    },
    offered: families.flatMap((source) => source.offered ?? []),
    load,
    provide: async (request) => {
      const bytes = await resolve(request);
      return bytes === undefined
        ? undefined
        : { family: request.family, bold: request.bold, italic: request.italic, bytes };
    },
  };
};
