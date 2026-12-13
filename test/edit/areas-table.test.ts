import { afterEach, describe, expect, it } from 'vitest';
import type { EditorHandle } from '../../src/api/editor.js';
import type { ParagraphSlot } from '../../src/edit/session.js';
import { serializeXmlNode } from '../../src/ooxml/xml/index.js';
import {
  bodyOf,
  disposeEditors,
  documentText,
  editorOf,
  paragraphText,
  pos,
} from './support.js';

const cell = (text: string): string =>
  `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="500"/></w:tcPr>${paragraphText(text)}</w:tc>`;

const TABLE =
  '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="1000"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="500"/><w:gridCol w:w="500"/></w:tblGrid>' +
  `<w:tr>${cell('a1')}${cell('b1')}</w:tr>` +
  `<w:tr>${cell('a2')}${cell('b2')}</w:tr></w:tbl>`;

const FIXTURE = bodyOf(paragraphText('alpha'), TABLE, paragraphText('beta'));
const PLAIN = bodyOf(paragraphText('alpha'), paragraphText('beta'));

const run = async (handle: EditorHandle, id: string, args?: unknown): Promise<void> => {
  const result = await handle.commands.execute(`docier.command.${id}`, args);
  if (result.status === 'failed') throw result.error;
  if (result.status === 'blocked') throw new Error(`${id} blocked: ${String(result.reason)}`);
};

const reasonOf = (handle: EditorHandle, id: string, args?: unknown): string =>
  String(handle.commands.disabledReason(`docier.command.${id}`, args) ?? '');

const isEnabled = (handle: EditorHandle, id: string, args?: unknown): boolean =>
  handle.commands.isEnabled(`docier.command.${id}`, args);

const lines = (...parts: readonly string[]): string => parts.join('\n');

const sessionOf = (handle: EditorHandle) => {
  const session = handle.session;
  if (session === undefined) throw new Error('no session');
  return session;
};

const slotAt = (handle: EditorHandle, row: number, column: number, table = 0): ParagraphSlot => {
  const found = sessionOf(handle)
    .slots()
    .find(
      (slot) =>
        slot.cell !== undefined &&
        slot.cell.table === table &&
        slot.cell.row === row &&
        slot.cell.column === column,
    );
  if (found === undefined) throw new Error(`no slot at ${String(row)},${String(column)}`);
  return found;
};

const textIn = (handle: EditorHandle, slot: ParagraphSlot): string =>
  sessionOf(handle).textOf({ start: slot.start, end: slot.textEnd });

const bodyXml = (handle: EditorHandle): string =>
  serializeXmlNode(handle.document!.body().element);

const countOf = (xml: string, needle: string): number => xml.split(needle).length - 1;

const canUndo = (handle: EditorHandle): boolean => isEnabled(handle, 'history.undo');

const undo = async (handle: EditorHandle): Promise<void> => {
  await run(handle, 'history.undo');
};

afterEach(() => {
  disposeEditors();
});

