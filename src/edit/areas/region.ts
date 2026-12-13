import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import { noInvalidation } from '../../api/types.js';
import type { HeaderFooterRegionKind } from '../../layout/index.js';
import type { Story } from '../../model/index.js';
import {
  ParagraphProperties,
  childElements,
  createWElement,
  isWElement,
  setElementText,
  setWAttr,
  wAttr,
} from '../../model/index.js';
import { buildTextBoxDrawing } from '../../ooxml/drawing.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { twip, twipToEmu } from '../../units/index.js';
import type { RegionSlot } from '../page/regions.js';
import {
  ensureRegion,
  linkRegion,
  needsWriting,
  ownerOf,
  regionSlotAt,
  regionStateOf,
  removeRegions,
  usedSlots,
} from '../page/regions.js';
import { sectionsOf } from '../page/section-model.js';
import { sectionIndexAt } from '../page/sections.js';
import { nextDocPrId } from '../picture/target.js';
import { caretSelection } from '../selection.js';
import { BODY_INVALIDATION, DOCUMENT_INVALIDATION, areaCommand, caretInRegion } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

const NEEDS_TEXT: LocalizedString =
  'This control needs the text of the watermark, or an explicit request to remove it';

const NOT_A_REGION: LocalizedString = 'The caret is not in a header or footer';

const NOT_ALIGNED: LocalizedString =
  'This document lays out in a way the editing layer cannot map onto paragraphs, so header and footer commands are unavailable';

const NEEDS_OPTION: LocalizedString = 'This control needs a header or footer option to change';

type Kind = HeaderFooterRegionKind;

const isKind = (value: unknown): value is Kind => value === 'header' || value === 'footer';

export interface EnterRegionArgs {
  readonly page?: number | undefined;
}

const enterRegion = (host: AreaHost, kind: Kind, page: number | undefined): boolean => {
  const { session } = host;
  const selection = page === undefined ? host.selection : { ...host.selection, page };
  const story = ensureRegion(session, regionSlotAt(session, selection, kind));
  const span = session.index.storySpan(story.id);
  if (span === undefined) return false;
  const shown = session.layout.pages.filter(
    (entry) => (kind === 'header' ? entry.header : entry.footer)?.storyId === story.id,
  );
  const wanted = page ?? pageIndexOf(host);
  const at = shown.find((entry) => entry.index === wanted) ?? shown[0];
  host.setSelection(caretSelection(span.start, 'downstream', at?.index), 'set');
  return true;
};

const pageIndexOf = (host: AreaHost): number | undefined =>
  host.selection.page ??
  host.session.index.lineAt(host.selection.focus, host.selection.affinity)?.page;

const enterSpec = (kind: Kind): AreaSpec<EnterRegionArgs> => ({
  id: `docier.command.insert.${kind}`,
  label: kind === 'header' ? 'Header' : 'Footer',
  category: 'insert',
  layer: 'chrome',
  chrome: true,
  enabledIn: (host, args) => host.session.aligned && (host.editable || !mustWrite(host, kind, args)),
  reason: (host) =>
    host.session.aligned ? `This document is read-only and has no ${kind} here` : NOT_ALIGNED,
  run: (host, args, ctx) => {
    const writes = mustWrite(host, kind, args);
    host.session.rememberBodyPosition(host.selection.focus);
    if (!enterRegion(host, kind, args?.page)) return false;
    if (writes) {
      ctx.mutate(() => ({
        value: undefined,
        changed: true,
        affectedRanges: [],
        invalidation: BODY_INVALIDATION,
      }));
    }
    return true;
  },
});

const mustWrite = (host: AreaHost, kind: Kind, args: EnterRegionArgs | undefined): boolean => {
  const selection =
    args?.page === undefined ? host.selection : { ...host.selection, page: args.page };
  return needsWriting(host.session, regionSlotAt(host.session, selection, kind));
};

const backToBody = (host: AreaHost): void => {
  host.setSelection(caretSelection(host.session.rememberedBodyPosition(), 'downstream'), 'set');
};

const closeSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.insert.closeHeaderFooter',
  label: 'Close header and footer',
  category: 'insert',
  layer: 'chrome',
  chrome: true,
  undoable: false,
  invalidation: noInvalidation,
  enabledIn: caretInRegion,
  reason: () => NOT_A_REGION,
  run: (host) => {
    backToBody(host);
    return true;
  },
};

