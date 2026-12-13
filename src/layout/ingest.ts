import type { Mp } from '../units/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type {
  AlternateChoice,
  AlternateContentSelection,
  DocumentModel,
  LevelJustification,
  LevelSuffix,
  Paragraph,
  Run,
  RunContent,
  Story,
} from '../model/index.js';
import {
  AlternateContentContent,
  BreakContent,
  CarriageReturnContent,
  DrawingContent,
  HyphenContent,
  NO_ANNOTATION,
  NoteReferenceContent,
  SymbolContent,
  TabContent,
  DeletedTextContent,
  TextContent,
  annotateRuns,
  branchCarriesModelledContent,
  collectAlternateContent,
  resolvedRunContents,
} from '../model/index.js';
import type { RunAnnotation } from '../model/index.js';
import type { ParagraphFormat, RunFormat } from './format.js';
import type { ThemeResolution } from './format.js';
import { hasThemeFont, paragraphFormatOf, runFormatOf } from './format.js';
import { NumberingCounters, defaultLevelText, numberTextOf } from './numbering.js';
import { objectPlacementOf, textBoxElementOf } from './objects.js';
import { layeredFormatOf } from './paragraph-layers.js';
import { Hasher } from './hash.js';
import type { PageFieldType, PageFieldValues } from './fields.js';
import { fieldSubstitutions, pageFieldText, pageFieldTypeOf } from './fields.js';
import type { Chip, PlaceholderView, ShownPlaceholder } from './placeholders.js';
import { chipControlOf, chipsCurrent, piecesOf } from './placeholders.js';
import type { LayoutCache } from './cache.js';
import type { DocPos, ForcedBreak, LayoutDiagnostic, ObjectPlacement } from './types.js';
import { docPos } from './types.js';
import type { IngestState, IngestedTable } from './table-ingest.js';
import { ingestBlockList } from './table-ingest.js';

export const MAX_DOC_POS = 0x7fffffff;

export type ItemKind = 'text' | 'tab' | 'break' | 'symbol' | 'object' | 'noteRef';

export interface IngestedItem {
  readonly kind: ItemKind;
  readonly text: string;
  readonly family: string;
  readonly size: Mp;
  readonly docStart: DocPos;
  readonly forcedBreak: ForcedBreak;
  readonly codePoint: number;
  readonly object: ObjectPlacement | undefined;
  readonly noteId: number | undefined;
  readonly drawing: XmlElement | undefined;
  readonly length?: number | undefined;
}

export interface IngestedRun {
  readonly format: RunFormat;
  readonly items: readonly IngestedItem[];
  readonly docStart: DocPos;
  readonly docEnd: DocPos;
  readonly annotation: RunAnnotation;
}

export interface IngestedNumbering {
  readonly text: string;
  readonly format: RunFormat;
  readonly suffix: LevelSuffix;
  readonly justification: LevelJustification;
}

export interface IngestedParagraph {
  readonly index: number;
  readonly format: ParagraphFormat;
  readonly paragraphGroup: string;
  readonly markFormat: RunFormat;
  readonly runs: readonly IngestedRun[];
  readonly numbering: IngestedNumbering | undefined;
  readonly docStart: DocPos;
  readonly docEnd: DocPos;
  readonly endsSection: boolean;
  readonly sectionPropertiesElement: XmlElement | undefined;
  readonly source: ParagraphIngest | undefined;
}

export type IngestedBlock =
  | { readonly kind: 'paragraph'; readonly paragraph: IngestedParagraph }
  | { readonly kind: 'table'; readonly table: IngestedTable };

export interface IngestedDocument {
  readonly blocks: readonly IngestedBlock[];
  readonly paragraphs: readonly IngestedParagraph[];
  readonly bodySectionPropertiesElement: XmlElement | undefined;
  readonly defaultTabStop: Mp;
  readonly hasThemeFonts: boolean;
  readonly hasFields: boolean;
  readonly hasNotes: boolean;
  readonly hasDrawings: boolean;
  readonly hasUnresolvedDrawings: boolean;
  readonly hasShapeDrawings: boolean;
  readonly hasTextBoxes: boolean;
  readonly textBoxes: ReadonlyMap<string, XmlElement>;
  readonly diagnostics: readonly LayoutDiagnostic[];
  readonly hash: Hasher;
}