describe('paragraphs inside table cells', () => {
  it('addresses them at their document positions in slot order', async () => {
    const handle = await editorOf(FIXTURE);
    const session = sessionOf(handle);
    expect(session.aligned).toBe(true);
    expect(
      session.slots().map((slot) => session.textOf({ start: slot.start, end: slot.textEnd })),
    ).toEqual(['alpha', 'a1', 'b1', 'a2', 'b2', 'beta']);

    const first = slotAt(handle, 0, 0);
    const second = slotAt(handle, 0, 1);
    expect(session.resolve(first.start)?.slot).toBe(first);
    expect(session.resolve(first.textEnd)?.offset).toBe(2);
    expect(session.resolve(pos(second.start + 1))?.slot).toBe(second);
    expect(session.resolve(pos(second.start + 1))?.offset).toBe(1);
    expect(Number(first.start)).toBeGreaterThan(0);
    expect(Number(second.start)).toBeGreaterThan(Number(first.start));
    expect(Number(slotAt(handle, 1, 1).start)).toBeGreaterThan(Number(slotAt(handle, 1, 0).start));
  });

  it('takes a caret and types into the cell as one undo entry', async () => {
    const handle = await editorOf(FIXTURE);
    const target = slotAt(handle, 0, 1);
    await run(handle, 'selection.setCaret', { pos: target.start });
    expect(handle.selection.anchor).toBe(target.start);
    expect(canUndo(handle)).toBe(false);

    await run(handle, 'edit.insertText', { text: 'XY' });
    expect(documentText(handle)).toBe('alpha\na1\nXYb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(true);

    await undo(handle);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

  it('formats the text of a cell without touching the body', async () => {
    const handle = await editorOf(FIXTURE);
    const target = slotAt(handle, 1, 0);
    await run(handle, 'selection.setRange', {
      anchor: target.start,
      focus: target.textEnd,
    });
    await run(handle, 'format.bold');
    const xml = bodyXml(handle);
    expect(xml).toContain('<w:b/>');
    expect(textIn(handle, slotAt(handle, 1, 0))).toBe('a2');
    await undo(handle);
    expect(bodyXml(handle)).not.toContain('<w:b/>');
  });

  it('clears the covered rows when a selection runs from the body into the table', async () => {
    const handle = await editorOf(FIXTURE);
    const session = sessionOf(handle);
    const body = session.slots()[0]!;
    const inner = slotAt(handle, 0, 0);
    await run(handle, 'selection.setRange', { anchor: body.start, focus: inner.textEnd });
    expect(isEnabled(handle, 'edit.deleteSelection')).toBe(true);
    await run(handle, 'edit.deleteSelection');
    expect(documentText(handle)).toBe('\na2\nb2\nbeta');
    await undo(handle);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
  });

  it('empties the cells of a cell selection and keeps the table', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setRange', {
      anchor: slotAt(handle, 0, 0).start,
      focus: slotAt(handle, 1, 0).textEnd,
    });
    await run(handle, 'edit.deleteSelection');
    expect(documentText(handle)).toBe('alpha\n\nb1\n\nb2\nbeta');
  });

  it('changes nothing at the outer edge of a cell', async () => {
    const handle = await editorOf(FIXTURE);
    const before = documentText(handle);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 1).start });
    await run(handle, 'edit.deleteBackward');
    expect(documentText(handle)).toBe(before);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 0).textEnd });
    await run(handle, 'edit.deleteForward');
    await run(handle, 'edit.joinParagraph');
    expect(documentText(handle)).toBe(before);
  });
});

