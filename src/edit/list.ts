import type { XmlElement } from '../ooxml/xml/index.js';
import { cloneNode, removeChild } from '../ooxml/xml/tree.js';
import type {
  AbstractNumbering,
  DocumentModel,
  NumberFormat,
  NumberingInstance,
} from '../model/index.js';
import {
  MAX_NUMBERING_LEVEL,
  Paragraph,
  ParagraphProperties,
  createWElement,
  ensureOrderedChild,
  findOrderedChild,
  insertOrdered,
  integerFrom,
  setWAttr,
  wAttr,
} from '../model/index.js';
import { twip } from '../units/index.js';

export type ListKind = 'bullet' | 'number' | 'multilevel';

export type ListLevelAlignment = 'left' | 'center' | 'right';
export type ListLevelSuffix = 'tab' | 'space' | 'nothing';

interface BuiltinLevel {
  readonly format: NumberFormat;
  readonly text: string;
  readonly font?: string | undefined;
  readonly legal?: boolean | undefined;
}

export interface ListPreset {
  readonly id: string;
  readonly kind: ListKind;
  readonly sample: readonly string[];
  readonly level: (level: number) => BuiltinLevel;
}

const SYMBOL = 'Symbol';
const COURIER = 'Courier New';
const WINGDINGS = 'Wingdings';

const DISC: BuiltinLevel = { format: 'bullet', text: '\uf0b7', font: SYMBOL };
const CIRCLE: BuiltinLevel = { format: 'bullet', text: 'o', font: COURIER };
const SQUARE: BuiltinLevel = { format: 'bullet', text: '\uf0a7', font: WINGDINGS };

const glyph = (text: string): BuiltinLevel => ({ format: 'bullet', text });

const cycling =
  (entries: readonly BuiltinLevel[]) =>
  (level: number): BuiltinLevel =>
    entries[level % entries.length] ?? DISC;

const numbered = (formats: readonly NumberFormat[], suffix: string) =>
  (level: number): BuiltinLevel => ({
    format: formats[level % formats.length] ?? 'decimal',
    text: `%${String(level + 1)}${suffix}`,
  });

const legal = (level: number): BuiltinLevel => ({
  format: 'decimal',
  text: `${Array.from({ length: level + 1 }, (_value, at) => `%${String(at + 1)}`).join('.')}.`,
  legal: true,
});

const preset = (
  id: string,
  kind: ListKind,
  sample: readonly string[],
  level: (level: number) => BuiltinLevel,
): ListPreset => ({ id, kind, sample, level });

export const LIST_PRESETS: readonly ListPreset[] = [
  preset('disc', 'bullet', ['●', '○', '■'], cycling([DISC, CIRCLE, SQUARE])),
  preset('circle', 'bullet', ['○', '■', '●'], cycling([CIRCLE, SQUARE, DISC])),
  preset('square', 'bullet', ['■', '●', '○'], cycling([SQUARE, DISC, CIRCLE])),
  preset('dash', 'bullet', ['–', '–', '–'], cycling([glyph('–')])),
  preset('arrow', 'bullet', ['→', '●', '○'], cycling([glyph('→'), DISC, CIRCLE])),
  preset('check', 'bullet', ['✓', '●', '○'], cycling([glyph('✓'), DISC, CIRCLE])),
  preset('box', 'bullet', ['☐', '☐', '☐'], cycling([glyph('☐')])),
  preset('decimal', 'number', ['1.', 'a.', 'i.'], numbered(['decimal', 'lowerLetter', 'lowerRoman'], '.')),
  preset('decimalParen', 'number', ['1)', 'a)', 'i)'], numbered(['decimal', 'lowerLetter', 'lowerRoman'], ')')),
  preset('lowerLetter', 'number', ['a)', 'i)', '1)'], numbered(['lowerLetter', 'lowerRoman', 'decimal'], ')')),
  preset('lowerLetterDot', 'number', ['a.', 'i.', '1.'], numbered(['lowerLetter', 'lowerRoman', 'decimal'], '.')),
  preset('upperLetter', 'number', ['A.', '1.', 'a.'], numbered(['upperLetter', 'decimal', 'lowerLetter'], '.')),
  preset('upperRoman', 'number', ['I.', 'A.', '1.'], numbered(['upperRoman', 'upperLetter', 'decimal'], '.')),
  preset('lowerRoman', 'number', ['i.', 'a.', '1.'], numbered(['lowerRoman', 'lowerLetter', 'decimal'], '.')),
  preset('legal', 'multilevel', ['1.', '1.1.', '1.1.1.'], legal),
];

