import { LONG, expect, paragraph, table, test } from './editor.js';
import type { Editor } from './editor.js';

const RUNS = Number(process.env['SOAK_RUNS'] ?? 4);
const STEPS = Number(process.env['SOAK_STEPS'] ?? 150);

const BODY = [
  paragraph('Employment contract', '<w:pStyle w:val="Heading1"/>'),
  paragraph(LONG),
  table([
    ['Name', 'Role'],
    ['Maria', 'Nurse'],
    ['Ion', 'Driver'],
  ]),
  paragraph(LONG),
  paragraph('Signature'),
].join('');

const randomOf = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

const KEYS = [
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Control+ArrowLeft', 'Control+ArrowRight',
  'Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowDown', 'Shift+ArrowUp', 'Control+Shift+ArrowRight', 'Shift+End',
  'Enter', 'Enter', 'Shift+Enter', 'Control+Enter', 'Backspace', 'Backspace', 'Delete', 'Control+Backspace', 'Tab', 'Shift+Tab',
  'Control+b', 'Control+i', 'Control+u', 'Control+Shift+l', 'Control+Shift+e', 'Control+Shift+7', 'Control+Shift+8',
  'Control+Alt+1', 'Control+Alt+0', 'Control+]', 'Control+[', 'Control+z', 'Control+z', 'Control+y', 'Control+c', 'Control+x', 'Control+v',
  'Control+Home', 'Control+End', 'Control+a', 'PageDown', 'PageUp',
] as const;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

const COMMANDS: readonly (readonly [string, unknown?])[] = [
  ['insert.table', { rows: 2, columns: 3 }],
  ['insert.table', { rows: 3, columns: 2 }],
  ['table.insertRowsBelow'],
  ['table.insertRowsAbove'],
  ['table.insertColumnsRight'],
  ['table.deleteRow'],
  ['table.deleteColumn'],
  ['table.mergeCells'],
  ['table.splitCells', { rows: 1, columns: 2 }],
  ['table.splitTable'],
  ['format.growFont'],
  ['format.changeCase', { mode: 'upper' }],
  ['insert.horizontalLine'],
  ['insert.sectionBreak', { type: 'nextPage' }],
  ['insert.pageNumbers', { position: 'footer', alignment: 'center' }],
  ['doc.setOrientation', { orientation: 'landscape' }],
  ['doc.setOrientation', { orientation: 'portrait' }],
  ['doc.setColumns', { count: 2 }],
  ['doc.setColumns', { count: 1 }],
  ['numbering.multilevel'],
  ['object.insertImage', { image: true }],
  ['object.insertImage', { image: true }],
  ['object.setWrap', { wrap: 'square' }],
  ['placeholder.insert', { key: 'first_name' }],
  ['placeholder.insert', { key: 'salary' }],
  ['placeholder.repeat', { key: 'children' }],
  ['placeholder.condition', { key: 'is_remote' }],
];

interface Step {
  readonly name: string;
  readonly act: () => Promise<void>;
}

const stepOf = (editor: Editor, random: () => number): Step => {
  const { keyboard, mouse } = editor.page;
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  const kind = random();
  if (kind < 0.35) {
    const text = pick(['word ', 'ăîșț ', 'Ж ', 'a', '. ', '18 500 ']);
    return { name: `type ${JSON.stringify(text)}`, act: () => keyboard.type(text) };
  }
  if (kind < 0.75) {
    const key = pick(KEYS);
    return { name: `press ${key}`, act: () => keyboard.press(key) };
  }
  if (kind < 0.9) {
    const [x, y, dx, dy] = [380 + random() * 560, 170 + random() * 600, random() * 300 - 150, random() * 160 - 80];
    if (kind < 0.84) return { name: `click ${x.toFixed(0)},${y.toFixed(0)}`, act: () => mouse.click(x, y) };
    return {
      name: `drag ${x.toFixed(0)},${y.toFixed(0)} by ${dx.toFixed(0)},${dy.toFixed(0)}`,
      act: async () => {
        await mouse.move(x, y);
        await mouse.down();
        await mouse.move(x + dx, y + dy, { steps: 4 });
        await mouse.up();
      },
    };
  }
  const [id, args] = pick(COMMANDS);
  return {
    name: `run ${id} ${JSON.stringify(args ?? '')}`,
    act: async () => {
      await editor.page.evaluate(
        ([command, input, png]) => {
          const { commands } = window.docierDemo.handle;
          const full = `docier.command.${command}`;
          if (!commands.list().some((entry) => entry.id === full)) throw new Error(`there is no ${full}`);
          const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
          const image = (input as { image?: boolean } | undefined)?.image === true;
          return commands.execute(full, image ? { bytes, contentType: 'image/png', extension: 'png', width: 2400, height: 1500 } : input);
        },
        [id, args, PNG] as const,
      );
    },
  };
};

