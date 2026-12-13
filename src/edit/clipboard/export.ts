import type { DocumentModel } from '../../model/index.js';
import {
  Paragraph,
  childElements,
  findOrderedChild,
  isWElement,
  selectAlternateContent,
  textOfElement,
  wAttr,
} from '../../model/index.js';
import { R_NAMESPACE } from '../../ooxml/index.js';
import type { XmlElement, XmlNode } from '../../ooxml/xml/index.js';
import { safeLink } from '../link.js';
import { listKindAt, listLevelOf } from '../list.js';
import { altOf, embedOf } from '../picture/drawing.js';
import { readGrid } from '../table/grid.js';
import type { Slice } from './slice.js';

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
]);

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ESCAPES.get(character) ?? character);

const spaced = (value: string): string =>
  escapeHtml(value)
    .replace(/ {2}/g, ' \u00a0')
    .replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0');

export interface HtmlSource {
  readonly model: DocumentModel;
  readonly pictureOf: (id: string) => string | undefined;
  readonly linkOf: (id: string) => string | undefined;
}

const styleText = (entries: readonly (readonly [string, string | undefined])[]): string => {
  const text = entries
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}:${value ?? ''}`)
    .join(';');
  return text === '' ? '' : ` style="${escapeHtml(text)}"`;
};

const points = (twips: number | undefined): string | undefined =>
  twips === undefined ? undefined : `${String(Math.round(twips / 2) / 10)}pt`;

const hexOf = (value: string | undefined): string | undefined =>
  value !== undefined && /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : undefined;

const HIGHLIGHTS: ReadonlySet<string> = new Set([
  'black', 'blue', 'cyan', 'darkBlue', 'darkCyan', 'darkGray', 'darkGreen', 'darkMagenta', 'darkRed',
  'green', 'lightGray', 'magenta', 'red', 'white', 'yellow',
]);

const highlightOf = (value: string | undefined): string | undefined =>
  value !== undefined && HIGHLIGHTS.has(value) ? value.toLowerCase() : undefined;

const relationOf = (element: XmlElement): string | undefined =>
  element.attributes.find((entry) => entry.uri === R_NAMESPACE && entry.localName === 'id')?.value;

const pictureHtml = (source: HtmlSource, drawing: XmlElement): string => {
  const id = embedOf(drawing);
  const url = id === undefined ? undefined : source.pictureOf(id);
  if (url === undefined) return '';
  let extent: XmlElement | undefined;
  const seek = (element: XmlElement): void => {
    for (const child of childElements(element)) {
      if (child.localName === 'extent') extent ??= child;
      else if (extent === undefined) seek(child);
    }
  };
  seek(drawing);
  const side = (name: string): string => {
    const value = Number(extent?.attributes.find((entry) => entry.localName === name)?.value);
    return Number.isFinite(value) && value > 0 ? String(Math.round(value / 9525)) : '';
  };
  const size = side('cx') === '' ? '' : ` width="${side('cx')}" height="${side('cy')}"`;
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(altOf(drawing))}"${size}>`;
};

