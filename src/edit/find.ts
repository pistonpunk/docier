import type { DocRange } from '../layout/index.js';
import { docPos } from '../layout/index.js';
import { paragraphTextOf } from './mutation.js';
import type { EditSession } from './session.js';
import { unitsOf } from './units.js';

export interface FindQuery {
  readonly text: string;
  readonly matchCase?: boolean | undefined;
  readonly wholeWord?: boolean | undefined;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const patternOf = (query: FindQuery): RegExp => {
  const source = escaped(query.text).replace(/[\s ]+/g, '[\\s\\u00a0]+');
  const bounded = query.wholeWord === true ? `(?<![\\p{L}\\p{N}_])${source}(?![\\p{L}\\p{N}_])` : source;
  return new RegExp(bounded, query.matchCase === true ? 'gu' : 'giu');
};

export const findAll = (session: EditSession, query: FindQuery): readonly DocRange[] => {
  if (query.text === '') return [];
  const pattern = patternOf(query);
  const found: DocRange[] = [];
  for (const slot of session.slots()) {
    const chips = unitsOf(session, slot);
    for (const match of paragraphTextOf(session.model, slot.element).matchAll(pattern)) {
      const start = docPos(slot.start + match.index);
      const end = docPos(start + match[0].length);
      if (chips.some((chip) => chip.start < end && chip.end > start)) continue;
      found.push({ start, end });
    }
  }
  return found;
};
