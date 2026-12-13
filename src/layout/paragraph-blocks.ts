import type { Mp } from '../units/index.js';
import { mp } from '../units/index.js';
import { roundHalfEven } from '../units/index.js';
import type { LineBox, TextMeasurer } from '../measure/index.js';
import type { IngestedNumbering, IngestedParagraph } from './ingest.js';
import { symbolText } from './symbols.js';
import type { Atom, LeaderGlyph } from './atoms.js';
import { atomize } from './atoms.js';
import { NO_ANNOTATION } from '../model/index.js';
import type { MeasuredAtom, MeasureContext } from './intrinsic.js';
import { measureAtoms, nextTabStop } from './intrinsic.js';
import type { LaidLine, NumberingPlacement, SideBand } from './assembly.js';
import { assembleParagraph } from './assembly.js';
import type { DocumentGrid } from './sections.js';
import type { PlacedAtom } from './line-geometry.js';
import type { FontFace, FontResolver } from './fonts.js';
import type { PaintRegistry } from './paint.js';
import { Hasher } from './hash.js';
import type { LayoutCache } from './cache.js';
import type { LayoutDiagnostic } from './types.js';
import { docPos } from './types.js';
import type { PaginateBlock } from './paginate.js';

export interface PreparedCore {
  readonly atoms: readonly Atom[];
  readonly measured: readonly MeasuredAtom[];
  readonly numberPrefix: readonly MeasuredAtom[];
  readonly markBox: LineBox;
  readonly digest: string;
  readonly notes: readonly LayoutDiagnostic[];
  readonly floats: boolean;
  readonly noted: boolean;
  readonly lines: Map<string, readonly LaidLine[]>;
  widths: IntrinsicWidths | undefined;
}

export interface PreparedParagraph extends PreparedCore {
  readonly paragraph: IngestedParagraph;
  readonly core: PreparedCore;
}

export interface ParagraphPrepareContext {
  readonly measurer: TextMeasurer;
  readonly fonts: FontResolver;
  readonly paint: PaintRegistry;
  readonly hash: Hasher;
  readonly cache?: LayoutCache | undefined;
}

const MAX_CACHED_LINE_SETS = 4;

const NUMBER_ATOM_ID = -1;
const NUMBER_SPACE_ID = -2;

const prefixAtom = (
  numbering: IngestedNumbering,
  paragraph: IngestedParagraph,
  context: ParagraphPrepareContext,
  id: number,
  kind: 'word' | 'space',
  text: string,
): Atom | undefined => {
  if (text === '') return undefined;
  const { measurer } = context;
  const family = numbering.format.requestedFamily;
  const symbol = symbolText(family, text);
  const shown = symbol ?? text;
  const own = context.fonts.face(
    symbol === undefined ? numbering.format : { ...numbering.format, requestedFamily: measurer.fallbackFamily },
    paragraph.format.spacing,
  );
  const covered = measurer.clusters(own.family, shown, own).every((cluster) => cluster.glyph);
  const face =
    covered || own.family === measurer.fallbackFamily
      ? own
      : context.fonts.face(
          { ...numbering.format, requestedFamily: measurer.fallbackFamily },
          paragraph.format.spacing,
        );
  const clusters = measurer.clusters(face.family, shown, face);
  const units: number[] = [];
  const lengths: number[] = [];
  for (const cluster of clusters) {
    units.push(cluster.advance);
    lengths.push(cluster.text.length);
  }
  return {
    id,
    kind,
    text: shown,
    face,
    object: undefined,
    units,
    lengths,
    characterSpacing: numbering.format.characterSpacing,
    characterScale: numbering.format.characterScale,
    shift: face.shift,
    paint: context.paint.indexOf(numbering.format, face),
    suppressible: false,
    breakBefore: false,
    breakAfter: false,
    breakHyphen: false,
    forcedBreak: 'none',
    source: { start: docPos(0), end: docPos(0) },
    hyphen: undefined,
    level: 0,
    annotation: NO_ANNOTATION,
    noteId: undefined,
  };
};

