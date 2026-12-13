import type { Mp } from '../units/index.js';
import type { RunAnnotation, TokenAnnotation } from '../model/index.js';

export const LAYOUT_RESULT_VERSION = 3;

export const DOC_POS_ORIGIN = 0;

export type DocPos = number & { readonly __docPos: true };

export const docPos = (value: number): DocPos => value as DocPos;

export interface DocRange {
  readonly start: DocPos;
  readonly end: DocPos;
}

export interface Rect {
  readonly x: Mp;
  readonly y: Mp;
  readonly width: Mp;
  readonly height: Mp;
}

export type StoryId = string;

export type AtomKind = 'word' | 'space' | 'tab' | 'break' | 'object' | 'noteRef' | 'symbol';

export type ForcedBreak = 'none' | 'line' | 'page' | 'column';

export type FragmentSplit = 'start' | 'middle' | 'end' | 'whole';

export type PageKind = 'first' | 'even' | 'odd';

export type Justification = 'left' | 'right' | 'center' | 'both' | 'distribute';

export type TextDirection = 'ltr' | 'rtl';

export type VerticalAlign = 'baseline' | 'superscript' | 'subscript';

export type LayoutDiagnosticCode =
  | 'unsupportedBlock'
  | 'missingFont'
  | 'themeFontUnresolved'
  | 'missingGlyph'
  | 'keepUnsatisfiable'
  | 'widowUnsatisfiable'
  | 'keepNextContradiction'
  | 'numberingTextNotLaidOut'
  | 'numberingFormatNotLaidOut'
  | 'columnsNotLaidOut'
  | 'drawingsNotLaidOut'
  | 'shapeContentNotLaidOut'
  | 'alternateContentChoiceSkipped'
  | 'alternateContentNotLaidOut'
  | 'alternateContentUnresolved'
  | 'textboxContentNotLaidOut'
  | 'deletedTextNotLaidOut'
  | 'fieldContentNotLaidOut'
  | 'bidiNotLaidOut'
  | 'rtlLayoutPartial'
  | 'tabStopsPartial'
  | 'lineRuleDegenerate'
  | 'zeroContentBox'
  | 'headerFooterTableNotLaidOut'
  | 'headerFooterTooTall'
  | 'pageCountUnstable'
  | 'fieldNumberFormatNotLaidOut'
  | 'footnotesNotLaidOut'
  | 'documentGridNotLaidOut'
  | 'pageBreakSuppressed'
  | 'continuousSectionPageBreak'
  | 'tableOverflow'
  | 'tableGridInconsistent'
  | 'tableRowUnsplittable'
  | 'tableNestingTooDeep'
  | 'tableCellClipped'
  | 'tableTextDirectionNotLaidOut'
  | 'tableCellSpacingNotLaidOut'
  | 'verticalMergeOrphan'

export type LayoutDiagnosticSeverity = 'info' | 'warning' | 'error';

export interface LayoutDiagnostic {
  readonly code: LayoutDiagnosticCode;
  readonly severity: LayoutDiagnosticSeverity;
  readonly message: string;
  readonly docPos: DocPos | undefined;
}

export type ObjectWrap = 'none' | 'square' | 'tight' | 'through' | 'topAndBottom';

export type AnchorRelativeTo = 'page' | 'margin' | 'column' | 'paragraph';

export type AnchorAlign = 'start' | 'center' | 'end';

export interface ObjectAnchor {
  readonly x: Mp;
  readonly y: Mp;
  readonly alignX: AnchorAlign | undefined;
  readonly alignY: AnchorAlign | undefined;
  readonly horizontal: AnchorRelativeTo;
  readonly vertical: AnchorRelativeTo;
  readonly behind: boolean;
  readonly wrap: ObjectWrap;
  readonly gap: Mp;
  readonly relativeHeight: number;
}

export interface ObjectChild {
  readonly x: Mp;
  readonly y: Mp;
  readonly width: Mp;
  readonly height: Mp;
  readonly rotationMilliDegrees: number;
  readonly relationshipId: string | undefined;
}

export interface ObjectShape {
  readonly preset: string;
  readonly fill: string | undefined;
  readonly outline: string | undefined;
  readonly outlineWidthMp: Mp;
}

