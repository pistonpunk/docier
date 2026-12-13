import type { DocumentModel } from '../model/index.js';
import { childElements } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { blocksAround, parsedControl } from './controls.js';
import type { TokenKind } from './types.js';

export interface ScannedToken {
  readonly key: string;
  readonly kind: TokenKind;
  readonly format: string | undefined;
  readonly control: XmlElement;
  readonly partName: string;
}

export const scanTokens = (model: DocumentModel): readonly ScannedToken[] => {
  const found: ScannedToken[] = [];
  const walk = (element: XmlElement, partName: string): void => {
    for (const child of childElements(element)) {
      const parsed = parsedControl(child);
      if (parsed !== undefined) found.push({ ...parsed, control: child, partName });
      walk(child, partName);
    }
  };
  for (const story of model.stories()) walk(story.element, story.partName);
  return found;
};

export interface EnclosingBlock {
  readonly key: string;
  readonly kind: TokenKind;
}

export const enclosingBlock = (control: XmlElement): EnclosingBlock | undefined => {
  const block = blocksAround(control)[0];
  const parsed = block === undefined ? undefined : parsedControl(block);
  return parsed === undefined ? undefined : { key: parsed.key, kind: parsed.kind };
};
