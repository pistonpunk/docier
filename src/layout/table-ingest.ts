import type { Mp, PercentFiftieth, Twip } from '../units/index.js';
import { mp, twipToMp } from '../units/index.js';
import type {
  BlockNode,
  ContentControl,
  DocumentModel,
  Paragraph,
  ResolvedTableProperties,
  TableProperties,
  Table,
  TableCell,
  TableRow,
} from '../model/index.js';
import { tableStyleContextOf } from '../model/index.js';
import type { BorderSet, CellMergeRole, CellVerticalAlignment, DocPos, LayoutDiagnostic, Shading } from './types.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { docPos } from './types.js';
import type { NumberingCounters } from './numbering.js';
import type { CellShell } from './cache.js';
import type { IngestedBlock, IngestedParagraph, IngestOptions } from './ingest.js';
import { MAX_DOC_POS, ingestParagraph } from './ingest.js';
import type { TableBorderDeclarations } from './table-borders.js';
import { cellBordersOf, shadingOfElement, tableBordersOf } from './table-borders.js';

export const MAX_TABLE_DEPTH = 20;

export const DEFAULT_CELL_MARGIN_MP: Mp = mp(5760);

export type TableWidthRule = 'auto' | 'dxa' | 'pct';

export type TableLayoutKind = 'autofit' | 'fixed';

export type TableJustification = 'left' | 'center' | 'right';

export type RowHeightRuleKind = 'auto' | 'atLeast' | 'exact';

export interface TableWidth {
  readonly rule: TableWidthRule;
  readonly twips: Twip | undefined;
  readonly percentFiftieths: number | undefined;
}

export interface CellMarginSet {
  readonly top: Mp;
  readonly left: Mp;
  readonly right: Mp;
  readonly bottom: Mp;
}

export interface IngestedCell {
  readonly gridStart: number;
  readonly gridSpan: number;
  readonly merge: CellMergeRole;
  readonly width: TableWidth | undefined;
  readonly margins: CellMarginSet;
  readonly verticalAlign: CellVerticalAlignment;
  readonly shading: Shading | undefined;
  readonly borders: BorderSet;
  readonly textDirection: string | undefined;
  readonly hideMark: boolean;
  readonly blocks: readonly IngestedBlock[];
  readonly docStart: DocPos;
  readonly docEnd: DocPos;
}

export interface IngestedRow {
  readonly cells: readonly IngestedCell[];
  readonly height: Mp | undefined;
  readonly heightRule: RowHeightRuleKind;
  readonly cantSplit: boolean;
  readonly header: boolean;
  readonly gridBefore: number;
  readonly gridAfter: number;
  readonly docStart: DocPos;
  readonly docEnd: DocPos;
}

export type TableAlign = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export interface TablePosition {
  readonly x: Mp;
  readonly y: Mp;
  readonly horizontal: 'page' | 'margin';
  readonly vertical: 'page' | 'margin';
  readonly alignX: TableAlign | undefined;
  readonly alignY: TableAlign | undefined;
  readonly leftFromText: Mp | undefined;
  readonly rightFromText: Mp | undefined;
}

export interface IngestedTable {
  readonly paragraphIndex: number;
  readonly rows: readonly IngestedRow[];
  readonly grid: readonly (Mp | undefined)[];
  readonly columnCount: number;
  readonly gridDerived: boolean;
  readonly width: TableWidth;
  readonly layout: TableLayoutKind;
  readonly indentation: Mp;
  readonly justification: TableJustification;
  readonly cellMargins: CellMarginSet;
  readonly borders: TableBorderDeclarations;
  readonly shading: Shading | undefined;
  readonly cellSpacing: Mp;
  readonly floating: TablePosition | undefined;
  readonly depth: number;
  readonly docStart: DocPos;
  readonly docEnd: DocPos;
}

export interface IngestFlags {
  themeFonts: boolean;
  fields: boolean;
  notes: boolean;
  drawings: boolean;
  unresolvedDrawings: boolean;
  shapeDrawings: boolean;
  textBoxes: boolean;
}

