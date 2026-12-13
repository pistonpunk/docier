import type { DocPos } from '../layout/index.js';
import type { ListKind } from './list.js';
import type { EditSession, ParagraphSlot } from './session.js';
import { listKindAt } from './list.js';

export type AutoformatMatch =
  | {
      readonly kind: 'list';
      readonly slot: ParagraphSlot;
      readonly length: number;
      readonly list: ListKind;
      readonly preset: string;
    }
  | {
      readonly kind: 'style';
      readonly slot: ParagraphSlot;
      readonly length: number;
      readonly styleId: string;
    };

const LIST_TRIGGERS: ReadonlyMap<string, readonly [ListKind, string]> = new Map(Object.entries({
  '-': ['bullet', 'disc'],
  '*': ['bullet', 'disc'],
  '•': ['bullet', 'disc'],
  '–': ['bullet', 'dash'],
  '->': ['bullet', 'arrow'],
  '[]': ['bullet', 'box'],
  '1.': ['number', 'decimal'],
  '1)': ['number', 'decimalParen'],
  'a.': ['number', 'lowerLetterDot'],
  'a)': ['number', 'lowerLetter'],
  'A.': ['number', 'upperLetter'],
  'i.': ['number', 'lowerRoman'],
  'I.': ['number', 'upperRoman'],
  '1.1.': ['multilevel', 'legal'],
} satisfies Record<string, readonly [ListKind, string]>));

const HEADING = /^#{1,6}$/;
const LONGEST = 6;

export const autoformatAt = (session: EditSession, caret: DocPos): AutoformatMatch | undefined => {
  const target = session.resolve(caret);
  if (target === undefined) return undefined;
  const { slot, offset } = target;
  if (offset < 2 || offset > LONGEST + 1) return undefined;
  const typed = session.textOf({ start: slot.start, end: caret });
  if (!typed.endsWith(' ')) return undefined;
  const trigger = typed.slice(0, -1);
  const length = typed.length;
  if (HEADING.test(trigger)) {
    return { kind: 'style', slot, length, styleId: `Heading${String(trigger.length)}` };
  }
  const list = LIST_TRIGGERS.get(trigger);
  if (list === undefined || listKindAt(session.model, slot.element) !== undefined) return undefined;
  return { kind: 'list', slot, length, list: list[0], preset: list[1] };
};