export interface IngestOptions {
  readonly defaultFontFamily: string;
  readonly defaultTabStop: Mp;
  readonly pageFields?: PageFieldValues;
  readonly theme?: ThemeResolution | undefined;
  readonly hash?: Hasher;
  readonly cache?: LayoutCache | undefined;
  readonly scope?: string | undefined;
  readonly placeholders?: PlaceholderView | undefined;
}

const MARK_POSITION = 1;

export const ingestedItemLength = (item: IngestedItem): number =>
  item.length ?? (item.kind === 'text' ? item.text.length : 1);

const forcedBreakOf = (content: BreakContent): ForcedBreak => {
  const breakKind = content.breakKind;
  if (breakKind === 'page') return 'page';
  if (breakKind === 'column') return 'column';
  return 'line';
};

const itemOf = (
  kind: ItemKind,
  text: string,
  family: string,
  size: Mp,
  start: DocPos,
  forcedBreak: ForcedBreak,
  codePoint: number,
  object: ObjectPlacement | undefined = undefined,
  noteId: number | undefined = undefined,
  drawing: XmlElement | undefined = undefined,
): IngestedItem => ({
  kind,
  text,
  family,
  size,
  docStart: start,
  forcedBreak,
  codePoint,
  object,
  noteId,
  drawing,
});

const REVISIONS: Readonly<Record<string, 'insert' | 'delete'>> = {
  ins: 'insert',
  del: 'delete',
  moveTo: 'insert',
  moveFrom: 'delete',
};

const REVISION_STOP: ReadonlySet<string> = new Set(['p', 'tc', 'hdr', 'ftr', 'body', 'txbxContent']);

export const revisionOf = (element: XmlElement): 'insert' | 'delete' | undefined => {
  let current = element.parent;
  while (current !== undefined && !REVISION_STOP.has(current.localName)) {
    const found = REVISIONS[current.localName];
    if (found !== undefined) return found;
    current = current.parent;
  }
  return undefined;
};

const itemFromContent = (
  content: unknown,
  format: RunFormat,
  start: DocPos,
  scope: string | undefined,
): IngestedItem | undefined => {
  if (content instanceof TextContent) {
    if (content.value.length === 0) return undefined;
    return itemOf('text', content.value, format.requestedFamily, format.size, start, 'none', 0);
  }
  if (content instanceof DeletedTextContent) {
    if (content.value.length === 0) return undefined;
    return itemOf('text', content.value, format.requestedFamily, format.size, start, 'none', 0);
  }
  if (content instanceof TabContent) {
    return itemOf('tab', '\t', format.requestedFamily, format.size, start, 'none', 0x09);
  }
  if (content instanceof BreakContent || content instanceof CarriageReturnContent) {
    return itemOf(
      'break',
      '',
      format.requestedFamily,
      format.size,
      start,
      content instanceof BreakContent ? forcedBreakOf(content) : 'line',
      0,
    );
  }
  if (content instanceof HyphenContent) {
    return itemOf('text', content.logicalText, format.requestedFamily, format.size, start, 'none', 0);
  }
  if (content instanceof SymbolContent) {
    const codePoint = content.codePoint;
    if (codePoint === undefined) return undefined;
    return itemOf(
      'symbol',
      String.fromCodePoint(codePoint),
      content.font ?? format.requestedFamily,
      format.size,
      start,
      'none',
      codePoint,
    );
  }
  if (content instanceof DrawingContent) {
    return itemOf(
      'object',
      '',
      format.requestedFamily,
      format.size,
      start,
      'none',
      0,
      objectPlacementOf(content.element, content.id, scope),
      undefined,
      content.element,
    );
  }
  if (content instanceof NoteReferenceContent && content.kind === 'noteReference') {
    return itemOf(
      'noteRef',
      '',
      format.requestedFamily,
      format.size,
      start,
      'none',
      0,
      undefined,
      content.noteId,
    );
  }
  return undefined;
};

export interface NumberingPlan {
  readonly numId: number;
  readonly ilvl: number;
  readonly levelText: string;
  readonly format: RunFormat;
  readonly suffix: LevelSuffix;
  readonly justification: LevelJustification;
}

