import type { DocumentModel } from '../model/index.js';
import {
  childElements,
  createWElement,
  isWElement,
  setElementText,
  setWAttr,
  wAttr,
} from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { giveProperties, insertContainerAt } from '../edit/areas/content.js';
import { controlPart } from './controls.js';
import { isValidTokenKey, MAX_TOKEN_KEY_LENGTH, tokenTagOf } from './keys.js';
import type { TokenKind } from './types.js';

export interface InsertTarget {
  readonly model: DocumentModel;
  readonly paragraph: XmlElement;
  readonly offset: number;
}

export interface InsertRequest extends InsertTarget {
  readonly key: string;
  readonly kind: TokenKind;
  readonly label: string;
  readonly format?: string | undefined;
  readonly content?: string | undefined;
}

export const collectSdtIds = (element: XmlElement, into: number[] = []): number[] => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'sdt')) {
      const properties = controlPart(child, 'sdtPr');
      const id = properties === undefined ? undefined : controlPart(properties, 'id');
      const value = Number(id === undefined ? undefined : wAttr(id, 'val'));
      if (Number.isFinite(value)) into.push(value);
    }
    collectSdtIds(child, into);
  }
  return into;
};

export const nextSdtId = (model: DocumentModel): number =>
  model
    .stories()
    .flatMap((story) => collectSdtIds(story.element))
    .reduce((highest, id) => Math.max(highest, id), 0) + 1;

const addProperty = (properties: XmlElement, name: string, value: string): void => {
  const element = createWElement(properties, name);
  setWAttr(element, 'val', value);
  properties.children.push(element);
};

export interface ControlNames {
  readonly label: string;
  readonly tag: string;
  readonly id: number;
}

export const fillControl = (
  control: XmlElement,
  names: ControlNames,
  runProperties?: XmlElement | undefined,
): XmlElement => {
  control.selfClosing = false;
  const properties = createWElement(control, 'sdtPr');
  giveProperties(properties, runProperties);
  addProperty(properties, 'alias', names.label);
  addProperty(properties, 'tag', names.tag);
  addProperty(properties, 'id', String(names.id));
  const content = createWElement(control, 'sdtContent');
  content.selfClosing = false;
  control.children.push(properties, content);
  return content;
};

export const validateInsertRequest = (request: InsertRequest): string | undefined => {
  if (!isValidTokenKey(request.key)) {
    return `the token key must match [A-Za-z0-9_.\\[\\]-]{1,${String(MAX_TOKEN_KEY_LENGTH)}}`;
  }
  if (request.paragraph.parent === undefined) {
    return 'the target paragraph is not attached to the document';
  }
  return undefined;
};

export const insertToken = (request: InsertRequest): XmlElement | undefined => {
  const { model, key, kind, label } = request;
  const id = nextSdtId(model);
  return insertContainerAt(
    model,
    request.paragraph,
    request.offset,
    'sdt',
    (control, properties) => {
      const content = fillControl(
        control,
        { label, tag: tokenTagOf(kind, key, request.format), id },
        properties,
      );
      const run = createWElement(content, 'r');
      run.selfClosing = false;
      giveProperties(run, properties);
      const text = createWElement(run, 't');
      setElementText(text, request.content ?? (label === '' ? key : label));
      run.children.push(text);
      content.children.push(run);
    },
  );
};

export interface ControlChange {
  readonly kind: TokenKind;
  readonly key: string;
  readonly label: string;
  readonly format?: string | undefined;
}

export const renameControl = (control: XmlElement, change: ControlChange): boolean => {
  const properties = controlPart(control, 'sdtPr');
  const tag = properties === undefined ? undefined : controlPart(properties, 'tag');
  if (properties === undefined || tag === undefined) return false;
  setWAttr(tag, 'val', tokenTagOf(change.kind, change.key, change.format));
  const alias = controlPart(properties, 'alias');
  if (alias === undefined) addProperty(properties, 'alias', change.label);
  else setWAttr(alias, 'val', change.label);
  return true;
};