const runHtml = (source: HtmlSource, paragraph: Paragraph, run: XmlElement): string => {
  let inner = '';
  const visit = (nodes: readonly XmlNode[]): void => {
    for (const child of nodes) {
      if (child.kind !== 'element') continue;
      if (child.localName === 'AlternateContent') {
        visit(selectAlternateContent(child).element?.children ?? []);
      } else if (isWElement(child, 't')) inner += spaced(textOfElement(child));
      else if (isWElement(child, 'tab')) inner += spaced('\t');
      else if (isWElement(child, 'br') || isWElement(child, 'cr')) inner += '<br>';
      else if (isWElement(child, 'noBreakHyphen')) inner += '\u2011';
      else if (isWElement(child, 'sym')) {
        const code = Number.parseInt(wAttr(child, 'char') ?? '', 16);
        if (Number.isFinite(code)) inner += escapeHtml(String.fromCodePoint(code));
      } else if (child.localName === 'drawing') inner += pictureHtml(source, child);
    }
  };
  visit(run.children);
  if (inner === '') return '';
  const look = source.model.resolveRunProperties(paragraph, findOrderedChild(run, 'rPr'));
  if (look.hidden === true) return '';
  const lines = [
    look.underline !== undefined && look.underline !== 'none' ? 'underline' : '',
    look.strike === true ? 'line-through' : '',
  ].filter((part) => part !== '');
  const family = look.fontAscii ?? look.fontHighAnsi;
  const shade = findOrderedChild(findOrderedChild(run, 'rPr') ?? run, 'shd');
  return `<span${styleText([
    ['font-family', family === undefined ? undefined : `'${family.replace(/['"\;]/g, '')}'`],
    ['font-size', look.size === undefined ? undefined : `${String((look.size as number) / 2)}pt`],
    ['font-weight', look.bold === true ? 'bold' : 'normal'],
    ['font-style', look.italic === true ? 'italic' : undefined],
    ['text-decoration', lines.length === 0 ? undefined : lines.join(' ')],
    ['text-transform', look.allCaps === true ? 'uppercase' : undefined],
    ['font-variant', look.smallCaps === true ? 'small-caps' : undefined],
    ['vertical-align', look.verticalAlign === 'superscript' ? 'super' : look.verticalAlign === 'subscript' ? 'sub' : undefined],
    ['color', hexOf(look.color)],
    [
      'background-color',
      hexOf(shade === undefined ? undefined : wAttr(shade, 'fill')) ??
        highlightOf(look.highlight),
    ],
  ])}>${inner}</span>`;
};

const inlineHtml = (
  source: HtmlSource,
  paragraph: Paragraph,
  nodes: readonly XmlNode[],
): string => {
  let out = '';
  for (const node of nodes) {
    if (node.kind !== 'element') continue;
    if (isWElement(node, 'r')) out += runHtml(source, paragraph, node);
    else if (isWElement(node, 'hyperlink')) {
      const id = relationOf(node);
      const url = id === undefined ? undefined : safeLink(source.linkOf(id));
      const inner = inlineHtml(source, paragraph, node.children);
      out += url === undefined ? inner : `<a href="${escapeHtml(url)}">${inner}</a>`;
    } else if (!['pPr', 'sdtPr', 'sdtEndPr', 'del', 'moveFrom'].includes(node.localName)) {
      out += inlineHtml(source, paragraph, node.children);
    }
  }
  return out;
};

const JUSTIFY: ReadonlyMap<string, string> = new Map([
  ['both', 'justify'],
  ['distribute', 'justify'],
  ['center', 'center'],
  ['right', 'right'],
  ['end', 'right'],
]);

const paragraphHtml = (source: HtmlSource, element: XmlElement, listed: boolean): string => {
  const paragraph = Paragraph.of(source.model.context, element);
  const look = source.model.resolveParagraphProperties(paragraph);
  const heading = /^Heading([1-6])$/i.exec(look.paragraphStyleId ?? '')?.[1];
  const inner = inlineHtml(source, paragraph, element.children);
  const first = (look.indentFirstLine ?? 0) - (look.indentHanging ?? 0);
  const style = styleText([
    ['margin-top', points(look.spacingBefore ?? 0)],
    ['margin-bottom', points(look.spacingAfter ?? 0)],
    ['margin-left', listed || (look.indentStart ?? 0) === 0 ? undefined : points(look.indentStart)],
    ['text-indent', listed || first === 0 ? undefined : points(first)],
    ['text-align', JUSTIFY.get(look.justification ?? '')],
  ]);
  const tag = heading === undefined ? 'p' : `h${heading}`;
  return `<${tag}${style}>${inner === '' ? '<br>' : inner}</${tag}>`;
};

const lineOf = (side: XmlElement | undefined): string | undefined => {
  if (side === undefined) return undefined;
  const value = wAttr(side, 'val');
  if (value === undefined || value === 'nil' || value === 'none') return 'none';
  const size = Math.max(1, Math.round((Number(wAttr(side, 'sz') ?? 4) || 4) / 6));
  const kind = value === 'dashed' || value === 'dotted' || value === 'double' ? value : 'solid';
  return `${String(size)}px ${kind} ${hexOf(wAttr(side, 'color')) ?? '#000000'}`;
};

const tableHtml = (source: HtmlSource, element: XmlElement): string => {
  const { context } = source.model;
  const grid = readGrid(context, element);
  const properties = findOrderedChild(element, 'tblPr');
  const own = properties === undefined ? undefined : findOrderedChild(properties, 'tblBorders');
  const styled = properties === undefined ? undefined : findOrderedChild(properties, 'tblStyle');
  const outline = (side: string, inner: string, edge: boolean): string | undefined => {
    const line = own === undefined ? undefined : findOrderedChild(own, edge ? side : inner);
    if (line !== undefined) return lineOf(line);
    return styled !== undefined && own === undefined ? '1px solid #000000' : undefined;
  };
  const total = Math.max(1, grid.widths.reduce((sum, width) => sum + width, 0));
  const columns = grid.widths
    .map((width) => `<col width="${String(Math.round(width / 15))}">`)
    .join('');
  const rows = grid.rows.map((_row, at) => {
    const cells = grid.cells
      .filter((cell) => cell.row === at)
      .sort((a, b) => a.column - b.column)
      .map((cell) => {
        const look = findOrderedChild(cell.element, 'tcPr');
        const borders = look === undefined ? undefined : findOrderedChild(look, 'tcBorders');
        const shade = look === undefined ? undefined : findOrderedChild(look, 'shd');
        const upright = look === undefined ? undefined : findOrderedChild(look, 'vAlign');
        const width = grid.widths
          .slice(cell.column, cell.column + cell.columnSpan)
          .reduce((sum, value) => sum + value, 0);
        const side = (name: string, inner: string, edge: boolean): string | undefined =>
          lineOf(borders === undefined ? undefined : findOrderedChild(borders, name)) ??
          outline(name, inner, edge);
        const style = styleText([
          ['border-top', side('top', 'insideH', cell.row === 0)],
          ['border-bottom', side('bottom', 'insideH', cell.row + cell.rowSpan >= grid.rows.length)],
          ['border-left', side('left', 'insideV', cell.column === 0)],
          ['border-right', side('right', 'insideV', cell.column + cell.columnSpan >= grid.widths.length)],
          ['width', points(width)],
          ['padding', '0pt 5.4pt'],
          ['vertical-align', wAttr(upright ?? cell.element, 'val') === 'center' ? 'middle' : wAttr(upright ?? cell.element, 'val') === 'bottom' ? 'bottom' : 'top'],
          ['background-color', hexOf(shade === undefined ? undefined : wAttr(shade, 'fill'))],
        ]);
        const spans =
          (cell.columnSpan > 1 ? ` colspan="${String(cell.columnSpan)}"` : '') +
          (cell.rowSpan > 1 ? ` rowspan="${String(cell.rowSpan)}"` : '');
        const content = childElements(cell.element).filter((child) => child !== look);
        return `<td${spans}${style}>${blocksHtml(source, content)}</td>`;
      })
      .join('');
    return `<tr>${cells}</tr>`;
  });
  return `<table style="border-collapse:collapse;width:${points(total) ?? 'auto'}"><colgroup>${columns}</colgroup><tbody>${rows.join('')}</tbody></table>`;
};

const FORMATS: ReadonlyMap<string, string> = new Map([
  ['lowerLetter', 'lower-alpha'],
  ['upperLetter', 'upper-alpha'],
  ['lowerRoman', 'lower-roman'],
  ['upperRoman', 'upper-roman'],
  ['decimal', 'decimal'],
]);

export const blocksHtml = (source: HtmlSource, blocks: readonly XmlElement[]): string => {
  const { model } = source;
  let out = '';
  const open: string[] = [];
  const closeTo = (depth: number): void => {
    while (open.length > depth) out += `</li></${open.pop() ?? 'ul'}>`;
  };
  for (const block of blocks) {
    if (isWElement(block, 'sdt')) {
      closeTo(0);
      out += blocksHtml(source, childElements(findOrderedChild(block, 'sdtContent') ?? block));
      continue;
    }
    if (isWElement(block, 'tbl')) {
      closeTo(0);
      out += tableHtml(source, block);
      continue;
    }
    if (!isWElement(block, 'p')) continue;
    const kind = listKindAt(model, block);
    if (kind === undefined) {
      closeTo(0);
      out += paragraphHtml(source, block, false);
      continue;
    }
    const depth = listLevelOf(model, block) + 1;
    const tag = kind === 'bullet' ? 'ul' : 'ol';
    closeTo(depth);
    if (open.length === depth && open[depth - 1] !== tag) closeTo(depth - 1);
    if (open.length === depth) out += '</li>';
    while (open.length < depth) {
      const properties = Paragraph.of(model.context, block).properties;
      const format = model.numberingFor(properties.element)?.level.numFormat ?? '';
      const type = tag === 'ol' ? (FORMATS.get(format) ?? 'decimal') : 'disc';
      out += `<${tag} style="list-style-type:${type}">`;
      open.push(tag);
      if (open.length < depth) out += '<li style="list-style-type:none">';
    }
    out += `<li>${paragraphHtml(source, block, true)}`;
  }
  closeTo(0);
  return out;
};

export const dataUrlOf = (contentType: string, bytes: Uint8Array): string => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return `data:${contentType};base64,${btoa(text)}`;
};

export const sliceHtml = (model: DocumentModel, slice: Slice): string => {
  const source: HtmlSource = {
    model,
    pictureOf: (id) => {
      const entry = slice.media.find((media) => media.id === id);
      return entry === undefined ? undefined : dataUrlOf(entry.contentType, entry.bytes);
    },
    linkOf: (id) => slice.links.find((link) => link.id === id)?.target,
  };
  const only = slice.blocks[0];
  const inline =
    slice.blocks.length === 1 && slice.openEnd && only !== undefined && isWElement(only, 'p');
  const body = inline
    ? inlineHtml(source, Paragraph.of(model.context, only), only.children)
    : blocksHtml(source, slice.blocks);
  for (const block of slice.blocks) model.context.forgetSubtree(block);
  return `<meta charset="utf-8"><div data-docier="true">${body}</div>`;
};

export const plainText = (blocks: readonly XmlElement[]): string => {
  const inner = (nodes: readonly XmlNode[]): string => {
    let out = '';
    for (const node of nodes) {
      if (node.kind !== 'element') continue;
      if (node.localName === 'AlternateContent') {
        out += inner(selectAlternateContent(node).element?.children ?? []);
      } else if (isWElement(node, 't')) out += textOfElement(node).replace(/\u00a0/g, ' ');
      else if (isWElement(node, 'tab')) out += '\t';
      else if (isWElement(node, 'br') || isWElement(node, 'cr')) out += '\n';
      else if (isWElement(node, 'noBreakHyphen')) out += '-';
      else if (!['pPr', 'rPr', 'sdtPr', 'instrText', 'drawing', 'del', 'moveFrom'].includes(node.localName)) {
        out += inner(node.children);
      }
    }
    return out;
  };
  const textOf = (block: XmlElement): string => {
    if (!isWElement(block, 'tbl')) return inner(block.children);
    return childElements(block)
      .filter((row) => isWElement(row, 'tr'))
      .map((row) =>
        childElements(row)
          .filter((cell) => isWElement(cell, 'tc'))
          .map((cell) =>
            childElements(cell)
              .filter((child) => !isWElement(child, 'tcPr'))
              .map((child) => textOf(child).replace(/[\t\n]/g, ' '))
              .join(' '),
          )
          .join('\t'),
      )
      .join('\n');
  };
  return blocks.map(textOf).join('\n');
};