const DEFAULT_PRESET: Readonly<Record<ListKind, string>> = {
  bullet: 'disc',
  number: 'decimal',
  multilevel: 'legal',
};

export const listPreset = (id: string): ListPreset | undefined =>
  LIST_PRESETS.find((entry) => entry.id === id);

const presetOf = (kind: ListKind, id?: string): ListPreset => {
  const wanted = listPreset(id ?? DEFAULT_PRESET[kind]) ?? listPreset(DEFAULT_PRESET[kind]);
  if (wanted === undefined) throw new Error(`no list preset for ${kind}`);
  return wanted;
};

const bulletLevel = cycling([DISC, CIRCLE, SQUARE]);

const LEVEL_COUNT = 9;

export const NUMBER_FORMATS: Readonly<Record<string, NumberFormat>> = {
  decimal: 'decimal',
  decimalZero: 'decimalZero',
  upperRoman: 'upperRoman',
  lowerRoman: 'lowerRoman',
  upperLetter: 'upperLetter',
  lowerLetter: 'lowerLetter',
  ordinal: 'ordinal',
  cardinalText: 'cardinalText',
  ordinalText: 'ordinalText',
  none: 'none',
  bullet: 'bullet',
};

export const numberFormatFor = (name: string | undefined): NumberFormat | undefined =>
  name === undefined ? undefined : NUMBER_FORMATS[name];

const LEVEL_STEP = 720;
const LEVEL_HANGING = 360;
const MAX_START = 32767;
const MAX_NUM_ID = 2147483647;

const levelIndent = (level: number): number => LEVEL_STEP * (level + 1);

const hangingOf = (spec: BuiltinLevel, level: number): number =>
  spec.legal === true ? Math.min(levelIndent(level), LEVEL_HANGING + 180 * level) : LEVEL_HANGING;

const clampLevel = (level: number): number =>
  level < 0 ? 0 : level > MAX_NUMBERING_LEVEL ? MAX_NUMBERING_LEVEL : level;

const numberingPropertiesOf = (element: XmlElement): ParagraphProperties =>
  ParagraphProperties.inOwner(element);

const abstractOf = (
  model: DocumentModel,
  instance: NumberingInstance,
): AbstractNumbering | undefined => {
  const id = instance.abstractNumId;
  if (id === undefined) return undefined;
  return model.numbering?.abstractNumbering(id);
};

const instanceAbstractOf = (
  model: DocumentModel,
  instance: NumberingInstance,
  level: number,
): XmlElement | undefined => {
  const abstract = abstractOf(model, instance);
  if (abstract === undefined) return undefined;
  return abstract.level(level)?.element;
};

