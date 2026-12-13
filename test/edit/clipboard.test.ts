import { afterEach, describe, expect, it } from 'vitest';
import type { EditorHandle } from '../../src/api/editor.js';
import { createEditor } from '../../src/api/editor.js';
import { SLICE_MIME } from '../../src/edit/clipboard/index.js';
import { serializeXmlNode } from '../../src/ooxml/xml/index.js';
import { disposeEditors, mountPoint, paragraphText, paragraphTexts, pos, track } from './support.js';
import { numberingXml, openModel, run as runXml, stylesXml, wrap } from '../model/support.js';
import type { DocxSpec } from '../model/support.js';

const PAGE =
  '<w:sectPr><w:pgSz w:w="12000" w:h="16000"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (character) => character.charCodeAt(0),
);

class FakeData {
  private readonly values = new Map<string, string>();
  getData(type: string): string {
    return this.values.get(type) ?? '';
  }
  setData(type: string, value: string): void {
    this.values.set(type, value);
  }
  get types(): readonly string[] {
    return [...this.values.keys()];
  }
}

const dataOf = (values: Readonly<Record<string, string>>): FakeData => {
  const data = new FakeData();
  for (const [type, value] of Object.entries(values)) data.setData(type, value);
  return data;
};

const editorOf = async (body: string, spec: Partial<DocxSpec> = {}): Promise<EditorHandle> =>
  track(
    createEditor(mountPoint(), undefined, {
      document: await openModel({ ...spec, body: `${body}${PAGE}` }),
    }),
  );

const run = (handle: EditorHandle, id: string, args?: unknown) =>
  handle.commands.execute(`docier.command.${id}`, args);

const select = (handle: EditorHandle, anchor: number, focus: number): void => {
  handle.setSelection(pos(anchor), pos(focus));
};

const copied = async (handle: EditorHandle, from: number, to: number): Promise<FakeData> => {
  const data = new FakeData();
  select(handle, from, to);
  expect((await run(handle, 'clipboard.copy', { data })).status).toBe('ok');
  return data;
};

const xmlOf = (handle: EditorHandle): string => {
  let element = handle.session?.slots()[0]?.element;
  while (element?.parent !== undefined && element.localName !== 'body') element = element.parent;
  return element === undefined ? '' : serializeXmlNode(element);
};

