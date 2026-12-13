import { childElements, isWElement, wAttr } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { parseTokenTag } from '../tokens/keys.js';

export const tokenControlOf = (element: XmlElement): XmlElement | undefined => {
  let current = element.parent;
  while (current !== undefined && !isWElement(current, 'p')) {
    if (isWElement(current, 'sdt') && isAtomicControl(current)) return current;
    current = current.parent;
  }
  return undefined;
};

export const controlTagOf = (control: XmlElement): string | undefined => {
  const properties = childElements(control).find((child) => isWElement(child, 'sdtPr'));
  const tag =
    properties === undefined
      ? undefined
      : childElements(properties).find((child) => isWElement(child, 'tag'));
  return tag === undefined ? undefined : wAttr(tag, 'val');
};

export const isAtomicControl = (control: XmlElement): boolean => {
  const parsed = parseTokenTag(controlTagOf(control));
  return parsed !== undefined && parsed.kind !== 'if' && parsed.kind !== 'loop';
};

export interface Edge {
  readonly element: XmlElement;
  readonly link: boolean;
}

const firstContent = (parent: XmlElement): XmlElement | undefined =>
  childElements(parent).find((child) => !isWElement(child, 'rPr'));

const lastContent = (parent: XmlElement): XmlElement | undefined => {
  const children = childElements(parent);
  return children[children.length - 1];
};

export const edgeOf = (run: XmlElement, side: 'start' | 'end'): Edge | undefined => {
  let node = run;
  let lifted: Edge | undefined;
  let outermost = true;
  while (node.parent !== undefined && !isWElement(node.parent, 'p')) {
    const parent: XmlElement = node.parent;
    if (isWElement(parent, 'sdt') && isAtomicControl(parent)) {
      lifted = { element: parent, link: lifted?.link ?? false };
    } else if (isWElement(parent, 'hyperlink')) {
      const edge = side === 'end' ? lastContent(parent) : firstContent(parent);
      outermost = outermost && edge === node;
      if (outermost) lifted = { element: parent, link: true };
    }
    node = parent;
  }
  return lifted;
};

export const fieldDepthChange = (run: XmlElement): number => {
  let change = 0;
  for (const child of childElements(run)) {
    if (!isWElement(child, 'fldChar')) continue;
    const type = wAttr(child, 'fldCharType');
    if (type === 'begin') change += 1;
    if (type === 'end') change -= 1;
  }
  return change;
};

export const openFieldIndex = (children: readonly XmlElement[]): number | undefined => {
  let depth = 0;
  let opened: number | undefined;
  const visit = (element: XmlElement): number =>
    isWElement(element, 'r')
      ? fieldDepthChange(element)
      : childElements(element).reduce((sum, child) => sum + visit(child), 0);
  children.forEach((child, index) => {
    const before = depth;
    depth += visit(child);
    if (before <= 0 && depth > 0) opened = index;
    if (depth <= 0) opened = undefined;
  });
  return depth > 0 ? opened : undefined;
};
