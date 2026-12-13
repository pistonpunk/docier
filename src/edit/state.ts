import type { DocRange } from '../layout/index.js';
import type { ResolvedProperties, TabStop } from '../model/index.js';
import { Paragraph, ParagraphProperties, TableCellProperties, TableRowProperties } from '../model/index.js';
import type { Rect } from '../layout/types.js';
import { linkStateOf } from './areas/link.js';
import type { LinkState } from './areas/link.js';
import type { AreaHost } from './areas/support.js';
import { tableIndentOf } from './areas/table-format.js';
import type { RunMarks } from './inspect.js';
import { marksFrom, samplesOverRange } from './inspect.js';
import { listKindAt, listLevelOf, listPresetAt } from './list.js';
import type { ListKind } from './list.js';
import { pageAt, pageStateOf } from './page/sections.js';
import type { PageState } from './page/sections.js';
import { regionStateOf } from './page/regions.js';
import type { RegionState } from './page/regions.js';
import type { PictureState } from './picture/target.js';
import { pictureStateOf } from './picture/target.js';
import type { Placeholder } from './placeholders/list.js';
import { placeholderAt } from './placeholders/list.js';
import { blockAround, blocksOf } from './placeholders/blocks.js';
import type { TemplateBlock } from './placeholders/blocks.js';
import { selectedRanges, selectedSlots } from './scope.js';
import { isCollapsed, rangeAsDocRange } from './selection.js';
import type { EditSession } from './session.js';
import { gridFor, tableTargetOf } from './table/target.js';
import { totalWidth } from './table/grid.js';

type Shared<T> = { readonly [K in keyof T]: T[K] | undefined };

export type TextState = Shared<RunMarks>;

interface ParagraphLook {
  readonly styleId: string;
  readonly alignment: 'left' | 'center' | 'right' | 'justify';
  readonly lineSpacing: number;
  readonly exactLinePoints: number | undefined;
  readonly beforePoints: number;
  readonly afterPoints: number;
  readonly leftTwips: number;
  readonly rightTwips: number;
  readonly firstLineTwips: number;
  readonly keepNext: boolean;
  readonly keepLines: boolean;
  readonly pageBreakBefore: boolean;
  readonly widowControl: boolean;
  readonly list: ListKind | undefined;
  readonly listPreset: string | undefined;
  readonly listLevel: number;
  readonly fill: string | undefined;
  readonly border: string;
  readonly tabs: readonly TabStop[];
}

export type ParagraphState = Shared<ParagraphLook>;

export interface TableState {
  readonly rows: number;
  readonly columns: number;
  readonly selectedRows: number;
  readonly selectedColumns: number;
  readonly selectedCells: number;
  readonly alignment: 'left' | 'center' | 'right';
  readonly widthTwips: number;
  readonly indentTwips: number;
  readonly fixed: boolean;
  readonly rowHeightTwips: number | undefined;
  readonly rowRule: 'auto' | 'atLeast' | 'exact';
  readonly header: boolean;
  readonly canSplit: boolean;
  readonly columnWidthTwips: number;
  readonly vertical: 'top' | 'center' | 'bottom';
  readonly fill: string | undefined;
  readonly margins: { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number };
  readonly page: number;
  readonly box: Rect | undefined;
}

export interface EditorLook {
  readonly collapsed: boolean;
  readonly range: DocRange;
  readonly text: TextState;
  readonly paragraph: ParagraphState;
  readonly table: TableState | undefined;
  readonly picture: PictureState | undefined;
  readonly link: LinkState | undefined;
  readonly region: RegionState | undefined;
  readonly page: PageState | undefined;
  readonly placeholder: Placeholder | undefined;
  readonly block: TemplateBlock | undefined;
}

const shared = <T extends object>(entries: readonly T[]): Shared<T> => {
  const [first, ...rest] = entries;
  if (first === undefined) return {} as Shared<T>;
  const out: Record<string, unknown> = { ...(first as Record<string, unknown>) };
  for (const entry of rest) {
    for (const [key, value] of Object.entries(entry)) {
      if (out[key] === value || JSON.stringify(out[key]) === JSON.stringify(value)) continue;
      out[key] = undefined;
    }
  }
  return out as Shared<T>;
};

const MAX_SAMPLES = 400;

const textStateOf = (host: AreaHost): TextState => {
  const { session, selection } = host;
  const { model } = session;
  const ranges = isCollapsed(selection)
    ? [rangeAsDocRange(selection)]
    : selectedRanges(session, selection);
  const seen = new Set<string>();
  const marks: RunMarks[] = [];
  for (const range of ranges) {
    for (const sample of samplesOverRange(model, session, range).slice(0, MAX_SAMPLES)) {
      const found = marksFrom(model.resolveRunProperties(sample.paragraph, sample.properties));
      const entry = { ...found, color: found.color ?? 'auto', highlight: found.highlight ?? 'none' };
      const key = JSON.stringify(entry);
      if (seen.has(key)) continue;
      seen.add(key);
      marks.push(entry);
    }
  }
  const state = shared(marks);
  const typing = isCollapsed(selection) ? host.typing : undefined;
  return typing === undefined ? state : { ...state, ...typing };
};

const ALIGNMENTS: Readonly<Record<string, ParagraphLook['alignment']>> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
  distribute: 'justify',
};

