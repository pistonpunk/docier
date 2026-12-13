import type { DocPos, PageFragment } from '../../layout/index.js';
import type { PageOrientation, SectionBreakType, SectionProperties } from '../../model/index.js';
import {
  ParagraphProperties,
  SectionProperties as Sections,
  childElements,
  createWElement,
  insertOrdered,
  isWElement,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode, indexOfChild, insertChild } from '../../ooxml/xml/tree.js';
import { splitParagraphAt } from '../mutation.js';
import type { EditSelection } from '../selection.js';
import type { EditSession, ParagraphSlot } from '../session.js';
import type { DocSection } from './section-model.js';
import { sectionBreakOf } from '../../model/index.js';
import { sectionsOf } from './section-model.js';

export const pageAt = (
  session: EditSession,
  selection: EditSelection,
): PageFragment | undefined => {
  const { pages } = session.layout;
  if (selection.page !== undefined) {
    const page = pages.find((entry) => entry.index === selection.page);
    if (page !== undefined) return page;
  }
  const line = session.index.lineAt(selection.focus, selection.affinity);
  return (line === undefined ? undefined : pages.find((page) => page.index === line.page)) ?? pages[0];
};

export const sectionIndexAt = (session: EditSession, selection: EditSelection): number => {
  const slot = session.slotOf(selection.focus);
  if (slot === undefined || session.model.story(slot.story)?.isBody !== true) {
    return pageAt(session, selection)?.section ?? 0;
  }
  return sectionIndexOfSlot(session, slot);
};

const sectionIndexOfSlot = (session: EditSession, slot: ParagraphSlot): number => {
  const breaks = new Set(
    sectionsOf(session.model).flatMap((section) =>
      section.paragraph === undefined ? [] : [section.paragraph],
    ),
  );
  if (breaks.size === 0) return 0;
  return session.slots().filter((entry) => entry.start < slot.start && breaks.has(entry.element)).length;
};

const unreferenced = (properties: XmlElement): void => {
  properties.children = properties.children.filter(
    (child) => child.kind !== 'element' || !/^(header|footer)Reference$/.test(child.localName),
  );
};

const forgetAll = (session: EditSession, slot: ParagraphSlot): void => {
  session.model.context.forgetSubtree(session.model.body().element);
  session.touched(slot.story);
};

const previousParagraph = (element: XmlElement): XmlElement | undefined => {
  const siblings = childElements(element.parent ?? element);
  const before = siblings[siblings.indexOf(element) - 1];
  return before !== undefined && isWElement(before, 'p') && sectionBreakOf(before) === undefined
    ? before
    : undefined;
};

const blankBefore = (element: XmlElement): XmlElement => {
  const parent = element.parent ?? element;
  const paragraph = createWElement(parent, 'p');
  insertChild(parent, indexOfChild(parent, element), paragraph);
  return paragraph;
};

export const canBreakSection = (session: EditSession, pos: DocPos): boolean => {
  const slot = session.slotOf(pos);
  return slot !== undefined && slot.cell === undefined && session.model.story(slot.story)?.isBody === true;
};

export const breakSectionAt = (
  session: EditSession,
  pos: DocPos,
  type: SectionBreakType,
): XmlElement | undefined => {
  const target = session.resolve(pos);
  if (target === undefined || !canBreakSection(session, pos)) return undefined;
  const { slot, offset } = target;
  const { model } = session;
  const following = sectionsOf(model)[sectionIndexOfSlot(session, slot)];
  if (following === undefined) return undefined;
  const kept = following.properties.ensure();
  const copy = cloneNode(kept) as XmlElement;
  const first = offset === 0 ? (previousParagraph(slot.element) ?? blankBefore(slot.element)) : slot.element;
  const next = offset === 0 ? slot.element : splitParagraphAt(model, slot.element, offset);
  if (next === undefined) return undefined;
  insertOrdered(ParagraphProperties.inOwner(first).ensure(), copy);
  const second = sectionBreakOf(next) ?? kept;
  unreferenced(second);
  const properties = Sections.of(second);
  properties.type = type === 'nextPage' ? undefined : type;
  properties.titlePage = undefined;
  forgetAll(session, slot);
  session.relayout();
  return next;
};

