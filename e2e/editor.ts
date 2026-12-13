import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export { expect };

interface Demo {
  readonly handle: {
    readonly layout: { readonly pages: readonly { readonly index: number }[] };
    readonly selection: { readonly anchor: number; readonly focus: number };
    readonly session: {
      slots(): readonly { readonly start: number; readonly textEnd: number; readonly story: string }[];
    };
    readonly document: { save(): Promise<Uint8Array> };
    readonly placeholders: {
      list(): readonly { readonly key: string; readonly known: boolean; readonly range: { readonly start: number; readonly end: number } }[];
      blocks(): readonly { readonly kind: string; readonly key: string }[];
      readonly settings: { readonly data: Record<string, unknown> };
    };
    look(): never;
    textOf(range: { start: number; end: number }): string;
    load(bytes: Uint8Array): Promise<void>;
    commands: {
      execute(id: string, args?: unknown): Promise<{ readonly status: string }>;
      list(): readonly { readonly id: string }[];
    };
  };
  blank(body?: string): Uint8Array;
  pdf(): Promise<Uint8Array>;
}

declare global {
  interface Window {
    docierDemo: Demo;
  }
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Caret extends Spot {
  readonly shown: boolean;
  readonly focused: boolean;
}

type Where = 'start' | 'middle' | 'end';

export const paragraph = (text: string, properties = ''): string =>
  `<w:p>${properties === '' ? '' : `<w:pPr>${properties}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

export const table = (rows: readonly (readonly string[])[], width = 3000): string =>
  `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${String(width * (rows[0]?.length ?? 1))}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${(rows[0] ?? [])
    .map(() => `<w:gridCol w:w="${String(width)}"/>`)
    .join('')}</w:tblGrid>${rows
    .map(
      (row) =>
        `<w:tr>${row.map((text) => `<w:tc><w:tcPr><w:tcW w:w="${String(width)}" w:type="dxa"/></w:tcPr>${paragraph(text)}</w:tc>`).join('')}</w:tr>`,
    )
    .join('')}</w:tbl>`;

export const LONG = Array.from(
  { length: 12 },
  () => 'The quick brown fox jumps over the lazy dog near the river bank.',
).join(' ');

export class Editor {
  readonly errors: string[] = [];

  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    page.on('pageerror', (error) => this.errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') this.errors.push(message.text());
    });
  }

  async open(body?: string, query = ''): Promise<this> {
    await this.page.goto(`/?blank&${query}`);
    await this.page.locator('html[data-ready]').waitFor({ state: 'attached' });
    if (body !== undefined) await this.load(body);
    await this.settle();
    return this;
  }

  async load(body: string): Promise<void> {
    await this.page.evaluate(async (xml) => {
      const { handle, blank } = window.docierDemo;
      await handle.load(blank(xml));
    }, body);
    await this.page.evaluate(() => (window.docierDemo.handle as unknown as { focus(): void }).focus());
    await this.settle();
  }

  async settle(ms = 70): Promise<void> {
    await this.page.waitForTimeout(ms);
  }

  private pressedAt = 0;

  private async apart(): Promise<void> {
    const left = this.pressedAt + 520 - Date.now();
    if (left > 0) await this.page.waitForTimeout(left);
    this.pressedAt = Date.now();
  }

  async type(text: string): Promise<void> {
    await this.page.keyboard.type(text);
    await this.settle();
  }

  async press(...keys: readonly string[]): Promise<void> {
    for (const key of keys) await this.page.keyboard.press(key);
    await this.settle();
  }

  async spot(text: string, nth = 0): Promise<Spot> {
    const found = await this.page.evaluate(
      ([wanted, index]) => {
        const root = document.querySelector('.docier-pages');
        if (root === null) return undefined;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let left = index;
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const { data } = node as Text;
          for (let at = data.indexOf(wanted); at >= 0; at = data.indexOf(wanted, at + 1)) {
            if (left-- > 0) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + wanted.length);
            const { x, y, width, height } = range.getBoundingClientRect();
            return { x, y, width, height };
          }
        }
        return undefined;
      },
      [text, nth] as const,
    );
    if (found === undefined) throw new Error(`"${text}" is not on the page`);
    return found;
  }

  async point(text: string, where: Where = 'middle', nth = 0): Promise<{ x: number; y: number }> {
    const box = await this.spot(text, nth);
    const x = where === 'start' ? box.x + 0.5 : where === 'end' ? box.x + box.width - 0.5 : box.x + box.width / 2;
    return { x, y: box.y + box.height / 2 };
  }

  async click(
    text: string,
    where: Where = 'middle',
    options: { nth?: number; count?: number; button?: 'right'; shift?: boolean } = {},
  ): Promise<void> {
    const { x, y } = await this.point(text, where, options.nth ?? 0);
    await this.apart();
    if (options.shift === true) await this.page.keyboard.down('Shift');
    await this.page.mouse.click(x, y, { clickCount: options.count ?? 1, button: options.button ?? 'left' });
    if (options.shift === true) await this.page.keyboard.up('Shift');
    await this.settle();
  }

  async drag(
    from: { x: number; y: number },
    to: { x: number; y: number },
    during?: () => Promise<void>,
  ): Promise<void> {
    await this.apart();
    await this.page.mouse.move(from.x, from.y);
    await this.page.mouse.down();
    await this.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
    await this.page.mouse.move(to.x, to.y, { steps: 5 });
    await this.settle();
    await during?.();
    await this.page.mouse.up();
    await this.settle();
  }

  caret(): Promise<Caret> {
    return this.page.evaluate(() => {
      const node = document.querySelector<HTMLElement>('.docier-caret');
      const box = node?.getBoundingClientRect();
      return {
        x: box?.x ?? 0,
        y: box?.y ?? 0,
        width: box?.width ?? 0,
        height: box?.height ?? 0,
        shown: node !== null && getComputedStyle(node).display !== 'none' && (box?.height ?? 0) > 0,
        focused: document.activeElement?.classList.contains('docier-input') ?? false,
      };
    });
  }

  paragraphs(): Promise<readonly string[]> {
    return this.page.evaluate(() => {
      const { handle } = window.docierDemo;
      return handle.session.slots().map((slot) => handle.textOf({ start: slot.start, end: slot.textEnd }));
    });
  }

  selected(): Promise<string> {
    return this.page.evaluate(() => {
      const { handle } = window.docierDemo;
      const { anchor, focus } = handle.selection;
      return handle.textOf({ start: Math.min(anchor, focus), end: Math.max(anchor, focus) });
    });
  }

  look<T>(path: string): Promise<T> {
    return this.page.evaluate(
      (at) =>
        at
          .split('.')
          .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], window.docierDemo.handle.look()),
      path,
    ) as Promise<T>;
  }

  pages(): Promise<number> {
    return this.page.evaluate(() => window.docierDemo.handle.layout.pages.length);
  }

  async run(command: string, args?: unknown): Promise<string> {
    const status = await this.page.evaluate(
      async ([id, input]) => (await window.docierDemo.handle.commands.execute(`docier.command.${id as string}`, input)).status,
      [command, args] as const,
    );
    await this.settle();
    return status;
  }

  tool(label: string): Locator {
    return this.page.locator(`.dx-toolbar [aria-label="${label}"]`);
  }

  context(label: string): Locator {
    return this.page.locator('.dx-float').getByRole('button', { name: label, exact: true });
  }

  async menu(...names: readonly string[]): Promise<void> {
    await this.page.locator('.dx-menu-button', { hasText: new RegExp(`^${names[0] ?? ''}$`) }).click();
    for (const name of names.slice(1)) await this.item(name).click();
    await this.settle(120);
  }

  item(name: string): Locator {
    return this.page.locator('.dx-menu-item').filter({ has: this.page.locator(`.dx-menu-text:text-is("${name}")`) });
  }

  panel(title?: string): Locator {
    return title === undefined
      ? this.page.locator('.dx-panel')
      : this.page.locator('.dx-panel').filter({ has: this.page.locator(`h2:text-is("${title}")`) });
  }

  field(label: string): Locator {
    return this.page
      .locator('.dx-panel .dx-field')
      .filter({ has: this.page.locator(`:scope > .dx-field-label:text-is("${label}")`) })
      .locator('input,textarea,.dx-select')
      .first();
  }

  async finish(button: 'Done' | 'Cancel'): Promise<void> {
    await this.page.locator(`.dx-panel-foot .dx-button-text:text-is("${button}")`).click();
    await this.settle(120);
  }

  async reopen(): Promise<void> {
    await this.page.evaluate(async () => {
      const { handle } = window.docierDemo;
      await handle.load(await handle.document.save());
    });
    await this.settle(120);
  }

  async saved(): Promise<Buffer> {
    const bytes = await this.page.evaluate(async () => [...(await window.docierDemo.handle.document.save())]);
    return Buffer.from(bytes);
  }

  async alive(): Promise<void> {
    const before = await this.page.evaluate(() => window.docierDemo.handle.layout.pages.length);
    const caret = await this.caret();
    expect(before).toBeGreaterThan(0);
    expect(caret.focused).toBe(true);
    expect(caret.shown).toBe(true);
  }
}

export const test = base.extend<{ editor: Editor }>({
  editor: async ({ page }, use) => {
    const editor = new Editor(page);
    await use(editor);
    expect(editor.errors).toEqual([]);
  },
});
