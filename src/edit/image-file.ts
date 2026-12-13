import type { InsertImageArgs } from './areas/picture.js';
import type { PixelSize } from './picture/size.js';
import { pixelSizeOf, twipsOfPixels } from './picture/size.js';

const STORED_TYPES: ReadonlyMap<string, string> = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpeg'],
]);

const READABLE_TYPES: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['jfif', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['bmp', 'image/bmp'],
  ['svg', 'image/svg+xml'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
]);

export const IMAGE_ACCEPT = [...new Set(READABLE_TYPES.values())].join(',');

const MAX_SIDE_PX = 2400;

const JPEG_QUALITY = 0.9;

export interface ImageFileLike {
  readonly type: string;
  readonly name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export const typeOfFile = (file: { readonly type: string; readonly name: string }): string => {
  if ([...READABLE_TYPES.values()].includes(file.type)) return file.type;
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  return READABLE_TYPES.get(extension) ?? '';
};

export const isImageFile = (value: unknown): value is ImageFileLike => {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Partial<ImageFileLike>;
  if (typeof candidate.arrayBuffer !== 'function') return false;
  if (typeof candidate.name !== 'string' || typeof candidate.type !== 'string') return false;
  return typeOfFile(candidate as ImageFileLike) !== '';
};

export const imageFilesOf = (files: ArrayLike<unknown> | undefined): readonly ImageFileLike[] =>
  files === undefined ? [] : Array.from(files).filter(isImageFile);

const exifOrientation = (bytes: Uint8Array): number => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 4 < bytes.length && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    const length = view.getUint16(at + 2);
    if (marker === 0xda || length < 2) return 1;
    if (marker === 0xe1 && at + 18 < bytes.length && view.getUint32(at + 4) === 0x45786966) {
      const base = at + 10;
      const little = view.getUint16(base) === 0x4949;
      const table = base + view.getUint32(base + 4, little);
      if (table + 2 > bytes.length) return 1;
      const count = view.getUint16(table, little);
      for (let index = 0; index < count; index += 1) {
        const entry = table + 2 + index * 12;
        if (entry + 12 > bytes.length) return 1;
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
      }
      return 1;
    }
    at += 2 + length;
  }
  return 1;
};

interface Drawable {
  readonly source: CanvasImageSource;
  readonly size: PixelSize;
  readonly release: () => void;
}

const decoded = async (bytes: Uint8Array, type: string): Promise<Drawable | undefined> => {
  const blob = new Blob([bytes as unknown as BlobPart], { type });
  if (type !== 'image/svg+xml') {
    if (typeof createImageBitmap !== 'function') return undefined;
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      size: { width: bitmap.width, height: bitmap.height },
      release: () => bitmap.close(),
    };
  }
  if (typeof Image !== 'function') return undefined;
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = 3;
  const width = image.naturalWidth === 0 ? 300 : image.naturalWidth;
  const height = image.naturalHeight === 0 ? 150 : image.naturalHeight;
  return {
    source: image,
    size: { width: width * scale, height: height * scale },
    release: () => URL.revokeObjectURL(url),
  };
};

interface Encoded {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

const encode = async (
  drawable: Drawable,
  lossy: boolean,
  quarterTurns: number,
): Promise<Encoded | undefined> => {
  const scale = Math.min(1, MAX_SIDE_PX / Math.max(drawable.size.width, drawable.size.height));
  const width = Math.max(1, Math.round(drawable.size.width * scale));
  const height = Math.max(1, Math.round(drawable.size.height * scale));
  const sideways = quarterTurns % 2 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const context = canvas.getContext('2d');
  if (context === null) return undefined;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((quarterTurns * Math.PI) / 2);
  context.drawImage(drawable.source, -width / 2, -height / 2, width, height);
  const contentType = lossy ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, contentType, JPEG_QUALITY);
  });
  if (blob === null) return undefined;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), contentType };
};

const reencoded = async (
  bytes: Uint8Array,
  type: string,
  quarterTurns: number,
): Promise<{ readonly encoded: Encoded; readonly size: PixelSize } | undefined> => {
  const drawable = await decoded(bytes, type);
  if (drawable === undefined) return undefined;
  try {
    const encoded = await encode(drawable, type === 'image/jpeg', quarterTurns);
    return encoded === undefined ? undefined : { encoded, size: drawable.size };
  } finally {
    drawable.release();
  }
};

const argsOf = (encoded: Encoded, size: PixelSize | undefined, name: string): InsertImageArgs => ({
  bytes: encoded.bytes,
  contentType: encoded.contentType,
  extension: STORED_TYPES.get(encoded.contentType) ?? 'png',
  ...(size === undefined ? {} : twipsOfPixels(size)),
  name,
});

export const imageArgsOf = async (file: ImageFileLike): Promise<InsertImageArgs | undefined> => {
  const type = typeOfFile(file);
  if (type === '') return undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) return undefined;
  const name = file.name === '' ? 'Picture' : file.name;
  const size = pixelSizeOf(bytes);
  const keep =
    STORED_TYPES.has(type) &&
    size !== undefined &&
    Math.max(size.width, size.height) <= MAX_SIDE_PX &&
    (type !== 'image/jpeg' || exifOrientation(bytes) === 1);
  if (keep) return argsOf({ bytes, contentType: type }, size, name);
  const result = await reencoded(bytes, type, 0);
  if (result === undefined) {
    return STORED_TYPES.has(type) ? argsOf({ bytes, contentType: type }, size, name) : undefined;
  }
  const shown =
    type === 'image/svg+xml'
      ? { width: result.size.width / 3, height: result.size.height / 3 }
      : result.size;
  return argsOf(result.encoded, shown, name);
};

export const turnedImage = async (
  bytes: Uint8Array,
  contentType: string,
  quarterTurns: number,
): Promise<InsertImageArgs | undefined> => {
  const result = await reencoded(bytes, contentType, ((quarterTurns % 4) + 4) % 4);
  return result === undefined ? undefined : argsOf(result.encoded, undefined, 'Picture');
};