export interface IngestState {
  readonly model: DocumentModel;
  readonly options: IngestOptions;
  readonly diagnostics: LayoutDiagnostic[];
  readonly paragraphs: IngestedParagraph[];
  readonly counters: NumberingCounters;
  readonly flags: IngestFlags;
  readonly textBoxes: Map<string, XmlElement>;
  cursor: number;
  context: string;
}

const horizontalAnchorOf = (raw: string | undefined): 'page' | 'margin' =>
  raw === 'page' ? 'page' : 'margin';

const verticalAnchorOf = (raw: string | undefined): 'page' | 'margin' =>
  raw === 'page' ? 'page' : 'margin';

const floatingPositionOf = (properties: TableProperties): TablePosition | undefined => {
  if (properties.floating === undefined) return undefined;
  const offsetX = properties.floatingOffsetX;
  const offsetY = properties.floatingOffsetY;
  const specX = properties.floatingAlignX;
  const specY = properties.floatingAlignY;
  return {
    x: offsetX === undefined ? mp(0) : twipToMp(offsetX),
    y: offsetY === undefined ? mp(0) : twipToMp(offsetY),
    horizontal: horizontalAnchorOf(properties.floatingAnchorX),
    vertical: verticalAnchorOf(properties.floatingAnchorY),
    leftFromText:
      properties.floatingLeftFromText === undefined
        ? undefined
        : twipToMp(properties.floatingLeftFromText),
    rightFromText:
      properties.floatingRightFromText === undefined
        ? undefined
        : twipToMp(properties.floatingRightFromText),
    alignX: specX === 'center' || specX === 'right' || specX === 'left' ? specX : undefined,
    alignY:
      specY === 'top' || specY === 'bottom' || specY === 'center'
        ? specY === 'center'
          ? 'middle'
          : specY
        : undefined,
  };
};

const NO_WIDTH: TableWidth = { rule: 'auto', twips: undefined, percentFiftieths: undefined };

const layoutKindOf = (properties: ResolvedTableProperties): TableLayoutKind =>
  properties.properties.value('tblLayout', 'type') === 'fixed' ? 'fixed' : 'autofit';

const declaredTwips = (properties: ResolvedTableProperties, localName: string): Mp | undefined => {
  const raw =
    properties.properties.value(localName, 'w') ?? properties.properties.value(localName, 'val');
  if (raw === undefined) return undefined;
  const twips = Number.parseInt(raw, 10);
  return Number.isFinite(twips) ? twipToMp(twips as Twip) : undefined;
};

const indentationOf = (properties: ResolvedTableProperties): Mp =>
  declaredTwips(properties, 'tblInd') ?? mp(0);

const cellSpacingOf = (properties: ResolvedTableProperties): Mp =>
  declaredTwips(properties, 'tblCellSpacing') ?? mp(0);

const widthOfResolved = (properties: ResolvedTableProperties, localName: string): TableWidth => {
  const raw = properties.properties.integer(localName, 'w');
  return widthOf(
    properties.properties.value(localName, 'type'),
    raw === undefined ? undefined : (raw as Twip),
    raw === undefined ? undefined : (raw as PercentFiftieth),
  );
};

const sideTwips = (
  properties: ResolvedTableProperties,
  container: string,
  names: readonly string[],
): Mp | undefined => {
  for (const name of names) {
    const raw = properties.attribute([container, name], 'w');
    if (raw === undefined) continue;
    const twips = Number.parseInt(raw, 10);
    if (Number.isFinite(twips)) return twipToMp(twips as Twip);
  }
  return undefined;
};

const marginsOfResolved = (
  properties: ResolvedTableProperties,
  container: string,
  fallback: CellMarginSet,
): CellMarginSet => ({
  top: sideTwips(properties, container, ['top']) ?? fallback.top,
  left: sideTwips(properties, container, ['left', 'start']) ?? fallback.left,
  right: sideTwips(properties, container, ['right', 'end']) ?? fallback.right,
  bottom: sideTwips(properties, container, ['bottom']) ?? fallback.bottom,
});

