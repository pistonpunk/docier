import { unitAround } from './units.js';
import { clearObjectSelection, findObjectBox, objectSelectionOf } from './objects.js';
import type { DocPos, DocRange } from '../layout/index.js';
import { docPos } from '../layout/index.js';
import type { LayoutInvalidation, TextRange } from '../api/types.js';
import { noInvalidation } from '../api/types.js';
import type { Mp } from '../units/index.js';
import type { ParagraphFormatPatch, RunFormatPatch } from './mutation.js';
import { spanText } from './positions.js';
import { wordAt } from './words.js';
import type { MarkState, ParagraphMarks, RunMarks } from './inspect.js';
import { markStateOver, marksAt, marksFrom, paragraphMarksAt } from './inspect.js';
import {
  boundaryAfter,
  boundaryBefore,
  moveCharacter,
  moveDown,
  moveLineEnd,
  moveLineStart,
  moveLinesDown,
  moveLinesUp,
  moveParagraphEnd,
  moveParagraphStart,
  moveStoryEnd,
  moveStoryStart,
  moveUp,
  moveWord,
  wordBoundaryAfter,
  wordBoundaryBefore,
} from './navigation.js';
import type { EditSelection, SelectionReason } from './selection.js';
import {
  caretSelection,
  endOf,
  isCollapsed,
  rangeAsDocRange,
  selectAll,
  selectionEquals,
  selectionOf,
  startOf,
} from './selection.js';
import type { EditSession, ParagraphSlot } from './session.js';
import { listKindAt, listLevelOf, removeList, setListLevel } from './list.js';
import { ParagraphProperties, childElements, isWElement, wAttr } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { twip } from '../units/index.js';
import { dissolveBreak } from './page/section-model.js';
import { removeSelected } from './removal.js';
import { cellTrailOf, scopeOf, selectedRanges, slotsWithin, tableBlockOf } from './scope.js';

export interface EditActionHost {
  readonly session: EditSession;
  readonly selection: EditSelection;
  readonly goalX: Mp | undefined;
  readonly editable: boolean;
  readonly formattable: boolean;
  readonly typing: RunFormatPatch | undefined;
  setTyping(patch: RunFormatPatch | undefined): void;
}

export interface ActionResult {
  readonly changed: boolean;
  readonly ranges: readonly TextRange[];
  readonly invalidation: LayoutInvalidation;
  readonly selection: EditSelection | undefined;
  readonly reason: SelectionReason;
  readonly goalX: Mp | undefined;
}

export const NO_CHANGE: ActionResult = {
  changed: false,
  ranges: [],
  invalidation: noInvalidation,
  selection: undefined,
  reason: 'set',
  goalX: undefined,
};

const containerInvalidation = (): LayoutInvalidation => ({ kind: 'container', story: 'body' });

const wholeParagraph = (range: DocRange): LayoutInvalidation => ({
  kind: 'range',
  story: 'body',
  from: range.start,
  to: range.end,
});

const rangeAction = (
  session: EditSession,
  range: DocRange,
  selection: EditSelection,
  reason: SelectionReason,
  invalidation?: LayoutInvalidation,
): ActionResult => ({
  changed: true,
  ranges: [session.textRange(range)],
  invalidation: invalidation ?? wholeParagraph(range),
  selection,
  reason,
  goalX: undefined,
});

const selectionAction = (
  selection: EditSelection,
  reason: SelectionReason,
  goalX: Mp | undefined = undefined,
): ActionResult => ({
  changed: false,
  ranges: [],
  invalidation: noInvalidation,
  selection,
  reason,
  goalX,
});

const rangeAt = (host: EditActionHost): DocRange => rangeAsDocRange(host.selection);

interface Opening {
  readonly at: DocPos;
  readonly structural: boolean;
}

const openingOf = (host: EditActionHost): Opening | undefined => {
  if (isCollapsed(host.selection)) return { at: host.selection.focus, structural: false };
  const scope = scopeOf(host.session, host.selection);
  const at = removeSelected(host.session, host.selection);
  return at === undefined ? undefined : { at, structural: scope.kind !== 'text' };
};

const afterEdit = (
  session: EditSession,
  from: DocPos,
  to: DocPos,
  structural: boolean,
): ActionResult =>
  rangeAction(
    session,
    { start: from, end: to },
    caretSelection(to, 'downstream'),
    'input',
    structural ? containerInvalidation() : undefined,
  );