const hashOf = (keys: readonly string[]): number => {
  let hash = 0x811c9dc5;
  for (const key of keys) {
    for (let index = 0; index < key.length; index += 1) {
      hash ^= key.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash >>> 0;
};

const nsidHex = (value: number): string => value.toString(16).padStart(8, '0');

const setLevelValue = (level: XmlElement, localName: string, value: string): XmlElement => {
  const child = ensureOrderedChild(level, localName);
  setWAttr(child, 'val', value);
  return child;
};

const setAbstractValue = (abstract: XmlElement, localName: string, value: string): void => {
  setWAttr(ensureOrderedChild(abstract, localName), 'val', value);
};

const setLevelIndent = (level: XmlElement, left: number, hanging: number): void => {
  const properties = ensureOrderedChild(level, 'pPr');
  const indent = ensureOrderedChild(properties, 'ind');
  setWAttr(indent, 'left', String(left));
  setWAttr(indent, 'hanging', String(hanging));
};

const setLevelFont = (level: XmlElement, font: string): void => {
  const fonts = ensureOrderedChild(ensureOrderedChild(level, 'rPr'), 'rFonts');
  setWAttr(fonts, 'ascii', font);
  setWAttr(fonts, 'hAnsi', font);
  setWAttr(fonts, 'hint', 'default');
};

const levelIsBullet = (level: XmlElement): boolean =>
  wAttr(ensureOrderedChild(level, 'numFmt'), 'val') === 'bullet';

const dropLevelFont = (level: XmlElement): void => {
  const properties = findOrderedChild(level, 'rPr');
  const fonts = properties === undefined ? undefined : findOrderedChild(properties, 'rFonts');
  if (properties !== undefined && fonts !== undefined) removeChild(properties, fonts);
};

const writeLevel = (element: XmlElement, spec: BuiltinLevel): void => {
  setLevelValue(element, 'numFmt', spec.format);
  setLevelValue(element, 'lvlText', spec.text);
  setLevelValue(element, 'suff', 'tab');
  if (spec.font === undefined) dropLevelFont(element);
  else setLevelFont(element, spec.font);
};

const buildLevel = (abstract: XmlElement, level: number, spec: BuiltinLevel): void => {
  const element = createWElement(abstract, 'lvl');
  setWAttr(element, 'ilvl', String(level));
  insertOrdered(abstract, element);
  setLevelValue(element, 'start', '1');
  writeLevel(element, spec);
  setLevelValue(element, 'lvlJc', 'left');
  setLevelIndent(element, levelIndent(level), hangingOf(spec, level));
};

const reshapeLevel = (copy: XmlElement, level: number, bullet: boolean, outline: boolean): void => {
  setWAttr(copy, 'ilvl', String(level));
  const spec = bullet
    ? bulletLevel(level)
    : outline
      ? legal(level)
      : presetOf('number').level(level);
  writeLevel(copy, spec);
  setLevelIndent(copy, levelIndent(level), hangingOf(spec, level));
};

const isOutline = (abstract: AbstractNumbering): boolean => {
  const second = abstract.level(1)?.levelText;
  if (second === undefined) return abstract.multiLevelType === 'multilevel';
  return second.includes('%1') && second.includes('%2');
};

export const ensureLevel = (
  model: DocumentModel,
  instance: NumberingInstance,
  level: number,
): XmlElement | undefined => {
  const abstract = abstractOf(model, instance);
  if (abstract === undefined) return undefined;
  const wanted = clampLevel(level);
  const existing = abstract.level(wanted)?.element;
  if (existing !== undefined) return existing;
  const elements = abstract.levelElements();
  const source = elements[elements.length - 1];
  if (source === undefined) return undefined;
  const bullet = levelIsBullet(source);
  const outline = isOutline(abstract);
  for (let present = elements.length; present <= wanted; present += 1) {
    const copy = cloneNode(source) as XmlElement;
    reshapeLevel(copy, present, bullet, outline);
    insertOrdered(abstract.element, copy);
  }
  if (abstract.multiLevelType === 'singleLevel') {
    setAbstractValue(abstract.element, 'multiLevelType', 'hybridMultilevel');
  }
  return abstract.level(wanted)?.element;
};

const multiLevelTypeOf = (kind: ListKind): string =>
  kind === 'multilevel' ? 'multilevel' : 'hybridMultilevel';

const createList = (model: DocumentModel, wanted: ListPreset): NumberingInstance => {
  const numbering = model.ensureNumbering();
  const abstract = numbering.createAbstractNumbering();
  const taken = new Set(numbering.abstractNumbers().map((entry) => entry.nsid ?? ''));
  let salt = 0;
  let nsid = nsidHex(hashOf([wanted.id]));
  while (taken.has(nsid)) {
    salt += 1;
    nsid = nsidHex(hashOf([wanted.id, String(salt)]));
  }
  setAbstractValue(abstract.element, 'nsid', nsid);
  setAbstractValue(abstract.element, 'multiLevelType', multiLevelTypeOf(wanted.kind));
  for (let level = 0; level < LEVEL_COUNT; level += 1) {
    buildLevel(abstract.element, level, wanted.level(level));
  }
  return numbering.createInstance(abstract.abstractNumId);
};

const instanceAt = (
  model: DocumentModel,
  element: XmlElement | undefined,
): NumberingInstance | undefined => {
  if (element === undefined) return undefined;
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  return context === undefined ? undefined : model.numbering?.instance(context.numId);
};

export const listKindAt = (model: DocumentModel, element: XmlElement): ListKind | undefined => {
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  if (context === undefined) return undefined;
  const instance = model.numbering?.instance(context.numId);
  if (instance === undefined) return undefined;
  const abstract = abstractOf(model, instance);
  if (abstract === undefined) return undefined;
  const level = abstract.level(context.ilvl);
  if (level === undefined) return undefined;
  if (level.isBullet) return 'bullet';
  return isOutline(abstract) ? 'multilevel' : 'number';
};

const presetLevelMatches = (
  model: DocumentModel,
  instance: NumberingInstance,
  wanted: ListPreset,
  level: number,
): boolean => {
  const found = abstractOf(model, instance)?.level(level);
  if (found === undefined) return false;
  const spec = wanted.level(level);
  return found.numFormat === spec.format && found.levelText === spec.text;
};

export interface ListLevelState {
  readonly level: number;
  readonly format: string;
  readonly text: string;
  readonly start: number;
  readonly indentTwips: number;
}

export const listLevelStateAt = (model: DocumentModel, element: XmlElement): ListLevelState | undefined => {
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  const instance = instanceAt(model, element);
  const found =
    context === undefined || instance === undefined
      ? undefined
      : abstractOf(model, instance)?.level(context.ilvl);
  if (context === undefined || found === undefined) return undefined;
  return {
    level: context.ilvl,
    format: found.numFormat ?? 'decimal',
    text: found.levelText ?? '',
    start: found.start,
    indentTwips: found.paragraphProperties?.indentation.left ?? 0,
  };
};

export const listPresetAt = (model: DocumentModel, element: XmlElement): string | undefined => {
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  const instance = instanceAt(model, element);
  if (context === undefined || instance === undefined) return undefined;
  const kind = listKindAt(model, element);
  return LIST_PRESETS.find(
    (entry) =>
      entry.kind === kind &&
      presetLevelMatches(model, instance, entry, context.ilvl) &&
      presetLevelMatches(model, instance, entry, context.ilvl === 0 ? 1 : 0),
  )?.id;
};

export interface ListNeighbours {
  readonly before?: XmlElement | undefined;
  readonly after?: XmlElement | undefined;
}

export interface ApplyListRequest extends ListNeighbours {
  readonly kind: ListKind;
  readonly preset?: string | undefined;
}

const dropIndent = (element: XmlElement): void => {
  const indentation = numberingPropertiesOf(element).indentation;
  indentation.left = undefined;
  indentation.firstLine = undefined;
  indentation.hanging = undefined;
};

export const applyList = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  request: ApplyListRequest,
): boolean => {
  const { kind } = request;
  const joinable = (element: XmlElement | undefined): NumberingInstance | undefined => {
    if (element === undefined || listKindAt(model, element) !== kind) return undefined;
    const wanted = request.preset;
    if (wanted !== undefined && listPresetAt(model, element) !== wanted) return undefined;
    return instanceAt(model, element);
  };
  const pending = elements.filter(
    (element) => request.preset !== undefined || listKindAt(model, element) !== kind,
  );
  if (pending.length === 0) return false;
  const inside = elements.filter((element) => !pending.includes(element));
  const instance =
    joinable(request.before) ??
    inside.map(joinable).find((entry) => entry !== undefined) ??
    joinable(request.after) ??
    createList(model, presetOf(kind, request.preset));
  for (const element of pending) {
    const numbering = numberingPropertiesOf(element).numbering;
    const listed = listKindAt(model, element) !== undefined;
    const level = clampLevel(listed ? listLevelOf(model, element) : (numbering.level ?? 0));
    ensureLevel(model, instance, level);
    if (!listed) dropIndent(element);
    numbering.numId = instance.numId;
    numbering.level = level;
  }
  return true;
};

const isolated = (model: DocumentModel, instance: NumberingInstance): AbstractNumbering | undefined => {
  const numbering = model.numbering;
  const abstract = abstractOf(model, instance);
  if (numbering === undefined || abstract === undefined) return abstract;
  const shared = numbering
    .instances()
    .some((entry) => entry !== instance && entry.abstractNumId === abstract.abstractNumId);
  if (!shared) return abstract;
  const copy = numbering.createAbstractNumbering();
  setAbstractValue(
    copy.element,
    'nsid',
    nsidHex(hashOf([abstract.nsid ?? '', String(copy.abstractNumId)])),
  );
  setAbstractValue(copy.element, 'multiLevelType', abstract.multiLevelType ?? 'hybridMultilevel');
  for (const level of abstract.levelElements()) {
    insertOrdered(copy.element, cloneNode(level) as XmlElement);
  }
  instance.abstractNumId = copy.abstractNumId;
  return copy;
};

export const restyleList = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  presetId: string,
): boolean => {
  const wanted = listPreset(presetId);
  if (wanted === undefined) return false;
  const seen = new Set<NumberingInstance>();
  for (const element of elements) {
    const instance = instanceAt(model, element);
    if (instance === undefined || seen.has(instance)) continue;
    seen.add(instance);
    const abstract = isolated(model, instance);
    if (abstract === undefined) continue;
    setAbstractValue(abstract.element, 'multiLevelType', multiLevelTypeOf(wanted.kind));
    ensureLevel(model, instance, LEVEL_COUNT - 1);
    abstract.levelElements().forEach((level, at) => {
      const spec = wanted.level(at);
      writeLevel(level, spec);
      const indent = ensureOrderedChild(ensureOrderedChild(level, 'pPr'), 'ind');
      setWAttr(indent, 'hanging', String(hangingOf(spec, at)));
    });
  }
  return seen.size > 0;
};