const numberPrefixAtoms = (
  paragraph: IngestedParagraph,
  context: ParagraphPrepareContext,
): readonly Atom[] => {
  const numbering = paragraph.numbering;
  if (numbering === undefined) return [];
  const atoms: Atom[] = [];
  const text = prefixAtom(numbering, paragraph, context, NUMBER_ATOM_ID, 'word', numbering.text);
  if (text !== undefined) atoms.push(text);
  if (numbering.suffix === 'space' && text !== undefined) {
    const space = prefixAtom(numbering, paragraph, context, NUMBER_SPACE_ID, 'space', ' ');
    if (space !== undefined) atoms.push(space);
  }
  return atoms;
};

const hashAtom = (hasher: Hasher, atom: Atom): void => {
  hasher.field(atom.kind);
  hasher.field(atom.text);
  hasher.field(atom.face.family);
  hasher.field(atom.face.requestedFamily);
  hasher.field(atom.face.faceId);
  hasher.field(atom.face.size);
  hasher.field(atom.face.unitsPerEm);
  hasher.field(atom.face.metrics.ascent);
  hasher.field(atom.face.metrics.descent);
  hasher.field(atom.face.metrics.lineGap);
  hasher.field(atom.face.metrics.naturalHeight);
  hasher.field(atom.face.lineBox.height);
  hasher.field(atom.face.lineBox.aboveBaseline);
  hasher.field(atom.face.lineBox.belowBaseline);
  hasher.field(atom.shift);
  hasher.field(atom.characterSpacing);
  hasher.field(atom.characterScale);
  hasher.field(atom.paint);
  hasher.field(atom.source.start);
  hasher.field(atom.source.end);
  for (const unit of atom.units) hasher.field(unit);
  for (const unit of atom.hyphen?.units ?? []) hasher.field(unit);
  hasher.field(atom.object?.relationshipId);
  hasher.field(atom.object?.width);
  hasher.field(atom.object?.height);
  hasher.field(atom.object?.crop?.x);
  hasher.field(atom.object?.crop?.y);
  hasher.field(atom.object?.crop?.width);
  hasher.field(atom.object?.crop?.height);
  hasher.field(atom.object?.rotationMilliDegrees);
  const anchor = atom.object?.anchor;
  if (anchor === undefined) return;
  hasher.field(anchor.x);
  hasher.field(anchor.y);
  hasher.field(anchor.alignX);
  hasher.field(anchor.alignY);
  hasher.field(anchor.horizontal);
  hasher.field(anchor.vertical);
  hasher.field(anchor.wrap);
  hasher.field(anchor.gap);
  hasher.field(String(anchor.behind));
};

const LEADER_CHARACTERS: Readonly<Record<string, string>> = {
  dot: '.',
  hyphen: '-',
  underscore: '_',
  heavy: '_',
  middleDot: '\u00b7',
};

const leaderGlyphs = (
  measurer: TextMeasurer,
  face: FontFace,
): Readonly<Record<string, LeaderGlyph>> => {
  const out: Record<string, LeaderGlyph> = {};
  for (const [name, character] of Object.entries(LEADER_CHARACTERS)) {
    const advance =
      measurer.clusters(face.family, character, { bold: face.bold, italic: face.italic })[0]
        ?.advance ?? 0;
    if (advance > 0) out[name] = { character, advance };
  }
  return out;
};