const lineSpacingOf = (
  resolved: ResolvedProperties,
): Pick<ParagraphLook, 'lineSpacing' | 'exactLinePoints'> => {
  const line = resolved.lineSpacing ?? 240;
  const rule = resolved.lineSpacingRule ?? 'auto';
  return rule === 'auto'
    ? { lineSpacing: Math.round((line / 240) * 100) / 100, exactLinePoints: undefined }
    : { lineSpacing: 0, exactLinePoints: line / 20 };
};

const paragraphStateOf = (session: EditSession, host: AreaHost): ParagraphState => {
  const { model } = session;
  const fallback = model.styles?.defaultStyle('paragraph')?.styleId ?? 'Normal';
  const seen = new Set<string>();
  const looks: ParagraphLook[] = [];
  for (const { element } of selectedSlots(session, host.selection).slice(0, MAX_SAMPLES)) {
    const paragraph = Paragraph.of(model.context, element);
    const own = ParagraphProperties.inOwner(element);
    const resolved = model.resolveParagraphProperties(paragraph);
    const hanging = resolved.indentHanging;
    const sides = own.borders.paths.filter((side) => own.borders.side(side).style !== undefined);
    const look: ParagraphLook = {
      styleId: own.styleId ?? fallback,
      alignment: ALIGNMENTS[resolved.justification ?? ''] ?? 'left',
      ...lineSpacingOf(resolved),
      beforePoints: (resolved.spacingBefore ?? 0) / 20,
      afterPoints: (resolved.spacingAfter ?? 0) / 20,
      leftTwips: resolved.indentStart ?? 0,
      rightTwips: resolved.indentEnd ?? 0,
      firstLineTwips: hanging === undefined ? (resolved.indentFirstLine ?? 0) : -hanging,
      keepNext: resolved.keepNext === true,
      keepLines: resolved.keepLines === true,
      pageBreakBefore: resolved.pageBreakBefore === true,
      widowControl: resolved.widowControl !== false,
      list: listKindAt(model, element),
      listPreset: listPresetAt(model, element),
      listLevel: listLevelOf(model, element),
      fill: own.shading.fill,
      border: [...sides].sort().join(','),
      tabs: own.tabs.list(),
    };
    const key = JSON.stringify(look);
    if (seen.has(key)) continue;
    seen.add(key);
    looks.push(look);
  }
  return shared(looks);
};

const placeOf = (
  host: AreaHost,
  tableId: number | undefined,
): Pick<TableState, 'page' | 'box'> => {
  const { session, selection } = host;
  const at = pageAt(session, selection);
  const regions = at === undefined ? [] : [at, at.header, at.footer];
  const box = regions
    .flatMap((region) => region?.tables ?? [])
    .find((table) => table.table === tableId)?.box;
  return { page: at?.index ?? 0, box };
};

const DEFAULT_SIDE_MARGIN = 108;

const tableStateOf = (host: AreaHost): TableState | undefined => {
  const target = tableTargetOf(host);
  if (target === undefined) return undefined;
  const { block, table } = target;
  const grid = gridFor(host, target);
  const element = block.cells[0]?.cell.element;
  const cell = element === undefined ? undefined : TableCellProperties.inOwner(element);
  const owner = element?.parent;
  const row = owner === undefined ? undefined : TableRowProperties.inOwner(owner);
  const { justification } = table.properties;
  const own = table.properties.margins();
  return {
    rows: grid.rows.length,
    columns: grid.widths.length,
    selectedRows: block.bottom - block.top + 1,
    selectedColumns: block.right - block.left + 1,
    selectedCells: block.cells.length,
    alignment: justification === 'center' ? 'center' : justification === 'right' || justification === 'end' ? 'right' : 'left',
    widthTwips: totalWidth(grid),
    indentTwips: tableIndentOf(target.element),
    fixed: table.properties.layout === 'fixed',
    rowHeightTwips: row?.height,
    rowRule: row?.height === undefined ? 'auto' : row.heightRule === 'exact' ? 'exact' : 'atLeast',
    header: row?.repeatsAsHeader === true,
    canSplit: row?.cantSplit !== true,
    columnWidthTwips: grid.widths[block.left] ?? 0,
    vertical: cell?.verticalAlign === 'center' || cell?.verticalAlign === 'bottom' ? cell.verticalAlign : 'top',
    fill: cell?.shading.fill,
    margins: {
      top: own.top ?? 0,
      bottom: own.bottom ?? 0,
      left: own.left ?? DEFAULT_SIDE_MARGIN,
      right: own.right ?? DEFAULT_SIDE_MARGIN,
    },
    ...placeOf(host, block.tableId),
  };
};

export const lookOf = (host: AreaHost): EditorLook => {
  const { session, selection, placeholders } = host;
  const block = blockAround(session, selection);
  return {
    collapsed: isCollapsed(selection),
    range: rangeAsDocRange(selection),
    text: textStateOf(host),
    paragraph: paragraphStateOf(session, host),
    table: tableStateOf(host),
    picture: pictureStateOf(session),
    link: linkStateOf(session, selection),
    region: regionStateOf(session, selection),
    page: pageStateOf(session, selection),
    placeholder: placeholderAt(session, placeholders, selection),
    block:
      block === undefined
        ? undefined
        : blocksOf(session, placeholders).find((entry) => entry.id === block),
  };
};
