import type { DocRange } from '../../layout/index.js';
import type { DocumentModel } from '../../model/index.js';
import { W, childElements, createWElement, isWElement, setElementText, wAttr } from '../../model/index.js';
import { R_NAMESPACE, RELATIONSHIP_TYPE_IMAGE } from '../../ooxml/index.js';
import type { XmlElement, XmlNode } from '../../ooxml/xml/index.js';
import {
  createElement,
  declareNamespace,
  parseXmlText,
  rootElement,
  serializeXmlNode,
} from '../../ooxml/xml/index.js';
import { cloneNode } from '../../ooxml/xml/tree.js';
import { HYPERLINK_TYPE, safeLink } from '../link.js';
import { deleteRangeIn, paragraphLength } from '../mutation.js';
import { unitsIn } from '../removal.js';
import type { CellBlock } from '../scope.js';
import type { EditSession } from '../session.js';
import { readGrid, writeGrid } from '../table/grid.js';
import { deleteColumns, deleteRows } from '../table/structure.js';

export interface SliceMedia {
  readonly id: string;
  readonly contentType: string;
  readonly extension: string;
  readonly bytes: Uint8Array;
}

export interface SliceLink {
  readonly id: string;
  readonly type: string;
  readonly target: string;
}

export interface SliceList {
  readonly numId: number;
  readonly abstract: XmlElement;
}

export interface ListMark {
  readonly group: string;
  readonly kind: 'bullet' | 'number';
  readonly level: number;
  readonly preset?: string | undefined;
}

export interface Slice {
  readonly source?: string | undefined;
  readonly blocks: readonly XmlElement[];
  readonly openEnd: boolean;
  readonly inherits: 'nothing' | 'runs' | 'all';
  readonly media: readonly SliceMedia[];
  readonly links: readonly SliceLink[];
  readonly styles: readonly XmlElement[];
  readonly lists: readonly SliceList[];
  readonly marks?: ReadonlyMap<XmlElement, ListMark> | undefined;
}

export const isParagraph = (node: XmlElement | undefined): node is XmlElement =>
  node !== undefined && isWElement(node, 'p');

export const isTable = (node: XmlElement | undefined): node is XmlElement =>
  node !== undefined && isWElement(node, 'tbl');

export const everyElement = function* (nodes: readonly XmlNode[]): Generator<XmlElement> {
  for (const node of nodes) {
    if (node.kind !== 'element') continue;
    yield node;
    yield* everyElement(node.children);
  }
};

export const scratchBody = (): XmlElement => {
  const body = createElement('body', 'w', W);
  declareNamespace(body, 'w', W);
  body.selfClosing = false;
  return body;
};

export const append = (parent: XmlElement, localName: string): XmlElement => {
  const element = createWElement(parent, localName);
  element.parent = parent;
  parent.children.push(element);
  parent.selfClosing = false;
  return element;
};

export const bare = (
  blocks: readonly XmlElement[],
  openEnd: boolean,
  inherits: Slice['inherits'],
): Slice => ({ blocks, openEnd, inherits, media: [], links: [], styles: [], lists: [] });

const partOfParagraph = (
  model: DocumentModel,
  element: XmlElement,
  from: number,
  to: number,
): XmlElement => {
  const copy = cloneNode(element) as XmlElement;
  const total = paragraphLength(model, copy);
  if (to < total) deleteRangeIn(model, copy, Math.max(0, to), total);
  if (from > 0) deleteRangeIn(model, copy, 0, Math.min(total, from));
  model.context.forgetSubtree(copy);
  return copy;
};