export interface RemoveRegionArgs {
  readonly kind?: Kind | undefined;
}

const removeSpec: AreaSpec<RemoveRegionArgs> = {
  id: 'docier.command.doc.removeHeaderFooter',
  label: 'Remove header or footer',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (host, args) =>
    isKind(args?.kind) &&
    usedSlots(host.session, args.kind).some((slot) => ownerOf(host.session, slot) !== undefined),
  reason: () => 'There is nothing to remove',
  run: (host, args) => {
    if (!isKind(args.kind)) return false;
    const inside = host.session.index.storyAt(host.selection.focus)?.kind === args.kind;
    const body = host.session.rememberedBodyPosition();
    if (!removeRegions(host.session, args.kind)) return false;
    if (inside) host.setSelection(caretSelection(body, 'downstream'), 'set');
    return true;
  },
};

export interface HeaderFooterArgs {
  readonly differentFirst?: boolean | undefined;
  readonly differentOddEven?: boolean | undefined;
  readonly linked?: boolean | undefined;
}

const optionsSpec: AreaSpec<HeaderFooterArgs> = {
  id: 'docier.command.doc.setHeaderFooter',
  label: 'Header and footer options',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (host, args) =>
    args !== undefined &&
    (args.linked === undefined
      ? args.differentFirst !== undefined || args.differentOddEven !== undefined
      : caretInRegion(host)),
  reason: () => NEEDS_OPTION,
  run: (host, args) => {
    const { session } = host;
    const region = regionStateOf(session, host.selection);
    const section = sectionsOf(session.model)[sectionIndexAt(session, host.selection)]?.properties;
    let changed = false;
    if (args.linked !== undefined && region !== undefined) {
      changed = linkRegion(session, region, args.linked);
    }
    if (args.differentFirst !== undefined && section !== undefined) {
      if ((section.titlePage === true) !== args.differentFirst) {
        section.titlePage = args.differentFirst ? true : undefined;
        changed = true;
      }
    }
    if (args.differentOddEven !== undefined) {
      const settings = session.model.ensureSettings();
      if (settings.evenAndOddHeaders !== args.differentOddEven) {
        settings.evenAndOddHeaders = args.differentOddEven;
        for (const entry of sectionsOf(session.model)) {
          const element = entry.properties.element;
          if (element === undefined) continue;
          element.children = element.children.filter(
            (child) => child.kind !== 'element' || !isWElement(child, 'evenAndOddHeaders'),
          );
        }
        changed = true;
      }
    }
    if (!changed) return false;
    const body = session.model.body();
    session.model.context.forgetSubtree(body.element);
    session.touched(body.id);
    session.relayout();
    if (region !== undefined) enterRegion(host, region.kind, region.page);
    return true;
  },
};

export interface PageNumbersArgs {
  readonly region?: Kind | undefined;
  readonly align?: 'left' | 'center' | 'right' | undefined;
  readonly template?: string | undefined;
  readonly first?: boolean | undefined;
}

const fieldRun = (parent: XmlElement, instruction: string): XmlElement => {
  const field = createWElement(parent, 'fldSimple');
  field.parent = parent;
  field.selfClosing = false;
  setWAttr(field, 'instr', ` ${instruction} `);
  field.children.push(textRun(field, '1'));
  return field;
};

const textRun = (parent: XmlElement, text: string): XmlElement => {
  const run = createWElement(parent, 'r');
  run.parent = parent;
  run.selfClosing = false;
  const value = createWElement(run, 't');
  value.parent = run;
  setElementText(value, text);
  run.children.push(value);
  return run;
};

const isNumberLine = (paragraph: XmlElement): boolean => {
  const instructions: string[] = [];
  let letters = 0;
  const visit = (element: XmlElement): void => {
    for (const child of childElements(element)) {
      if (isWElement(child, 'fldSimple')) {
        instructions.push(child.attributes.find((entry) => entry.localName === 'instr')?.value ?? '');
      } else if (isWElement(child, 't')) {
        letters += child.children.reduce(
          (sum, node) => sum + (node.kind === 'text' ? node.value.length : 0),
          0,
        );
      } else if (!isWElement(child, 'pPr')) visit(child);
    }
  };
  visit(paragraph);
  return instructions.some((entry) => /^\s*PAGE\b/.test(entry)) && letters < 30;
};

