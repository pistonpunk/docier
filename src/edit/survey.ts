import type { DocPos } from '../layout/index.js';
import { Paragraph, ParagraphProperties, createWElement } from '../model/index.js';
import { BUILTIN_STYLES } from '../model/styles/builtin.js';
import type { AreaHost } from './areas/support.js';
import type { RunMarks } from './inspect.js';
import { marksFrom } from './inspect.js';
import { paragraphTextOf } from './mutation.js';
import { isCollapsed, rangeAsDocRange } from './selection.js';
import type { EditSession } from './session.js';

export interface Heading {
  readonly text: string;
  readonly level: number;
  readonly pos: DocPos;
}

export interface TextCount {
  readonly words: number;
  readonly characters: number;
  readonly charactersWithoutSpaces: number;
  readonly paragraphs: number;
}

export interface StyleSummary {
  readonly id: string;
  readonly name: string;
  readonly look: RunMarks;
  readonly alignment: string;
  readonly beforePoints: number;
  readonly afterPoints: number;
  readonly used: boolean;
  readonly inDocument: boolean;
  readonly basedOn: string | undefined;
  readonly next: string | undefined;
}

const HEADING = /^heading ([1-9])$/i;

const headingLevelOf = (session: EditSession, styleId: string | undefined): number | undefined => {
  const name = styleId === undefined ? undefined : session.model.styles?.style(styleId)?.name;
  const level = Number(HEADING.exec(name ?? styleId?.replace(/^Heading/, 'heading ') ?? '')?.[1]);
  return Number.isInteger(level) ? level : undefined;
};

export const headingsOf = (session: EditSession): readonly Heading[] => {
  const body = session.index.stories[0];
  if (body === undefined) return [];
  return session.slots().flatMap((slot) => {
    if (slot.start < body.start || slot.start > body.end) return [];
    const own = ParagraphProperties.inOwner(slot.element);
    const outline = own.outlineLevel;
    const level = headingLevelOf(session, own.styleId) ?? (outline === undefined ? undefined : outline + 1);
    const text = paragraphTextOf(session.model, slot.element).trim();
    return level === undefined || level > 9 || text === '' ? [] : [{ text, level, pos: slot.start }];
  });
};

const WORD = /[\p{L}\p{N}]+(?:[-'’.,:/@][\p{L}\p{N}]+)*/gu;

export const countText = (host: AreaHost): TextCount => {
  const { session, selection } = host;
  const picked = isCollapsed(selection) ? undefined : rangeAsDocRange(selection);
  const body = session.index.stories[0];
  let words = 0;
  let characters = 0;
  let charactersWithoutSpaces = 0;
  let paragraphs = 0;
  for (const slot of session.slots()) {
    const range = picked ?? body;
    if (range === undefined || slot.textEnd < range.start || slot.start > range.end) continue;
    const text = paragraphTextOf(session.model, slot.element).slice(
      Math.max(0, range.start - slot.start),
      Math.max(0, range.end - slot.start),
    );
    if (text.trim() === '') continue;
    paragraphs += 1;
    characters += [...text].length;
    charactersWithoutSpaces += [...text.replace(/\s/g, '')].length;
    words += text.match(WORD)?.length ?? 0;
  }
  return { words, characters, charactersWithoutSpaces, paragraphs };
};

const ORDER: readonly string[] = [
  'Normal',
  'Title',
  'Subtitle',
  ...[1, 2, 3, 4, 5, 6].map((level) => `Heading${String(level)}`),
];

export const stylesOf = (session: EditSession): readonly StyleSummary[] => {
  const { model } = session;
  const { styles } = model;
  if (styles === undefined) return [];
  const used = new Set(
    session.slots().map((slot) => ParagraphProperties.inOwner(slot.element).styleId ?? 'Normal'),
  );
  const probe = session.slots()[0]?.element;
  if (probe === undefined) return [];
  const lookOfStyle = (styleId: string): Pick<StyleSummary, 'look' | 'alignment' | 'beforePoints' | 'afterPoints'> => {
    const element = createWElement(probe, 'p');
    ParagraphProperties.inOwner(element).styleId = styleId;
    const paragraph = Paragraph.of(model.context, element);
    const shape = model.resolveParagraphProperties(paragraph);
    return {
      look: marksFrom(model.resolveRunProperties(paragraph, undefined)),
      alignment: shape.justification ?? 'left',
      beforePoints: (shape.spacingBefore ?? 0) / 20,
      afterPoints: (shape.spacingAfter ?? 0) / 20,
    };
  };
  const plain = lookOfStyle('Normal');
  const own = styles.stylesOfType('paragraph').flatMap((style): readonly StyleSummary[] => {
    if (style.isHidden || (style.isSemiHidden && !used.has(style.styleId))) return [];
    const id = style.styleId;
    return [
      {
        id,
        name: style.name ?? id,
        ...lookOfStyle(id),
        used: used.has(id),
        inDocument: true,
        basedOn: style.basedOn,
        next: style.next,
      },
    ];
  });
  const missing = BUILTIN_STYLES.filter(
    (style) => style.type === 'paragraph' && styles.style(style.styleId) === undefined && ORDER.includes(style.styleId),
  ).map((style): StyleSummary => {
    const size = style.run?.find((child) => child.name === 'sz')?.attributes?.val;
    const child = (name: string): boolean =>
      style.run?.some((entry) => entry.name === name) === true;
    return {
      id: style.styleId,
      name: style.name,
      ...plain,
      look: {
        ...plain.look,
        bold: child('b'),
        italic: child('i'),
        sizeHalfPoints: size === undefined ? plain.look.sizeHalfPoints : Number(size),
      },
      used: false,
      inDocument: false,
      basedOn: style.basedOn,
      next: style.next,
    };
  });
  const rank = (entry: StyleSummary): number => {
    const at = ORDER.indexOf(entry.id);
    return at < 0 ? ORDER.length : at;
  };
  return [...own, ...missing].sort((a, b) => rank(a) - rank(b));
};

const MAX_FONT_SLOTS = 2000;

export const fontsOf = (session: EditSession): readonly string[] => {
  const families = new Set<string>();
  for (const paint of session.layout.paint.slice(0, MAX_FONT_SLOTS)) families.add(paint.requestedFamily);
  return [...families].sort((a, b) => a.localeCompare(b));
};