describe('insert.table', () => {
  it('creates a table whose cells take a caret and typing', async () => {
    const handle = await editorOf(PLAIN);
    await run(handle, 'selection.setCaret', { pos: pos(0) });
    expect(isEnabled(handle, 'insert.table')).toBe(true);
    await run(handle, 'insert.table', { rows: 2, columns: 3 });
    const xml = bodyXml(handle);
    expect(countOf(xml, '<w:tbl>')).toBe(1);
    expect(countOf(xml, '<w:gridCol')).toBe(3);
    expect(countOf(xml, '<w:tc>')).toBe(6);

    const typed = slotAt(handle, 0, 0);
    expect(textIn(handle, typed)).toBe('');
    expect(handle.selection.anchor).toBe(typed.start);
    await run(handle, 'edit.insertText', { text: 'cell' });
    expect(textIn(handle, slotAt(handle, 0, 0))).toBe('cell');
    expect(documentText(handle)).toBe(lines('cell', '', '', '', '', '', 'alpha', 'beta'));

    await undo(handle);
    expect(documentText(handle)).toBe(lines('', '', '', '', '', '', 'alpha', 'beta'));
    await undo(handle);
    expect(bodyXml(handle)).not.toContain('<w:tbl>');
    expect(documentText(handle)).toBe('alpha\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

  it('honours the grid picker arguments and the width of the caret line', async () => {
    const handle = await editorOf(PLAIN);
    await run(handle, 'selection.setCaret', { pos: pos(0) });
    await run(handle, 'insert.table', { rows: 1, columns: 2, widthTwips: 600 });
    const xml = bodyXml(handle);
    expect(countOf(xml, '<w:tr>')).toBe(1);
    expect(xml).toContain('<w:tblW w:type="dxa" w:w="600"/>');
    expect(xml).toContain('<w:gridCol w:w="300"/>');
  });

  it('is blocked while the document is read-only', async () => {
    const handle = await editorOf(PLAIN, { permissions: { readOnly: true } });
    await run(handle, 'selection.setCaret', { pos: pos(0) });
    expect(isEnabled(handle, 'insert.table')).toBe(false);
    expect(reasonOf(handle, 'insert.table')).toBe('The document is read-only');
    expect(isEnabled(handle, 'table.insertRowsBelow')).toBe(false);
    expect(isEnabled(handle, 'table.delete')).toBe(false);
  });
});

describe('rows and columns', () => {
  it('inserts a row below and undoes it in one entry', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'table.insertRowsBelow');
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(3);
    expect(documentText(handle)).toBe('alpha\na1\nb1\n\n\na2\nb2\nbeta');
    await undo(handle);
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(2);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

  it('takes a side and a count', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 0).start });
    await run(handle, 'table.insertRow', { side: 'above' });
    expect(documentText(handle)).toBe(lines('alpha', 'a1', 'b1', '', '', 'a2', 'b2', 'beta'));
    await undo(handle);

    await run(handle, 'table.insertRowsBelow', { count: 2 });
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(4);
    await undo(handle);

    await run(handle, 'table.insertColumn', { side: 'left' });
    expect(bodyXml(handle).match(/<w:gridCol/g)).toHaveLength(3);
    expect(documentText(handle)).toBe(lines('alpha', '', 'a1', 'b1', '', 'a2', 'b2', 'beta'));
    await undo(handle);

    await run(handle, 'table.insertColumnsRight', { count: 2 });
    expect(bodyXml(handle).match(/<w:gridCol/g)).toHaveLength(4);
    await undo(handle);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

  it('deletes a row and a column, each undoing in one entry', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'table.deleteRow');
    expect(documentText(handle)).toBe('alpha\na2\nb2\nbeta');
    expect(handle.selection.anchor).toBe(slotAt(handle, 0, 0).start);
    await undo(handle);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');

    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 1).start });
    await run(handle, 'table.deleteColumn');
    expect(documentText(handle)).toBe('alpha\na1\na2\nbeta');
    await undo(handle);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

});

describe('tabbing between cells', () => {
  it('steps forward and back one cell at a time, wrapping rows', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'table.navigate', { direction: 'next' });
    expect(handle.selection.anchor).toBe(slotAt(handle, 0, 1).start);
    await run(handle, 'table.navigate', { direction: 'next' });
    expect(handle.selection.anchor).toBe(slotAt(handle, 1, 0).start);
    await run(handle, 'table.navigate', { direction: 'previous' });
    expect(handle.selection.anchor).toBe(slotAt(handle, 0, 1).start);
    expect(canUndo(handle)).toBe(false);
  });

  it('is disabled when the caret is outside a table', async () => {
    const handle = await editorOf(PLAIN);
    await run(handle, 'selection.setCaret', { pos: pos(0) });
    expect(isEnabled(handle, 'table.navigate')).toBe(false);
  });
});