const writeNumberLine = (story: Story, args: PageNumbersArgs): void => {
  const root = story.element;
  const paragraphs = childElements(root).filter((child) => isWElement(child, 'p'));
  const blank = story.paragraphCount === 1 && story.paragraphs()[0]?.logicalText === '';
  const found = paragraphs.find(isNumberLine) ?? (blank ? paragraphs[0] : undefined);
  const paragraph = found ?? createWElement(root, 'p');
  if (found === undefined) {
    paragraph.parent = root;
    root.children.push(paragraph);
  }
  paragraph.children = paragraph.children.filter(
    (child) => child.kind === 'element' && isWElement(child, 'pPr'),
  );
  paragraph.selfClosing = false;
  ParagraphProperties.inOwner(paragraph).justification = args.align ?? 'center';
  const template = args.template ?? '{page}';
  for (const part of template.split(/(\{page\}|\{pages\})/)) {
    if (part === '') continue;
    if (part === '{page}') paragraph.children.push(fieldRun(paragraph, 'PAGE'));
    else if (part === '{pages}') paragraph.children.push(fieldRun(paragraph, 'NUMPAGES'));
    else paragraph.children.push(textRun(paragraph, part));
  }
};

const eachStory = (
  host: AreaHost,
  slots: readonly RegionSlot[],
  write: (story: Story) => void,
): boolean => {
  const { session } = host;
  const stories = new Map<string, Story>();
  for (const slot of slots) {
    const story = ensureRegion(session, slot);
    stories.set(story.id, story);
  }
  const changed = session.changeRegions(() => {
    for (const story of stories.values()) {
      write(story);
      session.model.context.forgetSubtree(story.element);
    }
  });
  for (const story of stories.values()) session.touched(story.id);
  session.relayout();
  return changed;
};

const removeNumbersSpec: AreaSpec<RemoveRegionArgs> = {
  id: 'docier.command.doc.removePageNumbers',
  label: 'Remove page numbers',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  run: (host, args) => {
    const kinds: readonly Kind[] = isKind(args?.kind) ? [args.kind] : ['header', 'footer'];
    const slots = kinds
      .flatMap((kind) => usedSlots(host.session, kind))
      .filter((slot) => ownerOf(host.session, slot) !== undefined);
    return eachStory(host, slots, (story) => {
      for (const line of childElements(story.element).filter((child) => isWElement(child, 'p') && isNumberLine(child))) {
        line.children = line.children.filter((child) => child.kind === 'element' && isWElement(child, 'pPr'));
      }
    });
  },
};

const pageNumbersSpec: AreaSpec<PageNumbersArgs> = {
  id: 'docier.command.insert.pageNumbers',
  label: 'Page numbers',
  category: 'insert',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['insert'],
  run: (host, args) => {
    const kind = args?.region ?? 'footer';
    const { session } = host;
    const focus = session.resolve(host.selection.focus);
    const slots = usedSlots(session, kind).filter(
      (slot) => slot.variant !== 'first' || args?.first === true,
    );
    const changed = eachStory(host, slots, (story) => {
      writeNumberLine(story, args ?? {});
    });
    const slot = session.slots().find((entry) => entry.element === focus?.slot.element);
    if (slot === undefined) backToBody(host);
    return changed;
  },
};

export interface WatermarkArgs {
  readonly text?: string;
  readonly color?: string;
  readonly none?: boolean;
}

const WATERMARK_NAME = 'Watermark';
const WATERMARK_WIDTH_POINTS = 440;
const WATERMARK_GLYPH = 0.68;
const DIAGONAL_MILLI_DEGREES = -2700000;
const WATERMARK_RELATIVE_HEIGHT = 251658240;

const watermarkDrawingIn = (root: XmlElement): XmlElement | undefined => {
  for (const child of childElements(root)) {
    if (child.localName === 'drawing') {
      const named = descendantNamed(child, 'docPr');
      const name = named?.attributes.find((attribute) => attribute.localName === 'name')?.value;
      if (name === WATERMARK_NAME) return child;
    }
    const nested = watermarkDrawingIn(child);
    if (nested !== undefined) return nested;
  }
  return undefined;
};

export interface WatermarkState {
  readonly text: string;
  readonly color: string | undefined;
}

