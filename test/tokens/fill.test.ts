import { describe, expect, it } from 'vitest';

import { childElements, isWElement } from '../../src/model/index.js';
import type { DocumentModel } from '../../src/model/index.js';
import { serializeXmlNode } from '../../src/ooxml/xml/index.js';
import { fillTemplate, flattenTemplate, listTemplateTokens, openTemplate } from '../../src/tokens/headless.js';
import { prepareTemplate } from '../../src/tokens/markers.js';
import { scanTokens } from '../../src/tokens/scan.js';
import type { TokenData } from '../../src/tokens/types.js';
import { bodyOf, catalogueOf, field, openModel, paragraphText, textOf } from './support.js';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let ids = 10;
const sdt = (tag: string, inner: string): string =>
  `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="${String((ids += 1))}"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const word = (text: string, properties = ''): string =>
  `<w:r>${properties === '' ? '' : `<w:rPr>${properties}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const chip = (key: string, properties = ''): string => sdt(`docier:field:${key}`, word(key, properties));
const line = (...inner: readonly string[]): string => `<w:p>${inner.join('')}</w:p>`;
const row = (...cells: readonly string[]): string =>
  `<w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr>`;

const linesOf = (model: DocumentModel): readonly string[] => {
  const out: string[] = [];
  const walk = (element: Parameters<typeof childElements>[0]): void => {
    for (const child of childElements(element)) {
      if (isWElement(child, 'p')) out.push(textOf(child));
      else walk(child);
    }
  };
  walk(model.body().element);
  return out;
};

const filled = async (body: string, data: TokenData, locale = 'en') => {
  const template = await (await openModel({ body: bodyOf(body) })).save();
  const result = await fillTemplate({ template, data, locale });
  const model = await openTemplate(result.bytes);
  return { ...result, model, lines: linesOf(model) };
};

describe('filling a template', () => {
  it('writes values, keeps the formatting and leaves no controls behind', async () => {
    const result = await filled(line(word('Dear '), chip('name', '<w:b/>'), word('!')), {
      name: 'Ana',
    });
    expect(result.lines).toEqual(['Dear Ana!']);
    expect(scanTokens(result.model)).toHaveLength(0);
    expect(serializeXmlNode(result.model.body().element)).not.toContain('w:sdt');
    expect(result.filled).toEqual(['name']);
  });

  it('leaves a blank for a missing value and says which one', async () => {
    const result = await filled(line(word('Dear '), chip('name'), word('!')), {});
    expect(result.lines).toEqual(['Dear !']);
    expect(result.missing).toEqual(['name']);
  });

  it('applies the format stored in the tag', async () => {
    const date = sdt('docier:field:born|long,upper', word('born'));
    const result = await filled(line(date), { born: '1994-03-08' }, 'ro');
    expect(result.lines).toEqual(['8 MARTIE 1994']);
  });

  it('fills typed markers, even when they are split between runs', async () => {
    const result = await filled(line(word('A {{na', '<w:b/>'), word('me}} B')), { name: 'Ana' });
    expect(result.lines).toEqual(['A Ana B']);
  });

  it('breaks lines inside a value', async () => {
    const result = await filled(line(chip('address')), { address: 'Street 1\nChisinau' });
    const [paragraph] = childElements(result.model.body().element);
    const run = paragraph === undefined ? undefined : childElements(paragraph)[0];
    expect(run === undefined ? [] : childElements(run).map((child) => child.localName)).toEqual([
      't',
      'br',
      't',
    ]);
  });

  it('repeats table rows, and drops the table when nothing repeats and no row is left', async () => {
    const loop = sdt('docier:loop:kids', row(line(chip('kid')), line(chip('parent'))));
    const table = `<w:tbl>${row(line(word('Kid')), line(word('Parent')))}${loop}</w:tbl>`;
    const data = { parent: 'Ana', kids: [{ kid: 'Matei' }, { kid: 'Ioana' }] };
    expect((await filled(table, data)).lines).toEqual(['Kid', 'Parent', 'Matei', 'Ana', 'Ioana', 'Ana']);
    expect((await filled(table, { kids: [] })).lines.slice(0, 2)).toEqual(['Kid', 'Parent']);
    const only = await filled(`<w:tbl>${loop}</w:tbl>`, {});
    expect(only.lines).toEqual(['']);
    expect(only.missing).toContain('kids');
  });

  it('shows a conditional part only when its value holds', async () => {
    const part = sdt('docier:if:remote', line(word('Works from home')));
    for (const [value, count] of [
      [true, 1],
      ['yes', 1],
      [false, 0],
      ['', 0],
      [undefined, 0],
    ] as const) {
      const { lines } = await filled(part, { remote: value });
      expect(lines.filter((text) => text === 'Works from home')).toHaveLength(count);
    }
  });

  it('places a picture', async () => {
    const result = await filled(line(sdt('docier:image:photo', word('photo'))), {
      photo: { kind: 'image', source: { kind: 'dataUri', uri: PNG } },
    });
    expect(result.filled).toEqual(['photo']);
    expect(result.failedImages).toEqual([]);
    expect(await result.model.save()).toBeInstanceOf(Uint8Array);
    const [paragraph] = childElements(result.model.body().element);
    expect(paragraph === undefined ? '' : JSON.stringify(childElements(childElements(paragraph)[0] ?? paragraph).map((child) => child.localName))).toContain('drawing');
  });

  it('unwraps controls without touching the text', async () => {
    const template = await (await openModel({ body: bodyOf(line(word('Dear '), chip('name'))) })).save();
    const model = await openTemplate(await flattenTemplate(template));
    expect(linesOf(model)).toEqual(['Dear name']);
    expect(scanTokens(model)).toHaveLength(0);
  });
});

describe('reading a template', () => {
  const catalogue = catalogueOf([
    field('kid', { label: { en: 'Child', ro: 'Copil' } }),
    { key: 'kids', kind: 'loop', type: 'rows', label: 'Kids', loop: { rowType: 'object', fields: ['kid'] } },
  ]);

  it('lists placeholders with names and what repeats them', async () => {
    const body = `${line(word('{{typed}}'))}${sdt('docier:loop:kids', line(chip('kid')))}`;
    const template = await (await openModel({ body: bodyOf(body) })).save();
    const listed = await listTemplateTokens(template, catalogue, 'ro');
    expect(listed.map(({ key, label, known }) => [key, label, known])).toEqual([
      ['typed', 'typed', false],
      ['kids', 'Kids', true],
      ['kid', 'Copil', true],
    ]);
    expect(listed[1]?.fields).toEqual(['kid']);
    expect(listed[2]?.region).toEqual({ key: 'kids', kind: 'loop' });
  });

  it('turns markers into placeholders once', async () => {
    const model = await openModel({ body: bodyOf(paragraphText('A {{one}} and {{ two }} {{bad key}}')) });
    expect(prepareTemplate(model)).toBe(2);
    expect(prepareTemplate(model)).toBe(0);
    expect(scanTokens(model).map((token) => token.key)).toEqual(['one', 'two']);
    expect(linesOf(model)[0]).toBe('A one and two {{bad key}}');
  });

  it('gives an empty placeholder its name back', async () => {
    const model = await openModel({ body: bodyOf(line(sdt('docier:field:name', ''))) });
    expect(prepareTemplate(model)).toBe(1);
    expect(linesOf(model)[0]).toBe('name');
  });
});