export const removeList = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  indent: 'keep' | 'clear' = 'keep',
): boolean => {
  const pending = elements.flatMap((element) => {
    if (model.numberingFor(numberingPropertiesOf(element).element) === undefined) return [];
    const left = model
      .resolveParagraphProperties(Paragraph.of(model.context, element))
      .integer('ind', 'left');
    return [{ element, left }];
  });
  for (const { element, left } of pending) {
    const properties = numberingPropertiesOf(element);
    if (properties.numbering.element !== undefined) properties.numbering.remove();
    if (model.numberingFor(properties.element) !== undefined) properties.numbering.numId = 0;
    if (indent === 'clear') dropIndent(element);
    else if (left !== undefined && left > 0) properties.indentation.left = twip(left);
  }
  return pending.length > 0;
};

export interface ListLevelRequest {
  readonly level?: number | undefined;
  readonly delta?: number | undefined;
}

export const setListLevel = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  request: ListLevelRequest,
): boolean => {
  let changed = false;
  for (const element of elements) {
    const properties = numberingPropertiesOf(element);
    const context = model.numberingFor(properties.element);
    if (context === undefined) continue;
    const instance = model.numbering?.instance(context.numId);
    if (instance === undefined) continue;
    const current = clampLevel(context.ilvl);
    const wanted = clampLevel(request.level ?? current + (request.delta ?? 0));
    if (wanted === current) continue;
    if (ensureLevel(model, instance, wanted) === undefined) continue;
    const indentation = properties.indentation;
    const direct = indentation.left as number | undefined;
    properties.numbering.level = wanted;
    if (direct !== undefined) {
      indentation.left = twip(Math.max(0, direct + levelIndent(wanted) - levelIndent(current)));
    }
    changed = true;
  }
  return changed;
};