export type PageScope = 'document' | 'section' | 'forward' | 'selection';

export const sectionsFor = (
  session: EditSession,
  selection: EditSelection,
  scope: PageScope,
): readonly DocSection[] => {
  const all = sectionsOf(session.model);
  if (scope === 'document') return all;
  const at = sectionIndexAt(session, selection);
  if (scope === 'section') return all.slice(at, at + 1);
  const from = selection.anchor < selection.focus ? selection.anchor : selection.focus;
  const start = session.slotOf(from)?.start ?? from;
  const end = selection.anchor < selection.focus ? selection.focus : selection.anchor;
  const startsSection = (pos: DocPos): boolean => {
    const slot = session.slotOf(pos);
    if (slot === undefined) return false;
    const index = sectionIndexOfSlot(session, slot);
    const first = session.slots().find(
      (entry) => entry.story === slot.story && sectionIndexOfSlot(session, entry) === index,
    );
    return first?.element === slot.element;
  };
  if (!canBreakSection(session, start)) return all.slice(at, at + 1);
  const startSlot = session.slotOf(start);
  const base = startSlot === undefined ? at : sectionIndexOfSlot(session, startSlot);
  let last: number | undefined;
  if (scope === 'selection' && canBreakSection(session, end)) {
    const slot = session.slotOf(end);
    const slots = session.slots();
    const next = slot === undefined ? undefined : slots[slots.indexOf(slot) + 1];
    const inside = slot !== undefined && sectionBreakOf(slot.element) === undefined;
    if (inside && next !== undefined && next.story === slot.story && next.cell === undefined) {
      breakSectionAt(session, next.start, 'nextPage');
    }
    last = 1;
  }
  const fresh = !startsSection(start);
  if (fresh) breakSectionAt(session, start, 'nextPage');
  const opening = base + (fresh ? 1 : 0);
  return sectionsOf(session.model).slice(opening, last === undefined ? undefined : opening + last);
};

export interface PageState {
  readonly section: number;
  readonly sections: number;
  readonly page: number;
  readonly pages: number;
  readonly width: number;
  readonly height: number;
  readonly orientation: PageOrientation;
  readonly margins: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  readonly headerDistance: number;
  readonly footerDistance: number;
  readonly columns: number;
  readonly columnSpace: number;
  readonly differentFirst: boolean;
  readonly differentOddEven: boolean;
  readonly startAt: number | undefined;
  readonly numberFormat: string;
  readonly border: { readonly style: string; readonly size: number; readonly color: string } | undefined;
  readonly mixed: boolean;
}

export const pageStateOf = (
  session: EditSession,
  selection: EditSelection,
): PageState | undefined => {
  const all = sectionsOf(session.model);
  const section = sectionIndexAt(session, selection);
  const own = (all[section] ?? all[all.length - 1])?.properties;
  if (own === undefined) return undefined;
  const { width, height } = own.pageSize;
  const { top, right, bottom, left, header, footer } = own.margins;
  const edge = own.borders.element === undefined ? undefined : own.borders.side('top');
  const shape = (properties: SectionProperties): string =>
    JSON.stringify([properties.pageSize, properties.margins]);
  return {
    section,
    sections: all.length,
    page: pageAt(session, selection)?.index ?? 0,
    pages: session.layout.pages.length,
    width,
    height,
    orientation: width > height ? 'landscape' : 'portrait',
    margins: { top, right, bottom, left },
    headerDistance: header,
    footerDistance: footer,
    columns: own.columnCount,
    columnSpace: own.columnSpacing,
    differentFirst: own.titlePage === true,
    differentOddEven: session.model.settings?.evenAndOddHeaders === true,
    startAt: own.pageNumberStart,
    numberFormat: own.pageNumberFormat ?? 'decimal',
    border:
      edge?.style === undefined || edge.style === 'none' || edge.style === 'nil'
        ? undefined
        : { style: edge.style, size: edge.size ?? 4, color: edge.color ?? 'auto' },
    mixed: new Set(all.map((entry) => shape(entry.properties))).size > 1,
  };
};