const STRUCTURAL_BLOCKS: ReadonlySet<string> = new Set([
  'sectPr',
  'bookmarkStart',
  'bookmarkEnd',
  'proofErr',
  'commentRangeStart',
  'commentRangeEnd',
]);

const DEFAULT_MARGINS: CellMarginSet = {
  top: mp(0),
  left: DEFAULT_CELL_MARGIN_MP,
  right: DEFAULT_CELL_MARGIN_MP,
  bottom: mp(0),
};

const widthOf = (
  type: string | undefined,
  twips: Twip | undefined,
  fiftieths: number | undefined,
): TableWidth => {
  if (type === 'dxa' && twips !== undefined) return { rule: 'dxa', twips, percentFiftieths: undefined };
  if (type === 'pct' && fiftieths !== undefined) {
    return { rule: 'pct', twips: undefined, percentFiftieths: fiftieths };
  }
  return NO_WIDTH;
};

const justificationOf = (raw: string | undefined): TableJustification => {
  if (raw === 'center') return 'center';
  if (raw === 'right' || raw === 'end') return 'right';
  return 'left';
};

const mergeRoleOf = (cell: TableCell): CellMergeRole => {
  if (cell.isVerticalRestart) return 'restart';
  if (cell.isVerticalContinuation) return 'continue';
  return 'none';
};

const marginKey = (margins: CellMarginSet): string =>
  `${margins.top},${margins.left},${margins.right},${margins.bottom}`;

const cellShellOf = (
  state: IngestState,
  cell: TableCell,
  tableMargins: CellMarginSet,
): CellShell => {
  const properties = cell.properties;
  const resolved = state.model.resolveCellProperties(cell);
  const width = widthOfResolved(resolved, 'tcW');
  const keepWidth = width.rule !== 'auto' && (width.twips !== undefined || width.percentFiftieths !== undefined);
  const verticalAlign = resolved.properties.value('vAlign');
  return {
    gridSpan: cell.gridSpan,
    merge: mergeRoleOf(cell),
    width: keepWidth ? width : undefined,
    margins: marginsOfResolved(resolved, 'tcMar', tableMargins),
    verticalAlign: verticalAlign === 'center' || verticalAlign === 'bottom' ? verticalAlign : 'top',
    shading: shadingOfElement(resolved.element(['shd'])),
    borders: cellBordersOf(resolved),
    textDirection: properties.textDirection,
    hideMark: properties.hideMark === true,
  };
};

const tableContextOf = (element: XmlElement): string => {
  const context = tableStyleContextOf(element);
  return context === undefined ? 'cell' : `${context.styleId}|${context.conditions.join(',')}`;
};

const ingestCell = (
  state: IngestState,
  cell: TableCell,
  gridStart: number,
  tableMargins: CellMarginSet,
  depth: number,
): IngestedCell => {
  const cache = state.options.cache;
  const context = tableContextOf(cell.element);
  let shell: CellShell;
  if (cache === undefined) {
    shell = cellShellOf(state, cell, tableMargins);
  } else {
    const key = `${cache.shadows.idOf(cell.properties.element)}|${context}|${marginKey(tableMargins)}`;
    const known = cache.cells.get(cell.element);
    if (known !== undefined && known.key === key) {
      shell = known.shell;
    } else {
      shell = cellShellOf(state, cell, tableMargins);
      cache.cells.set(cell.element, { key, shell });
    }
  }
  const start = docPos(state.cursor);
  const outer = state.context;
  state.context = context;
  const blocks = shell.merge === 'continue' ? [] : ingestBlockList(state, cell.blocks(), depth);
  state.context = outer;
  return {
    ...shell,
    gridStart,
    blocks,
    docStart: start,
    docEnd: docPos(state.cursor),
  };
};

