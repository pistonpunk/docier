import type { Mp, Twip } from '../units/index.js';
import { mp, twip, twipToMp } from '../units/index.js';
import { Story } from '../model/index.js';
import type { DocumentModel } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type { TextMeasurer } from '../measure/index.js';
import { SINGLE_LINE_MULTIPLE, autoSpacing, createDeterministicMeasurer } from '../measure/index.js';
import { ingest } from './ingest.js';
import { themeResolutionOf } from './theme-resolution.js';
import type { IngestedTable } from './table-ingest.js';
import { formatCounter } from './numbering.js';
import type { Section } from './sections.js';
import type { DocumentGrid } from './sections.js';
import {
  buildSections,
  pageBackgroundOf,
  pageBorderBoxOf,
  columnBoxesOf,
  pageVariantOf,
  sectionOfBlock,
  withContentBoxes,
} from './sections.js';
import { LayoutCache } from './cache.js';
import type { ThemeResolution } from './format.js';
import { DEFAULT_FONT_SIZE, fallbackRunFormat, runFormatOf } from './format.js';
import type { ParagraphWidths, PreparedParagraph } from './paragraph-blocks.js';
import { buildParagraphBlock, prepareParagraphs, widthsOfPrepared } from './paragraph-blocks.js';
import { alignedOffset, bandOfFloat } from './assembly.js';
import type { SideBand } from './assembly.js';
import type { PreparedTable, TablePrepareRequest } from './table-prepare.js';
import { prepareTables } from './table-prepare.js';
import type { FlowBlock, PageState, PaginateBlock, PaginationResult } from './paginate.js';
import { flowParagraphBlock, flowTableBlock, paginateFlow } from './paginate.js';
import type { PageHeaderFooter } from './finalize.js';
import { STRONG_LTR, STRONG_RTL, finalize, lineCountOf, movedFragment } from './finalize.js';
import type { BorderSet, FootnoteAreaFragment, ObjectPlacement } from './types.js';
import type {
  BlockFragment,
  HeaderFooterFragment,
  HeaderFooterVariant,
  LayoutDiagnostic,
  LayoutResult,
  Rect,
  TableFragment,
} from './types.js';
import type { HeaderFooterSlot, RegionLayout } from './header-footer.js';
import { HEADER_FOOTER_VARIANTS, layoutCachedRegion, layoutRegion, resolveHeaderFooterPlan, storyLayoutOf } from './header-footer.js';
import type { PageFieldValues } from './fields.js';
import type { PlaceholderView } from './placeholders.js';
import { maxMp, minMp } from '../units/index.js';
import { SectionProperties } from '../model/index.js';
import { borderSetOf } from './table-borders.js';

export const DEFAULT_TAB_STOP_TWIPS = 720;

export const MAX_PAGE_COUNT_ITERATIONS = 4;

export const FOOTNOTE_SEPARATOR_MP = 12000;

export const FOOTNOTE_RULE_MP = 500;

export const FLOW_HEIGHT_MP = 1_000_000_000;

export interface LayoutOptions {
  readonly flowWidth?: Mp;
  readonly measurer?: TextMeasurer;
  readonly defaultFontFamily?: string;
  readonly defaultTabStop?: Twip;
  readonly widowControl?: boolean;
  readonly storyId?: string;
  readonly showMarks?: boolean;
  readonly placeholders?: PlaceholderView | undefined;
}

const rectOf = (x: Mp, y: Mp, width: Mp, height: Mp): Rect => ({ x, y, width, height });

const placeBlocks = (
  blocks: readonly BlockFragment[],
  dy: Mp,
  lineId: number,
  idBase: number,
  page: number,
): { readonly blocks: readonly BlockFragment[]; readonly nextLineId: number } => {
  let next = lineId;
  const placed = blocks.map((block): BlockFragment => {
    const moved = movedFragment(block, {
      dy,
      id: block.cell === undefined ? block.id + idBase : block.id,
      page,
      lineId: next,
    });
    next -= lineCountOf(block);
    return moved;
  });
  return { blocks: placed, nextLineId: next };
};

const shifted = (box: Rect, dy: Mp): Rect => ({ ...box, y: mp(box.y + dy) });

const placeTables = (
  tables: readonly TableFragment[],
  dy: Mp,
  page: number,
): readonly TableFragment[] =>
  tables.map((table) => ({
    ...table,
    box: shifted(table.box, dy),
    rows: table.rows.map((row) => ({
      ...row,
      page,
      box: shifted(row.box, dy),
      cells: row.cells.map((cell) => ({
        ...cell,
        box: shifted(cell.box, dy),
        contentBox: shifted(cell.contentBox, dy),
        clip: cell.clip === undefined ? undefined : shifted(cell.clip, dy),
      })),
    })),
  }));