export interface ObjectPlacement {
  readonly objectId: string;
  readonly shape?: ObjectShape | undefined;
  readonly children: readonly ObjectChild[];
  readonly relationshipId: string | undefined;
  readonly width: Mp;
  readonly height: Mp;
  readonly crop: Rect | undefined;
  readonly rotationMilliDegrees: number;
  readonly anchor: ObjectAnchor | undefined;
}

export interface RunPaint {
  readonly requestedFamily: string;
  readonly family: string;
  readonly faceId: string;
  readonly size: Mp;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly allCaps: boolean;
  readonly smallCaps: boolean;
  readonly hidden: boolean;
  readonly color: string | undefined;
  readonly highlight: string | undefined;
  readonly verticalAlign: VerticalAlign;
  readonly position: Mp;
  readonly characterSpacing: Mp;
  readonly characterScale: number;
  readonly rightToLeft: boolean;
  readonly revision: 'insert' | 'delete' | undefined;
}

export interface AtomPlacement {
  readonly atomId: number;
  readonly kind: AtomKind;
  readonly paint: number;
  readonly x: Mp;
  readonly width: Mp;
  readonly size: Mp;
  readonly object: ObjectPlacement | undefined;
  readonly text: string;
  readonly source: DocRange;
  readonly level: number;
  readonly rightToLeft?: boolean | undefined;
}

export interface FootnoteAreaFragment {
  readonly box: Rect;
  readonly separatorY: Mp;
  readonly separatorWidth: Mp;
  readonly separatorHeight: Mp;
  readonly blocks: readonly BlockFragment[];
  readonly noteIds: readonly number[];
}

export interface LineRun {
  readonly paint: number;
  readonly x: Mp;
  readonly width: Mp;
  readonly shift: Mp;
  readonly ascent: Mp;
  readonly descent: Mp;
  readonly object: ObjectPlacement | undefined;
  readonly text: string;
  readonly source: DocRange;
  readonly annotation: RunAnnotation;
  readonly token: TokenAnnotation | undefined;
}

export interface CaretStop {
  readonly docPos: DocPos;
  readonly x: Mp;
  readonly baselineY: Mp;
  readonly level: number;
  readonly affinity: 'upstream' | 'downstream';
}

export type LineMarkKind = 'paragraph' | 'space' | 'tab' | 'break' | 'pageBreak';

export interface LineMark {
  readonly kind: LineMarkKind;
  readonly x: Mp;
  readonly width: Mp;
  readonly baselineY: Mp;
}

export interface LineFragment {
  readonly id: number;
  readonly box: Rect;
  readonly baselineY: Mp;
  readonly ascent: Mp;
  readonly descent: Mp;
  readonly lineHeight: Mp;
  readonly atoms: readonly AtomPlacement[];
  readonly runs: readonly LineRun[];
  readonly caretStops: readonly CaretStop[];
  readonly justified: boolean;
  readonly stretch: number;
  readonly bidiLevels: readonly number[];
  readonly breakAfter: ForcedBreak;
  readonly marks: readonly LineMark[];
}

export interface BlockFragment {
  readonly id: number;
  readonly kind: 'paragraph';
  readonly box: Rect;
  readonly page: number;
  readonly column: number;
  readonly docRange: DocRange;
  readonly split: FragmentSplit;
  readonly lines: readonly LineFragment[];
  readonly borders: BorderSet;
  readonly shading: Shading | undefined;
  readonly cell: CellRef | undefined;
}

export interface CellRef {
  readonly table: number;
  readonly row: number;
  readonly column: number;
}

export type BorderLineStyle =
  | 'single'
  | 'thick'
  | 'double'
  | 'dotted'
  | 'dashed'
  | 'dotDash'
  | 'dotDotDash'
  | 'triple'
  | 'wave'
  | 'doubleWave'
  | 'dashSmallGap'
  | 'dashDotStroked'
  | 'threeDEmboss'
  | 'threeDEngrave'
  | 'outset'
  | 'inset';

export interface BorderEdge {
  readonly style: BorderLineStyle;
  readonly width: Mp;
  readonly color: string | undefined;
  readonly space: Mp | undefined;
}

export interface BorderSet {
  readonly top: BorderEdge | undefined;
  readonly right: BorderEdge | undefined;
  readonly bottom: BorderEdge | undefined;
  readonly left: BorderEdge | undefined;
}