export interface ParagraphIngest {
  readonly paragraph: IngestedParagraph;
  readonly length: number;
  readonly numbering: NumberingPlan | undefined;
  readonly fieldTypes: readonly PageFieldType[];
  readonly hasThemeFont: boolean;
  readonly hasFields: boolean;
  readonly hasNotes: boolean;
  readonly hasDrawings: boolean;
  readonly hasUnresolvedDrawings: boolean;
  readonly hasShapeDrawings: boolean;
  readonly hasTextBoxes: boolean;
  readonly textBoxes: ReadonlyMap<string, XmlElement>;
  readonly diagnostics: readonly LayoutDiagnostic[];
  readonly chips: readonly Chip[];
}

const requiresReason = (choice: AlternateChoice): string => {
  for (const resolution of choice.resolutions) {
    if (resolution.kind === 'undeclared') {
      return `its Requires="${choice.requires}" names the undeclared prefix "${resolution.prefix}"`;
    }
    if (resolution.kind === 'unsupported') {
      return `its Requires="${choice.requires}" names "${resolution.namespace}", which this library does not implement`;
    }
  }
  return choice.requires === ''
    ? 'it declares no Requires attribute'
    : `its Requires="${choice.requires}" names no namespace this library implements`;
};

const alternateContentDiagnostics = (
  selection: AlternateContentSelection,
  at: DocPos,
): readonly LayoutDiagnostic[] => {
  const out: LayoutDiagnostic[] = [];
  for (const choice of selection.skipped) {
    out.push({
      code: 'alternateContentChoiceSkipped',
      severity: 'info',
      message: `an mc:Choice was not used: ${requiresReason(choice)}`,
      docPos: at,
    });
  }
  if (selection.kind === 'none') {
    out.push({
      code: 'alternateContentUnresolved',
      severity: 'error',
      message:
        'an mc:AlternateContent has no branch this library can use and no mc:Fallback; its content was not laid out',
      docPos: at,
    });
    return out;
  }
  if (!branchCarriesModelledContent(selection.element)) {
    out.push({
      code: 'alternateContentNotLaidOut',
      severity: 'warning',
      message:
        selection.kind === 'choice'
          ? 'the mc:Choice this library selected carries no w: content, so nothing was laid out for it'
          : 'the mc:Fallback this library selected carries no w: content, so nothing was laid out for it',
      docPos: at,
    });
  }
  return out;
};

interface ResolvedNumbering {
  readonly plan: NumberingPlan | undefined;
  readonly diagnostics: readonly LayoutDiagnostic[];
}

const planNumbering = (
  model: DocumentModel,
  paragraph: Paragraph,
  options: IngestOptions,
): ResolvedNumbering => {
  const declared = model.resolveParagraphProperties(paragraph).numberingId;
  if (declared === undefined || declared === 0) return { plan: undefined, diagnostics: [] };
  const context = model.numberingFor(paragraph.properties.element);
  if (context === undefined) {
    return {
      plan: undefined,
      diagnostics: [
        {
          code: 'numberingTextNotLaidOut',
          severity: 'warning',
          message: `w:numId ${declared} does not resolve to a numbering level, so no number was laid out`,
          docPos: docPos(0),
        },
      ],
    };
  }
  const { numId, ilvl, level } = context;
  return {
    plan: {
      numId,
      ilvl,
      levelText: level.levelText ?? defaultLevelText(ilvl),
      format: runFormatOf(
        model.resolveNumberingRunProperties(paragraph, context),
        options.defaultFontFamily,
        options.theme,
      ),
      suffix: level.suff,
      justification: level.lvlJc ?? 'left',
    },
    diagnostics: [],
  };
};

interface AdvancedNumbering {
  readonly numbering: IngestedNumbering;
  readonly unsupported: readonly string[];
}

const advanceNumbering = (
  model: DocumentModel,
  plan: NumberingPlan,
  counters: NumberingCounters,
): AdvancedNumbering => {
  const { numId, ilvl } = plan;
  const numbering = model.numbering;
  const levelOf = (at: number) => numbering?.levelFor(numId, at);
  const startOf = (at: number) => numbering?.startFor(numId, at) ?? 1;
  const instance = numbering?.instance(numId);
  const restarts = (instance?.overrides() ?? [])
    .filter((entry) => entry.startOverride !== undefined)
    .map((entry) => entry.ilvl);
  const values = counters.advance(numId, ilvl, {
    levelOf,
    startOf,
    list: instance?.abstractNumId,
    restartsFrom: restarts.length === 0 ? undefined : Math.min(...restarts),
  });
  const text = numberTextOf({
    levelText: plan.levelText,
    formatOf: (at) => levelOf(at)?.numFormat,
    startOf,
    values: values.values,
  });
  return {
    numbering: {
      text: text.text,
      format: plan.format,
      suffix: plan.suffix,
      justification: plan.justification,
    },
    unsupported: text.unsupported,
  };
};

