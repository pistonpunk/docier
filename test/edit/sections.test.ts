import { afterEach, describe, expect, it } from 'vitest';
import type { EditorHandle } from '../../src/api/editor.js';
import { pageStateOf } from '../../src/edit/page/sections.js';
import { regionStateOf } from '../../src/edit/page/regions.js';
import { sectionsOf } from '../../src/edit/page/section-model.js';
import { reopenModel } from '../model/support.js';
import { disposeEditors, editorOfSpec, paragraphText } from './support.js';

const A4 =
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" ' +
  'w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';

const open = (...texts: readonly string[]): Promise<EditorHandle> =>
  editorOfSpec({ body: `${texts.map((text) => paragraphText(text)).join('')}${A4}` });

const run = async (handle: EditorHandle, id: string, args?: unknown): Promise<void> => {
  const result = await handle.commands.execute(`docier.command.${id}`, args);
  if (result.status === 'failed') throw result.error;
  if (result.status === 'blocked') throw new Error(`${id} blocked: ${String(result.reason)}`);
};

const caretIn = async (handle: EditorHandle, text: string, offset = 0): Promise<void> => {
  const session = handle.session!;
  const slot = session
    .slots()
    .find((entry) => session.textOf({ start: entry.start, end: entry.textEnd }) === text);
  await run(handle, 'selection.setCaret', { pos: slot!.start + offset });
};

const shapes = (handle: EditorHandle): readonly string[] =>
  handle.layout!.pages.map((page) => (page.page.width > page.page.height ? 'landscape' : 'portrait'));

const texts = (handle: EditorHandle, kind: 'body' | 'header' | 'footer'): readonly string[] => {
  const session = handle.session!;
  return session
    .slots()
    .filter((slot) => session.model.story(slot.story)?.kind === kind)
    .map((slot) => session.textOf({ start: slot.start, end: slot.textEnd }));
};

const regionText = (handle: EditorHandle, kind: 'header' | 'footer'): readonly string[] =>
  handle.layout!.pages.map((page) =>
    (page[kind]?.blocks ?? [])
      .flatMap((block) => block.lines)
      .flatMap((line) => line.runs)
      .map((entry) => entry.text)
      .join(''),
  );

const type = (handle: EditorHandle, text: string): Promise<void> =>
  run(handle, 'edit.insertText', { text });

afterEach(disposeEditors);

describe('sections', () => {
  it('turns one page landscape and leaves the pages around it alone', async () => {
    const handle = await open('alpha', 'wide', 'omega');
    await caretIn(handle, 'wide', 2);
    await run(handle, 'doc.setOrientation', { orientation: 'landscape', scope: 'selection' });
    expect(shapes(handle)).toEqual(['portrait', 'landscape', 'portrait']);
    expect(texts(handle, 'body')).toEqual(['alpha', 'wide', 'omega']);
    await type(handle, '!');
    expect(texts(handle, 'body')).toEqual(['alpha', 'wi!de', 'omega']);
    await run(handle, 'history.undo');
    await run(handle, 'history.undo');
    expect(shapes(handle)).toEqual(['portrait']);
  });

  it('applies from the caret to the end', async () => {
    const handle = await open('alpha', 'beta', 'gamma');
    await caretIn(handle, 'beta');
    await run(handle, 'doc.pageSetup', { paper: 'a5', scope: 'forward' });
    expect(handle.layout!.pages.length).toBe(2);
    expect(pageStateOf(handle.session!, handle.selection!)?.width).toBe(8391);
    expect(pageStateOf(handle.session!, handle.selection!)?.mixed).toBe(true);
  });

  it('keeps each section orientation when the paper changes everywhere', async () => {
    const handle = await open('alpha', 'wide', 'omega');
    await caretIn(handle, 'wide');
    await run(handle, 'doc.setOrientation', { orientation: 'landscape', scope: 'selection' });
    await run(handle, 'doc.pageSetup', { paper: 'letter', scope: 'document' });
    expect(shapes(handle)).toEqual(['portrait', 'landscape', 'portrait']);
  });

  it('keeps room for text when the margins are larger than the paper', async () => {
    const handle = await open('alpha');
    await run(handle, 'doc.setMargins', { leftTwips: 20000, rightTwips: 20000 });
    expect(handle.layout!.pages[0]!.contentBox.width).toBeGreaterThan(0);
  });

  it('breaks a section at the caret and joins it again with backspace', async () => {
    const handle = await open('alphabeta');
    await caretIn(handle, 'alphabeta', 5);
    await run(handle, 'insert.sectionBreak', { type: 'nextPage' });
    expect(texts(handle, 'body')).toEqual(['alpha', 'beta']);
    expect(handle.layout!.pages.length).toBe(2);
    await run(handle, 'edit.deleteBackward');
    expect(texts(handle, 'body')).toEqual(['alphabeta']);
    expect(sectionsOf(handle.document!).length).toBe(1);
  });

  it('keeps the header when the section that owns it is joined away', async () => {
    const handle = await open('alpha', 'beta');
    await run(handle, 'insert.header');
    await type(handle, 'Top');
    await run(handle, 'insert.closeHeaderFooter');
    await caretIn(handle, 'beta');
    await run(handle, 'insert.sectionBreak', { type: 'nextPage' });
    expect(regionText(handle, 'header')).toEqual(['Top', 'Top']);
    await run(handle, 'edit.deleteBackward');
    expect(regionText(handle, 'header')).toEqual(['Top']);
  });
});

