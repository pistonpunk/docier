import type { ImageFileLike } from '../image-file.js';
import type { Slice } from './slice.js';
import { decodeSlice, encodeSlice } from './slice.js';

export const SLICE_MIME = 'application/x-docier-slice+json';
export const HTML_MIME = 'text/html';
export const PLAIN_MIME = 'text/plain';

export interface ClipboardDataLike {
  getData(type: string): string;
  setData(type: string, value: string): boolean | void;
  readonly types?: ArrayLike<string> | undefined;
  readonly files?: ArrayLike<unknown> | undefined;
}

export interface Clip {
  readonly slice?: Slice | undefined;
  readonly html?: string | undefined;
  readonly text?: string | undefined;
}

export interface ClipboardBuffer {
  clip: Clip | undefined;
}

export const createClipboardBuffer = (): ClipboardBuffer => ({ clip: undefined });

const present = (value: string): string | undefined => (value === '' ? undefined : value);

const readType = (data: ClipboardDataLike, type: string): string => {
  try {
    return data.getData(type) ?? '';
  } catch {
    return '';
  }
};

export const isEmptyClip = (clip: Clip | undefined): boolean =>
  clip === undefined ||
  (clip.slice === undefined && clip.html === undefined && clip.text === undefined);

export const readClip = (data: ClipboardDataLike): Clip => {
  const encoded = readType(data, SLICE_MIME);
  return {
    slice: encoded === '' ? undefined : decodeSlice(encoded),
    html: present(readType(data, HTML_MIME)),
    text: present(readType(data, PLAIN_MIME)),
  };
};

export const writeClip = (data: ClipboardDataLike, clip: Clip): void => {
  const write = (type: string, value: string | undefined): void => {
    if (value === undefined) return;
    try {
      data.setData(type, value);
    } catch {
      return;
    }
  };
  write(PLAIN_MIME, clip.text ?? '');
  write(HTML_MIME, clip.html);
  write(SLICE_MIME, clip.slice === undefined ? undefined : encodeSlice(clip.slice));
};

const systemClipboard = (): Clipboard | undefined =>
  (globalThis.navigator as { clipboard?: Clipboard } | undefined)?.clipboard;

export const writeSystemClip = async (clip: Clip): Promise<void> => {
  const clipboard = systemClipboard();
  if (clipboard === undefined) return;
  const text = clip.text ?? '';
  if (clip.html !== undefined && typeof ClipboardItem === 'function' && typeof clipboard.write === 'function') {
    try {
      await clipboard.write([
        new ClipboardItem({
          [HTML_MIME]: new Blob([clip.html], { type: HTML_MIME }),
          [PLAIN_MIME]: new Blob([text], { type: PLAIN_MIME }),
        }),
      ]);
      return;
    } catch {
      await Promise.resolve();
    }
  }
  if (typeof clipboard.writeText === 'function') await clipboard.writeText(text).catch(() => undefined);
};

export interface SystemClip {
  readonly clip: Clip;
  readonly image: ImageFileLike | undefined;
}

export const canReadSystem = (): boolean => {
  const clipboard = systemClipboard();
  return typeof clipboard?.read === 'function' || typeof clipboard?.readText === 'function';
};

export const readSystemClip = async (): Promise<SystemClip | undefined> => {
  const clipboard = systemClipboard();
  if (clipboard === undefined) return undefined;
  try {
    if (typeof clipboard.read !== 'function') {
      return { clip: { text: present(await clipboard.readText()) }, image: undefined };
    }
    const items = await clipboard.read();
    const textOf = async (type: string): Promise<string | undefined> => {
      const item = items.find((entry) => entry.types.includes(type));
      return item === undefined ? undefined : present(await (await item.getType(type)).text());
    };
    const html = await textOf(HTML_MIME);
    const text = await textOf(PLAIN_MIME);
    const pictured = items.find((item) => item.types.includes('image/png'));
    const image =
      html !== undefined || pictured === undefined ? undefined : await pictured.getType('image/png');
    return {
      clip: { html, text },
      image:
        image === undefined
          ? undefined
          : { type: image.type, name: 'picture.png', arrayBuffer: () => image.arrayBuffer() },
    };
  } catch {
    return undefined;
  }
};