const pageFieldTypesOf = (paragraph: Paragraph): readonly PageFieldType[] => {
  const out: PageFieldType[] = [];
  const add = (type: string | undefined): void => {
    const known = pageFieldTypeOf(type);
    if (known !== undefined && !out.includes(known)) out.push(known);
  };
  for (const field of paragraph.fields()) add(field.type);
  for (const field of paragraph.simpleFields()) add(field.type);
  return out;
};

export const fieldTypesOfStory = (story: Story): readonly PageFieldType[] => {
  const out: PageFieldType[] = [];
  for (const paragraph of story.paragraphs()) {
    for (const type of pageFieldTypesOf(paragraph)) if (!out.includes(type)) out.push(type);
  }
  return out;
};

const fieldKeyOf = (types: readonly PageFieldType[], values: PageFieldValues | undefined): string => {
  if (types.length === 0) return '';
  if (values === undefined) return 'none';
  return types.map((type) => `${type}=${pageFieldText(type, values)}`).join(',');
};

export interface PlacedParagraph {
  readonly paragraph: IngestedParagraph;
  readonly ingested: ParagraphIngest;
  readonly next: number;
  readonly diagnostics: readonly LayoutDiagnostic[];
}

export const ingestParagraph = (
  model: DocumentModel,
  paragraph: Paragraph,
  index: number,
  start: DocPos,
  options: IngestOptions,
  counters: NumberingCounters,
  context = '',
): PlacedParagraph => {
  const cache = options.cache;
  const element = paragraph.element;
  let ingested: ParagraphIngest | undefined;
  if (cache === undefined) {
    ingested = ingestContent(model, paragraph, options);
  } else {
    const shadow = cache.shadows.of(element).id;
    const known = cache.ingests.get(element);
    if (
      known !== undefined &&
      known.view === paragraph &&
      known.shadow === shadow &&
      known.context === context &&
      known.fields === fieldKeyOf(known.ingested.fieldTypes, options.pageFields) &&
      chipsCurrent(known.ingested.chips, options.placeholders)
    ) {
      ingested = known.ingested;
    } else {
      ingested = ingestContent(model, paragraph, options);
      cache.ingests.set(element, {
        view: paragraph,
        shadow,
        context,
        fields: fieldKeyOf(ingested.fieldTypes, options.pageFields),
        ingested,
      });
    }
  }
  const advanced =
    ingested.numbering === undefined
      ? undefined
      : advanceNumbering(model, ingested.numbering, counters);
  const base = start as number;
  const diagnostics: LayoutDiagnostic[] = ingested.diagnostics.map((entry) =>
    entry.docPos === undefined ? entry : { ...entry, docPos: docPos((entry.docPos as number) + base) },
  );
  if (advanced !== undefined && advanced.unsupported.length > 0) {
    diagnostics.push({
      code: 'numberingFormatNotLaidOut',
      severity: 'warning',
      message: `number format "${advanced.unsupported.join('", "')}" is not produced by this slice; the counter was written in decimal`,
      docPos: start,
    });
  }
  return {
    paragraph: {
      ...ingested.paragraph,
      index,
      numbering: advanced?.numbering,
      docStart: start,
      docEnd: docPos(base + ingested.length),
      source: ingested,
    },
    ingested,
    next: base + ingested.length,
    diagnostics,
  };
};

