import type { XmlElement } from '../ooxml/xml/index.js';
import type { ImageBytes } from './images.js';
import {
  buildInlineDrawing,
  bytesOfBlob,
  decodeDataUri,
  extensionOfMime,
  imageDimensionsOf,
  sizeFor,
} from './images.js';
import type { ImageValue } from './types.js';
import { parseFormat } from './present.js';
import { imageValueOf } from './values.js';

const DEFAULT_WIDTH_PX = 320;
const PX_PER_MM = 96 / 25.4;

export interface PictureBytes extends ImageBytes {
  readonly extension: string;
}

const named = (image: ImageBytes | undefined): PictureBytes | undefined => {
  const extension = image === undefined ? undefined : extensionOfMime(image.mimeType);
  return image === undefined || extension === undefined ? undefined : { ...image, extension };
};

export const readyImageBytes = (value: unknown): PictureBytes | undefined => {
  const source = imageValueOf(value)?.source;
  if (source?.kind === 'dataUri') return named(decodeDataUri(source.uri));
  if (source?.kind === 'blob' && source.blob instanceof Uint8Array) {
    return named({ bytes: source.blob, mimeType: source.mimeType });
  }
  return undefined;
};

export const imageBytesOf = async (value: unknown): Promise<PictureBytes | undefined> => {
  const source = imageValueOf(value)?.source;
  if (source?.kind !== 'blob') return readyImageBytes(value);
  return named({ bytes: await bytesOfBlob(source.blob), mimeType: source.mimeType });
};

export const blockedImage = (image: PictureBytes): boolean => image.bytes.byteLength === 0;

export interface PictureRequest {
  readonly bytes: PictureBytes;
  readonly value: unknown;
  readonly relationshipId: string;
  readonly name: string;
  readonly id: number;
  readonly maxWidthPx?: number | undefined;
  readonly format?: string | undefined;
}

export const pictureDrawing = (request: PictureRequest): XmlElement => {
  const { maxWidthPx, alt } = (request.value ?? {}) as Partial<ImageValue>;
  const { widthMm } = parseFormat(request.format);
  const size = sizeFor({
    natural: imageDimensionsOf(request.bytes.bytes, request.bytes.mimeType),
    maxWidthPx: maxWidthPx ?? request.maxWidthPx ?? DEFAULT_WIDTH_PX,
    widthPx: widthMm === undefined ? undefined : widthMm * PX_PER_MM,
  });
  return buildInlineDrawing({
    relationshipId: request.relationshipId,
    cx: size.cx,
    cy: size.cy,
    docPrId: request.id,
    name: request.name,
    alt: alt ?? request.name,
  });
};