export const watermarkOf = (host: AreaHost): WatermarkState | undefined => {
  for (const slot of usedSlots(host.session, 'header')) {
    const story = ownerOf(host.session, slot);
    const drawing = story === undefined ? undefined : watermarkDrawingIn(story.story.element);
    if (drawing === undefined) continue;
    const words = descendantNamed(drawing, 't');
    const colour = descendantNamed(drawing, 'color');
    return {
      text: words?.children.map((child) => (child.kind === 'text' ? child.value : '')).join('') ?? '',
      color: colour === undefined ? undefined : wAttr(colour, 'val'),
    };
  }
  return undefined;
};

const descendantNamed = (element: XmlElement, localName: string): XmlElement | undefined => {
  for (const child of childElements(element)) {
    if (child.localName === localName) return child;
    const nested = descendantNamed(child, localName);
    if (nested !== undefined) return nested;
  }
  return undefined;
};

const watermarkReason = (host: AreaHost, args: WatermarkArgs | undefined): LocalizedString | undefined => {
  if (args?.none === true) return host.editable ? undefined : 'The document is read-only';
  if (args?.text === undefined || args.text.trim() === '') {
    return 'This control needs the text of the watermark, or an explicit request to remove it';
  }
  return host.editable ? undefined : 'The document is read-only';
};

const withoutWatermark = (root: XmlElement): void => {
  for (;;) {
    const drawing = watermarkDrawingIn(root);
    const owner = drawing?.parent;
    if (drawing === undefined || owner === undefined) return;
    owner.children = owner.children.filter((child) => child !== drawing);
    if (!isWElement(owner, 'r') || childElements(owner).some((child) => !isWElement(child, 'rPr'))) {
      continue;
    }
    const line = owner.parent;
    if (line !== undefined) line.children = line.children.filter((child) => child !== owner);
  }
};

const firstParagraph = (root: XmlElement): XmlElement => {
  const existing = childElements(root).find((child) => isWElement(child, 'p'));
  if (existing !== undefined) return existing;
  const created = createWElement(root, 'p');
  created.parent = root;
  root.children.push(created);
  return created;
};

const watermarkSpec: AreaSpec<WatermarkArgs> = {
  id: 'docier.command.doc.setWatermark',
  label: 'Watermark',
  category: 'doc',
  permissions: ['insert'],
  enabledIn: (host, args) => host.session.aligned && watermarkReason(host, args) === undefined,
  reason: (host, args) =>
    host.session.aligned ? (watermarkReason(host, args) ?? NEEDS_TEXT) : NOT_ALIGNED,
  run: (host, args) => {
    const { session } = host;
    const none = args?.none === true;
    const text = args?.text?.trim() ?? '';
    const size = Math.round(
      Math.max(18, Math.min(96, WATERMARK_WIDTH_POINTS / (WATERMARK_GLYPH * Math.max(1, text.length)))),
    );
    const slots = usedSlots(session, 'header').filter(
      (slot) => !none || ownerOf(session, slot) !== undefined,
    );
    return eachStory(host, slots, (story) => {
      withoutWatermark(story.element);
      if (none) return;
      const owner = firstParagraph(story.element);
      const run = createWElement(owner, 'r');
      run.parent = owner;
      run.selfClosing = false;
      const drawing = buildTextBoxDrawing({
        cx: twipToEmu(twip((WATERMARK_WIDTH_POINTS + 40) * 20)),
        cy: twipToEmu(twip(size * 30)),
        docPrId: nextDocPrId(session.model),
        name: WATERMARK_NAME,
        text,
        rotationMilliDegrees: DIAGONAL_MILLI_DEGREES,
        color: args?.color ?? 'C0C0C0',
        sizeHalfPoints: size * 2,
        noOutline: true,
        centred: true,
        anchor: {
          behind: true,
          align: 'center',
          relativeHeight: WATERMARK_RELATIVE_HEIGHT,
        },
      });
      run.children.push(drawing);
      drawing.parent = run;
      owner.children.push(run);
      owner.selfClosing = false;
    });
  },
};

export const regionCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<EnterRegionArgs>(host, enterSpec('header')),
  areaCommand<EnterRegionArgs>(host, enterSpec('footer')),
  areaCommand<Record<string, never>>(host, closeSpec),
  areaCommand<RemoveRegionArgs>(host, removeSpec),
  areaCommand<HeaderFooterArgs>(host, optionsSpec),
  areaCommand<PageNumbersArgs>(host, pageNumbersSpec),
  areaCommand<RemoveRegionArgs>(host, removeNumbersSpec),
  areaCommand<WatermarkArgs>(host, watermarkSpec),
];
