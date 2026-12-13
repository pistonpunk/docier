import type { Mp } from '../units/index.js';
import { mp, twip, twipToMp } from '../units/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type { DocumentModel, SectionBreakType, SectionProperties } from '../model/index.js';
import {
  DEFAULT_FOOTER_DISTANCE,
  DEFAULT_GUTTER,
  DEFAULT_HEADER_DISTANCE,
  DEFAULT_MARGIN_BOTTOM,
  DEFAULT_MARGIN_LEFT,
  DEFAULT_MARGIN_RIGHT,
  DEFAULT_MARGIN_TOP,
  DEFAULT_PAGE_HEIGHT,
  DEFAULT_PAGE_WIDTH,
  SectionProperties as SectionPropertiesClass,
} from '../model/index.js';
import type { HeaderFooterVariant, PageKind, Rect } from './types.js';
import type { LayoutDiagnostic } from './types.js';
import type { IngestedDocument, IngestedParagraph } from './ingest.js';

export interface Section {
  readonly index: number;
  readonly breakType: SectionBreakType;
  readonly firstBlock: number;
  readonly blockCount: number;
  readonly page: Rect;
  readonly contentBox: Rect;
  readonly contentBoxes: Readonly<Record<HeaderFooterVariant, Rect>>;
  readonly pageWidth: Mp;
  readonly pageHeight: Mp;
  readonly titlePage: boolean;
  readonly evenAndOddHeaders: boolean;
  readonly headerDistance: Mp;
  readonly footerDistance: Mp;
  readonly columnCount: number;
  readonly columnSpace: Mp;
  readonly lineNumbering: LineNumbering | undefined;
  readonly verticalAlignment: SectionVerticalAlignment;
  readonly documentGrid: DocumentGrid | undefined;
  readonly pageNumberStart: number | undefined;
  readonly pageNumberFormat: string | undefined;
  readonly propertiesElement: XmlElement | undefined;
}

export interface DocumentGrid {
  readonly linePitch: Mp;
  readonly charSpace: number | undefined;
  readonly charPitch: Mp | undefined;
}

const documentGridOf = (properties: SectionProperties | undefined): DocumentGrid | undefined => {
  const type = properties?.documentGridType;
  if (type === undefined || type === 'default') return undefined;
  const pitch = properties?.documentGridLinePitch;
  if (pitch === undefined) return undefined;
  return {
    linePitch: twipToMp(pitch),
    charSpace: properties?.documentGridCharSpace,
    charPitch: undefined,
  };
};

export type SectionVerticalAlignment = 'top' | 'center' | 'bottom' | 'both';

const verticalAlignmentOf = (properties: SectionProperties | undefined): SectionVerticalAlignment => {
  const raw = properties?.verticalAlignment;
  if (raw === 'center' || raw === 'bottom' || raw === 'both') return raw;
  return 'top';
};

export type LineNumberRestart = 'newPage' | 'newSection' | 'continuous';

export interface LineNumbering {
  readonly countBy: number;
  readonly start: number;
  readonly restart: LineNumberRestart;
  readonly distance: Mp;
}

const lineNumberingOf = (properties: SectionProperties | undefined): LineNumbering | undefined => {
  if (properties === undefined || properties.lineNumbering === undefined) return undefined;
  const restart = properties.lineNumberRestart;
  return {
    countBy: properties.lineNumberCountBy ?? 1,
    start: properties.lineNumberStart ?? 1,
    restart:
      restart === 'newSection' || restart === 'continuous' ? restart : 'newPage',
    distance: twipToMp(properties.lineNumberDistance ?? twip(DEFAULT_LINE_NUMBER_DISTANCE)),
  };
};

export const columnBoxesOf = (
  contentBox: Rect,
  count: number,
  space: Mp,
): readonly Rect[] => {
  if (count <= 1) return [contentBox];
  const gap = mp(space > 0 ? space : mp(0));
  const total = mp(contentBox.width - gap * (count - 1));
  if (total <= 0) return [contentBox];
  const width = mp(Math.floor((total as number) / count));
  const boxes: Rect[] = [];
  for (let index = 0; index < count; index += 1) {
    boxes.push({
      x: mp((contentBox.x as number) + index * ((width as number) + (gap as number))),
      y: contentBox.y,
      width,
      height: contentBox.height,
    });
  }
  return boxes;
};

export const contentBoxFor = (section: Section, variant: HeaderFooterVariant): Rect =>
  section.contentBoxes[variant];

export const withContentBoxes = (
  section: Section,
  boxes: Readonly<Record<HeaderFooterVariant, Rect>>,
): Section => ({
  ...section,
  contentBoxes: boxes,
});

export const pageVariantOf = (
  section: Section,
  kind: PageKind,
  firstOfSection: boolean,
  evenAndOddHeaders: boolean,
): HeaderFooterVariant => {
  if (firstOfSection && section.titlePage) return 'first';
  if (evenAndOddHeaders && kind === 'even') return 'even';
  return 'default';
};

const DEFAULT_COLUMN_SPACE = 720;
const DEFAULT_LINE_NUMBER_DISTANCE = 360;

export const rectOf = (x: Mp, y: Mp, width: Mp, height: Mp): Rect => ({ x, y, width, height });