const membersFrom = (
  model: DocumentModel,
  scope: readonly XmlElement[],
  first: XmlElement,
  numId: number,
): readonly XmlElement[] =>
  scope
    .slice(Math.max(0, scope.indexOf(first)))
    .filter(
      (element) => model.numberingFor(numberingPropertiesOf(element).element)?.numId === numId,
    );

const moveToInstance = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  numId: number,
): void => {
  for (const element of elements) {
    const level = listLevelOf(model, element);
    const numbering = numberingPropertiesOf(element).numbering;
    numbering.numId = numId;
    numbering.level = level;
  }
};

export const restartList = (
  model: DocumentModel,
  scope: readonly XmlElement[],
  first: XmlElement,
  value: number,
): boolean => {
  if (!Number.isInteger(value) || value < 0 || value > MAX_START) return false;
  const numbering = model.numbering;
  const instance = instanceAt(model, first);
  if (numbering === undefined || instance === undefined) return false;
  const abstractNumId = instance.abstractNumId;
  if (abstractNumId === undefined || numbering.maxNumId >= MAX_NUM_ID) return false;
  const level = listLevelOf(model, first);
  const members = membersFrom(model, scope, first, instance.numId);
  const fresh = numbering.createInstance(abstractNumId);
  const override = fresh.ensureOverride(level);
  setWAttr(ensureOrderedChild(override, 'startOverride'), 'val', String(value));
  moveToInstance(model, members, fresh.numId);
  return true;
};

export const previousList = (
  model: DocumentModel,
  scope: readonly XmlElement[],
  first: XmlElement,
): NumberingInstance | undefined => {
  const own = instanceAt(model, first);
  const kind = listKindAt(model, first);
  if (own === undefined || kind === undefined) return undefined;
  for (let at = scope.indexOf(first) - 1; at >= 0; at -= 1) {
    const element = scope[at];
    if (element === undefined || listKindAt(model, element) !== kind) continue;
    const found = instanceAt(model, element);
    if (found !== undefined && found !== own) return found;
  }
  return undefined;
};

export const continueList = (
  model: DocumentModel,
  scope: readonly XmlElement[],
  first: XmlElement,
): boolean => {
  const own = instanceAt(model, first);
  const earlier = previousList(model, scope, first);
  if (own === undefined || earlier === undefined) return false;
  const members = membersFrom(model, scope, first, own.numId);
  for (const element of members) ensureLevel(model, earlier, listLevelOf(model, element));
  moveToInstance(model, members, earlier.numId);
  return true;
};

