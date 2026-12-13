import type { DocPos, DocRange } from '../layout/index.js';
import type { SelectionSnapshot, TextAffinity } from '../api/types.js';
import type { PositionIndex } from './positions.js';
import { rangeOf } from './positions.js';
import { clusterLength } from '../measure/measurer.js';

export interface SelectionRange {
  readonly anchor: DocPos;
  readonly focus: DocPos;
}

export type CollapseTarget = 'start' | 'end' | 'anchor' | 'focus';

export type SelectionReason = 'set' | 'collapse' | 'extend' | 'clear' | 'clamped' | 'undo' | 'redo' | 'input';

export interface EditSelection {
  readonly anchor: DocPos;
  readonly focus: DocPos;
  readonly affinity: TextAffinity;
  readonly ranges: readonly SelectionRange[];
  readonly page?: number | undefined;
}

const isBefore = (first: DocPos, second: DocPos): boolean => (first as number) < (second as number);

const clamp = (index: PositionIndex, pos: DocPos): DocPos => index.clamp(pos);

const sameRange = (first: SelectionRange, second: SelectionRange): boolean =>
  (first.anchor as number) === (second.anchor as number) && (first.focus as number) === (second.focus as number);

export const caretSelection = (
  pos: DocPos,
  affinity: TextAffinity = 'downstream',
  page?: number | undefined,
): EditSelection => ({
  anchor: pos,
  focus: pos,
  affinity,
  ranges: [{ anchor: pos, focus: pos }],
  page,
});

export const selectionOf = (
  anchor: DocPos,
  focus: DocPos,
  affinity: TextAffinity = 'downstream',
  page?: number | undefined,
): EditSelection => ({
  anchor,
  focus,
  affinity,
  ranges: [{ anchor, focus }],
  page,
});

export const isCollapsed = (selection: EditSelection): boolean =>
  (selection.anchor as number) === (selection.focus as number);

export const startOf = (selection: EditSelection): DocPos =>
  isBefore(selection.focus, selection.anchor) ? selection.focus : selection.anchor;

export const endOf = (selection: EditSelection): DocPos =>
  isBefore(selection.focus, selection.anchor) ? selection.anchor : selection.focus;

export const isReversed = (selection: EditSelection): boolean => isBefore(selection.focus, selection.anchor);

export const rangeAsDocRange = (selection: EditSelection): DocRange => rangeOf(selection.anchor, selection.focus);

export const collapseSelection = (
  selection: EditSelection,
  to: CollapseTarget,
): EditSelection => {
  const target =
    to === 'start'
      ? startOf(selection)
      : to === 'end'
        ? endOf(selection)
        : to === 'anchor'
          ? selection.anchor
          : selection.focus;
  return caretSelection(target, selection.affinity, selection.page);
};

export const collapseForDirection = (
  selection: EditSelection,
  direction: 'left' | 'right' | 'up' | 'down',
): EditSelection => {
  const toStart = direction === 'left' || direction === 'up';
  return collapseSelection(selection, toStart ? 'start' : 'end');
};

export const setCaret = (
  index: PositionIndex,
  pos: DocPos,
  affinity: TextAffinity = 'downstream',
  page?: number | undefined,
): EditSelection => caretSelection(clamp(index, pos), affinity, page);

export const setSelection = (
  index: PositionIndex,
  anchor: DocPos,
  focus: DocPos,
  affinity: TextAffinity = 'downstream',
): EditSelection => selectionOf(clamp(index, anchor), clamp(index, focus), affinity);

export const extendTo = (
  index: PositionIndex,
  selection: EditSelection,
  pos: DocPos,
  affinity: TextAffinity,
  page?: number | undefined,
): EditSelection =>
  selectionOf(selection.anchor, clamp(index, pos), affinity, page ?? selection.page);

export const selectAll = (index: PositionIndex, pos?: DocPos): EditSelection => {
  const story = pos === undefined ? undefined : index.storyAt(pos);
  if (story === undefined) return selectionOf(index.documentStart, index.documentEnd, 'downstream');
  return selectionOf(story.start, story.end, 'downstream');
};

export const snapshotOf = (selection: EditSelection): SelectionSnapshot => ({
  anchor: selection.anchor,
  focus: selection.focus,
  reversed: isReversed(selection),
  affinity: selection.affinity,
  ranges: selection.ranges.map((range) => ({ anchor: range.anchor, focus: range.focus })),
  page: selection.page,
});

export const selectionEquals = (first: EditSelection, second: EditSelection): boolean =>
  (first.anchor as number) === (second.anchor as number) &&
  (first.focus as number) === (second.focus as number) &&
  first.affinity === second.affinity &&
  first.page === second.page &&
  first.ranges.length === second.ranges.length &&
  first.ranges.every((range, at) => {
    const other = second.ranges[at];
    return other !== undefined && sameRange(range, other);
  });

export const stepCluster = (text: string, offset: number, delta: number): number => {
  if (delta > 0) {
    if (offset >= text.length) return text.length;
    return Math.min(text.length, offset + clusterLength(text, offset));
  }
  if (delta === 0 || offset <= 0) return Math.max(0, offset);
  const from = Math.max(0, offset - MAX_CLUSTER);
  let at = from;
  if (from > 0 && isLowSurrogate(text.charCodeAt(from))) at += 1;
  let previous = at;
  while (at < offset) {
    previous = at;
    at += Math.max(1, clusterLength(text, at));
  }
  return previous;
};

const MAX_CLUSTER = 32;

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;