const geometryOf = (properties: SectionProperties | undefined): { page: Rect; contentBox: Rect } => {
  const size = properties?.pageSize;
  const margins = properties?.margins;
  const width = twipToMp(size?.width ?? DEFAULT_PAGE_WIDTH);
  const height = twipToMp(size?.height ?? DEFAULT_PAGE_HEIGHT);
  const top = twipToMp(margins?.top ?? DEFAULT_MARGIN_TOP);
  const right = twipToMp(margins?.right ?? DEFAULT_MARGIN_RIGHT);
  const bottom = twipToMp(margins?.bottom ?? DEFAULT_MARGIN_BOTTOM);
  const left = twipToMp(margins?.left ?? DEFAULT_MARGIN_LEFT);
  const gutter = twipToMp(margins?.gutter ?? DEFAULT_GUTTER);
  return {
    page: rectOf(mp(0), mp(0), width, height),
    contentBox: rectOf(
      mp(left + gutter),
      top,
      mp(width - left - right - gutter),
      mp(height - top - bottom),
    ),
  };
};

export const buildSections = (
  ingested: IngestedDocument,
  diagnostics: LayoutDiagnostic[],
): readonly Section[] => {
  const groups: IngestedParagraph[][] = [];
  let current: IngestedParagraph[] = [];
  for (const paragraph of ingested.paragraphs) {
    current.push(paragraph);
    if (paragraph.endsSection) {
      groups.push(current);
      current = [];
    }
  }
  groups.push(current);

  const tail = ingested.bodySectionPropertiesElement;
  const sections: Section[] = [];
  let firstBlock = 0;

  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index] ?? [];
    const last = group[group.length - 1];
    const element =
      index === groups.length - 1 ? tail : last?.sectionPropertiesElement ?? tail;
    const properties =
      element === undefined ? undefined : SectionPropertiesClass.of(element);
    const { page, contentBox } = geometryOf(properties);
    const breakType: SectionBreakType = index === 0 ? 'nextPage' : properties?.effectiveType ?? 'nextPage';
    const margins = properties?.margins;

    if (properties !== undefined) {
      if (properties.columnCount > 1 && properties.columns?.children.some((child) => child.kind === 'element' && child.localName === 'col')) {
        diagnostics.push({
          code: 'columnsNotLaidOut',
          severity: 'info',
          message: `section ${index} sets individual column widths; this slice shares the width between them`,
          docPos: undefined,
        });
      }
      if (properties.documentGrid !== undefined && properties.documentGridCharSpace === undefined) {
        diagnostics.push({
          code: 'documentGridNotLaidOut',
          severity: 'info',
          message: `section ${index} snaps its lines to a document grid and declares no character pitch`,
          docPos: undefined,
        });
      }
    }

    sections.push({
      index,
      breakType,
      firstBlock,
      blockCount: group.length,
      page,
      contentBox,
      contentBoxes: { default: contentBox, first: contentBox, even: contentBox },
      pageWidth: page.width,
      pageHeight: page.height,
      titlePage: properties?.titlePage === true,
      evenAndOddHeaders: properties?.evenAndOddHeaders === true,
      headerDistance: twipToMp(margins?.header ?? DEFAULT_HEADER_DISTANCE),
      footerDistance: twipToMp(margins?.footer ?? DEFAULT_FOOTER_DISTANCE),
      lineNumbering: lineNumberingOf(properties),
      verticalAlignment: verticalAlignmentOf(properties),
      documentGrid: documentGridOf(properties),
      columnCount: properties?.columnCount ?? 1,
      columnSpace: twipToMp(properties?.columnSpacing ?? twip(DEFAULT_COLUMN_SPACE)),
      pageNumberStart: properties?.pageNumberStart,
      pageNumberFormat: properties?.pageNumberFormat,
      propertiesElement: element,
    });
    firstBlock += group.length;
  }

  return sections;
};

export const sectionOfBlock = (
  sections: readonly Section[],
  block: number,
): Section | undefined => {
  let found: Section | undefined;
  for (const section of sections) {
    if (block >= section.firstBlock && block < section.firstBlock + section.blockCount) {
      found = section;
    }
  }
  return found ?? sections[sections.length - 1];
};

export const geometryChanged = (a: Section, b: Section): boolean =>
  a.pageWidth !== b.pageWidth || a.pageHeight !== b.pageHeight;

const BORDER_SPACE_POINTS = 24;

export const pageBorderBoxOf = (section: Section): Rect => {
  const { propertiesElement, page, contentBox } = section;
  if (propertiesElement === undefined) return page;
  const { borders } = SectionPropertiesClass.of(propertiesElement);
  const fromPage = borders.element?.attributes.some(
    (attribute) => attribute.localName === 'offsetFrom' && attribute.value === 'page',
  );
  const gap = (side: 'top' | 'right' | 'bottom' | 'left'): number =>
    (borders.side(side).space ?? (fromPage === true ? BORDER_SPACE_POINTS : 1)) * 1000;
  const box = fromPage === true ? page : contentBox;
  const sign = fromPage === true ? 1 : -1;
  const left = box.x + sign * gap('left');
  const top = box.y + sign * gap('top');
  return {
    x: mp(left),
    y: mp(top),
    width: mp(Math.max(0, box.x + box.width - sign * gap('right') - left)),
    height: mp(Math.max(0, box.y + box.height - sign * gap('bottom') - top)),
  };
};

export const pageBackgroundOf = (model: DocumentModel): string | undefined => {
  const element = model.body().element.parent?.children.find(
    (child): child is XmlElement => child.kind === 'element' && child.localName === 'background',
  );
  const color = element?.attributes.find((attribute) => attribute.localName === 'color')?.value;
  return color !== undefined && /^[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : undefined;
};
