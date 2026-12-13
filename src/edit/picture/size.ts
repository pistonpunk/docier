export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

const TWIPS_PER_PIXEL = 15;

const valid = (width: number, height: number): PixelSize | undefined =>
  width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)
    ? { width, height }
    : undefined;

const jpegSize = (bytes: Uint8Array): PixelSize | undefined => {
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1;
      continue;
    }
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return undefined;
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    const word = (offset: number): number =>
      ((bytes[at + offset] ?? 0) << 8) | (bytes[at + offset + 1] ?? 0);
    if (frame) return valid(word(7), word(5));
    at += 2 + Math.max(2, word(2));
  }
  return undefined;
};

export const pixelSizeOf = (bytes: Uint8Array): PixelSize | undefined => {
  if (bytes.length < 10) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) === 0x89504e47 && bytes.length >= 24) {
    return valid(view.getUint32(16), view.getUint32(20));
  }
  if (view.getUint16(0) === 0xffd8) return jpegSize(bytes);
  if (view.getUint32(0) === 0x47494638) return valid(view.getUint16(6, true), view.getUint16(8, true));
  if (view.getUint16(0) === 0x424d && bytes.length >= 26) {
    return valid(view.getInt32(18, true), Math.abs(view.getInt32(22, true)));
  }
  return undefined;
};

export interface TwipSize {
  readonly widthTwips: number;
  readonly heightTwips: number;
}

export const DEFAULT_PICTURE: TwipSize = { widthTwips: 2880, heightTwips: 1920 };

export const twipsOfPixels = (size: PixelSize): TwipSize => ({
  widthTwips: Math.max(20, Math.round(size.width * TWIPS_PER_PIXEL)),
  heightTwips: Math.max(20, Math.round(size.height * TWIPS_PER_PIXEL)),
});

export const fitInside = (size: TwipSize, room: TwipSize): TwipSize => {
  const scale = Math.min(
    1,
    room.widthTwips / Math.max(1, size.widthTwips),
    room.heightTwips / Math.max(1, size.heightTwips),
  );
  if (scale >= 1) return size;
  return {
    widthTwips: Math.max(20, Math.round(size.widthTwips * scale)),
    heightTwips: Math.max(20, Math.round(size.heightTwips * scale)),
  };
};