const ingestRow = (
  state: IngestState,
  row: TableRow,
  tableMargins: CellMarginSet,
  depth: number,
): IngestedRow => {
  const properties = row.properties;
  const start = docPos(state.cursor);
  const cells: IngestedCell[] = [];
  let position = row.gridBefore;
  for (const cell of row.cells()) {
    cells.push(ingestCell(state, cell, position, tableMargins, depth));
    position += cell.gridSpan;
  }
  const rule = properties.heightRule;
  const heightRule: RowHeightRuleKind = rule === 'atLeast' || rule === 'exact' ? rule : 'auto';
  const declared = properties.height;
  return {
    cells,
    height:
      heightRule === 'auto' || declared === undefined ? undefined : twipToMp(declared),
    heightRule,
    cantSplit: properties.cantSplit === true,
    header: properties.repeatsAsHeader === true,
    gridBefore: row.gridBefore,
    gridAfter: row.gridAfter,
    docStart: start,
    docEnd: docPos(state.cursor),
  };
};

const occupiedColumns = (row: IngestedRow): number => {
  let total = row.gridBefore + row.gridAfter;
  for (const cell of row.cells) total += cell.gridSpan;
  return total;
};

export const ingestTable = (state: IngestState, table: Table, depth: number): IngestedTable => {
  const start = docPos(state.cursor);
  const paragraphIndex = state.paragraphs.length;
  const properties = table.properties;
  const resolved = state.model.resolveTableProperties(table);
  const declaredMargins = marginsOfResolved(resolved, 'tblCellMar', DEFAULT_MARGINS);
  const rows: IngestedRow[] = [];
  for (const row of table.rows()) rows.push(ingestRow(state, row, declaredMargins, depth + 1));

  const declared = table.gridColumns().map((column) =>
    column.width === undefined ? undefined : twipToMp(column.width),
  );
  const occupied = rows.reduce((maximum, row) => Math.max(maximum, occupiedColumns(row)), 0);
  const columnCount = Math.max(declared.length, occupied);
  const gridDerived = declared.length === 0 && columnCount > 0;

  if (gridDerived) {
    state.diagnostics.push({
      code: 'tableGridInconsistent',
      severity: 'info',
      message: `a table declares no w:tblGrid; ${columnCount} column(s) were derived from its rows`,
      docPos: start,
    });
  } else if (occupied > 0 && occupied !== declared.length) {
    state.diagnostics.push({
      code: 'tableGridInconsistent',
      severity: 'warning',
      message: `a table declares ${declared.length} grid column(s) but its rows occupy ${occupied}`,
      docPos: start,
    });
  }

  const grid: (Mp | undefined)[] = [];
  for (let index = 0; index < columnCount; index += 1) grid.push(declared[index]);

  const floating = floatingPositionOf(properties);
  const cellSpacing = cellSpacingOf(resolved);
  if (cellSpacing !== undefined && cellSpacing !== 0) {
    state.diagnostics.push({
      code: 'tableCellSpacingNotLaidOut',
      severity: 'info',
      message: 'w:tblCellSpacing is ignored; cells are placed adjacent',
      docPos: start,
    });
  }
  const rotated = rows.some((row) =>
    row.cells.some((cell) => cell.textDirection !== undefined && cell.textDirection !== 'lrTb'),
  );
  if (rotated && rows.some((row) => row.cells.some((cell) => cell.blocks.some((block) => block.kind === 'table')))) {
    state.diagnostics.push({
      code: 'tableTextDirectionNotLaidOut',
      severity: 'info',
      message: 'a table inside a rotated cell is laid out unrotated',
      docPos: start,
    });
  }

  return {
    paragraphIndex,
    rows,
    grid,
    columnCount,
    gridDerived,
    width: widthOfResolved(resolved, 'tblW'),
    layout: layoutKindOf(resolved),
    indentation: indentationOf(resolved),
    justification: justificationOf(resolved.properties.value('jc')),
    cellMargins: declaredMargins,
    borders: tableBordersOf(resolved),
    shading: shadingOfElement(resolved.element(['shd'])),
    cellSpacing,
    floating,
    depth,
    docStart: start,
    docEnd: docPos(state.cursor),
  };
};

const NO_SPACE_BEFORE = { spaceBefore: mp(0), spaceBeforeLines: undefined };
const NO_SPACE_AFTER = { spaceAfter: mp(0), spaceAfterLines: undefined };

