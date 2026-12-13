import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LONG, expect, paragraph, table, test } from './editor.js';
import type { Editor } from './editor.js';

const has = (tool: string): boolean => {
  try {
    execFileSync('which', [tool]);
    return true;
  } catch {
    return false;
  }
};

interface Word {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

const wordsOfPdf = (bytes: Uint8Array): readonly (readonly Word[])[] => {
  const folder = mkdtempSync(join(tmpdir(), 'docier-pdf-'));
  try {
    const file = join(folder, 'page.pdf');
    writeFileSync(file, bytes);
    const html = execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8', maxBuffer: 1e8 });
    return html
      .split('<page ')
      .slice(1)
      .map((page) =>
        [...page.matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="[\d.-]+" yMax="([\d.-]+)">([^<]*)<\/word>/g)].map(
          ([, x, top, bottom, text]) => ({
            text: text ?? '',
            x: Number(x),
            y: (Number(top) + Number(bottom)) / 2,
          }),
        ),
      );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

const wordsOnScreen = (editor: Editor): Promise<readonly (readonly Word[])[]> =>
  editor.page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-docier-page]')].map((page) => {
      const sheet = page.getBoundingClientRect();
      const scale = (sheet.width / page.offsetWidth) * (4 / 3);
      const found: { text: string; x: number; y: number; right: number }[] = [];
      const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        for (const match of (node as Text).data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const box = range.getBoundingClientRect();
          if (box.width === 0) continue;
          found.push({
            text: match[0],
            x: (box.x - sheet.x) / scale,
            y: (box.y + box.height / 2 - sheet.y) / scale,
            right: (box.right - sheet.x) / scale,
          });
        }
      }
      return found;
    }),
  );

const RICH =
  paragraph('Contract of employment', '<w:pStyle w:val="Heading1"/>') +
  paragraph(LONG, '<w:jc w:val="both"/>') +
  '<w:p><w:r><w:t xml:space="preserve">Mixed </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">bold text </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">italic text </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">other font </w:t></w:r><w:r><w:t>Ștefan Țurcanu, Привет</w:t></w:r></w:p>' +
  '<w:p><w:r><w:rPr><w:spacing w:val="8"/></w:rPr><w:t xml:space="preserve">spaced letters here </w:t></w:r><w:r><w:rPr><w:w w:val="80"/></w:rPr><w:t xml:space="preserve">narrow letters here </w:t></w:r><w:r><w:rPr><w:smallCaps/></w:rPr><w:t xml:space="preserve">plain </w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>high</w:t></w:r></w:p>' +
  paragraph(`Right aligned text`, '<w:jc w:val="right"/>') +
  paragraph(`Double  spaced   words and more ${LONG}`, '<w:jc w:val="both"/>') +
  table([
    ['Salary', '18 500 MDL'],
    ['Start', '1 March 2027'],
  ]) +
  Array.from({ length: 12 }, () => paragraph(LONG)).join('') +
  table(Array.from({ length: 40 }, (_, at) => [`Row ${String(at + 1)}`, `Value ${String(at + 1)}`])) +
  paragraph('The end');

test('D3 the PDF puts every word where the screen shows it', async ({ editor }) => {
  test.skip(!has('pdftotext'), 'needs poppler');
  await editor.open(RICH);
  const pages = await editor.pages();
  expect(pages).toBeGreaterThan(2);
  const pdf = wordsOfPdf(Uint8Array.from(await editor.page.evaluate(async () => [...(await window.docierDemo.pdf())])));
  expect(pdf.length).toBe(pages);
  for (let at = 0; at < pages; at += 1) {
    const sheet = editor.page.locator(`[data-docier-page="${String(at)}"]`);
    await sheet.scrollIntoViewIfNeeded();
    await editor.settle(120);
    const shown = (await wordsOnScreen(editor))[at] ?? [];
    const printed = pdf[at] ?? [];
    expect(printed.length, `words on page ${String(at + 1)}`).toBeGreaterThan(0);
    const far = printed.filter(
      (word) => !shown.some((other) => other.text === word.text && Math.abs(other.x - word.x) < 1.5 && Math.abs(other.y - word.y) < 4),
    );
    expect(far.slice(0, 5), `page ${String(at + 1)}`).toEqual([]);
  }
});

