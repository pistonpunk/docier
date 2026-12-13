import type { DocumentModel } from '../../model/index.js';
import {
  SectionProperties,
  childElements,
  findOrderedChild,
  isWElement,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';

export interface DocSection {
  readonly index: number;
  readonly properties: SectionProperties;
  readonly paragraph: XmlElement | undefined;
}

export const sectionBreakOf = (paragraph: XmlElement): XmlElement | undefined => {
  const properties = findOrderedChild(paragraph, 'pPr');
  return properties === undefined ? undefined : findOrderedChild(properties, 'sectPr');
};

const breaksIn = (element: XmlElement, out: XmlElement[]): void => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'p')) {
      if (sectionBreakOf(child) !== undefined) out.push(child);
    } else if (isWElement(child, 'sdt') || isWElement(child, 'sdtContent')) breaksIn(child, out);
  }
};

export const sectionsOf = (model: DocumentModel): readonly DocSection[] => {
  const body = model.body().element;
  const breaks: XmlElement[] = [];
  breaksIn(body, breaks);
  return [...breaks, undefined].map((paragraph, index) => ({
    index,
    paragraph,
    properties:
      paragraph === undefined
        ? SectionProperties.inOwner(body)
        : SectionProperties.of(sectionBreakOf(paragraph) as XmlElement),
  }));
};

export const dissolveBreak = (model: DocumentModel, paragraph: XmlElement): boolean => {
  if (sectionBreakOf(paragraph) === undefined) return false;
  const sections = sectionsOf(model);
  const at = sections.findIndex((section) => section.paragraph === paragraph);
  const removed = sections[at]?.properties;
  const next = sections[at + 1]?.properties;
  const element = removed?.element;
  if (removed === undefined || next === undefined || element === undefined) return false;
  for (const kind of ['header', 'footer'] as const) {
    for (const reference of removed.references(kind)) {
      if (reference.relationshipId === undefined) continue;
      if (next.reference(kind, reference.kind) !== undefined) continue;
      next.setReference(kind, reference.kind, reference.relationshipId);
    }
  }
  next.type = removed.type;
  const owner = element.parent;
  if (owner !== undefined) owner.children = owner.children.filter((child) => child !== element);
  element.parent = undefined;
  model.context.forgetSubtree(model.body().element);
  return true;
};