export const insertText = (
  host: EditActionHost,
  text: string,
  replace?: DocRange,
): ActionResult => {
  if (!host.editable || text === '') return NO_CHANGE;
  const session = host.session;
  const typing = host.typing;
  let opening: Opening | undefined;
  if (replace === undefined) {
    opening = openingOf(host);
  } else {
    if (replace.end > replace.start) session.deleteRange(replace);
    opening = { at: replace.start, structural: false };
  }
  if (opening === undefined) return NO_CHANGE;
  const at = opening.at;
  if (!session.insertText({ start: at, end: at }, text, typing)) return NO_CHANGE;
  const after = docPos((at as number) + text.length);
  if (typing !== undefined) host.setTyping(undefined);
  return afterEdit(session, at, after, opening.structural);
};

const insertOne = (
  host: EditActionHost,
  write: (session: EditSession, at: DocRange) => boolean,
  structural: boolean,
): ActionResult => {
  if (!host.editable) return NO_CHANGE;
  const session = host.session;
  const opening = openingOf(host);
  if (opening === undefined) return NO_CHANGE;
  const at = opening.at;
  if (!write(session, { start: at, end: at })) return NO_CHANGE;
  return afterEdit(session, at, docPos((at as number) + 1), structural || opening.structural);
};

export const insertTab = (host: EditActionHost): ActionResult =>
  insertOne(host, (session, at) => session.insertTab(at), false);

export const insertBreak = (
  host: EditActionHost,
  kind: 'line' | 'page' | 'column',
): ActionResult => insertOne(host, (session, at) => session.insertBreak(at, kind), true);

export const insertPageBreak = (host: EditActionHost): ActionResult => {
  if (!host.editable) return NO_CHANGE;
  const { session } = host;
  const opening = openingOf(host);
  if (opening === undefined) return NO_CHANGE;
  const { at } = opening;
  if (!session.insertBreak({ start: at, end: at }, 'page')) return NO_CHANGE;
  session.relayout();
  if (!session.splitAt(docPos(at + 1))) return NO_CHANGE;
  return afterEdit(session, at, docPos(at + 2), true);
};

const endsWithPageBreak = (element: XmlElement): boolean => {
  const last = childElements(element)
    .filter((child) => !isWElement(child, 'pPr') && !isWElement(child, 'rPr'))
    .at(-1);
  if (last === undefined) return false;
  return isWElement(last, 'br') ? wAttr(last, 'type') === 'page' : endsWithPageBreak(last);
};

export const deleteSelection = (
  host: EditActionHost,
  mode: 'content' | 'structure' = 'content',
): ActionResult => {
  if (!host.editable || isCollapsed(host.selection)) return NO_CHANGE;
  const session = host.session;
  const at = removeSelected(session, host.selection, mode);
  if (at === undefined) return NO_CHANGE;
  return rangeAction(
    session,
    { start: at, end: at },
    caretSelection(at, 'downstream'),
    'input',
    containerInvalidation(),
  );
};

const restyled = (session: EditSession, slot: ParagraphSlot, caret: DocPos): ActionResult =>
  rangeAction(
    session,
    { start: slot.start, end: slot.end },
    caretSelection(caret, 'downstream'),
    'input',
    containerInvalidation(),
  );

const leaveList = (
  host: EditActionHost,
  slot: ParagraphSlot,
  step: 'outdent' | 'keepIndent' | 'clear',
): ActionResult | undefined => {
  const session = host.session;
  const model = session.model;
  if (listKindAt(model, slot.element) === undefined) return undefined;
  session.changeRegions(() => {
    session.changeNumbering(() => {
      if (step === 'outdent' && listLevelOf(model, slot.element) > 0) {
        setListLevel(model, [slot.element], { delta: -1 });
        return;
      }
      removeList(model, [slot.element], step === 'keepIndent' ? 'keep' : 'clear');
    });
  });
  session.touched(slot.story);
  return restyled(session, slot, host.selection.focus);
};

const INDENT_STEP_TWIPS = 720;

const reduceIndent = (host: EditActionHost, slot: ParagraphSlot): ActionResult | undefined => {
  const session = host.session;
  const direct = ParagraphProperties.inOwner(slot.element).indentation;
  const firstLine = (direct.firstLine as number | undefined) ?? 0;
  const left = (direct.left as number | undefined) ?? 0;
  if (firstLine <= 0 && left <= 0) return undefined;
  if (firstLine > 0) direct.firstLine = undefined;
  else {
    const next = Math.max(0, Math.ceil(left / INDENT_STEP_TWIPS - 1) * INDENT_STEP_TWIPS);
    direct.left = next === 0 ? undefined : twip(next);
    direct.hanging = undefined;
  }
  session.touched(slot.story);
  return restyled(session, slot, host.selection.focus);
};

