import { createWElement, insertOrdered, setWAttr } from '../../model/index.js';
import { R_NAMESPACE, xml } from '../../ooxml/index.js';
import { buildInlineDrawing } from '../../ooxml/drawing.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { twip, twipToEmu } from '../../units/index.js';
import { DEFAULT_PICTURE, pixelSizeOf, twipsOfPixels } from '../picture/size.js';
import type { Declarations, Rules } from './css.js';
import { colourOf, declarationsOf, rulesIn, twipsOf } from './css.js';
import type { ListMark, Slice, SliceLink, SliceMedia } from './slice.js';
import { addText, append, bytesOfBase64, scratchBody } from './slice.js';

const HYPERLINK_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';

const SKIPPED: ReadonlySet<string> = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'head', 'noscript', 'title',
  'template', 'input', 'button', 'textarea', 'select', 'svg', 'canvas', 'video', 'audio', 'xml',
]);

const BLOCKS: ReadonlySet<string> = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'dd', 'dt', 'dl',
  'address', 'center', 'caption', 'figcaption', 'section', 'article', 'header', 'footer', 'main',
  'aside', 'nav', 'figure', 'form', 'fieldset', 'body',
]);

const HEADING = /^h([1-6])$/;

const MAX_NODES = 40000;
const MAX_DEPTH = 200;
const TABLE_TWIPS = 9020;

interface TextStyle {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly vertical: 'superscript' | 'subscript' | undefined;
  readonly color: string | undefined;
  readonly background: string | undefined;
  readonly halfPoints: number | undefined;
  readonly family: string | undefined;
  readonly preformatted: boolean;
}

const PLAIN: TextStyle = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  vertical: undefined,
  color: undefined,
  background: undefined,
  halfPoints: undefined,
  family: undefined,
  preformatted: false,
};

interface BlockStyle {
  readonly align: string | undefined;
  readonly indent: number;
  readonly firstLine: number | undefined;
  readonly before: number | undefined;
  readonly after: number | undefined;
  readonly heading: number | undefined;
}

const PLAIN_BLOCK: BlockStyle = {
  align: undefined,
  indent: 0,
  firstLine: undefined,
  before: undefined,
  after: undefined,
  heading: undefined,
};

interface ListScope {
  readonly group: string;
  readonly kind: 'bullet' | 'number';
  readonly level: number;
  readonly preset: string | undefined;
}

interface Importer {
  readonly body: XmlElement;
  readonly rules: Rules;
  readonly rich: boolean;
  readonly links: SliceLink[];
  readonly media: SliceMedia[];
  readonly marks: Map<XmlElement, ListMark>;
  nodes: number;
  counter: number;
}

class Flow {
  readonly blocks: XmlElement[] = [];
  paragraph: XmlElement | undefined;
  host: XmlElement | undefined;
  spaced = true;
  breaks = 0;
  mark: ListMark | undefined;

  private readonly owner: Importer;
  private block: BlockStyle;

  constructor(owner: Importer, block: BlockStyle) {
    this.owner = owner;
    this.block = block;
  }

  begin(block: BlockStyle): void {
    this.close();
    this.block = block;
  }

  open(): XmlElement {
    if (this.paragraph !== undefined) return this.paragraph;
    const paragraph = append(this.owner.body, 'p');
    writeBlock(paragraph, this.block, this.mark !== undefined);
    if (this.mark !== undefined) this.owner.marks.set(paragraph, this.mark);
    this.mark = undefined;
    this.paragraph = paragraph;
    this.host = undefined;
    this.spaced = true;
    this.breaks = 0;
    this.blocks.push(paragraph);
    return paragraph;
  }

  run(style: TextStyle): XmlElement {
    const paragraph = this.open();
    const target = this.host ?? paragraph;
    for (; this.breaks > 0; this.breaks -= 1) append(append(target, 'r'), 'br');
    const run = append(target, 'r');
    writeRun(run, style, this.block.heading !== undefined);
    return run;
  }

