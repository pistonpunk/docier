import type { DocumentModel } from '../model/index.js';
import { childElements, createWElement, isWElement, setElementText } from '../model/index.js';
import type { XmlElement } from '../ooxml/xml/index.js';
import { deleteRangeIn, paragraphTextOf, runSpans } from '../edit/mutation.js';
import { controlPart, isAtomicControl, parsedControl, tokenControlOf } from './controls.js';
import { insertToken } from './insert.js';
import { isValidTokenKey } from './keys.js';
import type { TokenKind } from './types.js';

export interface MarkerNames {
  nameOf(key: string): string;
  kindOf(key: string): TokenKind;
}

const PLAIN: MarkerNames = { nameOf: (key) => key, kindOf: () => 'field' };

const MARKER = /\{\{\s*([A-Za-z0-9_.[\]-]+)\s*\}\}/g;

const paragraphsIn = (element: XmlElement, out: XmlElement[] = []): readonly XmlElement[] => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'p')) out.push(child);
    else paragraphsIn(child, out);
  }
  return out;
};

const controlsIn = (element: XmlElement, out: XmlElement[] = []): readonly XmlElement[] => {
  for (const child of childElements(element)) {
    if (isWElement(child, 'sdt') && isAtomicControl(child)) out.push(child);
    else controlsIn(child, out);
  }
  return out;
};

const convertParagraph = (
  model: DocumentModel,
  paragraph: XmlElement,
  names: MarkerNames,
): number => {
  const text = paragraphTextOf(model, paragraph);
  if (!text.includes('{{')) return 0;
  let converted = 0;
  for (const match of [...text.matchAll(MARKER)].reverse()) {
    const key = match[1] ?? '';
    const start = match.index;
    const end = start + match[0].length;
    if (!isValidTokenKey(key)) continue;
    const inside = runSpans(model, paragraph).some(
      (span) => span.start < end && span.end > start && tokenControlOf(span.element) !== undefined,
    );
    if (inside) continue;
    const label = names.nameOf(key);
    const created = insertToken({
      model,
      paragraph,
      offset: start + 1,
      key,
      kind: names.kindOf(key),
      label,
    });
    if (created === undefined) continue;
    deleteRangeIn(model, paragraph, start + 1 + label.length, end + label.length);
    deleteRangeIn(model, paragraph, start, start + 1);
    converted += 1;
  }
  return converted;
};

const runsIn = (element: XmlElement): readonly XmlElement[] =>
  childElements(element).flatMap((child) => (isWElement(child, 'r') ? [child] : runsIn(child)));

const tidyControl = (control: XmlElement, names: MarkerNames): boolean => {
  const content = controlPart(control, 'sdtContent');
  const key = parsedControl(control)?.key;
  if (content === undefined || key === undefined) return false;
  const runs = runsIn(content);
  const texts = runs.flatMap((run) => childElements(run).filter((child) => isWElement(child, 't')));
  const simple = runs.length === 1 && texts.length === 1 && childElements(runs[0] as XmlElement).length <= 2;
  if (simple && (texts[0]?.children.length ?? 0) > 0) return false;
  if (childElements(content).some((child) => isWElement(child, 'p'))) return false;
  const [first] = runs;
  const run = first ?? createWElement(content, 'r');
  run.children = run.children.filter((child) => child.kind === 'element' && isWElement(child, 'rPr'));
  run.selfClosing = false;
  const text = createWElement(run, 't');
  setElementText(text, names.nameOf(key));
  run.children.push(text);
  for (const child of content.children) if (child !== run) child.parent = undefined;
  run.parent = content;
  content.children = [run];
  content.selfClosing = false;
  return true;
};

export const prepareTemplate = (model: DocumentModel, names: MarkerNames = PLAIN): number => {
  let changed = 0;
  for (const story of model.stories()) {
    for (const control of controlsIn(story.element)) if (tidyControl(control, names)) changed += 1;
    for (const paragraph of paragraphsIn(story.element)) {
      changed += convertParagraph(model, paragraph, names);
    }
    if (changed > 0) model.context.forgetSubtree(story.element);
  }
  return changed;
};
