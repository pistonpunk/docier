import type { DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import { isValidTokenKey } from '../../tokens/keys.js';
import { paragraphTextOf } from '../mutation.js';
import type { EditSelection } from '../selection.js';
import { isCollapsed } from '../selection.js';
import type { EditSession } from '../session.js';
import { unitsOf } from '../units.js';

export interface PlaceholderTrigger {
  readonly query: string;
  readonly range: DocRange;
}

const OPEN = /(?:\{\{|(?<=^|\s)\/)([\p{L}\p{N}_.\- ]{0,40})$/u;
const CLOSED = /\{\{\s*([A-Za-z0-9_.[\]-]+)\s*\}\}$/;

interface Before {
  readonly text: string;
  readonly start: number;
}

const textBefore = (session: EditSession, selection: EditSelection): Before | undefined => {
  if (!isCollapsed(selection)) return undefined;
  const target = session.resolve(selection.focus);
  if (target === undefined) return undefined;
  const text = paragraphTextOf(session.model, target.slot.element).slice(0, target.offset);
  const lastChip = unitsOf(session, target.slot)
    .filter((unit) => unit.end <= selection.focus)
    .at(-1);
  const from = lastChip === undefined ? 0 : lastChip.end - target.slot.start;
  return { text: text.slice(from), start: target.slot.start + from };
};

const matched = (
  session: EditSession,
  selection: EditSelection,
  pattern: RegExp,
): PlaceholderTrigger | undefined => {
  const before = textBefore(session, selection);
  const match = before === undefined ? null : pattern.exec(before.text);
  if (before === undefined || match === null) return undefined;
  return {
    query: match[1] ?? '',
    range: { start: docPos(before.start + match.index), end: selection.focus },
  };
};

export const triggerAt = (
  session: EditSession,
  selection: EditSelection,
): PlaceholderTrigger | undefined => {
  const found = matched(session, selection, OPEN);
  return found === undefined || /^ | {2}/.test(found.query) ? undefined : found;
};

export const closedMarkerAt = (
  session: EditSession,
  selection: EditSelection,
): PlaceholderTrigger | undefined => {
  const found = matched(session, selection, CLOSED);
  return found !== undefined && isValidTokenKey(found.query) ? found : undefined;
};