const dedupe = (diagnostics: readonly LayoutDiagnostic[]): readonly LayoutDiagnostic[] => {
  const seen = new Set<string>();
  const out: LayoutDiagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const key = `${diagnostic.code}|${diagnostic.message}|${diagnostic.docPos ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(diagnostic);
  }
  return out;
};

const DEFAULT_FLOAT_GAP = mp(9000);

const CHAR_SPACE_DIVISOR = 4096;

const normalSizeOf = (
  model: DocumentModel,
  family: string,
  theme: ThemeResolution | undefined,
): Mp => {
  const styles = model.styles;
  const element = styles?.defaultRunPropertiesElement();
  if (element === undefined) return DEFAULT_FONT_SIZE;
  return runFormatOf(
    model.resolver.resolveRun({
      runProperties: element,
      paragraphProperties: undefined,
      tableStyle: undefined,
      numbering: undefined,
    }),
    family,
    theme,
  ).size;
};

const gridWithPitch = (
  grid: DocumentGrid | undefined,
  normalSize: Mp,
): DocumentGrid | undefined => {
  if (grid === undefined || grid.charSpace === undefined) return grid;
  const delta = mp((grid.charSpace / CHAR_SPACE_DIVISOR) * 1000);
  return { ...grid, charPitch: mp((normalSize as number) + (delta as number)) };
};

const tabStopTwips = (model: DocumentModel): Twip => {
  const raw = model.settings?.defaultTabStop;
  return raw === undefined || raw <= 0 ? twip(DEFAULT_TAB_STOP_TWIPS) : twip(raw);
};



const flowSections = (
  sections: readonly Section[],
  flowWidth: Mp | undefined,
): readonly Section[] => {
  if (flowWidth === undefined || flowWidth <= 0) return sections;
  return sections.map((section) => {
    const box: Rect = { x: mp(0), y: mp(0), width: flowWidth, height: mp(FLOW_HEIGHT_MP) };
    return {
      ...withContentBoxes(section, { default: box, first: box, even: box }),
      contentBox: box,
      page: { x: section.page.x, y: section.page.y, width: flowWidth, height: box.height },
    };
  });
};

const contentBoxOf = (section: Section | undefined): { x: Mp; width: Mp } => {
  if (section === undefined) return { x: mp(0), width: mp(0) };
  const column = columnBoxesOf(section.contentBox, section.columnCount, section.columnSpace)[0];
  return { x: column?.x ?? mp(0), width: column?.width ?? mp(0) };
};

let fallbackMeasurer: TextMeasurer | undefined;

const sharedMeasurer = (): TextMeasurer => {
  fallbackMeasurer ??= createDeterministicMeasurer();
  return fallbackMeasurer;
};

export const layoutDocument = (
  model: DocumentModel,
  options: LayoutOptions = {},
  persistent?: LayoutCache,
): LayoutResult => {
  const cache = persistent ?? new LayoutCache();
  const measurer = options.measurer ?? sharedMeasurer();
  const defaultFontFamily = options.defaultFontFamily ?? measurer.fallbackFamily;
  const normalSize = normalSizeOf(model, defaultFontFamily, themeResolutionOf(model));
  const defaultTabStop = options.defaultTabStop ?? tabStopTwips(model);
  const defaultTabStopMp: Mp = twipToMp(defaultTabStop);
  const diagnostics: LayoutDiagnostic[] = [];

  const showMarks = options.showMarks ?? false;
  const fonts = cache.begin(model, {
    measurer,
    defaultFontFamily,
    defaultTabStop: defaultTabStopMp,
    marks: showMarks,
  });
  const paint = cache.paint;
  fonts.begin();

  const theme = themeResolutionOf(model);
  const ingested = ingest(model, {
    defaultFontFamily,
    defaultTabStop: defaultTabStopMp,
    theme,
    cache,
    placeholders: options.placeholders,
  });
  const sections: readonly Section[] = flowSections(
    buildSections(ingested, diagnostics),
    options.flowWidth,
  );
  const hash = ingested.hash;
  hash.field(measurer.id);
  hash.field(defaultFontFamily);
  hash.field(defaultTabStop);
  hash.field(options.widowControl ?? true);
  hash.field(showMarks);
  const evenAndOddHeaders =
    model.settings?.evenAndOddHeaders === true || sections.some((section) => section.evenAndOddHeaders);
  hash.field(evenAndOddHeaders);
  for (const section of sections) {
    hash.field(section.index);
    hash.field(section.breakType);
    hash.field(section.firstBlock);
    hash.field(section.page.width);
    hash.field(section.page.height);
    hash.field(section.contentBox.x);
    hash.field(section.contentBox.y);
    hash.field(section.contentBox.width);
    hash.field(section.contentBox.height);
    hash.field(section.titlePage);
    hash.field(section.headerDistance);
    hash.field(section.footerDistance);
  }
  hash.field(pageBackgroundOf(model));
  for (const block of ingested.blocks) hash.field(block.kind);

  const prepared: readonly PreparedParagraph[] = prepareParagraphs(ingested.paragraphs, {
    measurer,
    fonts,
    paint,
    hash,
    cache,
  });
  const defaultLineBox = fonts.face(
    fallbackRunFormat(defaultFontFamily),
    autoSpacing(SINGLE_LINE_MULTIPLE),
  ).lineBox;

  const paragraphWidths: ParagraphWidths = {
    get: (index) => {
      const entry = prepared[index];
      return entry === undefined ? undefined : widthsOfPrepared(entry);
    },
  };

  const paragraphBlocks: (PaginateBlock | undefined)[] = [];
  for (const block of ingested.blocks) {
    if (block.kind !== 'paragraph') continue;
    const entry = prepared[block.paragraph.index];
    if (entry === undefined) continue;
    const box = contentBoxOf(sectionOfBlock(sections, block.paragraph.index) ?? sections[0]);
    const owner = sectionOfBlock(sections, block.paragraph.index) ?? sections[0];
    paragraphBlocks[block.paragraph.index] = buildParagraphBlock(
      entry,
      box.x,
      box.width,
      {
        defaultTabStop: defaultTabStopMp,
        documentGrid: gridWithPitch(owner?.documentGrid, normalSize),
      },
    );
  }

  const requestOrder = new Map<IngestedTable, number>();
  const requests: TablePrepareRequest[] = [];
  for (const block of ingested.blocks) {
    if (block.kind !== 'table') continue;
    const box = contentBoxOf(sectionOfBlock(sections, block.table.paragraphIndex) ?? sections[0]);
    requestOrder.set(block.table, requests.length);
    requests.push({ table: block.table, containerX: box.x, available: box.width });
  }
  const tablePrepare = prepareTables(
    { prepared, paragraphWidths, defaultTabStop: defaultTabStopMp, defaultLineBox,
      contentX: contentBoxOf(sections[0]).x },
    requests,
  );
  for (const block of tablePrepare.blocks) paragraphBlocks[block.index] = block;

  const flow: FlowBlock[] = [];
  const rebuildFlow = (): void => {
    flow.length = 0;
    for (const block of ingested.blocks) {
      if (block.kind === 'paragraph') {
        const laid = paragraphBlocks[block.paragraph.index];
        if (laid !== undefined) flow.push(flowParagraphBlock(laid));
        continue;
      }
      const at = requestOrder.get(block.table);
      const table: PreparedTable | undefined = at === undefined ? undefined : tablePrepare.tables[at];
      if (table !== undefined) flow.push(flowTableBlock(table));
    }
  };
  rebuildFlow();

  for (const diagnostic of ingested.diagnostics) diagnostics.push(diagnostic);
  for (const diagnostic of tablePrepare.diagnostics) diagnostics.push(diagnostic);
  for (const diagnostic of coverageDiagnostics(
    ingested.hasThemeFonts,
    ingested.hasFields,
    ingested.hasUnresolvedDrawings,
  )) {
    diagnostics.push(diagnostic);
  }
  if (sections.some((section) => section.contentBox.width <= 0)) {
    diagnostics.push({
      code: 'zeroContentBox',
      severity: 'error',
      message: 'a section has no content width; its lines overflow the page',
      docPos: undefined,
    });
  }
  if (
    prepared.some(
      (entry) =>
        entry.paragraph.format.direction === 'rtl' &&
        entry.measured.some(
          (item) =>
            STRONG_RTL.test(item.atom.text) && STRONG_LTR.test(item.atom.text),
        ),
    )
  ) {
    diagnostics.push({
      code: 'rtlLayoutPartial',
      severity: 'info',
      message:
        'a word mixing right to left and left to right letters takes one direction for the whole word, so its latin part is turned around with it',
      docPos: undefined,
    });
  }
  if (
    prepared.some((entry) =>
      entry.paragraph.format.tabStops.some(
        (stop) => stop.alignment === 'bar',
      ),
    )
  ) {
    diagnostics.push({
      code: 'tabStopsPartial',
      severity: 'info',
      message: 'a bar tab stop is not drawn',
      docPos: undefined,
    });
  }

  const plan = resolveHeaderFooterPlan(model, sections);
  for (const sectionPlan of plan.sections) {
    for (const variant of HEADER_FOOTER_VARIANTS) {
      hash.field(sectionPlan.header[variant]?.story.id);
      hash.field(sectionPlan.footer[variant]?.story.id);
    }
  }
  for (const story of plan.stories) hash.field(story.id);

  const blockIdBases = new Map<string, number>();
  let nextBlockId = ingested.blocks.length + 1;
  const blockIdBase = (storyId: string, paragraphCount: number): number => {
    const existing = blockIdBases.get(storyId);
    if (existing !== undefined) return existing;
    const base = nextBlockId;
    nextBlockId += paragraphCount + 2;
    blockIdBases.set(storyId, base);
    return base;
  };

  const regionCache = new Map<string, HeaderFooterFragment>();
  const regionTextBoxes = new Map<string, XmlElement>();
  const regionLayouts = new Set<RegionLayout>();
  let regionLineId = -1;

  const regionOf = (
    section: Section,
    page: number,
    variant: HeaderFooterVariant,
    slot: HeaderFooterSlot | undefined,
    values: PageFieldValues,
  ): HeaderFooterFragment | undefined => {
    if (slot === undefined) return undefined;
    const key = `${slot.story.id}|${section.index}|${variant}|${page}|${values.pages}|${values.sectionPages}`;
    const cached = regionCache.get(key);
    if (cached !== undefined) return cached;
    const layout = layoutCachedRegion(
      {
        model,
        story: slot.story,
        page,
        values,
        x: section.contentBox.x,
        width: section.contentBox.width,
        blockIdBase: 0,
        lineIdBase: 0,
        measurer,
        fonts,
        paint,
        hash,
        defaultFontFamily,
        defaultTabStop: defaultTabStopMp,
        diagnostics,
        marks: showMarks,
        placeholders: options.placeholders,
      },
      cache,
    );
    for (const [objectId, element] of layout.textBoxes) {
      if (!regionTextBoxes.has(objectId)) regionTextBoxes.set(objectId, element);
    }
    regionLayouts.add(layout);
    const distance = slot.kind === 'header' ? section.headerDistance : section.footerDistance;
    const y = slot.kind === 'header'
      ? distance
      : mp(section.page.y + section.page.height - distance - layout.height);
    const placed = placeBlocks(
      layout.blocks,
      y,
      regionLineId,
      blockIdBase(slot.story.id, slot.story.paragraphCount),
      page,
    );
    regionLineId = placed.nextLineId;
    const fragment: HeaderFooterFragment = {
      kind: slot.kind,
      storyId: slot.story.id,
      variant,
      section: section.index,
      distance,
      box: rectOf(section.contentBox.x, y, section.contentBox.width, layout.height),
      blocks: placed.blocks,
      tables: placeTables(layout.tables, y, page),
    };
    regionCache.set(key, fragment);
    return fragment;
  };

  const notesStory = model.stories().find((story) => story.kind === 'footnote');
  const noteIdsPerPage = (paginated: PaginationResult): ReadonlyMap<number, readonly number[]> => {
    const out = new Map<number, number[]>();
    if (notesStory === undefined || !prepared.some((entry) => entry.noted)) return out;
    const seen = new Set<string>();
    for (const piece of paginated.pieces) {
      const block = paragraphBlocks[piece.block];
      if (block === undefined) continue;
      const key = `${String(piece.page)}:${String(piece.block)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ids: number[] = [];
      for (let index = piece.lineStart; index < piece.lineEnd; index += 1) {
        for (const placed of block.lines[index]?.placed ?? []) {
          const noteId = placed.measured.atom.noteId;
          if (noteId === undefined || noteId <= 0) continue;
          if (ids.includes(noteId)) continue;
          ids.push(noteId);
        }
      }
      if (ids.length === 0) continue;
      const existing = out.get(piece.page) ?? [];
      for (const id of ids) if (!existing.includes(id)) existing.push(id);
      out.set(piece.page, existing);
    }
    return out;
  };

  const footnoteAreasFor = (
    paginated: PaginationResult,
    regions: RegionsForResult,
  ): { readonly byPage: ReadonlyMap<number, FootnoteAreaFragment>; readonly reserves: ReadonlyMap<number, Mp> } => {
    const byPage = new Map<number, FootnoteAreaFragment>();
    const reserves = new Map<number, Mp>();
    if (notesStory === undefined) return { byPage, reserves };
    const wanted = noteIdsPerPage(paginated);
    let lineIdBase = -1;
    for (const page of paginated.pages) {
      const ids = wanted.get(page.index) ?? [];
      if (ids.length === 0) continue;
      const box = page.contentBox;
      const laid: RegionLayout[] = [];
      let stacked = 0;
      for (const id of ids) {
        const note = notesStory.note(id);
        if (note === undefined) continue;
        const story = new Story({
          kind: 'footnote',
          id: `footnote:${String(id)}`,
          partName: notesStory.partName,
          element: note.element,
          context: model.context,
        });
        const one = layoutRegion({
          model,
          story,
          page: page.index,
          values: { page: page.index + 1, pages: paginated.pages.length, section: page.section + 1, sectionPages: 1 },
          x: box.x,
          width: box.width,
          blockIdBase: blockIdBase(story.id, story.paragraphCount),
          lineIdBase: 0,
          measurer,
          fonts,
          paint,
          hash,
          defaultFontFamily,
          defaultTabStop: defaultTabStopMp,
          diagnostics,
          marks: showMarks,
          cache,
        });
        laid.push(one);
        stacked += one.height;
      }
      if (laid.length === 0) continue;
      const height = mp(stacked + FOOTNOTE_SEPARATOR_MP);
      const footer = regions.byPage.get(page.index)?.footer;
      const textBottom = mp(page.contentBox.y + page.contentBox.height);
      const bottom = footer === undefined ? textBottom : minMp(footer.box.y, textBottom);
      const top = mp(bottom - height);
      const blocks: BlockFragment[] = [];
      let y = FOOTNOTE_SEPARATOR_MP;
      for (const one of laid) {
        const placed = placeBlocks(one.blocks, mp(top + y), lineIdBase, 0, page.index);
        lineIdBase = placed.nextLineId;
        for (const entry of placed.blocks) blocks.push(entry);
        y += one.height;
      }
      const area: FootnoteAreaFragment = {
        box: rectOf(box.x, top, box.width, height),
        separatorY: top,
        separatorWidth: mp(Math.round(box.width / 3)),
        separatorHeight: mp(FOOTNOTE_RULE_MP),
        blocks,
        noteIds: ids,
      };
      byPage.set(page.index, area);
      reserves.set(page.index, height);
    }
    return { byPage, reserves };
  };

  const regionsFor = (
    paginated: PaginationResult,
  ): RegionsForResult => {
    const firstPageOfSection = new Map<number, number>();
    const sectionPageCounts = new Map<number, number>();
    for (const page of paginated.pages) {
      if (!firstPageOfSection.has(page.section)) firstPageOfSection.set(page.section, page.index);
      sectionPageCounts.set(page.section, (sectionPageCounts.get(page.section) ?? 0) + 1);
    }
    const byPage = new Map<number, PageHeaderFooter>();
    const reserves = new Map<string, RegionReserve>();
    let number = 0;
    for (const page of paginated.pages) {
      const section = sections[page.section];
      if (section === undefined) continue;
      const opens = firstPageOfSection.get(page.section) === page.index;
      number = (opens ? section.pageNumberStart : undefined) ?? number + 1;
      const variant = pageVariantOf(
        section,
        page.kind,
        opens,
        evenAndOddHeaders,
      );
      const values: PageFieldValues = {
        page: number,
        pageLabel: formatCounter(section.pageNumberFormat ?? 'decimal', number),
        pages: paginated.pages.length,
        section: section.index + 1,
        sectionPages: sectionPageCounts.get(page.section) ?? 1,
      };
      const sectionPlan = plan.sections[section.index];
      const header = regionOf(section, page.index, variant, sectionPlan?.header[variant], values);
      const footer = regionOf(section, page.index, variant, sectionPlan?.footer[variant], values);
      byPage.set(page.index, { header, footer, footnotes: undefined });
      const key = reserveKey(section.index, variant);
      const existing = reserves.get(key) ?? {
        header: undefined,
        footer: undefined,
        footnotes: undefined,
      };
      reserves.set(key, {
        header: widest(existing.header, header?.box.height),
        footer: widest(existing.footer, footer?.box.height),
      });
    }
    return { byPage, reserves };
  };

  const sectionColumnBoxes = (): ReadonlyMap<number, readonly Rect[]> => {
    const boxes = new Map<number, readonly Rect[]>();
    for (const section of sections) {
      boxes.set(
        section.index,
        columnBoxesOf(section.contentBox, section.columnCount, section.columnSpace),
      );
    }
    return boxes;
  };

  const sectionPageBorders = (): ReadonlyMap<number, BorderSet> => {
    const out = new Map<number, BorderSet>();
    for (const section of sections) {
      const element = section.propertiesElement;
      if (element === undefined) continue;
      const set = borderSetOf(SectionProperties.of(element).borders);
      const painted =
        set.top !== undefined || set.right !== undefined || set.bottom !== undefined || set.left !== undefined;
      if (painted) out.set(section.index, set);
    }
    return out;
  };

  const REBUILDABLE: ReadonlySet<string> = new Set(['square', 'tight', 'through']);

  const bandsEqual = (
    first: ReadonlyMap<number, readonly SideBand[]>,
    second: ReadonlyMap<number, readonly SideBand[]>,
  ): boolean => {
    if (first.size !== second.size) return false;
    for (const [index, list] of first) {
      const other = second.get(index);
      if (other === undefined || other.length !== list.length) return false;
      for (let at = 0; at < list.length; at += 1) {
        const a = list[at];
        const b = other[at];
        if (a === undefined || b === undefined) return false;
        if (a.side !== b.side || a.top !== b.top || a.bottom !== b.bottom || a.extent !== b.extent) {
          return false;
        }
      }
    }
    return true;
  };

  const bandsFrom = (
    paginated: PaginationResult,
  ): ReadonlyMap<number, readonly SideBand[]> => {
    const placedFloats: {
      readonly page: number;
      readonly top: Mp;
      readonly bottom: Mp;
      readonly side: 'left' | 'right';
      readonly extent: Mp;
    }[] = [];
    const statesByIndex = new Map(paginated.pages.map((page) => [page.index, page] as const));
    const pageState = (index: number): PageState | undefined => statesByIndex.get(index);

    for (const piece of paginated.pieces) {
      if (prepared[piece.block]?.floats !== true) continue;
      const block = paragraphBlocks[piece.block];
      if (block === undefined) continue;
      const state = pageState(piece.page);
      for (const line of block.lines) {
        for (const item of line.placed) {
          const object = item.measured.atom.object;
          const anchor = object?.anchor;
          if (object === undefined || anchor === undefined) continue;
          if (!REBUILDABLE.has(anchor.wrap)) continue;
          const originY =
            anchor.vertical === 'paragraph'
              ? piece.boxTop
              : anchor.vertical === 'page'
                ? (state?.page.y ?? mp(0))
                : (state?.contentBox.y ?? mp(0));
          const content = state?.contentBox;
          const frame = { left: content?.x ?? mp(0), width: content?.width ?? mp(0) };
          const base =
            anchor.horizontal === 'page'
              ? { left: state?.page.x ?? mp(0), width: state?.page.width ?? mp(0) }
              : frame;
          const span = anchor.vertical === 'page' ? state?.page.height : content?.height;
          const top = mp(
            originY +
              (anchor.alignY === undefined
                ? anchor.y
                : alignedOffset(anchor.alignY, span ?? mp(0), object.height)),
          );
          const left = mp(
            base.left +
              (anchor.alignX === undefined
                ? anchor.x
                : alignedOffset(anchor.alignX, base.width, object.width)),
          );
          placedFloats.push({
            page: piece.page,
            top,
            bottom: mp(top + object.height),
            ...bandOfFloat(left, object.width, anchor.gap, frame),
          });
        }
      }
    }
    const floatingById = new Map(
      tablePrepare.tables
        .filter((table) => table.floating !== undefined)
        .map((table) => [table.id, table.floating] as const),
    );
    const floatingTables = new Set(floatingById.keys());
    if (floatingTables.size > 0) {
      const byTable = new Map<number, { top: Mp; bottom: Mp; left: Mp; right: Mp; page: number }>();
      for (const row of paginated.rows) {
        if (!floatingTables.has(row.table)) continue;
        const box = row.box;
        const existing = byTable.get(row.table);
        if (existing === undefined) {
          byTable.set(row.table, {
            top: box.y,
            bottom: mp(box.y + box.height),
            left: box.x,
            right: mp(box.x + box.width),
            page: row.page,
          });
          continue;
        }
        existing.top = mp(Math.min(existing.top, box.y));
        existing.bottom = mp(Math.max(existing.bottom, box.y + box.height));
        existing.left = mp(Math.min(existing.left, box.x));
        existing.right = mp(Math.max(existing.right, box.x + box.width));
      }
      for (const [id, entry] of byTable) {
        const state = pageState(entry.page);
        const frame = {
          left: state?.contentBox.x ?? mp(0),
          width: state?.contentBox.width ?? mp(0),
        };
        const width = mp(entry.right - entry.left);
        const position = floatingById.get(id);
        const near = bandOfFloat(entry.left, width, DEFAULT_FLOAT_GAP, frame);
        const gap = near.side === 'left' ? position?.rightFromText : position?.leftFromText;
        placedFloats.push({
          page: entry.page,
          top: entry.top,
          bottom: entry.bottom,
          ...bandOfFloat(entry.left, width, gap ?? DEFAULT_FLOAT_GAP, frame),
        });
      }
    }
    if (placedFloats.length === 0) return new Map();

    const out = new Map<number, SideBand[]>();
    for (const piece of paginated.pieces) {
      const block = paragraphBlocks[piece.block];
      if (block === undefined || piece.cell !== undefined) continue;
      const height = mp(
        block.lines
          .slice(piece.lineStart, piece.lineEnd)
          .reduce((total, line) => total + (line.geometry.height as number), 0),
      );
      const low = piece.boxTop;
      const high = mp(piece.boxTop + height);
      const bands: SideBand[] = [];
      for (const float of placedFloats) {
        if (float.page !== piece.page) continue;
        if (float.bottom <= low || float.top >= high) continue;
        bands.push({
          side: float.side,
          top: mp(float.top - piece.boxTop),
          bottom: mp(float.bottom - piece.boxTop),
          extent: float.extent,
        });
      }
      if (bands.length > 0) out.set(piece.block, bands);
    }
    return out;
  };

  let appliedBands: ReadonlyMap<number, readonly SideBand[]> = new Map();
  const applyBands = (bands: ReadonlyMap<number, readonly SideBand[]>): boolean => {
    if (bandsEqual(appliedBands, bands)) return false;
    const stale = [...appliedBands.keys()].filter((index) => !bands.has(index));
    appliedBands = bands;
    for (const index of [...bands.keys(), ...stale]) {
      const list = bands.get(index);
      const preparedEntry = prepared[index];
      const owner = sectionOfBlock(sections, index) ?? sections[0];
      const box = contentBoxOf(owner);
      if (preparedEntry === undefined) continue;
      paragraphBlocks[index] = buildParagraphBlock(
        preparedEntry,
        box.x,
        box.width,
        {
          defaultTabStop: defaultTabStopMp,
          documentGrid: gridWithPitch(owner?.documentGrid, normalSize),
        },
        list,
      );
    }
    rebuildFlow();
    return true;
  };

  let reserves: ReserveMap = new Map();
  let footnoteReserves: ReadonlyMap<number, Mp> = new Map();
  let reserved = sectionsWithReserve(sections, reserves, defaultLineBox.height);
  let paginated = paginateFlow(flow, reserved.sections, diagnostics, {
    widowControlEnabled: options.widowControl ?? true,
    evenAndOddHeaders,
  });
  let regions = regionsFor(paginated);
  let footnotes = footnoteAreasFor(paginated, regions);
  let bandsMoved = applyBands(bandsFrom(paginated));
  if (bandsMoved) {
    paginated = paginateFlow(flow, reserved.sections, diagnostics, {
      widowControlEnabled: options.widowControl ?? true,
      evenAndOddHeaders,
    });
    regions = regionsFor(paginated);
    footnotes = footnoteAreasFor(paginated, regions);
  }
  let converged =
    !bandsMoved &&
    reservesEqual(reserves, regions.reserves) &&
    footnoteReservesEqual(footnoteReserves, footnotes.reserves);
  for (let attempt = 0; !converged && attempt < MAX_PAGE_COUNT_ITERATIONS; attempt += 1) {
    reserves = regions.reserves;
    footnoteReserves = footnotes.reserves;
    reserved = sectionsWithReserve(sections, reserves, defaultLineBox.height);
    paginated = paginateFlow(flow, reserved.sections, diagnostics, {
      widowControlEnabled: options.widowControl ?? true,
      evenAndOddHeaders,
      bottomReserve: (page) => footnoteReserves.get(page),
    });
    regions = regionsFor(paginated);
    footnotes = footnoteAreasFor(paginated, regions);
    const moved = applyBands(bandsFrom(paginated));
    if (moved) {
      paginated = paginateFlow(flow, reserved.sections, diagnostics, {
        widowControlEnabled: options.widowControl ?? true,
        evenAndOddHeaders,
        bottomReserve: (page) => footnoteReserves.get(page),
      });
      regions = regionsFor(paginated);
      footnotes = footnoteAreasFor(paginated, regions);
    }
    converged =
      !moved &&
      reservesEqual(reserves, regions.reserves) &&
      footnoteReservesEqual(footnoteReserves, footnotes.reserves);
  }
  if (ingested.hasNotes && footnotes.byPage.size === 0) {
    diagnostics.push({
      code: 'footnotesNotLaidOut',
      severity: 'warning',
      message:
        'this document carries footnote or endnote bodies that no reference in the body points at, so they are not laid out',
      docPos: undefined,
    });
  }
  if (!converged) {
    diagnostics.push({
      code: 'pageCountUnstable',
      severity: 'warning',
      message: `header and footer heights did not settle after ${MAX_PAGE_COUNT_ITERATIONS} iterations; the last layout was used`,
      docPos: undefined,
    });
  }
  if (reserved.clamped) {
    diagnostics.push({
      code: 'headerFooterTooTall',
      severity: 'warning',
      message:
        'the header and footer of a section leave the page no content height; the body overflows the page',
      docPos: undefined,
    });
  }

  for (const paintEntry of paint.list()) {
    hash.field(paintEntry.size);
    hash.field(paintEntry.faceId);
  }

  const objectText = new Map<string, readonly BlockFragment[]>();
  const everyTextBox = new Map<string, XmlElement>(ingested.textBoxes);
  for (const [objectId, element] of regionTextBoxes) {
    if (!everyTextBox.has(objectId)) everyTextBox.set(objectId, element);
  }
  const objectsById = new Map<string, ObjectPlacement>();
  if (everyTextBox.size > 0) {
    for (const entry of prepared) {
      for (const atom of entry.atoms) {
        if (atom.object !== undefined && !objectsById.has(atom.object.objectId)) {
          objectsById.set(atom.object.objectId, atom.object);
        }
      }
    }
    for (const layout of regionLayouts) {
      for (const block of layout.blocks) {
        for (const line of block.lines) {
          for (const atom of line.atoms) {
            if (atom.object !== undefined && !objectsById.has(atom.object.objectId)) {
              objectsById.set(atom.object.objectId, atom.object);
            }
          }
        }
      }
    }
  }
  let objectLineId = -1;
  for (const [objectId, element] of everyTextBox) {
    const object = objectsById.get(objectId);
    if (object === undefined) continue;
    {
      const story = new Story({
        kind: 'body',
        id: `textbox:${objectId}`,
        partName: model.mainPartName,
        element,
        context: model.context,
      });
      const laid = layoutRegion({
        model,
        story,
        page: 0,
        values: { page: 1, pages: 1, section: 1, sectionPages: 1 },
        x: mp(0),
        width: object.width,
        blockIdBase: blockIdBase(story.id, story.paragraphCount),
        lineIdBase: 0,
        measurer,
        fonts,
        paint,
        hash,
        defaultFontFamily,
        defaultTabStop: defaultTabStopMp,
        diagnostics,
        marks: showMarks,
        cache,
      });
      const placed = placeBlocks(laid.blocks, mp(0), objectLineId, 0, 0);
      objectLineId = placed.nextLineId;
      objectText.set(objectId, placed.blocks);
    }
  }

  if (ingested.hasTextBoxes && objectText.size === 0) {
    diagnostics.push({
      code: 'textboxContentNotLaidOut',
      severity: 'info',
      message: 'the paragraphs of a shape or text box were not laid out by this slice',
      docPos: undefined,
    });
  }
  if (ingested.hasShapeDrawings && objectText.size === 0) {
    diagnostics.push({
      code: 'shapeContentNotLaidOut',
      severity: 'warning',
      message:
        'a drawing that is not a picture is placed at its declared extent, and the text or shape inside it is not laid out by this slice',
      docPos: undefined,
    });
  }

  for (const note of fonts.reports()) diagnostics.push(note);
  cache.finish();

  return finalize({
    blocks: paragraphBlocks,
    rows: paginated.rows,
    tables: paginated.tables,
    pieces: paginated.pieces,
    pages: paginated.pages,
    objectText,
    flowWidth: options.flowWidth,
    paint: [...paint.list()],
    diagnostics: dedupe(diagnostics),
    hash: hash.digest(),
    storyId: options.storyId ?? model.body().id,
    marks: showMarks,
    pageBorders: sectionPageBorders(),
    pageBorderBoxes: new Map(sections.map((section) => [section.index, pageBorderBoxOf(section)])),
    background: pageBackgroundOf(model),
    columnBoxes: sectionColumnBoxes(),
    lineNumbering: new Map(sections.map((section) => [section.index, section.lineNumbering])),
    verticalAlignment: new Map(sections.map((section) => [section.index, section.verticalAlignment])),
    storyKind: model.body().kind,
    blockCount: ingested.blocks.length,
    headerFooters: paginated.pages.map(
      (page): PageHeaderFooter => ({
        ...(regions.byPage.get(page.index) ?? { header: undefined, footer: undefined }),
        footnotes: footnotes.byPage.get(page.index),
      }),
    ),
    stories: plan.stories.map((story) => storyLayoutOf(story, story.blocks().length)),
    lineIdBase: 0,
  });
};