const stateOf = (editor: Editor): Promise<string> =>
  editor.page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { handle } = window.docierDemo;
    const { anchor, focus } = handle.selection;
    const caret = document.querySelector<HTMLElement>('.docier-caret');
    const shown = caret !== null && getComputedStyle(caret).display !== 'none' && caret.getBoundingClientRect().height > 0;
    const chosen = (handle.look() as { picture?: unknown }).picture !== undefined;
    const focused = document.activeElement?.classList.contains('docier-input') === true;
    const slots = handle.session.slots();
    const end = Math.max(...slots.map((slot) => slot.textEnd));
    const problems = [
      focused ? '' : `focus is on ${String(document.activeElement?.className)}`,
      anchor !== focus || shown || chosen ? '' : 'the caret is not shown',
      anchor >= 0 && focus >= 0 && anchor <= end + 1 && focus <= end + 1 ? '' : 'the selection is outside the document',
      handle.layout.pages.length > 0 ? '' : 'no pages',
    ];
    return problems.filter((entry) => entry !== '').join('; ');
  });

const boxesOf = (editor: Editor): Promise<string> =>
  editor.page.evaluate(() =>
    window.docierDemo.handle.layout.pages
      .map((page) => {
        const { blocks, tables } = page as unknown as {
          blocks: readonly { box: unknown; lines: readonly { box: unknown }[] }[];
          tables: readonly { box: unknown; rows: readonly { box: unknown }[] }[];
        };
        return [
          ...blocks.map((block) => JSON.stringify([block.box, block.lines.map((line) => line.box)])),
          ...tables.map((entry) => JSON.stringify([entry.box, entry.rows.map((row) => row.box)])),
        ].join('\n');
      })
      .join('\n---\n'),
  );

const bodyOf = (editor: Editor): Promise<string> =>
  editor.page.evaluate(() => {
    const { handle } = window.docierDemo;
    return handle.session.slots().map((slot) => `${slot.story}|${handle.textOf({ start: slot.start, end: slot.textEnd })}`).join('\n');
  });

const play = async (editor: Editor, seed: number, steps: number, check: boolean): Promise<readonly string[]> => {
  const random = randomOf(seed);
  const log: string[] = [];
  for (let at = 0; at < steps; at += 1) {
    const step = stepOf(editor, random);
    log.push(step.name);
    await step.act();
    if (!check) continue;
    const problem = await stateOf(editor);
    const wrong = [problem, ...editor.errors].filter((entry) => entry !== '').join('; ');
    expect(wrong, `seed ${String(seed)} step ${String(at)} after:\n${log.slice(-6).join('\n')}`).toBe('');
  }
  return log;
};

for (let run = 1; run <= RUNS; run += 1) {
  const seed = Number(process.env['SOAK_SEED'] ?? 0) + run;
  test(`soak ${String(seed)}: random work never breaks the editor`, async ({ editor }) => {
    test.setTimeout(60_000 + STEPS * 250);
    await editor.open(BODY, 'template');
    const before = await bodyOf(editor);
    const beforeBoxes = await boxesOf(editor);
    const log = await play(editor, seed, STEPS, true);
    const after = await bodyOf(editor);
    const boxes = await boxesOf(editor);
    const undone = await editor.page.evaluate(async () => {
      const { commands } = window.docierDemo.handle;
      let count = 0;
      while ((await commands.execute('docier.command.history.undo')).status === 'ok') count += 1;
      return count;
    });
    if (undone < 200) {
      expect(await bodyOf(editor), log.slice(-3).join(' · ')).toBe(before);
      expect(await boxesOf(editor)).toBe(beforeBoxes);
    }
    await editor.page.evaluate(async (count) => {
      for (let at = 0; at < count; at += 1) await window.docierDemo.handle.commands.execute('docier.command.history.redo');
    }, undone);
    expect(await bodyOf(editor)).toBe(after);
    expect(await boxesOf(editor)).toBe(boxes);
    await editor.reopen();
    expect(await bodyOf(editor)).toBe(after);
    expect(await boxesOf(editor)).toBe(boxes);
  });
}

test('the same work always saves the same file', async ({ editor }) => {
  test.setTimeout(90_000);
  const files: Buffer[] = [];
  for (let round = 0; round < 2; round += 1) {
    await editor.open(BODY, 'template');
    await play(editor, 77, 120, false);
    files.push(await editor.saved());
  }
  expect(files[1]?.equals(files[0] ?? Buffer.alloc(0))).toBe(true);
});