export interface Shading {
  readonly fill: string | undefined;
  readonly pattern: string | undefined;
  readonly color: string | undefined;
}

export type CellVerticalAlignment = 'top' | 'center' | 'bottom';

export type CellMergeRole = 'none' | 'restart' | 'continue';

export type CellRotation = 'none' | 'tbRl' | 'btLr';

export interface CellFragment {
  readonly rotation: CellRotation;
  readonly column: number;
  readonly columnSpan: number;
  readonly box: Rect;
  readonly contentBox: Rect;
  readonly borders: BorderSet;
  readonly shading: Shading | undefined;
  readonly verticalAlign: CellVerticalAlignment;
  readonly merge: CellMergeRole;
  readonly blocks: readonly number[];
  readonly clip: Rect | undefined;
}

export interface RowFragment {
  readonly table: number;
  readonly page: number;
  readonly row: number;
  readonly box: Rect;
  readonly split: FragmentSplit;
  readonly repeat: boolean;
  readonly cantSplit: boolean;
  readonly header: boolean;
  readonly cells: readonly CellFragment[];
}

export interface TableFragment {
  readonly table: number;
  readonly box: Rect;
  readonly columns: readonly Mp[];
  readonly columnOffsets: readonly Mp[];
  readonly borders: BorderSet;
  readonly shading: Shading | undefined;
  readonly continuation: boolean;
  readonly rows: readonly RowFragment[];
}

export interface PageOrigin {
  readonly x: Mp;
  readonly y: Mp;
}

export type HeaderFooterVariant = 'default' | 'first' | 'even';

export type HeaderFooterRegionKind = 'header' | 'footer';

export interface HeaderFooterFragment {
  readonly kind: HeaderFooterRegionKind;
  readonly storyId: StoryId;
  readonly variant: HeaderFooterVariant;
  readonly section: number;
  readonly distance: Mp;
  readonly box: Rect;
  readonly blocks: readonly BlockFragment[];
  readonly tables: readonly TableFragment[];
}

export interface PageFragment {
  readonly index: number;
  readonly kind: PageKind;
  readonly page: Rect;
  readonly origin: PageOrigin;
  readonly contentBox: Rect;
  readonly column: number;
  readonly columnBoxes: readonly Rect[];
  readonly section: number;
  readonly header: HeaderFooterFragment | undefined;
  readonly footer: HeaderFooterFragment | undefined;
  readonly footnotes: FootnoteAreaFragment | undefined;
  readonly blocks: readonly BlockFragment[];
  readonly tables: readonly TableFragment[];
  readonly lineNumbers: readonly LineNumberMark[];
  readonly pageBorders: BorderSet;
  readonly pageBorderBox: Rect;
  readonly background: string | undefined;
}

export interface LineNumberMark {
  readonly lineId: number;
  readonly number: number;
  readonly x: Mp;
  readonly baselineY: Mp;
  readonly paint: number;
}

export interface StoryLayout {
  readonly id: StoryId;
  readonly kind: string;
  readonly laidOut: boolean;
  readonly blockCount: number;
}

export interface FragmentRef {
  readonly page: number;
  readonly block: number;
  readonly line: number;
  readonly paint: number;
  readonly x: Mp;
  readonly baselineY: Mp;
}

export interface DocSpan {
  readonly start: DocPos;
  readonly end: DocPos;
}

export interface LayoutIndices {
  readonly positionToFragment: (pos: DocPos) => FragmentRef | undefined;
  readonly fragmentToPage: (pos: DocPos) => number;
  readonly pageToFragmentRange: (page: number) => DocSpan | undefined;
  readonly caretStops: readonly CaretStop[];
}

export interface LayoutResult {
  readonly version: number;
  readonly documentHash: string;
  readonly pages: readonly PageFragment[];
  readonly stories: ReadonlyMap<StoryId, StoryLayout>;
  readonly paint: readonly RunPaint[];
  readonly indices: LayoutIndices;
  readonly objectText: ReadonlyMap<string, readonly BlockFragment[]>;
  readonly diagnostics: readonly LayoutDiagnostic[];
  readonly unchangedSince: (previous: LayoutResult) => ReadonlySet<number>;
}
