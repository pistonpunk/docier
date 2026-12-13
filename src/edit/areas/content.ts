import type { DocumentModel } from '../../model/index.js';
import { createWElement, setElementText } from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode, insertChild } from '../../ooxml/xml/tree.js';
import type { DocRange } from '../../layout/index.js';
import { insertionPoint } from '../mutation.js';
import { removeSelected } from '../removal.js';
import { caretSelection, isCollapsed, selectionOf } from '../selection.js';
import type { ResolvedPosition } from '../session.js';
import type { AreaHost } from './support.js';

const place = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  localName: string,
  build: (element: XmlElement, properties: XmlElement | undefined) => void,
): XmlElement | undefined => {
  const point = insertionPoint(model, paragraph, offset);
  if (point === undefined) return undefined;
  const element = createWElement(point.parent, localName);
  element.selfClosing = false;
  build(element, point.properties as XmlElement | undefined);
  insertChild(point.parent, point.index, element);
  model.context.forgetSubtree(paragraph);
  return element;
};

export const giveProperties = (run: XmlElement, properties: XmlElement | undefined): void => {
  if (properties === undefined) return;
  const copy = cloneNode(properties) as XmlElement;
  copy.parent = run;
  run.children.unshift(copy);
};

export const insertRunChildAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  build: (run: XmlElement) => void,
): boolean =>
  place(model, paragraph, offset, 'r', (run, properties) => {
    giveProperties(run, properties);
    build(run);
  }) !== undefined;

export const insertContainerAt = (
  model: DocumentModel,
  paragraph: XmlElement,
  offset: number,
  localName: string,
  build: (container: XmlElement, properties: XmlElement | undefined) => void,
): XmlElement | undefined => place(model, paragraph, offset, localName, build);

export const appendRun = (container: XmlElement, text: string): XmlElement => {
  const run = createWElement(container, 'r');
  run.selfClosing = false;
  container.children.push(run);
  if (text !== '') {
    const value = createWElement(run, 't');
    setElementText(value, text);
    run.children.push(value);
  }
  return run;
};

export const openedCaret = (host: AreaHost, replace?: DocRange): ResolvedPosition | undefined => {
  const { session } = host;
  const selection = replace === undefined ? host.selection : selectionOf(replace.start, replace.end);
  if (isCollapsed(selection)) return session.resolve(selection.focus);
  const at = removeSelected(session, selection);
  if (at === undefined) return undefined;
  session.relayout();
  host.setSelection(caretSelection(at, 'downstream', host.selection.page), 'input');
  return session.resolve(at);
};
