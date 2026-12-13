import type { DocumentModel } from '../model/index.js';
import { childElements, createWElement, isWElement } from '../model/index.js';
import type { XmlElement, XmlNode } from '../ooxml/xml/index.js';
import { indexOfChild } from '../ooxml/xml/tree.js';
import { insertionPoint } from './mutation.js';

export const moveInto = (
  parent: XmlElement,
  from: number,
  to: number,
  localName: string,
  fill: (wrapper: XmlElement) => XmlElement,
): XmlElement => {
  const wrapper = createWElement(parent, localName);
  wrapper.parent = parent;
  wrapper.selfClosing = false;
  const target = fill(wrapper);
  const moved = parent.children.slice(from, to);
  for (const node of moved) node.parent = target;
  target.children.push(...moved);
  target.selfClosing = false;
  parent.children.splice(from, to - from, wrapper);
  return wrapper;
};

export const unwrapInto = (model: DocumentModel, element: XmlElement, inner: XmlElement): void => {
  const parent = element.parent;
  if (parent === undefined) return;
  const moved = inner.children.filter(
    (child) => child.kind !== 'element' || !isWElement(child, 'sdtPr'),
  );
  for (const node of moved) node.parent = parent;
  parent.children.splice(indexOfChild(parent, element), 1, ...moved);
  element.parent = undefined;
  model.context.forgetSubtree(parent);
};

export const wrapInline = (
  model: DocumentModel,
  paragraph: XmlElement,
  from: number,
  to: number,
  localName: string,
  fill: (wrapper: XmlElement) => XmlElement,
): XmlElement | undefined => {
  if (to <= from) return undefined;
  const end = insertionPoint(model, paragraph, to);
  if (end === undefined) return undefined;
  const after: XmlNode | undefined = end.parent.children[end.index];
  const start = insertionPoint(model, paragraph, from);
  if (start === undefined || start.parent !== end.parent) return undefined;
  const { parent } = start;
  let first = start.index;
  while (isProperties(parent.children[first])) first += 1;
  const last = after === undefined ? parent.children.length : parent.children.indexOf(after);
  if (last <= first) return undefined;
  const wrapper = moveInto(parent, first, last, localName, fill);
  model.context.forgetSubtree(paragraph);
  return wrapper;
};

const isProperties = (node: XmlNode | undefined): boolean =>
  node?.kind === 'element' && isWElement(node, 'pPr');

export const contentOf = (control: XmlElement): XmlElement | undefined =>
  childElements(control).find((child) => isWElement(child, 'sdtContent'));