const numberPlacement = (
  prepared: PreparedParagraph,
  contentX: Mp,
  context: MeasureContext,
): NumberingPlacement | undefined => {
  const numbering = prepared.paragraph.numbering;
  const text = prepared.numberPrefix[0];
  if (numbering === undefined || text === undefined) return undefined;
  const format = prepared.paragraph.format;
  const origin = mp(contentX + format.indentStart);
  const areaStart = mp(origin + format.firstLine);
  const areaWidth = mp(origin - areaStart);
  let x: Mp;
  switch (numbering.justification) {
    case 'right':
      x = mp(origin - text.width);
      break;
    case 'center':
      x = mp(areaStart + roundHalfEven((areaWidth - text.width) / 2));
      break;
    default:
      x = areaStart;
  }
  const placed: PlacedAtom[] = [{ measured: text, x, width: text.width }];
  let end = mp(x + text.width);
  const space = prepared.numberPrefix[1];
  if (numbering.suffix === 'space' && space !== undefined) {
    placed.push({ measured: space, x: end, width: space.width });
    end = mp(end + space.width);
  } else if (numbering.suffix === 'tab') {
    end = origin > end ? origin : nextTabStop(end, context).position;
  }
  return { prefix: placed, textStart: end };
};

const prepareCore = (
  paragraph: IngestedParagraph,
  context: ParagraphPrepareContext,
): PreparedCore => {
  const { measurer, fonts, paint } = context;
  const hash = new Hasher();
  const spacing = paragraph.format.spacing;
  const atoms = atomize(paragraph, {
    measurer,
    faceOf: (format) => fonts.face(format, spacing),
    paintOf: (format, face) => paint.indexOf(format, face),
  }).atoms;
  const withLeaders = atoms.map((atom) =>
    atom.kind === 'tab' ? { ...atom, leaders: leaderGlyphs(measurer, atom.face) } : atom,
  );
  const markBox = fonts.face(paragraph.markFormat, spacing).lineBox;
  const format = paragraph.format;
  hash.field(paragraph.paragraphGroup);
  hash.field(format.justification);
  hash.field(format.direction);
  hash.field(format.indentStart);
  hash.field(format.indentEnd);
  hash.field(format.firstLine);
  hash.field(format.spacing.rule);
  hash.field(format.spacing.rule === 'auto' ? format.spacing.multiple240 : format.spacing.height);
  hash.field(format.spaceBefore);
  hash.field(format.spaceAfter);
  hash.field(format.spaceBeforeLines);
  hash.field(format.spaceAfterLines);
  hash.field(format.keepNext);
  hash.field(format.keepLines);
  hash.field(format.pageBreakBefore);
  hash.field(format.widowControl);
  hash.field(format.contextualSpacing);
  for (const stop of format.tabStops) {
    hash.field(stop.position);
    hash.field(stop.alignment);
    hash.field(stop.leader);
  }
  hash.field(format.borders.top?.style);
  hash.field(format.borders.top?.width);
  hash.field(format.borders.top?.color);
  hash.field(format.borders.top?.space);
  hash.field(format.borders.right?.style);
  hash.field(format.borders.right?.width);
  hash.field(format.borders.right?.color);
  hash.field(format.borders.right?.space);
  hash.field(format.borders.bottom?.style);
  hash.field(format.borders.bottom?.width);
  hash.field(format.borders.bottom?.color);
  hash.field(format.borders.bottom?.space);
  hash.field(format.borders.left?.style);
  hash.field(format.borders.left?.width);
  hash.field(format.borders.left?.color);
  hash.field(format.borders.left?.space);
  hash.field(format.shading?.fill);
  hash.field(format.shading?.pattern);
  hash.field(format.shading?.color);
  hash.field(markBox.height);
  hash.field(markBox.aboveBaseline);
  hash.field(markBox.belowBaseline);
  const numbering = paragraph.numbering;
  hash.field(numbering?.text);
  hash.field(numbering?.suffix);
  hash.field(numbering?.justification);
  const prefix = numberPrefixAtoms(paragraph, context);
  for (const atom of atoms) hashAtom(hash, atom);
  for (const atom of prefix) hashAtom(hash, atom);
  return {
    atoms,
    measured: measureAtoms(withLeaders),
    numberPrefix: measureAtoms(prefix),
    markBox,
    digest: hash.digest(),
    notes: [],
    floats: atoms.some((atom) => atom.object?.anchor !== undefined),
    noted: atoms.some((atom) => atom.noteId !== undefined),
    lines: new Map(),
    widths: undefined,
  };
};

