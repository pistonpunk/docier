import type { DocPos, DocRange } from '../layout/index.js';
import { docPos } from '../layout/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { tokenControlOf } from './inline-edge.js';
import { runSpans } from './mutation.js';
import type { EditSelection } from './selection.js';
import { isCollapsed } from './selection.js';
import type { EditSession, ParagraphSlot } from './session.js';

export interface TextUnit extends DocRange {
  readonly control: XmlElement;
}

const known = new WeakMap<XmlElement, { readonly revision: number; readonly units: readonly TextUnit[] }>();

export const unitsOf = (session: EditSession, slot: ParagraphSlot): readonly TextUnit[] => {
  const cached = known.get(slot.element);
  if (cached !== undefined && cached.revision === session.revision) return cached.units;
  const units: { control: XmlElement; start: DocPos; end: DocPos }[] = [];
  for (const span of runSpans(session.model, slot.element)) {
    const control = tokenControlOf(span.element);
    if (control === undefined) continue;
    const last = units[units.length - 1];
    const end = docPos((slot.start as number) + span.end);
    if (last?.control === control) last.end = end;
    else units.push({ control, start: docPos((slot.start as number) + span.start), end });
  }
  known.set(slot.element, { revision: session.revision, units });
  return units;
};

export const unitAround = (
  session: EditSession,
  pos: DocPos,
  edges: 'inside' | 'before' | 'after' | 'any' = 'inside',
): TextUnit | undefined => {
  const slot = session.resolve(pos)?.slot;
  if (slot === undefined) return undefined;
  return unitsOf(session, slot).find((unit) => {
    if (pos > unit.start && pos < unit.end) return true;
    if (pos === unit.start) return edges === 'after' || edges === 'any';
    if (pos === unit.end) return edges === 'before' || edges === 'any';
    return false;
  });
};

const nearest = (unit: TextUnit, pos: DocPos): DocPos =>
  pos - unit.start < unit.end - pos ? unit.start : unit.end;

export const snapToUnits = (
  session: EditSession,
  selection: EditSelection,
  from: DocPos,
): EditSelection => {
  const focusUnit = unitAround(session, selection.focus);
  if (isCollapsed(selection)) {
    if (focusUnit === undefined) return selection;
    const pos =
      from >= focusUnit.end
        ? focusUnit.start
        : from <= focusUnit.start
          ? focusUnit.end
          : nearest(focusUnit, selection.focus);
    return { ...selection, anchor: pos, focus: pos, ranges: [{ anchor: pos, focus: pos }] };
  }
  const anchorUnit = unitAround(session, selection.anchor);
  if (focusUnit === undefined && anchorUnit === undefined) return selection;
  const forward = selection.focus > selection.anchor;
  const shrinking =
    focusUnit !== undefined && (forward ? from >= focusUnit.end : from <= focusUnit.start);
  const focus =
    focusUnit === undefined
      ? selection.focus
      : forward !== shrinking
        ? focusUnit.end
        : focusUnit.start;
  const anchor =
    anchorUnit === undefined ? selection.anchor : forward ? anchorUnit.start : anchorUnit.end;
  return { ...selection, anchor, focus, ranges: [{ anchor, focus }] };
};

export const keepOnPage = (
  session: EditSession,
  selection: EditSelection,
  previous: number | undefined,
): EditSelection => {
  if (selection.page !== undefined || previous === undefined) return selection;
  const story = session.index.storyAt(selection.focus);
  const page = session.layout.pages.find((entry) => entry.index === previous);
  if (story === undefined || page === undefined) return selection;
  const shown = page.header?.storyId === story.id || page.footer?.storyId === story.id;
  return shown ? { ...selection, page: previous } : selection;
};

export const keepInStory = (session: EditSession, selection: EditSelection): EditSelection => {
  if (isCollapsed(selection)) return selection;
  const story = session.index.storyAt(selection.anchor);
  if (story === undefined) return selection;
  const focus = docPos(Math.max(story.start, Math.min(story.end, selection.focus)));
  if (focus === selection.focus) return selection;
  return { ...selection, focus, ranges: [{ anchor: selection.anchor, focus }] };
};
