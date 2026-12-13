import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import { createWElement, setElementText, setWAttr } from '../../model/index.js';
import { buildTextBoxDrawing } from '../../ooxml/drawing.js';
import { twip, twipToEmu } from '../../units/index.js';
import {
  appendRun,
  giveProperties,
  insertContainerAt,
  insertRunChildAt,
  openedCaret,
} from './content.js';
import { nextDocPrId } from '../picture/target.js';
import { docPos } from '../../layout/index.js';
import { caretSelection } from '../selection.js';
import { areaCommand, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

const NOT_ALIGNED: LocalizedString =
  'This document lays out in a way the editing layer cannot map onto paragraphs, so this command is unavailable';

export interface SymbolArgs {
  readonly char?: string | undefined;
  readonly codePoint?: number | undefined;
  readonly font?: string | undefined;
}

export interface FieldArgs {
  readonly instruction?: string | undefined;
  readonly format?: string | undefined;
}

const moveCaretBy = (host: AreaHost, length: number): void => {
  const at = docPos(host.selection.focus + length);
  host.setSelection(caretSelection(at, 'downstream', host.selection.page), 'input');
};

export const hexOf = (args: SymbolArgs): string | undefined => {
  const point =
    args.codePoint ??
    (args.char === undefined || args.char === '' ? undefined : args.char.codePointAt(0));
  if (point === undefined || !Number.isFinite(point) || point < 0) return undefined;
  return point.toString(16).toUpperCase().padStart(4, '0');
};

const symbolSpec: AreaSpec<SymbolArgs> = {
  id: 'docier.command.insert.symbol',
  label: 'Symbol',
  category: 'insert',
  permissions: ['insert'],
  enabledIn: (_host, args) => hexOf(args ?? {}) !== undefined,
  reason: () => 'This control needs a symbol to insert',
  run: (active, args) => {
    const hex = hexOf(args);
    if (hex === undefined) return false;
    return writingAt(active, () => {
      const target = openedCaret(active);
      if (target === undefined) return false;
      const text = args.font === undefined ? String.fromCodePoint(Number.parseInt(hex, 16)) : '';
      const placed = insertRunChildAt(
        active.session.model,
        target.slot.element,
        target.offset,
        (run) => {
          const element = createWElement(run, args.font === undefined ? 't' : 'sym');
          if (args.font === undefined) setElementText(element, text);
          else {
            setWAttr(element, 'font', args.font);
            setWAttr(element, 'char', hex);
          }
          run.children.push(element);
        },
      );
      if (placed) moveCaretBy(active, Math.max(1, text.length));
      return placed;
    });
  },
};

const twoDigits = (value: number): string => String(value).padStart(2, '0');

const resultOf = (instruction: string): string => {
  const now = new Date();
  if (instruction.startsWith('DATE')) {
    return `${twoDigits(now.getDate())}.${twoDigits(now.getMonth() + 1)}.${String(now.getFullYear())}`;
  }
  if (instruction.startsWith('TIME')) return `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`;
  return '1';
};

const FIELD_FORMATS: Readonly<Record<string, string>> = { DATE: 'dd.MM.yyyy', TIME: 'HH:mm' };

const fieldSpec = (id: string, label: string, instruction: string): AreaSpec<FieldArgs> => ({
  id,
  label,
  category: 'insert',
  permissions: ['insert'],
  run: (active, args) =>
    writingAt(active, () => {
      const target = openedCaret(active);
      if (target === undefined) return false;
      const format = args?.format ?? FIELD_FORMATS[instruction];
      const code =
        args?.instruction ??
        (format === undefined || format === '' ? instruction : `${instruction} \\@ "${format}"`);
      const result = resultOf(instruction);
      const placed = insertContainerAt(
        active.session.model,
        target.slot.element,
        target.offset,
        'fldSimple',
        (container, properties) => {
          setWAttr(container, 'instr', code);
          giveProperties(appendRun(container, result), properties);
        },
      );
      if (placed !== undefined) moveCaretBy(active, result.length);
      return placed !== undefined;
    }),
});

export interface TextBoxArgs {
  readonly text?: string | undefined;
  readonly widthTwips?: number | undefined;
  readonly heightTwips?: number | undefined;
  readonly name?: string | undefined;
}

const DEFAULT_TEXT_BOX = { width: 3600, height: 1440 } as const;

const textBoxSpec: AreaSpec<TextBoxArgs> = {
  id: 'docier.command.insert.textBox',
  label: 'Text box',
  category: 'insert',
  permissions: ['insert'],
  enabledIn: (host) =>
    host.session.aligned && host.session.index.storyAt(host.selection.focus)?.kind === 'body',
  reason: (host) =>
    host.session.aligned ? 'Place the caret in the body to insert a text box' : NOT_ALIGNED,
  run: (host, args) => {
    const target = host.session.resolve(host.selection.focus);
    if (target === undefined) return false;
    const width = Math.max(720, Math.floor(args?.widthTwips ?? DEFAULT_TEXT_BOX.width));
    const height = Math.max(720, Math.floor(args?.heightTwips ?? DEFAULT_TEXT_BOX.height));
    const name = args?.name ?? 'Text Box';
    const drawing = buildTextBoxDrawing({
      cx: twipToEmu(twip(width)),
      cy: twipToEmu(twip(height)),
      docPrId: nextDocPrId(host.session.model),
      name,
      text: args?.text ?? '',
    });
    const changed = writingAt(host, () =>
      insertRunChildAt(host.session.model, target.slot.element, target.offset, (run) => {
        run.children.push(drawing);
        drawing.parent = run;
      }),
    );
    if (!changed) return false;
    host.session.model.context.forgetSubtree(target.slot.element);
    return true;
  },
};

export const FIELD_INSERTS: readonly { readonly id: string; readonly label: string; readonly instruction: string }[] = [
  { id: 'docier.command.insert.pageNumber', label: 'Page number', instruction: 'PAGE' },
  { id: 'docier.command.insert.pageCount', label: 'Page count', instruction: 'NUMPAGES' },
  { id: 'docier.command.insert.sectionNumber', label: 'Section number', instruction: 'SECTION' },
  { id: 'docier.command.insert.sectionPageCount', label: 'Section page count', instruction: 'SECTIONPAGES' },
  { id: 'docier.command.insert.dateTime', label: 'Date and time', instruction: 'DATE' },
  { id: 'docier.command.insert.time', label: 'Time', instruction: 'TIME' },
];

export const insertCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<SymbolArgs>(host, symbolSpec),
  ...FIELD_INSERTS.map((field) =>
    areaCommand<FieldArgs>(host, fieldSpec(field.id, field.label, field.instruction)),
  ),
  areaCommand<TextBoxArgs>(host, textBoxSpec),
];