const dropParagraph = (session: EditSession, slot: ParagraphSlot): void => {
  const element = slot.element;
  const parent = element.parent;
  if (parent === undefined) return;
  dissolveBreak(session.model, element);
  parent.children = parent.children.filter((child) => child !== element);
  element.parent = undefined;
  session.model.context.forgetSubtree(parent);
  session.touched(slot.story);
};

const neighbourOf = (
  session: EditSession,
  slot: ParagraphSlot,
  delta: 1 | -1,
): { readonly kind: 'paragraph'; readonly slot: ParagraphSlot } | { readonly kind: 'table'; readonly slot: ParagraphSlot } | undefined => {
  const other = session.slots()[slot.index + delta];
  if (other === undefined || other.story !== slot.story) return undefined;
  if (other.container === slot.container) return { kind: 'paragraph', slot: other };
  const inner = cellTrailOf(other.element);
  return inner.length > cellTrailOf(slot.element).length ? { kind: 'table', slot: other } : undefined;
};

const selectTableAt = (session: EditSession, slot: ParagraphSlot, depth: number): ActionResult => {
  const table = cellTrailOf(slot.element)[depth]?.table;
  const block = table === undefined ? undefined : tableBlockOf(session, table, slot.story);
  if (block === undefined) return NO_CHANGE;
  const slots = slotsWithin(session, new Set(block.cells.map((entry) => entry.cell.element)));
  const first = slots[0];
  const last = slots[slots.length - 1];
  if (first === undefined || last === undefined) return NO_CHANGE;
  return selectionAction(selectionOf(first.start, last.textEnd, 'downstream'), 'set');
};

const joinBackward = (host: EditActionHost, slot: ParagraphSlot): ActionResult => {
  const session = host.session;
  const neighbour = neighbourOf(session, slot, -1);
  if (neighbour === undefined) return NO_CHANGE;
  if (neighbour.kind === 'table') {
    return selectTableAt(session, neighbour.slot, cellTrailOf(slot.element).length);
  }
  const previous = neighbour.slot;
  const broken = endsWithPageBreak(previous.element);
  if (previous.length === (broken ? 1 : 0)) {
    dropParagraph(session, previous);
    return restyled(session, previous, previous.start);
  }
  if (broken) {
    const at = docPos(previous.textEnd - 1);
    session.deleteRange({ start: at, end: previous.textEnd });
    session.relayout();
    const current = session.slots().find((entry) => entry.element === slot.element);
    if (current === undefined || !session.joinWithPrevious(current.start)) return NO_CHANGE;
    return restyled(session, previous, at);
  }
  if (!session.joinWithPrevious(slot.start)) return NO_CHANGE;
  return rangeAction(
    session,
    { start: previous.start, end: slot.end },
    caretSelection(previous.textEnd, 'downstream'),
    'input',
    containerInvalidation(),
  );
};

const joinForward = (host: EditActionHost, slot: ParagraphSlot): ActionResult => {
  const session = host.session;
  const neighbour = neighbourOf(session, slot, 1);
  if (neighbour === undefined) return NO_CHANGE;
  if (neighbour.kind === 'table') {
    if (slot.length > 0) {
      return selectTableAt(session, neighbour.slot, cellTrailOf(slot.element).length);
    }
    dropParagraph(session, slot);
    return restyled(session, slot, slot.start);
  }
  if (slot.length === 0) {
    dropParagraph(session, slot);
    return restyled(session, slot, slot.start);
  }
  if (!session.joinAt(slot.start)) return NO_CHANGE;
  return restyled(session, slot, slot.textEnd);
};

const edgeAction = (
  host: EditActionHost,
  direction: 'backward' | 'forward',
): ActionResult | undefined => {
  const target = host.session.resolve(host.selection.focus);
  if (target === undefined) return NO_CHANGE;
  const slot = target.slot;
  if (direction === 'forward') {
    return target.offset >= slot.length ? joinForward(host, slot) : undefined;
  }
  if (target.offset > 0) return undefined;
  return (
    leaveList(host, slot, 'keepIndent') ?? reduceIndent(host, slot) ?? joinBackward(host, slot)
  );
};