const numberingKeyOf = (paragraph: IngestedParagraph): string => paragraph.numbering?.text ?? '';

const coreOf = (paragraph: IngestedParagraph, context: ParagraphPrepareContext): PreparedCore => {
  const cache = context.cache;
  const source = paragraph.source;
  if (cache === undefined || source === undefined) return prepareCore(paragraph, context);
  const numbering = numberingKeyOf(paragraph);
  const known = cache.cores.get(source);
  if (known !== undefined && known.numbering === numbering) {
    context.fonts.replay(known.core.notes);
    return known.core;
  }
  const collected = context.fonts.collect(() => prepareCore(paragraph, context));
  const core: PreparedCore = { ...collected.value, notes: collected.notes };
  cache.cores.set(source, { numbering, core });
  return core;
};

export const prepareParagraph = (
  paragraph: IngestedParagraph,
  context: ParagraphPrepareContext,
): PreparedParagraph => {
  const core = coreOf(paragraph, context);
  context.hash.field(paragraph.index);
  context.hash.field(paragraph.docStart);
  context.hash.field(paragraph.docEnd);
  context.hash.field(core.digest);
  return {
    paragraph,
    core,
    atoms: core.atoms,
    measured: core.measured,
    numberPrefix: core.numberPrefix,
    markBox: core.markBox,
    digest: core.digest,
    notes: core.notes,
    floats: core.floats,
    noted: core.noted,
    lines: core.lines,
    widths: undefined,
  };
};

export const prepareParagraphs = (
  paragraphs: readonly IngestedParagraph[],
  context: ParagraphPrepareContext,
): readonly PreparedParagraph[] =>
  paragraphs.map((paragraph) => prepareParagraph(paragraph, context));

export interface ParagraphWidths {
  get(index: number): IntrinsicWidths | undefined;
}

export const widthsOfPrepared = (prepared: PreparedParagraph): IntrinsicWidths => {
  const core = prepared.core;
  const known = core.widths;
  if (known !== undefined) return known;
  const created = intrinsicWidths([...core.numberPrefix, ...core.measured]);
  core.widths = created;
  return created;
};

export interface IntrinsicWidths {
  readonly min: Mp;
  readonly preferred: Mp;
}

export const intrinsicWidths = (measured: readonly MeasuredAtom[]): IntrinsicWidths => {
  let preferred = 0;
  let min = 0;
  for (const item of measured) {
    if (item.positionDependent) continue;
    if (item.atom.suppressible) continue;
    preferred += item.width;
    if (item.width > min) min = item.width;
  }
  return { min: mp(min), preferred: mp(preferred) };
};

export interface ParagraphBlockContext {
  readonly defaultTabStop: Mp;
  readonly documentGrid?: DocumentGrid | undefined;
}