  text(value: string, style: TextStyle): void {
    if (style.preformatted) {
      value.replace(/\r\n?/g, '\n').split('\n').forEach((line, at) => {
        if (at > 0) this.lineBreak();
        if (line !== '') addText(this.run(style), line.replace(/\t/g, '    '));
      });
      this.spaced = false;
      return;
    }
    let text = value.replace(/[ \t\r\n\f]+/g, ' ');
    if (this.paragraph === undefined && text.trim() === '' && !text.includes(' ')) return;
    if (this.spaced || this.breaks > 0) text = text.replace(/^ /, '');
    if (text === '') return;
    text = text.replace(/ /g, ' ');
    if (this.paragraph === undefined && text.trim() === '') {
      this.open();
      return;
    }
    addText(this.run(style), text);
    this.spaced = text.endsWith(' ');
  }

  lineBreak(): void {
    this.open();
    this.breaks += 1;
    this.spaced = true;
  }

  close(): void {
    const paragraph = this.paragraph;
    this.paragraph = undefined;
    this.host = undefined;
    if (paragraph !== undefined) trimEnd(paragraph);
  }
}

const trimEnd = (paragraph: XmlElement): void => {
  let holder: XmlElement | undefined = paragraph;
  while (holder !== undefined) {
    const last: XmlElement | undefined = holder.children
      .filter((child): child is XmlElement => child.kind === 'element')
      .at(-1);
    if (last === undefined) return;
    if (last.localName === 't') {
      const text = last.children[0];
      if (text?.kind === 'text') text.value = text.value.replace(/ +$/, '');
      return;
    }
    if (last.localName !== 'r' && last.localName !== 'hyperlink') return;
    holder = last;
  }
};

const property = (owner: XmlElement, name: string, value?: string): XmlElement => {
  const element = createWElement(owner, name);
  if (value !== undefined) setWAttr(element, 'val', value);
  insertOrdered(owner, element);
  return element;
};

const writeRun = (run: XmlElement, style: TextStyle, heading: boolean): void => {
  const properties = append(run, 'rPr');
  if (style.bold && !heading) property(properties, 'b');
  if (style.italic) property(properties, 'i');
  if (style.underline) property(properties, 'u', 'single');
  if (style.strike) property(properties, 'strike');
  if (style.vertical !== undefined) property(properties, 'vertAlign', style.vertical);
  if (!heading) {
    if (style.color !== undefined) property(properties, 'color', style.color);
    if (style.halfPoints !== undefined) {
      property(properties, 'sz', String(style.halfPoints));
      property(properties, 'szCs', String(style.halfPoints));
    }
    if (style.family !== undefined) {
      const fonts = property(properties, 'rFonts');
      for (const slot of ['ascii', 'hAnsi', 'cs']) setWAttr(fonts, slot, style.family);
    }
  }
  if (style.background !== undefined) {
    const shade = property(properties, 'shd', 'clear');
    setWAttr(shade, 'color', 'auto');
    setWAttr(shade, 'fill', style.background);
  }
  if (properties.children.length === 0) run.children = [];
};

const writeBlock = (paragraph: XmlElement, block: BlockStyle, listed: boolean): void => {
  const properties = append(paragraph, 'pPr');
  if (block.heading !== undefined) property(properties, 'pStyle', `Heading${String(block.heading)}`);
  if (block.align !== undefined) property(properties, 'jc', block.align);
  if (!listed && (block.indent > 0 || (block.firstLine ?? 0) !== 0)) {
    const indent = property(properties, 'ind');
    if (block.indent > 0) setWAttr(indent, 'left', String(block.indent));
    const first = block.firstLine ?? 0;
    if (first > 0) setWAttr(indent, 'firstLine', String(first));
    if (first < 0) setWAttr(indent, 'hanging', String(-first));
  }
  if (block.heading === undefined && (block.before !== undefined || block.after !== undefined)) {
    const spacing = property(properties, 'spacing');
    if (block.before !== undefined) setWAttr(spacing, 'before', String(Math.max(0, block.before)));
    if (block.after !== undefined) setWAttr(spacing, 'after', String(Math.max(0, block.after)));
  }
  if (listed && block.after === undefined) property(properties, 'contextualSpacing');
  if (properties.children.length === 0) paragraph.children = [];
};