const carried = (
  model: DocumentModel,
  partName: string,
  blocks: readonly XmlElement[],
): Pick<Slice, 'media' | 'links' | 'styles' | 'lists'> => {
  const ids = new Set<string>();
  const styleIds = new Set<string>();
  const numIds = new Set<number>();
  for (const element of everyElement(blocks)) {
    for (const attribute of element.attributes) {
      if (attribute.uri === R_NAMESPACE) ids.add(attribute.value);
    }
    if (['pStyle', 'rStyle', 'tblStyle'].includes(element.localName)) {
      const id = wAttr(element, 'val');
      if (id !== undefined) styleIds.add(id);
    }
    if (isWElement(element, 'numId')) {
      const id = Number(wAttr(element, 'val'));
      if (Number.isInteger(id) && id > 0) numIds.add(id);
    }
  }
  const media: SliceMedia[] = [];
  const links: SliceLink[] = [];
  for (const relationship of model.package.getRelationships(partName)) {
    if (!ids.has(relationship.id)) continue;
    if (relationship.targetMode === 'External') {
      links.push({ id: relationship.id, type: relationship.type, target: relationship.target });
      continue;
    }
    if (relationship.type !== RELATIONSHIP_TYPE_IMAGE) continue;
    const part = model.package.getPart(relationship.resolvedTarget);
    if (part === undefined) continue;
    try {
      media.push({
        id: relationship.id,
        contentType: model.package.contentTypes.getContentType(part.name) ?? 'image/png',
        extension: part.name.slice(part.name.lastIndexOf('.') + 1),
        bytes: part.toBytes(),
      });
    } catch {
      continue;
    }
  }
  const styles: XmlElement[] = [];
  const seen = new Set<string>();
  const addStyle = (id: string | undefined): void => {
    if (id === undefined || seen.has(id)) return;
    seen.add(id);
    const element = model.styles?.style(id)?.element;
    if (element === undefined) return;
    styles.push(cloneNode(element) as XmlElement);
    for (const child of childElements(element)) {
      if (['basedOn', 'link', 'next'].includes(child.localName)) addStyle(wAttr(child, 'val'));
    }
  };
  for (const id of styleIds) addStyle(id);
  const lists: SliceList[] = [];
  for (const numId of numIds) {
    const abstractId = model.numbering?.instance(numId)?.abstractNumId;
    const abstract =
      abstractId === undefined ? undefined : model.numbering?.abstractNumbering(abstractId);
    if (abstract !== undefined) {
      lists.push({ numId, abstract: cloneNode(abstract.element) as XmlElement });
    }
  }
  return { media, links, styles, lists };
};

export const sliceOfRange = (session: EditSession, range: DocRange): Slice | undefined => {
  if (range.end <= range.start) return undefined;
  const { model } = session;
  const units = unitsIn(session, range);
  const last = units[units.length - 1];
  if (last === undefined) return undefined;
  const blocks = units.map((unit) => {
    if (unit.table !== undefined) {
      const copy = cloneNode(unit.table) as XmlElement;
      const rows = childElements(unit.table).filter((child) => isWElement(child, 'tr'));
      const copies = childElements(copy).filter((child) => isWElement(child, 'tr'));
      copy.children = copy.children.filter((child) => {
        const at = copies.indexOf(child as XmlElement);
        const row = at < 0 ? undefined : rows[at];
        return row === undefined || unit.rows.includes(row);
      });
      return copy;
    }
    const { slot } = unit;
    return partOfParagraph(
      model,
      slot.element,
      Math.max(0, range.start - slot.start),
      Math.min(slot.length, range.end - slot.start),
    );
  });
  const partName = model.story(last.slot.story)?.partName ?? model.package.mainDocumentPartName;
  return {
    blocks,
    openEnd: last.table === undefined && range.end <= last.slot.textEnd,
    inherits: 'nothing',
    ...carried(model, partName, blocks),
  };
};

export const sliceOfCells = (session: EditSession, block: CellBlock): Slice => {
  const { model } = session;
  const copy = cloneNode(block.table.element) as XmlElement;
  if (!block.whole) {
    const grid = readGrid(model.context, copy);
    const bottom = grid.rows.length - 1;
    const right = grid.widths.length - 1;
    if (block.bottom < bottom) deleteRows(grid, block.bottom + 1, bottom);
    if (block.top > 0) deleteRows(grid, 0, block.top - 1);
    if (block.right < right) deleteColumns(grid, block.right + 1, right);
    if (block.left > 0) deleteColumns(grid, 0, block.left - 1);
    writeGrid(model.context, grid);
  }
  model.context.forgetSubtree(copy);
  const partName = model.story(block.story)?.partName ?? model.package.mainDocumentPartName;
  return {
    blocks: [copy],
    openEnd: false,
    inherits: 'nothing',
    ...carried(model, partName, [copy]),
  };
};