describe('merging and splitting cells', () => {
  it('merges a row and splits it again, one undo entry each', async () => {
    const handle = await editorOf(FIXTURE);
    const first = slotAt(handle, 0, 0);
    const second = slotAt(handle, 0, 1);
    await run(handle, 'selection.setRange', { anchor: first.start, focus: second.textEnd });
    expect(isEnabled(handle, 'table.mergeCells')).toBe(true);
    await run(handle, 'table.mergeCells');
    const merged = bodyXml(handle);
    expect(merged).toContain('<w:gridSpan w:val="2"/>');
    expect(merged).toContain('<w:tcW w:type="dxa" w:w="1000"/>');
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');

    await undo(handle);
    expect(bodyXml(handle)).not.toContain('gridSpan');
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

  it('merges a column vertically and splits it again', async () => {
    const handle = await editorOf(FIXTURE);
    const top = slotAt(handle, 0, 1);
    const bottom = slotAt(handle, 1, 1);
    await run(handle, 'selection.setRange', { anchor: top.start, focus: bottom.textEnd });
    await run(handle, 'table.mergeCells');
    expect(bodyXml(handle)).toContain('<w:vMerge w:val="restart"/>');
    expect(documentText(handle)).toBe(lines('alpha', 'a1', 'b1', 'b2', 'a2', 'beta'));

    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 1).start });
    await run(handle, 'table.splitCells');
    expect(bodyXml(handle)).not.toContain('vMerge');
    expect(documentText(handle)).toBe(lines('alpha', 'a1', 'b1', 'b2', 'a2', '', 'beta'));
    await undo(handle);
    expect(bodyXml(handle)).toContain('<w:vMerge w:val="restart"/>');
  });

});

describe('deleting and setting up a table', () => {
  it('deletes the table and leaves the paragraph after it', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 1).start });
    await run(handle, 'table.delete');
    expect(bodyXml(handle)).not.toContain('<w:tbl>');
    expect(documentText(handle)).toBe('alpha\nbeta');
    expect(handle.selection.anchor).toBe(pos(6));
    await undo(handle);
    expect(bodyXml(handle)).toContain('<w:tbl>');
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });

});

describe('borders and shading', () => {
  it('writes only the outside sides for the outside preset', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'table.setBorders', { preset: 'outside' });

    const xml = bodyXml(handle);
    for (const side of ['top', 'left', 'bottom', 'right']) {
      expect(xml, side).toContain(`<w:${side} `);
    }
    expect(xml).not.toContain('<w:insideH');
    expect(xml).not.toContain('<w:insideV');
  });

  it('is one undo entry and comes back whole', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    const before = bodyXml(handle);

    await run(handle, 'table.setBorders', { preset: 'all', sizeEighths: 12, color: '00FF00' });
    expect(bodyXml(handle)).not.toBe(before);

    await undo(handle);
    expect(bodyXml(handle)).toBe(before);
  });

});

describe('splitting a table', () => {
  const splittable = (): string =>
    bodyOf(
      paragraphText('alpha'),
      '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="2000"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="1000"/></w:tblGrid>' +
        `<w:tr>${cell('one')}${cell('1')}</w:tr>` +
        `<w:tr>${cell('two')}${cell('2')}</w:tr>` +
        `<w:tr>${cell('three')}${cell('3')}</w:tr>` +
        '</w:tbl>',
      paragraphText('beta'),
    );

  const rowsPerTable = (handle: EditorHandle): readonly (readonly string[])[] =>
    bodyXml(handle)
      .split('</w:tbl>')
      .slice(0, -1)
      .map((part) => {
        const from = part.lastIndexOf('<w:tbl>');
        return [...part.slice(from).matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(
          (match) => match[1] ?? '',
        );
      });

  it('moves the caret row and everything below into a second table', async () => {
    const handle = await editorOf(splittable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 0).start });

    await run(handle, 'table.splitTable');
    const rows = rowsPerTable(handle);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(['one', '1']);
    expect(rows[1]).toEqual(['two', '2', 'three', '3']);
  });

  it('leaves the model with two tables that know their own rows', async () => {
    const handle = await editorOf(splittable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 0).start });
    await run(handle, 'table.splitTable');

    const tables = handle.session?.model.body().tables() ?? [];
    expect(tables).toHaveLength(2);
    expect(tables[0]?.rows()).toHaveLength(1);
    expect(tables[1]?.rows()).toHaveLength(2);
  });

  it('is one undo entry', async () => {
    const handle = await editorOf(splittable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 0).start });
    const before = bodyXml(handle);

    await run(handle, 'table.splitTable');
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(2);
    await undo(handle);
    expect(bodyXml(handle)).toBe(before);
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(1);
  });

});

