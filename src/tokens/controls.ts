import { childElements, isWElement, wAttr } from '../model/xml.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import type { ParsedTag } from './keys.js';
import { parseTokenTag } from './keys.js';

export const controlPart = (control: XmlElement, name: string): XmlElement | undefined =>
  childElements(control).find((child) => isWElement(child, name));

export const controlTagOf = (control: XmlElement): string | undefined => {
  const properties = controlPart(control, 'sdtPr');
  const tag = properties === undefined ? undefined : controlPart(properties, 'tag');
  return tag === undefined ? undefined : wAttr(tag, 'val');
};

export const parsedControl = (element: XmlElement): ParsedTag | undefined =>
  isWElement(element, 'sdt') ? parseTokenTag(controlTagOf(element)) : undefined;

export const isBlockKind = (kind: ParsedTag['kind']): boolean => kind === 'if' || kind === 'loop';

export const isAtomicControl = (control: XmlElement): boolean => {
  const parsed = parsedControl(control);
  return parsed !== undefined && !isBlockKind(parsed.kind);
};

export const tokenControlOf = (element: XmlElement): XmlElement | undefined => {
  let current = element.parent;
  while (current !== undefined && !isWElement(current, 'p')) {
    if (isAtomicControl(current)) return current;
    current = current.parent;
  }
  return undefined;
};

export const blocksAround = (element: XmlElement): readonly XmlElement[] => {
  const out: XmlElement[] = [];
  let current = element.parent;
  while (current !== undefined) {
    const parsed = parsedControl(current);
    if (parsed !== undefined && isBlockKind(parsed.kind)) out.push(current);
    current = current.parent;
  }
  return out;
};