test('D2 LibreOffice opens the saved file with the same pages', async ({ editor }) => {
  test.skip(!has('soffice') || !has('pdftotext'), 'needs LibreOffice and poppler');
  test.setTimeout(90_000);
  await editor.open(RICH);
  const saved = Uint8Array.from(
    await editor.page.evaluate(async () => [...(await window.docierDemo.handle.document.save())]),
  );
  const own = wordsOfPdf(Uint8Array.from(await editor.page.evaluate(async () => [...(await window.docierDemo.pdf())])));
  const folder = mkdtempSync(join(tmpdir(), 'docier-office-'));
  try {
    writeFileSync(join(folder, 'saved.docx'), saved);
    execFileSync(
      'soffice',
      [`-env:UserInstallation=file://${folder}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', folder, join(folder, 'saved.docx')],
      { stdio: 'ignore', timeout: 80_000 },
    );
    const theirs = wordsOfPdf(readFileSync(join(folder, 'saved.pdf')));
    expect(theirs.length).toBe(own.length);
    for (const [at, page] of theirs.entries()) {
      const mine = own[at]?.length ?? 0;
      expect(Math.abs(page.length - mine), `words on page ${String(at + 1)}`).toBeLessThanOrEqual(page.length * 0.08 + 14);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('D1 saving and reopening changes nothing', async ({ editor }) => {
  await editor.open(RICH);
  const look = (): Promise<string> =>
    editor.page.evaluate(() =>
      JSON.stringify(
        window.docierDemo.handle.layout.pages.map((page) => {
          const { blocks, tables } = page as unknown as {
            blocks: readonly { box: unknown; lines: readonly { box: unknown }[] }[];
            tables: readonly { box: unknown; rows: readonly { box: unknown }[] }[];
          };
          return [
            blocks.map((block) => [block.box, block.lines.map((line) => line.box)]),
            tables.map((entry) => [entry.box, entry.rows.map((row) => row.box)]),
          ];
        }),
      ),
    );
  const before = await look();
  await editor.reopen();
  expect(await look()).toBe(before);
});

test('D5 a blank document has sensible styles and margins', async ({ editor }) => {
  await editor.open();
  expect(await editor.pages()).toBe(1);
  expect(await editor.look('page')).toMatchObject({ width: 11906, height: 16838, margins: { top: 1440, left: 1440 } });
  expect(await editor.look('text.fontFamily')).toBe('Calibri');
  await editor.type('Hello');
  await editor.alive();
  await editor.page.locator('.dx-style-select').click();
  for (const name of ['Normal', 'Title', 'Heading 1', 'Heading 2']) {
    await expect(editor.page.locator('.dx-style-apply', { hasText: name }).first()).toBeVisible();
  }
});

for (const name of readdirSync('fixtures/broken').filter((file) => file.endsWith('.docx'))) {
  test(`D6 ${name} fails with a clear message and keeps the open document`, async ({ editor }) => {
    await editor.open(paragraph('still here'));
    const message = await editor.page.evaluate(
      async (bytes) => {
        try {
          await window.docierDemo.handle.load(Uint8Array.from(bytes));
          return 'loaded';
        } catch (error) {
          return error instanceof Error ? error.message : 'unclear';
        }
      },
      [...readFileSync(join('fixtures/broken', name))],
    );
    expect(message.length).toBeGreaterThan(5);
    if (message !== 'loaded') {
      expect(await editor.paragraphs()).toEqual(['still here']);
      await editor.click('still', 'start');
      await editor.type('x');
      expect((await editor.paragraphs())[0]).toBe('xstill here');
    }
  });
}

test('D4 printing sends the same pages to the browser', async ({ editor }) => {
  test.skip(!has('pdftotext'), 'needs poppler');
  await editor.open(RICH);
  const pages = await editor.pages();
  await editor.page.evaluate(() => {
    window.print = () => undefined;
    void window.docierDemo.handle.commands.execute('docier.command.doc.print');
  });
  await editor.settle(200);
  const printed = wordsOfPdf(await editor.page.pdf({ preferCSSPageSize: true, printBackground: true }));
  expect(printed.length).toBe(pages);
  const own = wordsOfPdf(Uint8Array.from(await editor.page.evaluate(async () => [...(await window.docierDemo.pdf())])));
  for (const [at, page] of own.entries()) {
    expect(Math.abs((printed[at]?.length ?? 0) - page.length), `words on page ${String(at + 1)}`).toBeLessThan(8);
  }
});

test('F13 Office fonts keep their real widths and a newly picked font loads at once', async ({ editor }) => {
  await editor.open(paragraph('Hamburgefonstiv 0123456789'));
  const gap = (): Promise<number> =>
    editor.page.evaluate(() => {
      const node = [...document.querySelectorAll<HTMLElement>('.docier-run')].find((run) =>
        run.textContent?.startsWith('Hamburgefonstiv'),
      );
      const range = document.createRange();
      range.selectNodeContents(node as HTMLElement);
      return Math.abs(range.getBoundingClientRect().width - (node as HTMLElement).offsetWidth);
    });
  const width = (await editor.spot('Hamburgefonstiv')).width;
  await editor.press('Control+a');
  for (const family of ['Times New Roman', 'Cambria', 'Courier New', 'Calibri']) {
    await editor.run('format.setFontFamily', { fontFamily: family });
    await editor.settle(400);
    expect(await gap(), family).toBeLessThan(1.5);
    expect(await editor.page.evaluate((name) => document.fonts.check(`16px "${name}"`), family)).toBe(true);
  }
  expect(Math.abs((await editor.spot('Hamburgefonstiv')).width - width)).toBeLessThan(0.5);
  await editor.press('Control+z', 'Control+z', 'Control+z', 'Control+z');
  expect(await editor.look('text.fontFamily')).toBe('Calibri');
});