const flag = (value: string | undefined, yes: RegExp, no: RegExp): boolean | undefined =>
  value === undefined ? undefined : yes.test(value) ? true : no.test(value) ? false : undefined;

const isDark = (colour: string): boolean =>
  [0, 2, 4].every((at) => Number.parseInt(colour.slice(at, at + 2), 16) < 0x48);

const textStyle = (
  owner: Importer,
  parent: TextStyle,
  element: Element,
  css: Declarations,
): TextStyle => {
  const tag = element.localName.toLowerCase();
  const decoration = css.get('text-decoration') ?? css.get('text-decoration-line') ?? '';
  const vertical = css.get('vertical-align') ?? '';
  const colour = colourOf(css.get('color') ?? element.getAttribute('color') ?? undefined);
  const background =
    tag === 'mark'
      ? (colourOf(css.get('background-color')) ?? 'FFFF00')
      : colourOf(css.get('background-color') ?? css.get('background') ?? css.get('mso-highlight'));
  const size = twipsOf(css.get('font-size'));
  const family = css.get('font-family')?.split(',')[0]?.replace(/["']/g, '').trim();
  const inline = !BLOCKS.has(tag) && tag !== 'td' && tag !== 'th' && tag !== 'table';
  return {
    bold:
      flag(css.get('font-weight'), /^(bold|bolder|[6-9]00)$/i, /^(normal|lighter|[1-5]00)$/i) ??
      (tag === 'b' || tag === 'strong' || tag === 'th' || HEADING.test(tag) || parent.bold),
    italic:
      flag(css.get('font-style'), /italic|oblique/i, /normal/i) ??
      (tag === 'i' || tag === 'em' || tag === 'cite' || parent.italic),
    underline:
      /underline/.test(decoration) ||
      (tag !== 'a' && (tag === 'u' || tag === 'ins' || (parent.underline && decoration !== 'none'))),
    strike:
      /line-through/.test(decoration) ||
      tag === 's' || tag === 'strike' || tag === 'del' || parent.strike,
    vertical:
      tag === 'sup' || vertical === 'super'
        ? 'superscript'
        : tag === 'sub' || vertical === 'sub'
          ? 'subscript'
          : parent.vertical,
    color: colour === undefined ? parent.color : isDark(colour) ? undefined : colour,
    background:
      inline && (owner.rich || tag === 'mark') && background !== undefined
        ? background === 'FFFFFF'
          ? undefined
          : background
        : parent.background,
    halfPoints: owner.rich && size !== undefined && size > 0 ? Math.round(size / 10) : parent.halfPoints,
    family:
      owner.rich && family !== undefined && family !== '' && !/^(inherit|initial|var\()/i.test(family)
        ? family
        : parent.family,
    preformatted:
      parent.preformatted || tag === 'pre' || /^(pre|pre-wrap|break-spaces)$/.test(css.get('white-space') ?? ''),
  };
};

const ALIGNS: ReadonlyMap<string, string> = new Map([
  ['center', 'center'],
  ['right', 'right'],
  ['end', 'right'],
  ['justify', 'both'],
]);

const blockStyle = (
  owner: Importer,
  parent: BlockStyle,
  element: Element,
  css: Declarations,
): BlockStyle => {
  const tag = element.localName.toLowerCase();
  const heading = HEADING.exec(tag)?.[1];
  const align = css.get('text-align') ?? element.getAttribute('align') ?? undefined;
  const margin = css.get('margin')?.split(/\s+/) ?? [];
  const left = owner.rich ? twipsOf(css.get('margin-left') ?? margin[3] ?? margin[1] ?? margin[0]) : undefined;
  return {
    align:
      align === undefined
        ? tag === 'center'
          ? 'center'
          : parent.align
        : ALIGNS.get(align.toLowerCase()),
    indent: Math.max(0, parent.indent + (left ?? (tag === 'blockquote' || tag === 'dd' ? 720 : 0))),
    firstLine: owner.rich ? twipsOf(css.get('text-indent')) : undefined,
    before: owner.rich ? twipsOf(css.get('margin-top') ?? margin[0]) : undefined,
    after: owner.rich ? twipsOf(css.get('margin-bottom') ?? margin[2] ?? margin[0]) : undefined,
    heading: heading === undefined ? parent.heading : Number(heading),
  };
};

const NUMBER_PRESETS: ReadonlyMap<string, string> = new Map([
  ['a', 'lowerLetterDot'],
  ['A', 'upperLetter'],
  ['i', 'lowerRoman'],
  ['I', 'upperRoman'],
  ['lower-alpha', 'lowerLetterDot'],
  ['lower-latin', 'lowerLetterDot'],
  ['upper-alpha', 'upperLetter'],
  ['upper-latin', 'upperLetter'],
  ['lower-roman', 'lowerRoman'],
  ['upper-roman', 'upperRoman'],
]);

const BULLET_PRESETS: ReadonlyMap<string, string> = new Map([
  ['circle', 'circle'],
  ['square', 'square'],
]);

const listOf = (
  owner: Importer,
  element: Element,
  css: Declarations,
  parent: ListScope | undefined,
): ListScope => {
  const kind = element.localName.toLowerCase() === 'ol' ? 'number' : 'bullet';
  const shape = css.get('list-style-type') ?? element.getAttribute('type') ?? '';
  const top = parent === undefined;
  if (top) owner.counter += 1;
  return {
    group: parent?.group ?? `list${String(owner.counter)}`,
    kind,
    level: top ? 0 : parent.level + 1,
    preset: top ? (kind === 'number' ? NUMBER_PRESETS : BULLET_PRESETS).get(shape) : undefined,
  };
};

const wordMark = (element: Element, css: Declarations): ListMark | undefined => {
  const declared = css.get('mso-list');
  const match = declared === undefined ? null : /l(\d+)\s+level(\d+)\s+lfo(\d+)/i.exec(declared);
  if (match === null) return undefined;
  let label = '';
  for (const node of element.querySelectorAll('[style]')) {
    if (/mso-list:\s*ignore/i.test(node.getAttribute('style') ?? '')) label += node.textContent ?? '';
  }
  const sign = label.replace(/[\s ]+/g, '');
  const numbered = /^\(?([0-9]+|[a-z]{1,4})([.)]|\.\d)/i.test(sign);
  return {
    group: `word${match[1] ?? ''}-${match[3] ?? ''}`,
    kind: numbered ? 'number' : 'bullet',
    level: Math.min(8, Math.max(0, Number(match[2]) - 1)),
  };
};

const safeLink = (href: string): string | undefined =>
  /^(https?|mailto|tel):/i.test(href.trim()) ? href.trim() : undefined;

const addPicture = (owner: Importer, flow: Flow, element: Element, css: Declarations): void => {
  const match = /^data:(image\/(png|jpe?g));base64,([\s\S]+)$/i.exec(element.getAttribute('src') ?? '');
  const bytes = match === null ? undefined : bytesOfBase64((match[3] ?? '').replace(/\s/g, ''));
  if (match === null || bytes === undefined) return;
  const natural = pixelSizeOf(bytes);
  const size = natural === undefined ? DEFAULT_PICTURE : twipsOfPixels(natural);
  const sideOf = (name: 'width' | 'height'): number | undefined =>
    twipsOf(css.get(name)) ?? twipsOf(`${element.getAttribute(name) ?? ''}px`);
  const width = sideOf('width') ?? size.widthTwips;
  const height = sideOf('height') ?? Math.round((width * size.heightTwips) / size.widthTwips);
  owner.counter += 1;
  const id = `pasted${String(owner.counter)}`;
  const png = (match[2] ?? '').toLowerCase() === 'png';
  owner.media.push({
    id,
    contentType: png ? 'image/png' : 'image/jpeg',
    extension: png ? 'png' : 'jpeg',
    bytes,
  });
  const alt = element.getAttribute('alt') ?? '';
  const run = flow.run(PLAIN);
  const drawing = buildInlineDrawing({
    relationshipId: id,
    cx: twipToEmu(twip(Math.max(20, width))),
    cy: twipToEmu(twip(Math.max(20, height))),
    docPrId: 1,
    name: 'Picture',
    alt,
  });
  drawing.parent = run;
  run.children.push(drawing);
  flow.spaced = false;
};

const spanOf = (cell: Element, name: 'colspan' | 'rowspan'): number => {
  const value = Number.parseInt(cell.getAttribute(name) ?? '1', 10);
  return Number.isFinite(value) ? Math.min(63, Math.max(1, value)) : 1;
};

const rowsOf = (element: Element): readonly Element[] =>
  [...element.children].flatMap((child) => {
    const tag = child.localName.toLowerCase();
    if (tag === 'tr') return [child];
    return ['thead', 'tbody', 'tfoot'].includes(tag) ? rowsOf(child) : [];
  });

const cellsOf = (row: Element): readonly Element[] =>
  [...row.children].filter((child) => /^t[dh]$/i.test(child.localName));

const EDGES = ['top', 'left', 'bottom', 'right'] as const;

const borderOf = (css: Declarations, edge: string): string | undefined =>
  css.get(`border-${edge}`) ?? css.get('border') ?? css.get(`border-${edge}-style`) ?? css.get('border-style');

const writeTableBorders = (properties: XmlElement): void => {
  const borders = property(properties, 'tblBorders');
  for (const edge of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
    const line = property(borders, edge, 'single');
    setWAttr(line, 'sz', '4');
    setWAttr(line, 'space', '0');
    setWAttr(line, 'color', 'auto');
  }
};

const tableOf = (
  owner: Importer,
  element: Element,
  style: TextStyle,
  depth: number,
): XmlElement | undefined => {
  const rows = rowsOf(element).filter((row) => cellsOf(row).length > 0);
  if (rows.length === 0) return undefined;
  const columns = Math.min(
    63,
    Math.max(
      ...rows.map((row) => cellsOf(row).reduce((sum, cell) => sum + spanOf(cell, 'colspan'), 0)),
    ),
  );
  const widths = new Array<number | undefined>(columns).fill(undefined);
  const declared = [...element.querySelectorAll('col')].flatMap((column) => {
    const width =
      twipsOf(declarationsOf(column, owner.rules).get('width')) ??
      twipsOf(`${column.getAttribute('width') ?? ''}px`);
    return new Array<number | undefined>(
      Math.min(63, Math.max(1, Number(column.getAttribute('span') ?? 1) || 1)),
    ).fill(width);
  });
  declared.slice(0, columns).forEach((width, at) => (widths[at] = width));
  for (const row of rows) {
    let column = 0;
    for (const cell of cellsOf(row)) {
      const span = spanOf(cell, 'colspan');
      const width =
        twipsOf(declarationsOf(cell, owner.rules).get('width')) ??
        twipsOf(`${cell.getAttribute('width') ?? ''}px`);
      if (span === 1 && width !== undefined && widths[column] === undefined) widths[column] = width;
      column += span;
    }
  }
  const known = widths.filter((width): width is number => width !== undefined && width > 0);
  const usual =
    known.length === 0
      ? TABLE_TWIPS / columns
      : known.reduce((sum, width) => sum + width, 0) / known.length;
  const full = widths.map((width) => (width === undefined || width <= 0 ? usual : width));
  const total = full.reduce((sum, width) => sum + width, 0);
  const scale = known.length === 0 || total > TABLE_TWIPS ? TABLE_TWIPS / total : 1;
  const final = full.map((width) => Math.max(200, Math.round(width * scale)));

  const table = createWElement(owner.body, 'tbl');
  table.selfClosing = false;
  const properties = append(table, 'tblPr');
  const width = property(properties, 'tblW');
  setWAttr(width, 'w', String(final.reduce((sum, value) => sum + value, 0)));
  setWAttr(width, 'type', 'dxa');
  setWAttr(property(properties, 'tblLayout'), 'type', 'fixed');
  const hidden = rows.every((row) =>
    cellsOf(row).every((cell) => {
      const css = declarationsOf(cell, owner.rules);
      return EDGES.every((edge) => /\bnone\b|^0/.test(borderOf(css, edge) ?? ''));
    }),
  );
  if (!hidden) writeTableBorders(properties);
  const grid = append(table, 'tblGrid');
  for (const value of final) setWAttr(append(grid, 'gridCol'), 'w', String(value));

  const held: (number | undefined)[] = [];
  const spans: number[] = [];
  for (const row of rows) {
    const line = append(table, 'tr');
    const queue = [...cellsOf(row)];
    let column = 0;
    while (column < columns) {
      const cell = append(line, 'tc');
      const cellProperties = append(cell, 'tcPr');
      const remaining = held[column] ?? 0;
      const source = remaining > 0 ? undefined : queue.shift();
      const span = Math.min(
        columns - column,
        remaining > 0 ? (spans[column] ?? 1) : source === undefined ? 1 : spanOf(source, 'colspan'),
      );
      const width = property(cellProperties, 'tcW');
      setWAttr(width, 'w', String(final.slice(column, column + span).reduce((a, b) => a + b, 0)));
      setWAttr(width, 'type', 'dxa');
      if (span > 1) property(cellProperties, 'gridSpan', String(span));
      if (remaining > 0) {
        property(cellProperties, 'vMerge');
        append(cell, 'p');
        held[column] = remaining - 1;
        column += span;
        continue;
      }
      if (source === undefined) {
        append(cell, 'p');
        column += span;
        continue;
      }
      const rowSpan = spanOf(source, 'rowspan');
      if (rowSpan > 1) property(cellProperties, 'vMerge', 'restart');
      held[column] = rowSpan - 1;
      spans[column] = span;
      const css = declarationsOf(source, owner.rules);
      const fill = colourOf(
        css.get('background-color') ?? css.get('background') ?? source.getAttribute('bgcolor') ?? undefined,
      );
      if (fill !== undefined && fill !== 'FFFFFF') {
        const shade = property(cellProperties, 'shd', 'clear');
        setWAttr(shade, 'color', 'auto');
        setWAttr(shade, 'fill', fill);
      }
      const upright = css.get('vertical-align') ?? source.getAttribute('valign') ?? '';
      if (/middle|center/.test(upright)) property(cellProperties, 'vAlign', 'center');
      if (/bottom/.test(upright)) property(cellProperties, 'vAlign', 'bottom');
      const inner = new Flow(owner, blockStyle(owner, PLAIN_BLOCK, source, css));
      const tight = { ...blockStyle(owner, PLAIN_BLOCK, source, css), indent: 0, before: 0, after: 0 };
      inner.begin(tight);
      walk(owner, inner, source, textStyle(owner, style, source, css), tight, undefined, depth + 1);
      inner.close();
      const last = inner.blocks[inner.blocks.length - 1];
      const content =
        last === undefined || last.localName !== 'p'
          ? [...inner.blocks, createWElement(cell, 'p')]
          : inner.blocks;
      for (const block of content) {
        block.parent = cell;
        cell.children.push(block);
      }
      column += span;
    }
  }
  return table;
};

const walk = (
  owner: Importer,
  flow: Flow,
  parent: Node,
  style: TextStyle,
  block: BlockStyle,
  list: ListScope | undefined,
  depth: number,
): void => {
  for (const node of parent.childNodes) {
    owner.nodes += 1;
    if (owner.nodes > MAX_NODES || depth > MAX_DEPTH) return;
    if (node.nodeType === 3) {
      flow.text(node.nodeValue ?? '', style);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    const tag = element.localName.toLowerCase();
    if (SKIPPED.has(tag)) continue;
    const css = declarationsOf(element, owner.rules);
    if (/ignore/i.test(css.get('mso-list') ?? '') || css.get('display') === 'none') continue;
    if (tag === 'br') {
      if (element.classList.contains('Apple-interchange-newline')) continue;
      flow.lineBreak();
      continue;
    }
    if (tag === 'img') {
      addPicture(owner, flow, element, css);
      continue;
    }
    if (tag === 'hr') {
      flow.begin(block);
      const line = flow.open();
      const borders = property(
        line.children[0]?.kind === 'element' ? line.children[0] : append(line, 'pPr'),
        'pBdr',
      );
      const rule = property(borders, 'bottom', 'single');
      setWAttr(rule, 'sz', '6');
      setWAttr(rule, 'space', '1');
      setWAttr(rule, 'color', 'auto');
      flow.close();
      continue;
    }
    if (tag === 'table') {
      flow.close();
      const table = tableOf(owner, element, style, depth);
      if (table !== undefined) flow.blocks.push(table);
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      flow.close();
      walk(owner, flow, element, style, { ...block, indent: 0 }, listOf(owner, element, css, list), depth + 1);
      flow.close();
      continue;
    }
    const inner = textStyle(owner, style, element, css);
    if (BLOCKS.has(tag)) {
      const own = blockStyle(owner, block, element, css);
      const before = flow.blocks.length;
      flow.begin(own);
      if (tag === 'li' && list !== undefined) flow.mark = list;
      else flow.mark = wordMark(element, css) ?? flow.mark;
      walk(owner, flow, element, inner, tag === 'li' ? { ...own, indent: 0 } : own, list, depth + 1);
      const marked = flow.mark !== undefined;
      if (tag === 'li' && marked && flow.blocks.length === before) flow.open();
      flow.begin(block);
      flow.mark = undefined;
      continue;
    }
    const href = tag === 'a' ? safeLink(element.getAttribute('href') ?? '') : undefined;
    if (href === undefined || flow.host !== undefined) {
      walk(owner, flow, element, inner, block, list, depth + 1);
      continue;
    }
    owner.counter += 1;
    const id = `link${String(owner.counter)}`;
    owner.links.push({ id, type: HYPERLINK_TYPE, target: href });
    const paragraph = flow.open();
    const link = append(paragraph, 'hyperlink');
    link.selfClosing = false;
    xml.setAttribute(link, 'id', id, 'r', R_NAMESPACE);
    flow.host = link;
    walk(owner, flow, element, { ...inner, color: '0563C1', underline: true }, block, list, depth + 1);
    if (flow.host === link) flow.host = undefined;
    if (link.children.length === 0) {
      paragraph.children = paragraph.children.filter((child) => child !== link);
    }
  }
};

const RICH =
  /urn:schemas-microsoft-com|class="?Mso|docs-internal-guid|data-docier|LibreOffice|ProgId/i;

const fragmentOf = (body: HTMLElement): HTMLElement => {
  const single = body.children.length === 1 && body.childNodes.length === 1 ? body.children[0] : undefined;
  const wrapper = single?.localName === 'b' && single.id.startsWith('docs-internal-guid');
  return wrapper ? (single as HTMLElement) : body;
};

export const sliceOfHtml = (html: string): Slice | undefined => {
  if (typeof DOMParser === 'undefined') return undefined;
  const page = new DOMParser().parseFromString(html, 'text/html');
  const owner: Importer = {
    body: scratchBody(),
    rules: rulesIn([...page.querySelectorAll('style')].map((sheet) => sheet.textContent ?? '')),
    rich: RICH.test(html),
    links: [],
    media: [],
    marks: new Map(),
    nodes: 0,
    counter: 0,
  };
  const flow = new Flow(owner, PLAIN_BLOCK);
  walk(owner, flow, fragmentOf(page.body), PLAIN, PLAIN_BLOCK, undefined, 0);
  flow.close();
  if (flow.blocks.length === 0) return undefined;
  return {
    blocks: flow.blocks,
    openEnd: flow.blocks[flow.blocks.length - 1]?.localName === 'p',
    inherits: 'runs',
    media: owner.media,
    links: owner.links,
    styles: [],
    lists: [],
    marks: owner.marks,
  };
};