describe('page breaks', () => {
  it('moves the caret to the new page and comes back with one backspace', async () => {
    const handle = await open('alphabeta');
    await caretIn(handle, 'alphabeta', 5);
    await run(handle, 'edit.insertPageBreak');
    expect(handle.layout!.pages.length).toBe(2);
    expect(handle.session!.index.lineAt(handle.selection!.focus, 'downstream')?.page).toBe(1);
    await run(handle, 'edit.deleteBackward');
    expect(handle.layout!.pages.length).toBe(1);
    expect(texts(handle, 'body')).toEqual(['alphabeta']);
  });

  it('keeps paragraphs together when asked', async () => {
    const handle = await open('alpha', 'beta');
    await caretIn(handle, 'beta');
    await run(handle, 'format.setParagraphFlow', { pageBreakBefore: true, keepNext: true });
    expect(handle.layout!.pages.length).toBe(2);
    await run(handle, 'format.setParagraphFlow', { pageBreakBefore: false });
    expect(handle.layout!.pages.length).toBe(1);
  });
});

describe('headers and footers across sections', () => {
  const twoSections = async (): Promise<EditorHandle> => {
    const handle = await open('alpha', 'beta');
    await caretIn(handle, 'beta');
    await run(handle, 'insert.sectionBreak', { type: 'nextPage' });
    return handle;
  };

  it('creates one header for every section and unlinks the second', async () => {
    const handle = await twoSections();
    await run(handle, 'insert.header', { page: 1 });
    await type(handle, 'Top');
    expect(regionText(handle, 'header')).toEqual(['Top', 'Top']);
    expect(regionStateOf(handle.session!, handle.selection!)).toMatchObject({ section: 1, linked: true });
    await run(handle, 'doc.setHeaderFooter', { linked: false });
    await type(handle, 'Own ');
    expect(regionText(handle, 'header')).toEqual(['Top', 'Own Top']);
    await run(handle, 'doc.setHeaderFooter', { linked: true });
    expect(regionText(handle, 'header')).toEqual(['Top', 'Top']);
  });

  it('gives the first page its own header', async () => {
    const handle = await open('alpha', ...Array.from({ length: 90 }, (_, at) => `line ${String(at)}`));
    await run(handle, 'insert.header');
    await type(handle, 'Rest');
    await run(handle, 'doc.setHeaderFooter', { differentFirst: true });
    expect(regionStateOf(handle.session!, handle.selection!)?.variant).toBe('first');
    await type(handle, 'Cover');
    expect(regionText(handle, 'header').slice(0, 2)).toEqual(['Cover', 'Rest']);
  });

  it('alternates odd and even pages, and undoes it', async () => {
    const handle = await open('alpha', ...Array.from({ length: 90 }, (_, at) => `line ${String(at)}`));
    await run(handle, 'insert.footer', { page: 1 });
    await type(handle, 'Odd');
    await run(handle, 'doc.setHeaderFooter', { differentOddEven: true });
    await type(handle, 'Even');
    expect(regionText(handle, 'footer').slice(0, 2)).toEqual(['Odd', 'Even']);
    await run(handle, 'history.undo');
    await run(handle, 'history.undo');
    expect(regionText(handle, 'footer').slice(0, 2)).toEqual(['Odd', 'Odd']);
  });

  it('numbers pages, restarts them and formats them', async () => {
    const handle = await twoSections();
    await run(handle, 'insert.pageNumbers', { align: 'right', template: 'Page {page} of {pages}' });
    expect(regionText(handle, 'footer')).toEqual(['Page 1 of 2', 'Page 2 of 2']);
    await run(handle, 'insert.pageNumbers', { align: 'center', template: '{page}' });
    expect(regionText(handle, 'footer')).toEqual(['1', '2']);
    await run(handle, 'doc.setPageNumbering', { start: 7, format: 'lowerRoman', scope: 'document' });
    expect(regionText(handle, 'footer')).toEqual(['vii', 'vii']);
    const saved = await reopenModel(await handle.document!.save());
    expect(saved.stories().filter((story) => story.kind === 'footer').length).toBe(1);
  });

  it('removes every header and brings it back on undo', async () => {
    const handle = await twoSections();
    await run(handle, 'insert.header');
    await type(handle, 'Top');
    await run(handle, 'doc.removeHeaderFooter', { kind: 'header' });
    expect(regionText(handle, 'header')).toEqual(['', '']);
    expect(handle.document!.stories().some((story) => story.kind === 'header')).toBe(false);
    await run(handle, 'history.undo');
    expect(regionText(handle, 'header')).toEqual(['Top', 'Top']);
  });

  it('places a table inside the header box, not at the top of the paper', async () => {
    const handle = await open('alpha');
    await run(handle, 'insert.header');
    await type(handle, 'Top');
    await run(handle, 'edit.splitParagraph');
    await run(handle, 'insert.table', { rows: 1, columns: 2 });
    const header = handle.layout!.pages[0]!.header!;
    const first = header.blocks[0]!;
    expect(header.tables[0]!.box.y).toBeGreaterThanOrEqual(first.box.y + first.box.height);
  });
});

describe('what a paragraph style decides', () => {
  it('uses the tabs, shading and borders of the style unless the paragraph overrides them', async () => {
    const handle = await editorOfSpec({
      styles:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:styleId="Bar"><w:name w:val="Bar"/><w:pPr>' +
        '<w:pBdr><w:bottom w:val="single" w:sz="8" w:color="FF0000"/></w:pBdr>' +
        '<w:shd w:val="clear" w:fill="F2F2F2"/>' +
        '<w:tabs><w:tab w:val="center" w:pos="2000"/><w:tab w:val="right" w:pos="4000"/></w:tabs>' +
        '</w:pPr></w:style></w:styles>',
      body:
        '<w:p><w:pPr><w:pStyle w:val="Bar"/><w:tabs><w:tab w:val="clear" w:pos="2000"/></w:tabs></w:pPr>' +
        `<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>${A4}`,
    });
    const block = handle.layout!.pages[0]!.blocks[0]!;
    expect(block.shading?.fill).toBe('F2F2F2');
    expect(block.borders.bottom?.color).toBe('FF0000');
    const last = block.lines[0]!.runs.at(-1)!;
    expect(last.x + last.width).toBe(72000 + 200000);
  });
});