const snapAtomsToGrid = (
  measured: readonly MeasuredAtom[],
  pitch: Mp,
): readonly MeasuredAtom[] => {
  const step = pitch as number;
  if (step <= 0) return measured;
  const out: MeasuredAtom[] = [];
  let index = 0;
  while (index < measured.length) {
    const item = measured[index];
    if (item === undefined) break;
    if (item.positionDependent) {
      out.push(item);
      index += 1;
      continue;
    }
    const eastAsian = isEastAsian(item.atom.text);
    if (eastAsian && !item.positionDependent) {
      const count = [...item.atom.text].length;
      if (count > 0) {
        const offsets: Mp[] = [];
        for (let at = 0; at <= count; at += 1) offsets.push(mp(step * at));
        out.push({ ...item, offsets, width: mp(step * count) });
        index += 1;
        continue;
      }
    }
    let group = 1;
    if (!eastAsian) {
      while (index + group < measured.length) {
        const next = measured[index + group];
        if (next === undefined || next.positionDependent || isEastAsian(next.atom.text)) break;
        group += 1;
      }
    }
    const slice = measured.slice(index, index + group);
    const total = slice.reduce((sum, entry) => sum + (entry.width as number), 0);
    const snapped = Math.max(step, Math.ceil(total / step) * step);
    const lead = eastAsian ? 0 : mp((snapped - total) / 2);
    const trailing = mp(snapped - total - (lead as number));
    slice.forEach((entry, at) => {
      const first = at === 0;
      const last = at === slice.length - 1;
      out.push({
        ...entry,
        offsets: first
          ? entry.offsets.map((value) => mp((value as number) + (lead as number)))
          : entry.offsets,
        width: mp(
          (entry.width as number) + (first ? (lead as number) : 0) + (last ? (trailing as number) : 0),
        ),
      });
    });
    index += group;
  }
  return out;
};

const EAST_ASIAN = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;

const isEastAsian = (text: string): boolean => EAST_ASIAN.test(text);

const snapToGrid = (line: LaidLine, pitch: Mp): LaidLine => {
  const height = line.geometry.height as number;
  const step = pitch as number;
  if (step <= 0 || height <= 0) return line;
  const snapped = Math.ceil(height / step) * step;
  if (snapped === height) return line;
  const extra = snapped - height;
  return {
    ...line,
    geometry: {
      ...line.geometry,
      height: mp(snapped),
      belowBaseline: mp((line.geometry.belowBaseline as number) + extra),
    },
  };
};

export const buildParagraphBlock = (
  prepared: PreparedParagraph,
  contentX: Mp,
  contentWidth: Mp,
  context: ParagraphBlockContext,
  externalBands?: readonly SideBand[] | undefined,
): PaginateBlock => {
  const paragraph = prepared.paragraph;
  const format = paragraph.format;
  const grid = context.documentGrid;
  const assemble = (): readonly LaidLine[] => {
    const measureContext: MeasureContext = {
      tabOrigin: contentX,
      tabStops: format.tabStops,
      defaultTabStop: context.defaultTabStop,
    };
    const measured =
      grid?.charPitch === undefined
        ? prepared.measured
        : snapAtomsToGrid(prepared.measured, grid.charPitch);
    const lines = assembleParagraph({
      measured,
      format,
      fallbackBox: prepared.markBox,
      context: measureContext,
      numbering: numberPlacement(prepared, contentX, measureContext),
      contentX,
      contentWidth,
      externalBands,
    });
    return grid === undefined ? lines : lines.map((line) => snapToGrid(line, grid.linePitch));
  };
  let finalLines: readonly LaidLine[];
  if (externalBands !== undefined) {
    finalLines = assemble();
  } else {
    const key = `${contentX}|${contentWidth}|${context.defaultTabStop}|${
      grid === undefined ? '' : `${grid.linePitch}/${grid.charPitch ?? ''}`
    }`;
    const known = prepared.lines.get(key);
    if (known === undefined) {
      finalLines = assemble();
      if (prepared.lines.size >= MAX_CACHED_LINE_SETS) prepared.lines.clear();
      prepared.lines.set(key, finalLines);
    } else {
      finalLines = known;
    }
  }
  return {
    index: paragraph.index,
    format,
    paragraphGroup: paragraph.paragraphGroup,
    lines: finalLines,
    docRange: { start: paragraph.docStart, end: paragraph.docEnd },
    lineHeight: prepared.markBox.height,
    originX: contentX,
  };
};

export const lineHeightsOf = (block: PaginateBlock): readonly Mp[] =>
  block.lines.map((line) => line.geometry.height);

export const blockContentHeight = (block: PaginateBlock): Mp => {
  let total = 0;
  for (const line of block.lines) total += line.geometry.height;
  return mp(total);
};