const ingestContent = (
  model: DocumentModel,
  paragraph: Paragraph,
  options: IngestOptions,
): ParagraphIngest => {
  const start = docPos(0);
  const resolvedParagraph = model.resolveParagraphProperties(paragraph);
  const markResolved = model.resolveRunProperties(paragraph, paragraph.markProperties.element);
  const markFormat = runFormatOf(markResolved, options.defaultFontFamily, options.theme);
  const format: ParagraphFormat = {
    ...paragraphFormatOf(resolvedParagraph, []),
    ...layeredFormatOf(model, paragraph),
  };

  const runs: IngestedRun[] = [];
  const diagnostics: LayoutDiagnostic[] = [];
  let cursor = start as number;
  let hasThemeFontSeen = hasThemeFont(resolvedParagraph);
  let hasTextBox = false;
  let hasNotes = false;
  let hasDrawings = false;
  let hasUnresolvedDrawings = false;
  let hasShapeDrawings = false;
  const textBoxes = new Map<string, XmlElement>();

  for (const wrapper of collectAlternateContent(paragraph.inlineChildren())) {
    diagnostics.push(...alternateContentDiagnostics(wrapper.selection, start));
  }

  const fields = options.pageFields;
  const substitution =
    fields === undefined ? undefined : fieldSubstitutions(paragraph, fields);
  if (substitution !== undefined && substitution.formats.length > 0) {
    diagnostics.push({
      code: 'fieldNumberFormatNotLaidOut',
      severity: 'info',
      message: `the field number format "${substitution.formats.join('", "')}" is not produced by this slice; the value was written in decimal`,
      docPos: start,
    });
  }

  const annotations = annotateRuns(paragraph.children());
  const chips: Chip[] = [];
  const view = options.placeholders;

  const storedLength = (run: Run, format: RunFormat): number => {
    let length = 0;
    for (const content of resolvedRunContents(model.context, run.contents())) {
      const item = itemFromContent(content, format, start, options.scope);
      if (item !== undefined) length += ingestedItemLength(item);
    }
    return length;
  };

  const chipItems = (
    control: XmlElement,
    shown: ShownPlaceholder,
    format: RunFormat,
  ): readonly IngestedItem[] => {
    const total = paragraph
      .runs()
      .filter((run) => chipControlOf(run) === control)
      .reduce((sum, run) => sum + storedLength(run, format), 0);
    if (total === 0) return [];
    const family = format.requestedFamily;
    if (shown.drawing !== undefined) {
      const placement = objectPlacementOf(shown.drawing, undefined, undefined);
      const object = placement === undefined ? undefined : { ...placement, objectId: '' };
      const item = itemOf('object', '', family, format.size, docPos(cursor), 'none', 0, object);
      return [{ ...item, length: total }];
    }
    let at = cursor;
    return piecesOf(shown.text, total).map((piece): IngestedItem => {
      const item =
        piece.text === undefined
          ? itemOf('break', '', family, format.size, docPos(at), 'line', 0)
          : itemOf('text', piece.text, family, format.size, docPos(at), 'none', 0);
      at += piece.length;
      return { ...item, length: piece.length };
    });
  };

  for (const run of paragraph.runs()) {
    const resolvedRun = model.resolveRunProperties(paragraph, run.properties.element);
    const runFormat = runFormatOf(
      resolvedRun,
      options.defaultFontFamily,
      options.theme,
      revisionOf(run.element),
    );
    if (hasThemeFont(resolvedRun)) hasThemeFontSeen = true;
    const runStart = docPos(cursor);
    const items: IngestedItem[] = [];

    const absorb = (item: IngestedItem | undefined): void => {
      if (item === undefined) return;
      if (item.kind === 'object') {
        hasDrawings = true;
        if (item.object === undefined) hasUnresolvedDrawings = true;
        else {
          if (item.object.relationshipId === undefined) hasShapeDrawings = true;
          const box = item.drawing === undefined ? undefined : textBoxElementOf(item.drawing);
          if (box !== undefined) textBoxes.set(item.object.objectId, box);
        }
      }
      if (item.kind === 'noteRef') hasNotes = true;
      items.push(item);
      cursor += ingestedItemLength(item);
    };

    const absorbContent = (content: RunContent): void => {
      if (content instanceof DrawingContent && content.textboxParagraphs.length > 0) {
        hasTextBox = true;
      }
      absorb(itemFromContent(content, runFormat, docPos(cursor), options.scope));
    };

    const control = runFormat.hidden ? undefined : chipControlOf(run);
    if (control !== undefined) {
      const known = chips.find((chip) => chip.control === control);
      if (known?.shown !== undefined) continue;
      const shown = known === undefined ? view?.show(control) : undefined;
      if (known === undefined) chips.push({ control, shown });
      if (shown !== undefined) {
        const annotation = annotations.get(run) ?? NO_ANNOTATION;
        for (const item of chipItems(control, shown, runFormat)) {
          if (item.kind === 'object') hasDrawings = true;
          items.push(item);
          cursor += ingestedItemLength(item);
        }
        if (items.length === 0) continue;
        runs.push({
          format: runFormat,
          items,
          docStart: runStart,
          docEnd: docPos(cursor),
          annotation:
            annotation.token === undefined
              ? annotation
              : { ...annotation, token: { ...annotation.token, state: shown.state } },
        });
        continue;
      }
    }

    const suppressed = runFormat.hidden || substitution?.suppressed.has(run) === true;
    if (!suppressed) {
      for (const content of run.contents()) {
        if (content instanceof AlternateContentContent) {
          diagnostics.push(...alternateContentDiagnostics(content.selection, docPos(cursor)));
          for (const inner of resolvedRunContents(model.context, [content])) absorbContent(inner);
          continue;
        }
        absorbContent(content);
      }
    }
    if (items.length > 0) {
      runs.push({
        format: runFormat,
        items,
        docStart: runStart,
        docEnd: docPos(cursor),
        annotation: annotations.get(run) ?? NO_ANNOTATION,
      });
    }

    const injection = substitution?.injections.get(run);
    if (injection === undefined) continue;
    const injectionFormat = runFormatOf(
      model.resolveRunProperties(paragraph, injection.run.properties.element),
      options.defaultFontFamily,
      options.theme,
    );
    if (injectionFormat.hidden) continue;
    const injectionStart = docPos(cursor);
    const injected = itemOf(
      'text',
      injection.text,
      injectionFormat.requestedFamily,
      injectionFormat.size,
      injectionStart,
      'none',
      0,
    );
    cursor += ingestedItemLength(injected);
    runs.push({
      format: injectionFormat,
      items: [injected],
      docStart: injectionStart,
      docEnd: docPos(cursor),
      annotation: annotations.get(injection.run) ?? NO_ANNOTATION,
    });
  }

  const numbering = planNumbering(model, paragraph, options);
  for (const diagnostic of numbering.diagnostics) diagnostics.push(diagnostic);
  return {
    paragraph: {
      index: 0,
      format,
      paragraphGroup: paragraph.properties.styleId ?? '',
      markFormat,
      runs,
      numbering: undefined,
      docStart: start,
      docEnd: docPos(cursor + MARK_POSITION),
      endsSection: paragraph.hasSectionBreak,
      sectionPropertiesElement: paragraph.sectionPropertiesElement,
      source: undefined,
    },
    length: cursor + MARK_POSITION,
    numbering: numbering.plan,
    fieldTypes: pageFieldTypesOf(paragraph),
    hasThemeFont: hasThemeFontSeen,
    hasFields: paragraph.fields().length > 0,
    hasNotes,
    hasDrawings,
    hasUnresolvedDrawings,
    hasShapeDrawings,
    hasTextBoxes: hasTextBox,
    textBoxes,
    diagnostics,
    chips,
  };
};