const deleteTowards = (
  host: EditActionHost,
  direction: 'backward' | 'forward',
  edge: DocPos,
): ActionResult => {
  const session = host.session;
  const pos = host.selection.focus;
  const slot = session.resolve(pos)?.slot;
  if (slot === undefined) return NO_CHANGE;
  const back = direction === 'backward';
  const beside = unitAround(session, pos, back ? 'before' : 'after');
  if (beside !== undefined) {
    return selectionAction(selectionOf(beside.start, beside.end, 'downstream'), 'set');
  }
  const crossed = unitAround(session, edge);
  const stop = crossed === undefined ? edge : back ? crossed.end : crossed.start;
  const range = back
    ? { start: docPos(Math.max(stop, slot.start)), end: pos }
    : { start: pos, end: docPos(Math.min(stop, slot.textEnd)) };
  if (range.end <= range.start || !session.deleteRange(range)) return NO_CHANGE;
  return rangeAction(session, range, caretSelection(range.start, 'downstream'), 'input');
};

export type DeleteUnit = 'character' | 'word' | 'line';

const edgeOf = (
  host: EditActionHost,
  unit: DeleteUnit,
  direction: 'backward' | 'forward',
): DocPos => {
  const index = host.session.index;
  const pos = host.selection.focus;
  const back = direction === 'backward';
  if (unit === 'line') {
    const line = index.lineAt(pos, host.selection.affinity);
    const edge = back ? line?.start : line?.end;
    if (edge !== undefined && edge !== pos) return edge;
  }
  if (unit === 'word') return back ? wordBoundaryBefore(index, pos) : wordBoundaryAfter(index, pos);
  return back ? boundaryBefore(index, pos) : boundaryAfter(index, pos);
};

export const deleteBy = (
  host: EditActionHost,
  unit: DeleteUnit,
  direction: 'backward' | 'forward',
): ActionResult => {
  if (!host.editable) return NO_CHANGE;
  if (!isCollapsed(host.selection)) {
    return deleteSelection(host, direction === 'backward' ? 'structure' : 'content');
  }
  return edgeAction(host, direction) ?? deleteTowards(host, direction, edgeOf(host, unit, direction));
};

export const splitParagraph = (host: EditActionHost): ActionResult => {
  if (!host.editable) return NO_CHANGE;
  const session = host.session;
  if (isCollapsed(host.selection)) {
    const slot = session.resolve(host.selection.focus)?.slot;
    if (slot !== undefined && slot.length === 0) {
      const left = leaveList(host, slot, listLevelOf(session.model, slot.element) > 0 ? 'outdent' : 'clear');
      if (left !== undefined) return left;
    }
  }
  const opening = openingOf(host);
  if (opening === undefined) return NO_CHANGE;
  const at = opening.at;
  if (!session.splitAt(at)) return NO_CHANGE;
  return afterEdit(session, at, docPos((at as number) + 1), true);
};

export const joinParagraph = (host: EditActionHost): ActionResult => {
  if (!host.editable) return NO_CHANGE;
  if (!isCollapsed(host.selection)) return deleteSelection(host);
  const slot = host.session.resolve(host.selection.focus)?.slot;
  if (slot === undefined) return NO_CHANGE;
  const result = joinForward(host, slot);
  return result.changed ? { ...result, selection: host.selection } : result;
};

const formatted = (host: EditActionHost, structural: boolean): ActionResult =>
  rangeAction(
    host.session,
    rangeAt(host),
    host.selection,
    'set',
    structural || host.session.spansContainers(rangeAt(host)) ? containerInvalidation() : undefined,
  );

const acrossSelection = (
  host: EditActionHost,
  write: (range: DocRange) => boolean,
): boolean => {
  let changed = false;
  for (const range of selectedRanges(host.session, host.selection)) {
    if (write(range)) changed = true;
  }
  return changed;
};

const applyTyping = (host: EditActionHost, patch: RunFormatPatch): ActionResult => {
  const session = host.session;
  const slot = session.resolve(host.selection.focus)?.slot;
  if (slot !== undefined && slot.length === 0) {
    const pos = { start: host.selection.focus, end: host.selection.focus };
    const changed =
      patch.clear === true ? session.clearRunFormatting(pos) : session.applyRunFormat(pos, patch);
    return changed ? formatted(host, false) : NO_CHANGE;
  }
  host.setTyping({ ...host.typing, ...patch });
  return selectionAction(host.selection, 'set');
};