export interface ListFormatRequest {
  readonly level?: number | undefined;
  readonly format?: string | undefined;
  readonly prefix?: string | undefined;
  readonly suffix?: string | undefined;
  readonly start?: number | undefined;
  readonly font?: string | undefined;
  readonly alignment?: ListLevelAlignment | undefined;
  readonly suff?: ListLevelSuffix | undefined;
  readonly indentTwips?: number | undefined;
}

const levelTextFor = (level: XmlElement, request: ListFormatRequest, target: number): string => {
  const placeholder = `%${String(target + 1)}`;
  const current = wAttr(ensureOrderedChild(level, 'lvlText'), 'val') ?? placeholder;
  const at = current.indexOf(placeholder);
  const prefix = request.prefix ?? (at < 0 ? '' : current.slice(0, at));
  const suffix = request.suffix ?? (at < 0 ? '' : current.slice(at + placeholder.length));
  return `${prefix}${placeholder}${suffix}`;
};

const setLevelStart = (level: XmlElement, value: number): boolean => {
  const start = ensureOrderedChild(level, 'start');
  if (integerFrom(wAttr(start, 'val')) === value) return false;
  setWAttr(start, 'val', String(value));
  return true;
};

const setLevelWord = (level: XmlElement, localName: string, value: string): boolean => {
  const child = ensureOrderedChild(level, localName);
  if (wAttr(child, 'val') === value) return false;
  setWAttr(child, 'val', value);
  return true;
};

export const setListFormat = (
  model: DocumentModel,
  elements: readonly XmlElement[],
  request: ListFormatRequest,
): boolean => {
  const numbering = model.numbering;
  if (numbering === undefined) return false;
  const format = numberFormatFor(request.format);
  if (request.format !== undefined && format === undefined) return false;
  const seen = new Set<XmlElement>();
  let changed = false;
  for (const element of elements) {
    const context = model.numberingFor(numberingPropertiesOf(element).element);
    if (context === undefined) continue;
    const instance = numbering.instance(context.numId);
    if (instance === undefined) continue;
    const target = clampLevel(request.level ?? context.ilvl);
    isolated(model, instance);
    const level = ensureLevel(model, instance, target);
    if (level === undefined || seen.has(level)) continue;
    seen.add(level);
    if (format !== undefined && setLevelWord(level, 'numFmt', format)) changed = true;
    if (format !== undefined || request.prefix !== undefined || request.suffix !== undefined) {
      if (setLevelWord(level, 'lvlText', levelTextFor(level, request, target))) changed = true;
    }
    if (request.start !== undefined && setLevelStart(level, request.start)) changed = true;
    if (request.alignment !== undefined) {
      if (setLevelWord(level, 'lvlJc', request.alignment)) changed = true;
    }
    if (request.suff !== undefined && setLevelWord(level, 'suff', request.suff)) changed = true;
    if (request.font !== undefined) {
      const fonts = ensureOrderedChild(ensureOrderedChild(level, 'rPr'), 'rFonts');
      if (wAttr(fonts, 'ascii') !== request.font) {
        setLevelFont(level, request.font);
        changed = true;
      }
    }
    if (request.indentTwips !== undefined) {
      const indent = ensureOrderedChild(ensureOrderedChild(level, 'pPr'), 'ind');
      const wanted = Math.max(0, request.indentTwips);
      if (integerFrom(wAttr(indent, 'left')) !== wanted) {
        setWAttr(indent, 'left', String(wanted));
        setWAttr(indent, 'hanging', String(Math.min(LEVEL_HANGING, wanted)));
        changed = true;
      }
    }
  }
  return changed;
};

export const listLevelOf = (model: DocumentModel, element: XmlElement): number =>
  model.numberingFor(numberingPropertiesOf(element).element)?.ilvl ?? 0;

export const listFormatAt = (model: DocumentModel, element: XmlElement): string | undefined => {
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  if (context === undefined) return undefined;
  return context.level.numFormat;
};

export const levelElementOf = (
  model: DocumentModel,
  element: XmlElement,
): XmlElement | undefined => {
  const context = model.numberingFor(numberingPropertiesOf(element).element);
  if (context === undefined) return undefined;
  const instance = model.numbering?.instance(context.numId);
  if (instance === undefined) return undefined;
  return instanceAbstractOf(model, instance, context.ilvl);
};
