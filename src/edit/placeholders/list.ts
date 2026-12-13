import type { DocRange } from '../../layout/index.js';
import { ContentControl } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { blocksAround, parsedControl } from '../../tokens/controls.js';
import type { ParsedTag } from '../../tokens/keys.js';
import { parseFormat } from '../../tokens/present.js';
import type { PlaceholderFormat } from '../../tokens/present.js';
import type { TokenKind, TokenValueType } from '../../tokens/types.js';
import { hasValue } from '../../tokens/values.js';
import type { EditSelection } from '../selection.js';
import { isCollapsed, rangeAsDocRange } from '../selection.js';
import type { EditSession } from '../session.js';
import { unitsOf } from '../units.js';
import type { PlaceholderBook } from './book.js';

export interface PlacedChip {
  readonly control: XmlElement;
  readonly parsed: ParsedTag;
  readonly range: DocRange;
  readonly story: string;
}

export interface Placeholder {
  readonly id: number;
  readonly key: string;
  readonly kind: TokenKind;
  readonly type: TokenValueType;
  readonly name: string;
  readonly known: boolean;
  readonly filled: boolean;
  readonly format: PlaceholderFormat;
  readonly repeatedBy: string | undefined;
  readonly range: DocRange;
}

export const controlIdOf = (session: EditSession, control: XmlElement): number =>
  session.model.context.view(
    control,
    (id, element) => new ContentControl(id, element, session.model.context),
  ).id;

export const chipsIn = (session: EditSession): readonly PlacedChip[] =>
  session.slots().flatMap((slot) =>
    unitsOf(session, slot).flatMap((unit) => {
      const parsed = parsedControl(unit.control);
      if (parsed === undefined) return [];
      return [
        {
          control: unit.control,
          parsed,
          range: { start: unit.start, end: unit.end },
          story: slot.story,
        },
      ];
    }),
  );

export const loopAround = (control: XmlElement): string | undefined =>
  blocksAround(control)
    .map((block) => parsedControl(block))
    .find((parsed) => parsed?.kind === 'loop')?.key;

const describeChip = (
  session: EditSession,
  book: PlaceholderBook,
  chip: PlacedChip,
): Placeholder => {
  const { key, kind, format } = chip.parsed;
  return {
    id: controlIdOf(session, chip.control),
    key,
    kind,
    type: book.entryOf(key)?.type ?? (kind === 'image' ? 'image' : 'text'),
    name: book.nameOf(key),
    known: book.isKnown(key),
    filled: hasValue(book.valueOf(chip.control, key)),
    format: parseFormat(format),
    repeatedBy: loopAround(chip.control),
    range: chip.range,
  };
};

export const placeholdersOf = (
  session: EditSession,
  book: PlaceholderBook,
): readonly Placeholder[] => chipsIn(session).map((chip) => describeChip(session, book, chip));

export const chipAt = (session: EditSession, selection: EditSelection): PlacedChip | undefined => {
  if (isCollapsed(selection)) return undefined;
  const range = rangeAsDocRange(selection);
  return chipsIn(session).find(
    (chip) => chip.range.start === range.start && chip.range.end === range.end,
  );
};

export const placeholderAt = (
  session: EditSession,
  book: PlaceholderBook,
  selection: EditSelection,
): Placeholder | undefined => {
  const chip = chipAt(session, selection);
  return chip === undefined ? undefined : describeChip(session, book, chip);
};