export const ingestStory = (
  model: DocumentModel,
  story: Story,
  options: IngestOptions,
): IngestedDocument => {
  const diagnostics: LayoutDiagnostic[] = [];
  const hash = options.hash ?? new Hasher();
  hash.field('docier-layout/1');
  hash.field(options.defaultFontFamily);
  hash.field(options.defaultTabStop);

  const state: IngestState = {
    model,
    options,
    diagnostics,
    paragraphs: [],
    counters: new NumberingCounters(),
    textBoxes: new Map<string, XmlElement>(),
    flags: {
      themeFonts: false,
      fields: false,
      notes: false,
      drawings: false,
      unresolvedDrawings: false,
      shapeDrawings: false,
      textBoxes: false,
    },
    cursor: 0,
    context: '',
  };
  const blocks = ingestBlockList(state, story.blocks(), 0);

  return {
    blocks,
    paragraphs: state.paragraphs,
    bodySectionPropertiesElement: story.isBody ? story.sectionPropertiesElement() : undefined,
    defaultTabStop: options.defaultTabStop,
    hasThemeFonts: state.flags.themeFonts,
    hasFields: state.flags.fields,
    hasNotes: state.flags.notes,
    hasDrawings: state.flags.drawings,
    hasUnresolvedDrawings: state.flags.unresolvedDrawings,
    hasShapeDrawings: state.flags.shapeDrawings,
    hasTextBoxes: state.flags.textBoxes,
    textBoxes: state.textBoxes,
    diagnostics,
    hash,
  };
};

export const ingest = (model: DocumentModel, options: IngestOptions): IngestedDocument =>
  ingestStory(model, model.body(), options);
