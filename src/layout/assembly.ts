import type { Mp } from '../units/index.js';
import { maxMp, mp, roundHalfEven } from '../units/index.js';
import type { LineBox } from '../measure/index.js';
import type { MeasuredAtom, MeasureContext } from './intrinsic.js';
import { measureAtom, splitWide } from './intrinsic.js';
import type { Atom } from './atoms.js';
import type { BreakLine, LineBand } from './breaking.js';
import { greedyBreaker } from './breaking.js';
import type { LineGeometry, PlacedAtom } from './line-geometry.js';
import { geometryOfPlaced, lineEndOf, placeAtoms } from './line-geometry.js';
import { justifyPlaced, shiftPlaced, stretchableCount } from './justify.js';
import type { ParagraphFormat } from './format.js';
import type { AnchorAlign, ForcedBreak } from './types.js';

export interface LaidLine {
  readonly start: number;
  readonly end: number;
  readonly placed: readonly PlacedAtom[];
  readonly hanging: readonly PlacedAtom[];
  readonly prefix: readonly PlacedAtom[];
  readonly geometry: LineGeometry;
  readonly justified: boolean;
  readonly stretch: number;
  readonly breakAfter: ForcedBreak;
  readonly textOrigin: Mp;
  readonly lead: Mp;
  readonly trail: Mp;
}

export interface NumberingPlacement {
  readonly prefix: readonly PlacedAtom[];
  readonly textStart: Mp;
}

export interface AssembleRequest {
  readonly measured: readonly MeasuredAtom[];
  readonly format: ParagraphFormat;
  readonly fallbackBox: LineBox;
  readonly context: MeasureContext;
  readonly numbering: NumberingPlacement | undefined;
  readonly contentX: Mp;
  readonly contentWidth: Mp;
  readonly externalBands?: readonly SideBand[] | undefined;
}

const hyphenAtomOf = (atom: Atom): Atom | undefined => {
  const glyph = atom.hyphen;
  if (glyph === undefined) return undefined;
  return {
    ...atom,
    text: HYPHEN_TEXT,
    units: glyph.units,
    lengths: [1],
    suppressible: false,
    breakBefore: false,
    breakAfter: false,
    breakHyphen: false,
    forcedBreak: 'none',
    source: glyph.source,
    hyphen: undefined,
  };
};

const HYPHEN_TEXT = '-';
const DEFAULT_GAP = mp(9000);

export interface SideBand {
  readonly side: 'left' | 'right';
  readonly top: Mp;
  readonly bottom: Mp;
  readonly extent: Mp;
}

const WRAPPING: ReadonlySet<string> = new Set(['square', 'tight', 'through']);

export interface BandFrame {
  readonly left: Mp;
  readonly width: Mp;
}

export const alignedOffset = (align: AnchorAlign | undefined, span: Mp, size: Mp): number =>
  align === 'center' ? (span - size) / 2 : align === 'end' ? span - size : 0;

export const bandOfFloat = (
  left: Mp,
  width: Mp,
  gap: Mp,
  frame: BandFrame,
): Pick<SideBand, 'side' | 'extent'> => {
  const distance = gap > 0 ? gap : DEFAULT_GAP;
  const before = left - frame.left;
  const after = frame.left + frame.width - (left + width);
  return before <= after
    ? { side: 'left', extent: mp(Math.max(0, before + width + distance)) }
    : { side: 'right', extent: mp(Math.max(0, after + width + distance)) };
};

const sideBandsOf = (
  measured: readonly MeasuredAtom[],
  contentX: Mp,
  contentWidth: Mp,
): readonly SideBand[] => {
  const bands: SideBand[] = [];
  for (const item of measured) {
    const object = item.atom.object;
    const anchor = object?.anchor;
    if (object === undefined || anchor === undefined) continue;
    if (!WRAPPING.has(anchor.wrap)) continue;
    if (anchor.vertical !== 'paragraph' || anchor.horizontal === 'page') continue;
    const left =
      contentX +
      (anchor.alignX === undefined
        ? anchor.x
        : alignedOffset(anchor.alignX, contentWidth, object.width));
    bands.push({
      ...bandOfFloat(mp(left), object.width, anchor.gap, { left: contentX, width: contentWidth }),
      top: mp(anchor.y),
      bottom: mp(anchor.y + object.height),
    });
  }
  return bands;
};

const spaced = (line: LaidLine, lead: number, trail: number): LaidLine => ({
  ...line,
  lead: mp(line.lead + lead),
  trail: mp(line.trail + trail),
  geometry: {
    ...line.geometry,
    height: mp(line.geometry.height + lead + trail),
    aboveBaseline: mp(line.geometry.aboveBaseline + lead),
    belowBaseline: mp(line.geometry.belowBaseline + trail),
  },
});

const clearOfPictures = (
  lines: readonly LaidLine[],
  measured: readonly MeasuredAtom[],
): readonly LaidLine[] => {
  const pictures: { readonly top: number; readonly bottom: number }[] = [];
  for (const item of measured) {
    const object = item.atom.object;
    const anchor = object?.anchor;
    if (object === undefined || anchor === undefined) continue;
    if (anchor.wrap !== 'topAndBottom' || anchor.vertical !== 'paragraph') continue;
    pictures.push({ top: anchor.y, bottom: anchor.y + object.height });
  }
  if (pictures.length === 0) return lines;
  const out: LaidLine[] = [];
  let y = 0;
  for (const line of lines) {
    const height = line.geometry.height;
    let lead = 0;
    for (const picture of [...pictures].sort((first, second) => first.top - second.top)) {
      if (picture.bottom <= y + lead || picture.top >= y + lead + height) continue;
      lead = picture.bottom - y;
    }
    out.push(lead === 0 ? line : spaced(line, lead, 0));
    y += lead + height;
  }
  const last = out[out.length - 1];
  const end = Math.max(...pictures.map((picture) => picture.bottom));
  if (last !== undefined && end > y) out[out.length - 1] = spaced(last, 0, end - y);
  return out;
};

