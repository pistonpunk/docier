import type { Run } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { tokenControlOf } from '../tokens/controls.js';

export type PlaceholderState = 'name' | 'value' | 'missing' | 'unknown';

export interface ShownPlaceholder {
  readonly text: string;
  readonly state: PlaceholderState;
  readonly drawing?: XmlElement | undefined;
}

export interface PlaceholderView {
  readonly revision: number;
  show(control: XmlElement): ShownPlaceholder | undefined;
}

export interface Chip {
  readonly control: XmlElement;
  readonly shown: ShownPlaceholder | undefined;
}

export interface ChipPiece {
  readonly text: string | undefined;
  readonly length: number;
}

export const chipControlOf = (run: Run): XmlElement | undefined => tokenControlOf(run.element);

const sameShown = (left: ShownPlaceholder | undefined, right: ShownPlaceholder | undefined): boolean =>
  left?.text === right?.text && left?.state === right?.state && left?.drawing === right?.drawing;

export const chipsCurrent = (chips: readonly Chip[], view: PlaceholderView | undefined): boolean =>
  chips.every((chip) => sameShown(chip.shown, view?.show(chip.control)));

export const piecesOf = (text: string, length: number): readonly ChipPiece[] => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const count = lines.length * 2 - 1;
  if (count > length) return [{ text: lines.join(' '), length }];
  const pieces: ChipPiece[] = [];
  lines.forEach((line, index) => {
    if (index > 0) pieces.push({ text: undefined, length: 1 });
    pieces.push({ text: line, length: index === lines.length - 1 ? length - count + 1 : 1 });
  });
  return pieces;
};