export const toggleRunFormat = (
  host: EditActionHost,
  read: (marks: RunMarks) => boolean,
  patch: (on: boolean) => RunFormatPatch,
): ActionResult => {
  if (!host.formattable) return NO_CHANGE;
  const session = host.session;
  if (isCollapsed(host.selection)) {
    const marks = activeMarks(host);
    return applyTyping(host, patch(marks === undefined || !read(marks)));
  }
  const states = selectedRanges(session, host.selection).map((range) =>
    markStateOver(session.model, session, range, (resolved) => read(marksFrom(resolved))),
  );
  const next = patch(!states.every((state) => state === 'on'));
  if (!acrossSelection(host, (range) => session.applyRunFormat(range, next))) return NO_CHANGE;
  return formatted(host, false);
};

export const setRunFormat = (host: EditActionHost, patch: RunFormatPatch): ActionResult => {
  if (!host.formattable) return NO_CHANGE;
  if (isCollapsed(host.selection)) return applyTyping(host, patch);
  const changed = acrossSelection(host, (range) => host.session.applyRunFormat(range, patch));
  return changed ? formatted(host, false) : NO_CHANGE;
};

export const clearRunFormatting = (host: EditActionHost): ActionResult => {
  if (!host.formattable) return NO_CHANGE;
  if (isCollapsed(host.selection)) return applyTyping(host, { clear: true });
  const changed = acrossSelection(host, (range) => host.session.clearRunFormatting(range));
  return changed ? formatted(host, false) : NO_CHANGE;
};

export const setParagraphFormat = (
  host: EditActionHost,
  patch: ParagraphFormatPatch,
): ActionResult => {
  if (!host.formattable) return NO_CHANGE;
  const changed = acrossSelection(host, (range) => host.session.applyParagraphFormat(range, patch));
  return changed ? formatted(host, true) : NO_CHANGE;
};

export const clearParagraphFormatting = (host: EditActionHost): ActionResult => {
  if (!host.formattable) return NO_CHANGE;
  const changed = acrossSelection(host, (range) => host.session.clearParagraphFormatting(range));
  return changed ? formatted(host, true) : NO_CHANGE;
};

export const moveCaret = (
  host: EditActionHost,
  direction: 'character-left' | 'character-right' | 'word-left' | 'word-right',
  extend: boolean,
): ActionResult => {
  const selection = host.selection;
  const index = host.session.index;
  const held = objectSelectionOf(host.session);
  const object = held === undefined || extend ? undefined : findObjectBox(host.session, held);
  if (object !== undefined) {
    const at = direction.endsWith('left') ? object.range.start : object.range.end;
    clearObjectSelection(host.session);
    return selectionAction(caretSelection(at, direction.endsWith('left') ? 'downstream' : 'upstream'), 'set');
  }
  const next =
    direction === 'character-left'
      ? moveCharacter(index, selection, 'left', { extend })
      : direction === 'character-right'
        ? moveCharacter(index, selection, 'right', { extend })
        : direction === 'word-left'
          ? moveWord(index, selection, 'left', { extend })
          : moveWord(index, selection, 'right', { extend });
  if (selectionEquals(next, selection)) return NO_CHANGE;
  return selectionAction(next, extend ? 'extend' : 'set');
};

export const moveCaretVertical = (
  host: EditActionHost,
  direction: 'up' | 'down',
  extend: boolean,
): ActionResult => {
  const selection = host.selection;
  const index = host.session.index;
  const moved =
    direction === 'up'
      ? moveUp(index, selection, { extend }, host.goalX)
      : moveDown(index, selection, { extend }, host.goalX);
  if (selectionEquals(moved.selection, selection)) return NO_CHANGE;
  return selectionAction(moved.selection, extend ? 'extend' : 'set', moved.goalX);
};

export const moveCaretLines = (
  host: EditActionHost,
  direction: 'up' | 'down',
  lines: number,
  extend: boolean,
): ActionResult => {
  const selection = host.selection;
  const index = host.session.index;
  const moved =
    direction === 'up'
      ? moveLinesUp(index, selection, lines, { extend }, host.goalX)
      : moveLinesDown(index, selection, lines, { extend }, host.goalX);
  if (selectionEquals(moved.selection, selection)) return NO_CHANGE;
  return selectionAction(moved.selection, extend ? 'extend' : 'set', moved.goalX);
};

export type CaretTarget =
  | 'line-start'
  | 'line-end'
  | 'paragraph-start'
  | 'paragraph-end'
  | 'story-start'
  | 'story-end';