export const assembleParagraph = (request: AssembleRequest): readonly LaidLine[] => {
  const { format, contentX, contentWidth, numbering } = request;
  const origin = mp(contentX + format.indentStart);
  const available = maxMp(mp(contentWidth - format.indentStart - format.indentEnd), mp(0));
  const measured = splitWide(request.measured, available);
  const firstLineOrigin =
    numbering === undefined ? mp(origin + format.firstLine) : numbering.textStart;
  const firstLineAvailable = maxMp(
    mp(contentWidth - (firstLineOrigin - contentX) - format.indentEnd),
    mp(0),
  );

  const floatBands = [
    ...sideBandsOf(measured, contentX, contentWidth),
    ...(request.externalBands ?? []),
  ];
  const lineHeight = request.fallbackBox.aboveBaseline + request.fallbackBox.belowBaseline;
  const leftmost = Math.min(origin, numbering === undefined ? firstLineOrigin : (numbering.prefix[0]?.x ?? origin));
  const insetsAt = (lineIndex: number): { readonly left: number; readonly right: number } => {
    const top = lineHeight * lineIndex;
    const bottom = top + lineHeight;
    let left = 0;
    let right = 0;
    for (const band of floatBands) {
      if (band.bottom <= top || band.top >= bottom) continue;
      if (band.side === 'left') left = Math.max(left, contentX + band.extent - leftmost);
      else right = Math.max(right, band.extent - format.indentEnd);
    }
    return { left, right };
  };
  const bandFor =
    floatBands.length === 0
      ? undefined
      : (lineIndex: number, fallback: LineBand): LineBand => {
          const inset = insetsAt(lineIndex);
          const available = fallback.available - inset.left - inset.right;
          return available <= 0
            ? fallback
            : { origin: mp(fallback.origin + inset.left), available: mp(available) };
        };

  const breaks: readonly BreakLine[] = greedyBreaker.breakParagraph({
    measured,
    origin,
    available,
    firstLineOrigin,
    firstLineAvailable,
    context: request.context,
    skipLeadingSpaces: true,
    bandFor,
  });

  const stretching = format.justification === 'both' || format.justification === 'distribute';
  const lines: LaidLine[] = [];

  for (let index = 0; index < breaks.length; index += 1) {
    const line = breaks[index];
    if (line === undefined) continue;
    const fallbackBand: LineBand = {
      origin: index === 0 ? firstLineOrigin : origin,
      available: index === 0 ? firstLineAvailable : available,
    };
    const band = bandFor === undefined ? fallbackBand : bandFor(index, fallbackBand);
    const lineOrigin = band.origin;
    const lineWidth = band.available;
    const last = index === breaks.length - 1;

    let placed = placeAtoms(measured, line.start, line.end, lineOrigin, request.context);
    if (line.hyphenated) {
      const last = measured[line.end - 1];
      const glyph = last === undefined ? undefined : hyphenAtomOf(last.atom);
      if (glyph !== undefined) {
        const hyphen = measureAtom(glyph);
        placed = [...placed, { measured: hyphen, x: lineEndOf(placed, lineOrigin), width: hyphen.width }];
      }
    }
    const natural = mp(lineEndOf(placed, lineOrigin) - lineOrigin);
    const extra = mp(lineWidth - natural);

    const stretches =
      stretching &&
      extra > 0 &&
      line.forced === 'none' &&
      (!last || format.justification === 'distribute');
    const spaces = stretchableCount(placed);
    if (stretches) placed = justifyPlaced(placed, extra);

    let alignmentShift = mp(0);
    if (!stretches && (format.justification === 'right' || format.justification === 'center')) {
      const slack = maxMp(mp(lineWidth - natural), mp(0));
      alignmentShift = format.justification === 'right' ? slack : mp(roundHalfEven(slack / 2));
      if (alignmentShift !== 0) placed = shiftPlaced(placed, alignmentShift);
    }

    const resume = breaks[index + 1]?.start ?? measured.length;
    const hanging =
      line.forced === 'none' && resume > line.end
        ? placeAtoms(measured, line.end, resume, lineEndOf(placed, mp(lineOrigin + alignmentShift)), request.context)
        : [];

    const pushed = mp(lineOrigin - fallbackBand.origin);
    const prefix =
      index === 0 && numbering !== undefined
        ? pushed === 0
          ? numbering.prefix
          : shiftPlaced(numbering.prefix, pushed)
        : [];
    const withPrefix = prefix.length === 0 ? placed : [...prefix, ...placed];
    const geometryOrigin = prefix[0]?.x ?? lineOrigin;

    lines.push({
      start: line.start,
      end: line.end,
      placed,
      hanging,
      prefix,
      geometry: geometryOfPlaced(withPrefix, request.fallbackBox, geometryOrigin),
      lead: mp(0),
      trail: mp(0),
      justified: stretches,
      stretch: stretches ? extra / Math.max(1, spaces) : 0,
      breakAfter: line.forced,
      textOrigin: mp(lineOrigin + alignmentShift),
    });
  }

  return clearOfPictures(lines, measured);
};