const cell = (text: string): string => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${paragraphText(text)}</w:tc>`;

const table = (...rows: readonly (readonly string[])[]): string =>
  `<w:tbl><w:tblPr/><w:tblGrid>${(rows[0] ?? []).map(() => '<w:gridCol w:w="2000"/>').join('')}</w:tblGrid>${rows
    .map((row) => `<w:tr>${row.map(cell).join('')}</w:tr>`)
    .join('')}</w:tbl>`;

afterEach(disposeEditors);

describe('copy', () => {
  it('puts the document format, html and plain text on the clipboard', async () => {
    const handle = await editorOf(
      wrap(runXml('', 'plain ') + runXml('<w:rPr><w:b/></w:rPr>', 'bold')),
    );
    const data = await copied(handle, 3, 10);
    expect(data.getData('text/plain')).toBe('in bold');
    expect(data.getData('text/html')).toContain('font-weight:bold');
    expect(data.getData(SLICE_MIME)).toContain('docier-slice');
  });

  it('copies cells as a grid', async () => {
    const handle = await editorOf(table(['a', 'b'], ['c', 'd']) + paragraphText('end'));
    const data = await copied(handle, 0, 3);
    expect(data.getData('text/plain')).toBe('a\tb');
    expect(data.getData('text/html')).toContain('<td');
  });

  it('is refused when nothing is selected', async () => {
    const handle = await editorOf(paragraphText('text'));
    const result = await run(handle, 'clipboard.copy');
    expect(result.status).toBe('blocked');
  });
});

describe('paste', () => {
  it('replaces the selection and leaves the caret after the pasted text', async () => {
    const handle = await editorOf(paragraphText('one two three'));
    const data = await copied(handle, 0, 3);
    select(handle, 4, 7);
    await run(handle, 'clipboard.paste', { data });
    expect(paragraphTexts(handle)).toEqual(['one one three']);
    expect(handle.selection.anchor).toBe(7);
    expect(handle.selection.focus).toBe(7);
  });

  it('splits a paragraph around several pasted ones', async () => {
    const handle = await editorOf(paragraphText('first') + paragraphText('second'));
    const data = await copied(handle, 0, 12);
    select(handle, 2, 2);
    await run(handle, 'clipboard.paste', { data });
    expect(paragraphTexts(handle)).toEqual(['fifirst', 'secondrst', 'second']);
    expect(handle.selection.focus).toBe(14);
  });

  it('takes one undo', async () => {
    const handle = await editorOf(paragraphText('one two'));
    select(handle, 0, 3);
    await run(handle, 'clipboard.paste', { text: 'a\r\nb' });
    expect(paragraphTexts(handle)).toEqual(['a', 'b two']);
    await run(handle, 'history.undo');
    expect(paragraphTexts(handle)).toEqual(['one two']);
  });

  it('gives plain text the formatting at the caret', async () => {
    const handle = await editorOf(wrap(runXml('<w:rPr><w:i/></w:rPr>', 'lean')));
    select(handle, 4, 4);
    await run(handle, 'clipboard.paste', { text: ' on' });
    expect(xmlOf(handle).match(/<w:i\/>/g)?.length).toBe(2);
  });

  it('drops the formatting when asked to', async () => {
    const handle = await editorOf(paragraphText('a'));
    select(handle, 1, 1);
    await run(handle, 'clipboard.pastePlain', { data: dataOf({ 'text/html': '<b>b</b>', 'text/plain': 'b' }) });
    expect(paragraphTexts(handle)).toEqual(['ab']);
    expect(xmlOf(handle)).not.toContain('<w:b/>');
  });

  it('cuts a whole table and puts it back', async () => {
    const handle = await editorOf(table(['a', 'b']) + paragraphText(''));
    select(handle, 0, 3);
    const data = new FakeData();
    await run(handle, 'clipboard.cut', { data });
    expect(xmlOf(handle)).not.toContain('<w:tbl>');
    await run(handle, 'clipboard.paste', { data });
    expect(xmlOf(handle)).toContain('<w:tbl>');
    expect(paragraphTexts(handle)).toEqual(['a', 'b', '']);
  });
});

describe('paste in a table', () => {
  it('fills the cells from the caret and adds the rows and columns it needs', async () => {
    const handle = await editorOf(table(['a', 'b'], ['c', 'd']) + paragraphText(''));
    select(handle, 6, 6);
    await run(handle, 'clipboard.paste', {
      html: '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>',
    });
    expect(paragraphTexts(handle)).toEqual(['a', 'b', '', 'c', '1', '2', '', '3', '4', '']);
  });

  it('repeats one cell over the chosen ones', async () => {
    const handle = await editorOf(table(['a', 'b'], ['c', 'd']) + paragraphText(''));
    select(handle, 0, 7);
    await run(handle, 'clipboard.paste', { html: '<table><tr><td>x</td></tr></table>' });
    expect(paragraphTexts(handle)).toEqual(['x', 'x', 'x', 'x', '']);
  });
});

describe('html from elsewhere', () => {
  const pasted = async (html: string): Promise<EditorHandle> => {
    const handle = await editorOf(paragraphText(''), { styles: stylesXml('') });
    select(handle, 0, 0);
    await run(handle, 'clipboard.paste', { html });
    return handle;
  };

  it('keeps the space between differently formatted words', async () => {
    const handle = await pasted('<p><b>one</b> <i>two</i>\n  three</p>');
    expect(paragraphTexts(handle)).toEqual(['one two three']);
  });

  it('makes real lists, headings and links', async () => {
    const handle = await pasted(
      '<h2>Title</h2><ul><li>a<ul><li>b</li></ul></li></ul><ol><li>c</li></ol><p><a href="https://example.test/">go</a> <a href="javascript:alert(1)">no</a></p>',
    );
    expect(paragraphTexts(handle)).toEqual(['Title', 'a', 'b', 'c', 'go no']);
    const xml = xmlOf(handle);
    expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(xml.match(/<w:numPr>/g)?.length).toBe(3);
    expect(xml).toContain('<w:ilvl w:val="1"/>');
    expect(xml.match(/<w:hyperlink/g)?.length).toBe(1);
    const kinds = handle.session?.slots().map((slot) => slot.element) ?? [];
    expect(kinds.length).toBe(5);
  });

  it('reads the lists Word writes', async () => {
    const handle = await pasted(
      '<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoListParagraph style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">a)<span>&nbsp; </span></span>Item</p></body></html>',
    );
    expect(paragraphTexts(handle)).toEqual(['Item']);
    expect(xmlOf(handle)).toContain('<w:ilvl w:val="1"/>');
  });

  it('keeps spans, shading and widths of a table', async () => {
    const handle = await pasted(
      '<table><colgroup><col width="100"><col width="200"></colgroup><tr><td colspan="2" style="background:#ff0000">a</td></tr><tr><td>b</td><td>c</td></tr></table>',
    );
    const xml = xmlOf(handle);
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('w:fill="FF0000"');
    expect(xml).toContain('<w:gridCol w:w="1500"/><w:gridCol w:w="3000"/>');
  });

  it('keeps pictures that come with the text', async () => {
    const handle = await pasted(
      `<p>a<img alt="dot" width="20" src="data:image/png;base64,${btoa(String.fromCharCode(...PNG))}"></p>`,
    );
    expect(xmlOf(handle)).toContain('descr="dot"');
    expect(handle.document?.package.mediaPartNames().length).toBe(1);
  });
});

describe('between documents', () => {
  it('brings pictures, lists and styles along', async () => {
    const from = await editorOf(
      wrap(
        '<w:pPr><w:pStyle w:val="Note"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr></w:pPr>' +
          runXml('', 'item'),
      ) + paragraphText(''),
      {
        styles: stylesXml('<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/></w:style>'),
        numbering: numberingXml(
          '<w:abstractNum w:abstractNumId="9"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="4"><w:abstractNumId w:val="9"/></w:num>',
        ),
      },
    );
    select(from, 0, 0);
    await run(from, 'object.insertImage', { bytes: PNG, contentType: 'image/png', extension: 'png' });
    const data = await copied(from, 0, 6);
    const to = await editorOf(paragraphText(''), { styles: stylesXml('') });
    select(to, 0, 0);
    await run(to, 'clipboard.paste', { data });
    const xml = xmlOf(to);
    expect(xml).toContain('<w:drawing');
    expect(xml).toContain('<w:pStyle w:val="Note"/>');
    expect(to.document?.package.mediaPartNames().length).toBe(1);
    const number = /<w:numId w:val="(\d+)"\/>/.exec(xml)?.[1];
    expect(to.document?.numbering?.instance(Number(number))).toBeDefined();
  });

  it('gives copied controls their own identity', async () => {
    const control =
      '<w:sdt><w:sdtPr><w:tag w:val="docier:field:name"/><w:id w:val="7"/></w:sdtPr><w:sdtContent><w:r><w:t>X</w:t></w:r></w:sdtContent></w:sdt>';
    const handle = await editorOf(wrap(`${runXml('', 'a')}${control}${runXml('', 'b')}`));
    const data = await copied(handle, 0, 3);
    select(handle, 3, 3);
    await run(handle, 'clipboard.paste', { data });
    const ids = [...xmlOf(handle).matchAll(/<w:id w:val="(\d+)"\/>/g)].map((match) => match[1]);
    expect(ids.length).toBe(2);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('dragging a selection', () => {
  it('moves it and selects it where it landed', async () => {
    const handle = await editorOf(paragraphText('one two three'));
    await run(handle, 'clipboard.moveRange', { from: { start: pos(0), end: pos(4) }, to: pos(8) });
    expect(paragraphTexts(handle)).toEqual(['two one three']);
    expect(handle.selection.anchor).toBe(4);
    expect(handle.selection.focus).toBe(8);
    await run(handle, 'history.undo');
    expect(paragraphTexts(handle)).toEqual(['one two three']);
  });

  it('copies it when asked to', async () => {
    const handle = await editorOf(paragraphText('ab'));
    await run(handle, 'clipboard.moveRange', { from: { start: pos(0), end: pos(1) }, to: pos(2), copy: true });
    expect(paragraphTexts(handle)).toEqual(['aba']);
  });
});