describe('sorting rows', () => {
  const sortable = (): string =>
    bodyOf(
      paragraphText('alpha'),
      '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="2000"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="1000"/></w:tblGrid>' +
        `<w:tr>${cell('Name')}${cell('Count')}</w:tr>` +
        `<w:tr>${cell('pear')}${cell('10')}</w:tr>` +
        `<w:tr>${cell('apple')}${cell('2')}</w:tr>` +
        `<w:tr>${cell('fig')}${cell('30')}</w:tr>` +
        '</w:tbl>',
      paragraphText('beta'),
    );

  const columnText = (handle: EditorHandle, column: number): readonly string[] => {
    const table = sessionOf(handle).model.body().tables()[0];
    if (table === undefined) throw new Error('no table');
    return table.rows().map((row) => row.cells()[column]?.logicalText ?? '');
  };

  it('leaves the header row in place and sorts the rest by the caret column', async () => {
    const handle = await editorOf(sortable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });

    await run(handle, 'table.sort', {});
    expect(columnText(handle, 0)).toEqual(['Name', 'apple', 'fig', 'pear']);
  });

  it('sorts descending and sorts a numeric column by value', async () => {
    const handle = await editorOf(sortable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 1, 1).start });

    await run(handle, 'table.sort', { column: 1, type: 'number', descending: true });
    expect(columnText(handle, 1)).toEqual(['Count', '30', '10', '2']);
  });

  it('sorts the header too when it is told there is none', async () => {
    const handle = await editorOf(sortable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });

    await run(handle, 'table.sort', { headerRow: false });
    expect(columnText(handle, 0)).toEqual(['apple', 'fig', 'Name', 'pear']);
  });

  it('is one undo entry and restores the original order', async () => {
    const handle = await editorOf(sortable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    const before = bodyXml(handle);

    await run(handle, 'table.sort', {});
    expect(bodyXml(handle)).not.toBe(before);
    await undo(handle);
    expect(bodyXml(handle)).toBe(before);
  });

  it('reports no change when the rows are already in that order', async () => {
    const handle = await editorOf(sortable());
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'table.sort', {});
    const sorted = bodyXml(handle);
    await run(handle, 'table.sort', {});
    expect(bodyXml(handle)).toBe(sorted);
  });

});

describe('a table inside a cell', () => {
  it('nests, edits and unwinds a table in a cell', async () => {
    const handle = await editorOf(FIXTURE);
    await run(handle, 'selection.setCaret', { pos: slotAt(handle, 0, 0).start });
    await run(handle, 'insert.table', { rows: 1, columns: 2 });
    const inner = slotAt(handle, 0, 0, 1);
    expect(textIn(handle, inner)).toBe('');
    expect(handle.selection.anchor).toBe(inner.start);

    await run(handle, 'edit.insertText', { text: 'nested' });
    expect(textIn(handle, slotAt(handle, 0, 0, 1))).toBe('nested');
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(2);

    await run(handle, 'table.insertRowsBelow');
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(4);
    await run(handle, 'table.deleteRow');
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(3);
    await run(handle, 'table.delete');
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(1);
    expect(sessionOf(handle).aligned).toBe(true);

    await undo(handle);
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(2);
    await undo(handle);
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(4);
    await undo(handle);
    expect(bodyXml(handle).match(/<w:tr>/g)).toHaveLength(3);
    expect(textIn(handle, slotAt(handle, 0, 0, 1))).toBe('nested');
    await undo(handle);
    expect(textIn(handle, slotAt(handle, 0, 0, 1))).toBe('');
    await undo(handle);
    expect(bodyXml(handle).match(/<w:tbl>/g)).toHaveLength(1);
    expect(documentText(handle)).toBe('alpha\na1\nb1\na2\nb2\nbeta');
    expect(canUndo(handle)).toBe(false);
  });
});