export const sliceOfText = (text: string): Slice => {
  const body = scratchBody();
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => {
      const paragraph = append(body, 'p');
      const pieces = line.split('\t');
      pieces.forEach((piece, at) => {
        if (piece === '' && at === 0) return;
        const run = append(paragraph, 'r');
        if (at > 0) append(run, 'tab');
        if (piece !== '') addText(run, piece);
      });
      return paragraph;
    });
  return bare(blocks, true, 'all');
};

export const addText = (run: XmlElement, value: string): void =>
  setElementText(append(run, 't'), value);

const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
};

export const bytesOfBase64 = (value: string): Uint8Array | undefined => {
  try {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    return undefined;
  }
};

const xmlOf = (nodes: readonly XmlElement[]): string => {
  const body = scratchBody();
  const declared = new Set(['w', 'xml', 'xmlns', '']);
  const declare = (prefix: string, uri: string): void => {
    if (declared.has(prefix) || uri === '') return;
    declared.add(prefix);
    declareNamespace(body, prefix, uri);
  };
  for (const element of everyElement(nodes)) {
    declare(element.prefix, element.uri);
    for (const attribute of element.attributes) declare(attribute.prefix, attribute.uri);
  }
  body.children = nodes.map((node) => {
    const copy = cloneNode(node);
    copy.parent = body;
    return copy;
  });
  return serializeXmlNode(body);
};

const elementsOf = (value: unknown): readonly XmlElement[] => {
  if (typeof value !== 'string') return [];
  const root = rootElement(parseXmlText(value));
  return root === undefined ? [] : childElements(root);
};

const FORMAT = 'docier-slice/2';

export const encodeSlice = (slice: Slice): string =>
  JSON.stringify({
    format: FORMAT,
    source: slice.source,
    blocks: xmlOf(slice.blocks),
    openEnd: slice.openEnd,
    links: slice.links,
    media: slice.media.map((entry) => ({ ...entry, bytes: toBase64(entry.bytes) })),
    styles: xmlOf(slice.styles),
    lists: slice.lists.map((list) => ({ numId: list.numId, abstract: xmlOf([list.abstract]) })),
  });

const recordsOf = (value: unknown): readonly Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter(
        (entry): entry is Record<string, unknown> => entry !== null && typeof entry === 'object',
      )
    : [];

export const decodeSlice = (text: string): Slice | undefined => {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (raw === null || raw.format !== FORMAT) return undefined;
    const blocks = elementsOf(raw.blocks).filter((block) => isParagraph(block) || isTable(block));
    if (blocks.length === 0) return undefined;
    return {
      blocks,
      openEnd: raw.openEnd === true,
      inherits: 'nothing',
      source: typeof raw.source === 'string' ? raw.source : undefined,
      links: recordsOf(raw.links).flatMap((entry) => {
        const target = safeLink(String(entry.target));
        return target === undefined ? [] : [{ id: String(entry.id), type: HYPERLINK_TYPE, target }];
      }),
      media: recordsOf(raw.media).flatMap((entry) => {
        const bytes = bytesOfBase64(String(entry.bytes));
        return bytes === undefined || !/^image\/[\w.+-]+$/.test(String(entry.contentType))
          ? []
          : [
              {
                id: String(entry.id),
                contentType: String(entry.contentType),
                extension: String(entry.extension).replace(/[^a-z0-9]/gi, ''),
                bytes,
              },
            ];
      }),
      styles: elementsOf(raw.styles).filter((style) => isWElement(style, 'style')),
      lists: recordsOf(raw.lists).flatMap((entry) => {
        const abstract = elementsOf(entry.abstract)[0];
        return abstract === undefined ? [] : [{ numId: Number(entry.numId), abstract }];
      }),
    };
  } catch {
    return undefined;
  }
};