interface RegionReserve {
  readonly header: Mp | undefined;
  readonly footer: Mp | undefined;
}

type ReserveMap = ReadonlyMap<string, RegionReserve>;

interface RegionsForResult {
  readonly byPage: ReadonlyMap<number, PageHeaderFooter>;
  readonly reserves: ReserveMap;
}

const reserveKey = (section: number, variant: HeaderFooterVariant): string => `${section}|${variant}`;

const widest = (current: Mp | undefined, candidate: Mp | undefined): Mp | undefined => {
  if (candidate === undefined) return current;
  if (current === undefined) return candidate;
  return mp(Math.max(current, candidate));
};

const footnoteReservesEqual = (
  left: ReadonlyMap<number, Mp>,
  right: ReadonlyMap<number, Mp>,
): boolean => {
  if (left.size !== right.size) return false;
  for (const [key, value] of left) if (right.get(key) !== value) return false;
  return true;
};

const reservesEqual = (left: ReserveMap, right: ReserveMap): boolean => {
  if (left.size !== right.size) return false;
  for (const [key, entry] of left) {
    const other = right.get(key);
    if (other === undefined) return false;
    if (entry.header !== other.header || entry.footer !== other.footer) return false;
  }
  return true;
};

const sectionsWithReserve = (
  sections: readonly Section[],
  reserves: ReserveMap,
  minimumHeight: Mp,
): ReservedSections => {
  let clamped = false;
  const out = sections.map((section) => {
    const boxes = {} as Record<HeaderFooterVariant, Rect>;
    for (const variant of HEADER_FOOTER_VARIANTS) {
      const reserve = reserves.get(reserveKey(section.index, variant));
      if (reserve === undefined) {
        boxes[variant] = section.contentBox;
        continue;
      }
      const box = section.contentBox;
      const top = reserve.header === undefined
        ? box.y
        : maxMp(box.y, mp(section.headerDistance + reserve.header));
      const limit = mp(box.y + box.height);
      const bottom = reserve.footer === undefined
        ? limit
        : minMp(limit, mp(section.page.y + section.page.height - section.footerDistance - reserve.footer));
      const height = bottom - top;
      if (height < minimumHeight) clamped = true;
      boxes[variant] = rectOf(box.x, top, box.width, mp(Math.max(minimumHeight, height)));
    }
    return withContentBoxes(section, boxes);
  });
  return { sections: out, clamped };
};

interface ReservedSections {
  readonly sections: readonly Section[];
  readonly clamped: boolean;
}

const coverageDiagnostics = (
  hasThemeFonts: boolean,
  hasFields: boolean,
  hasUnresolvedDrawings: boolean,
): readonly LayoutDiagnostic[] => {
  const out: LayoutDiagnostic[] = [];
  if (hasThemeFonts) {
    out.push({
      code: 'themeFontUnresolved',
      severity: 'info',
      message: 'theme fonts fall back to the default family in this slice',
      docPos: undefined,
    });
  }
  if (hasFields) {
    out.push({
      code: 'fieldContentNotLaidOut',
      severity: 'info',
      message: 'field instructions and field results are not laid out by this slice',
      docPos: undefined,
    });
  }
  if (hasUnresolvedDrawings) {
    out.push({
      code: 'drawingsNotLaidOut',
      severity: 'info',
      message: 'drawings without a resolvable inline extent become zero-size objects',
      docPos: undefined,
    });
  }
  return out;
};