export const moveCaretTo = (
  host: EditActionHost,
  kind: CaretTarget,
  extend: boolean,
): ActionResult => {
  const index = host.session.index;
  const selection = host.selection;
  const options = { extend };
  const next =
    kind === 'line-start'
      ? moveLineStart(index, selection, options)
      : kind === 'line-end'
        ? moveLineEnd(index, selection, options)
        : kind === 'paragraph-start'
          ? moveParagraphStart(index, selection, options)
          : kind === 'paragraph-end'
            ? moveParagraphEnd(index, selection, options)
            : kind === 'story-start'
              ? moveStoryStart(index, selection, options)
              : moveStoryEnd(index, selection, options);
  if (selectionEquals(next, selection)) return NO_CHANGE;
  return selectionAction(next, extend ? 'extend' : 'set');
};

export const setCaretAt = (
  host: EditActionHost,
  pos: DocPos,
  page?: number | undefined,
): ActionResult => {
  const next = caretSelection(host.session.index.clamp(pos), 'downstream', page);
  if (selectionEquals(next, host.selection)) return NO_CHANGE;
  return selectionAction(next, 'set');
};

export const setSelectionRange = (
  host: EditActionHost,
  anchor: DocPos,
  focus: DocPos,
): ActionResult => {
  const index = host.session.index;
  const next = selectionOf(index.clamp(anchor), index.clamp(focus), 'downstream');
  if (selectionEquals(next, host.selection)) return NO_CHANGE;
  return selectionAction(next, 'set');
};

export const extendSelectionTo = (host: EditActionHost, pos: DocPos): ActionResult => {
  const next = selectionOf(
    host.selection.anchor,
    host.session.index.clamp(pos),
    host.selection.affinity,
  );
  if (selectionEquals(next, host.selection)) return NO_CHANGE;
  return selectionAction(next, 'extend');
};

export const selectWordAt = (host: EditActionHost, pos: DocPos): ActionResult => {
  const index = host.session.index;
  const span = index.paragraphAt(index.clamp(pos));
  if (span === undefined) return setCaretAt(host, pos);
  const text = spanText(span);
  const offset = Math.min(Math.max(0, (index.clamp(pos) as number) - (span.start as number)), text.length);
  const found = wordAt(text, offset);
  const anchor = docPos((span.start as number) + found.start);
  const focus = docPos((span.start as number) + found.end);
  return setSelectionRange(host, anchor, focus);
};

export const selectParagraphAt = (host: EditActionHost, pos: DocPos): ActionResult => {
  const index = host.session.index;
  const span = index.paragraphAt(index.clamp(pos));
  if (span === undefined) return setCaretAt(host, pos);
  return setSelectionRange(host, span.start, span.textEnd);
};

export const collapseSelectionTo = (host: EditActionHost, to: 'start' | 'end'): ActionResult => {
  if (isCollapsed(host.selection)) return NO_CHANGE;
  const pos = to === 'start' ? startOf(host.selection) : endOf(host.selection);
  return selectionAction(caretSelection(pos, host.selection.affinity), 'collapse');
};

export const clearSelectionRange = (host: EditActionHost): ActionResult => {
  const next = caretSelection(host.session.index.documentStart, 'downstream');
  if (selectionEquals(next, host.selection)) return NO_CHANGE;
  return selectionAction(next, 'clear');
};

export const selectAllAction = (host: EditActionHost): ActionResult => {
  const next = selectAll(host.session.index, host.selection.focus);
  if (selectionEquals(next, host.selection)) return NO_CHANGE;
  return selectionAction(next, 'set');
};

export const toggleState = (
  host: EditActionHost,
  read: (marks: RunMarks) => boolean,
): MarkState =>
  markStateOver(host.session.model, host.session, rangeAt(host), (resolved) =>
    read(marksFrom(resolved)),
  );

export const activeMarks = (host: EditActionHost): RunMarks | undefined => {
  const marks = marksAt(host.session.model, host.session, host.selection.focus);
  const typing = host.typing;
  if (marks === undefined || typing === undefined) return marks;
  return { ...marks, ...typing };
};

export const activeParagraphMarks = (host: EditActionHost): ParagraphMarks | undefined =>
  paragraphMarksAt(host.session.model, host.session, host.selection.focus);

export const NOTHING_SELECTED = 'Select text to format and try again';

export const READ_ONLY_REASON = 'The document is read-only';
