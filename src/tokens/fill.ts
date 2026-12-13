import type { LocaleCode } from '../api/types.js';
import type { DocumentModel } from '../model/index.js';
import { childElements, createWElement, isWElement, setElementText } from '../model/index.js';
import { unwrapInto } from '../edit/wrap.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { cloneNode, indexOfChild } from '../ooxml/xml/tree.js';
import type { CatalogueIndex } from './catalogue.js';
import { controlPart, parsedControl } from './controls.js';
import { blockedImage, imageBytesOf, pictureDrawing } from './picture.js';
import { prepareTemplate } from './markers.js';
import { holds, rowsFor } from './regions.js';
import type { TokenData } from './types.js';
import { hasValue, imageValueOf, segmentsOf, textOfValue } from './values.js';

export interface FillInput {
  readonly model: DocumentModel;
  readonly data: TokenData;
  readonly index: CatalogueIndex;
  readonly locale: LocaleCode;
  readonly maxImageWidthPx?: number | undefined;
}

export interface FillReport {
  readonly filled: readonly string[];
  readonly missing: readonly string[];
  readonly failedImages: readonly string[];
}

interface PendingImage {
  readonly control: XmlElement;
  readonly partName: string;
  readonly key: string;
  readonly value: unknown;
  readonly format: string | undefined;
}

const isBlock = (node: XmlElement): boolean => isWElement(node, 'p') || isWElement(node, 'tbl');

const keepParagraph = (parent: XmlElement): void => {
  if (!['tc', 'body', 'hdr', 'ftr', 'txbxContent'].some((name) => isWElement(parent, name))) return;
  const blocks = childElements(parent).filter(isBlock);
  const last = blocks.at(-1);
  if (last !== undefined && isWElement(last, 'p')) return;
  const paragraph = createWElement(parent, 'p');
  paragraph.parent = parent;
  const section = parent.children.findIndex(
    (child) => child.kind === 'element' && isWElement(child, 'sectPr'),
  );
  parent.children.splice(section < 0 ? parent.children.length : section, 0, paragraph);
  parent.selfClosing = false;
};

const dropEmptyTables = (table: XmlElement): void => {
  const { parent } = table;
  if (parent === undefined || !isWElement(table, 'tbl')) return;
  if (childElements(table).some((child) => isWElement(child, 'tr') || isWElement(child, 'sdt'))) return;
  parent.children.splice(indexOfChild(parent, table), 1);
  table.parent = undefined;
  keepParagraph(parent);
};

const writeText = (control: XmlElement, text: string): void => {
  const content = controlPart(control, 'sdtContent');
  if (content === undefined) return;
  const holder = childElements(content).find((child) => isWElement(child, 'p')) ?? content;
  const runs = childElements(holder).filter((child) => isWElement(child, 'r'));
  const run = runs[0] ?? createWElement(holder, 'r');
  const kept = childElements(run).filter((child) => isWElement(child, 'rPr'));
  run.children = [...kept];
  run.parent = holder;
  run.selfClosing = false;
  for (const segment of segmentsOf(text)) {
    const name = segment.kind === 'break' ? 'br' : segment.kind === 'tab' ? 'tab' : 't';
    const element = createWElement(run, name);
    if (segment.kind === 'text') setElementText(element, segment.text);
    run.children.push(element);
  }
  holder.children = [
    ...childElements(holder).filter((child) => isWElement(child, 'pPr')),
    ...(text === '' ? [] : [run]),
  ];
};

export const flattenControl = (model: DocumentModel, control: XmlElement): void => {
  const content = controlPart(control, 'sdtContent');
  if (content !== undefined) unwrapInto(model, control, content);
};

export const fillDocument = async (input: FillInput): Promise<FillReport> => {
  const { model, index, locale } = input;
  const filled = new Set<string>();
  const missing = new Set<string>();
  const failedImages = new Set<string>();
  const images: PendingImage[] = [];

  const fillOne = (control: XmlElement, data: TokenData, partName: string): void => {
    const parsed = parsedControl(control);
    if (parsed === undefined) return;
    const { key } = parsed;
    const value = data[key];
    if (imageValueOf(value) !== undefined) {
      filled.add(key);
      images.push({ control, partName, key, value, format: parsed.format });
      return;
    }
    (hasValue(value) ? filled : missing).add(key);
    writeText(control, textOfValue(value, parsed.format, locale));
    flattenControl(model, control);
  };

  const fillBlock = (control: XmlElement, data: TokenData, partName: string): void => {
    const parsed = parsedControl(control);
    const content = controlPart(control, 'sdtContent');
    const { parent } = control;
    if (parsed === undefined || content === undefined || parent === undefined) return;
    const value = data[parsed.key];
    const body = childElements(content);
    const copies =
      parsed.kind === 'if'
        ? holds(value)
          ? [data]
          : []
        : (rowsFor(value, index.entryOf(parsed.key)?.loop) ?? []).map((row) => ({ ...data, ...row }));
    if (parsed.kind === 'loop' && !Array.isArray(value)) missing.add(parsed.key);
    else filled.add(parsed.key);
    const produced = copies.flatMap((row) =>
      body.map((child) => ({ element: cloneNode(child) as XmlElement, row })),
    );
    for (const { element } of produced) element.parent = parent;
    parent.children.splice(
      indexOfChild(parent, control),
      1,
      ...produced.map(({ element }) => element),
    );
    control.parent = undefined;
    for (const { element, row } of produced) visit(element, row, partName);
    dropEmptyTables(parent);
    keepParagraph(parent);
  };

  const visit = (element: XmlElement, data: TokenData, partName: string): void => {
    const parsed = parsedControl(element);
    if (parsed?.kind === 'if' || parsed?.kind === 'loop') fillBlock(element, data, partName);
    else if (parsed !== undefined) fillOne(element, data, partName);
    else for (const child of childElements(element)) visit(child, data, partName);
  };

  prepareTemplate(model);
  for (const story of model.stories()) {
    visit(story.element, input.data, story.partName);
    model.context.forgetSubtree(story.element);
  }

  for (const [at, image] of images.entries()) {
    const bytes = await imageBytesOf(image.value);
    const content = controlPart(image.control, 'sdtContent');
    if (bytes === undefined || blockedImage(bytes) || content === undefined) {
      failedImages.add(image.key);
      writeText(image.control, '');
      flattenControl(model, image.control);
      continue;
    }
    const media = await model.package.addMediaPart(
      image.partName,
      bytes.bytes,
      bytes.mimeType,
      bytes.extension,
    );
    const run = createWElement(content, 'r');
    run.selfClosing = false;
    const drawing = pictureDrawing({
      bytes,
      value: image.value,
      relationshipId: media.relationship.id,
      name: image.key,
      format: image.format,
      id: 100_000 + at,
      maxWidthPx: input.maxImageWidthPx,
    });
    drawing.parent = run;
    run.children.push(drawing);
    content.children = [run];
    flattenControl(model, image.control);
  }
  return { filled: [...filled], missing: [...missing], failedImages: [...failedImages] };
};