const tightened = (
  state: IngestState,
  blocks: readonly IngestedBlock[],
): readonly IngestedBlock[] =>
  blocks.map((block, at) => {
    if (block.kind !== 'paragraph' || !block.paragraph.format.contextualSpacing) return block;
    const { paragraph } = block;
    const alike = (other: IngestedBlock | undefined): boolean =>
      other?.kind === 'paragraph' && other.paragraph.paragraphGroup === paragraph.paragraphGroup;
    const before = alike(blocks[at - 1]);
    const after = alike(blocks[at + 1]);
    if (!before && !after) return block;
    const format = {
      ...paragraph.format,
      ...(before ? NO_SPACE_BEFORE : {}),
      ...(after ? NO_SPACE_AFTER : {}),
    };
    const tight = { ...paragraph, format };
    state.paragraphs[paragraph.index] = tight;
    return { kind: 'paragraph', paragraph: tight };
  });

export const ingestBlockList = (
  state: IngestState,
  blocks: readonly BlockNode[],
  depth: number,
): readonly IngestedBlock[] => tightened(state, ingestBlocks(state, blocks, depth));

const ingestBlocks = (
  state: IngestState,
  blocks: readonly BlockNode[],
  depth: number,
): readonly IngestedBlock[] => {
  const out: IngestedBlock[] = [];
  const unsupported = new Map<string, number>();
  for (const block of blocks) {
    if (block.blockKind === 'paragraph') {
      const result = ingestParagraph(
        state.model,
        block as Paragraph,
        state.paragraphs.length,
        docPos(state.cursor),
        state.options,
        state.counters,
        state.context,
      );
      if (result.next > MAX_DOC_POS) {
        state.diagnostics.push({
          code: 'unsupportedBlock',
          severity: 'error',
          message: 'document exceeds the supported position range; the remaining blocks were skipped',
          docPos: undefined,
        });
        break;
      }
      state.cursor = result.next;
      const source = result.ingested;
      state.paragraphs.push(result.paragraph);
      for (const diagnostic of result.diagnostics) state.diagnostics.push(diagnostic);
      state.flags.themeFonts = state.flags.themeFonts || source.hasThemeFont;
      state.flags.fields = state.flags.fields || source.hasFields;
      state.flags.notes = state.flags.notes || source.hasNotes;
      state.flags.drawings = state.flags.drawings || source.hasDrawings;
      state.flags.unresolvedDrawings = state.flags.unresolvedDrawings || source.hasUnresolvedDrawings;
      state.flags.shapeDrawings = state.flags.shapeDrawings || source.hasShapeDrawings;
      state.flags.textBoxes = state.flags.textBoxes || source.hasTextBoxes;
      for (const [id, element] of source.textBoxes) state.textBoxes.set(id, element);
      out.push({ kind: 'paragraph', paragraph: result.paragraph });
      continue;
    }
    if (block.blockKind === 'table') {
      if (depth >= MAX_TABLE_DEPTH) {
        state.diagnostics.push({
          code: 'tableNestingTooDeep',
          severity: 'error',
          message: `tables nested deeper than ${MAX_TABLE_DEPTH} levels are not laid out`,
          docPos: docPos(state.cursor),
        });
        continue;
      }
      out.push({ kind: 'table', table: ingestTable(state, block as Table, depth) });
      continue;
    }
    if (block.blockKind === 'contentControl') {
      const nested = (block as ContentControl).blocks();
      for (const inner of ingestBlocks(state, nested, depth)) out.push(inner);
      continue;
    }
    if (STRUCTURAL_BLOCKS.has(block.localName)) continue;
    const seen = unsupported.get(block.localName);
    unsupported.set(block.localName, seen === undefined ? 1 : seen + 1);
  }
  for (const [kind, count] of unsupported) {
    state.diagnostics.push({
      code: 'unsupportedBlock',
      severity: 'warning',
      message: `${count} ${kind} block(s) are skipped by this layout slice`,
      docPos: undefined,
    });
  }
  return out;
};
