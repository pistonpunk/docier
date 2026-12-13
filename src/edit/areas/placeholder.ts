import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import type { DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import { parsedControl } from '../../tokens/controls.js';
import { insertToken, renameControl } from '../../tokens/insert.js';
import { isValidTokenKey } from '../../tokens/keys.js';
import type { PlaceholderFormat } from '../../tokens/present.js';
import { formatText } from '../../tokens/present.js';
import type { TokenKind } from '../../tokens/types.js';
import { removeBlock, blockAround, blockControl, wrapSelection } from '../placeholders/blocks.js';
import type { BlockKind } from '../placeholders/blocks.js';
import type { PlaceholderBook } from '../placeholders/book.js';
import { chipAt, placeholdersOf } from '../placeholders/list.js';
import type { Placeholder } from '../placeholders/list.js';
import { caretSelection, rangeAsDocRange, selectionOf } from '../selection.js';
import { openedCaret } from './content.js';
import { areaCommand, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

const NEEDS_KEY: LocalizedString = 'Choose a placeholder';
const NO_CHIP: LocalizedString = 'Select a placeholder first';
const NO_BLOCK: LocalizedString = 'Place the caret in a repeated or conditional part first';
const NONE_LEFT: LocalizedString = 'There are no other placeholders';

export interface InsertPlaceholderArgs {
  readonly key?: string | undefined;
  readonly replace?: DocRange | undefined;
}

export interface KeyArgs {
  readonly key?: string | undefined;
}

export interface BlockArgs extends KeyArgs {
  readonly id?: number | undefined;
}

export interface StepArgs {
  readonly missing?: boolean | undefined;
}

const hasKey = (_host: AreaHost, args: KeyArgs | undefined): boolean =>
  args?.key !== undefined && isValidTokenKey(args.key);

const kindFor = (book: PlaceholderBook, key: string): TokenKind => {
  const entry = book.entryOf(key);
  return entry?.kind === 'image' || entry?.type === 'image' ? 'image' : 'field';
};

const renameSelected = (host: AreaHost, key: string): boolean => {
  const chip = chipAt(host.session, host.selection);
  if (chip === undefined) return false;
  const book = host.placeholders;
  const kind = kindFor(book, key);
  const format = kind === chip.parsed.kind ? chip.parsed.format : undefined;
  return renameControl(chip.control, { kind, key, label: book.nameOf(key), format });
};

const insertSpec: AreaSpec<InsertPlaceholderArgs> = {
  id: 'docier.command.placeholder.insert',
  label: 'Insert placeholder',
  category: 'placeholder',
  permissions: ['insertToken'],
  enabledIn: hasKey,
  reason: () => NEEDS_KEY,
  run: (host, args) => {
    const { key } = args;
    if (key === undefined) return false;
    return writingAt(host, () => {
      if (args.replace === undefined && renameSelected(host, key)) return true;
      const target = openedCaret(host, args.replace);
      if (target === undefined) return false;
      const name = host.placeholders.nameOf(key);
      const created = insertToken({
        model: host.session.model,
        paragraph: target.slot.element,
        offset: target.offset,
        key,
        kind: kindFor(host.placeholders, key),
        label: name,
      });
      if (created === undefined) return false;
      const end = docPos(target.slot.start + target.offset + name.length);
      host.setSelection(caretSelection(end, 'downstream', host.selection.page), 'input');
      return true;
    });
  },
};

const replaceSpec: AreaSpec<KeyArgs> = {
  id: 'docier.command.placeholder.replace',
  label: 'Replace placeholder',
  category: 'placeholder',
  permissions: ['editToken'],
  enabledIn: (host, args) => hasKey(host, args) && chipAt(host.session, host.selection) !== undefined,
  reason: () => NO_CHIP,
  run: (host, args) =>
    args.key !== undefined && writingAt(host, () => renameSelected(host, args.key ?? '')),
};

const formatSpec: AreaSpec<PlaceholderFormat> = {
  id: 'docier.command.placeholder.setFormat',
  label: 'Placeholder format',
  category: 'placeholder',
  permissions: ['editToken'],
  enabledIn: (host) => chipAt(host.session, host.selection) !== undefined,
  reason: () => NO_CHIP,
  run: (host, args) => {
    const chip = chipAt(host.session, host.selection);
    if (chip === undefined) return false;
    const { kind, key } = chip.parsed;
    const label = host.placeholders.nameOf(key);
    return writingAt(host, () =>
      renameControl(chip.control, { kind, key, label, format: formatText(args) }),
    );
  },
};

const stepSpec = (direction: 1 | -1): AreaSpec<StepArgs> => {
  const targets = (host: AreaHost, args: StepArgs | undefined): readonly Placeholder[] =>
    placeholdersOf(host.session, host.placeholders).filter(
      (entry) => args?.missing !== true || !entry.filled || !entry.known,
    );
  return {
    id: `docier.command.placeholder.${direction === 1 ? 'next' : 'previous'}`,
    label: direction === 1 ? 'Next placeholder' : 'Previous placeholder',
    category: 'placeholder',
    layer: 'chrome',
    chrome: true,
    undoable: false,
    enabledIn: (host, args) => targets(host, args).length > 0,
    reason: () => NONE_LEFT,
    run: (host, args) => {
      const all = targets(host, args);
      const { start, end } = rangeAsDocRange(host.selection);
      const next =
        direction === 1
          ? (all.find((entry) => entry.range.start >= end) ?? all[0])
          : (all.filter((entry) => entry.range.end <= start).at(-1) ?? all.at(-1));
      if (next === undefined) return false;
      host.setSelection(selectionOf(next.range.start, next.range.end), 'set');
      return true;
    },
  };
};

const blockSpec = (kind: BlockKind): AreaSpec<KeyArgs> => ({
  id: `docier.command.placeholder.${kind === 'loop' ? 'repeat' : 'condition'}`,
  label: kind === 'loop' ? 'Repeat for each' : 'Show only when',
  category: 'placeholder',
  permissions: ['insertToken'],
  enabledIn: hasKey,
  reason: () => NEEDS_KEY,
  run: (host, args) => {
    const { key } = args;
    if (key === undefined) return false;
    return writingAt(host, () => {
      const name = host.placeholders.nameOf(key);
      return wrapSelection(host.session, host.selection, { kind, key, name }) !== undefined;
    });
  },
});

const blockIdOf = (host: AreaHost, args: BlockArgs | undefined): number | undefined =>
  args?.id ?? blockAround(host.session, host.selection);

const setBlockSpec: AreaSpec<BlockArgs> = {
  id: 'docier.command.placeholder.setBlock',
  label: 'Change repeated or conditional part',
  category: 'placeholder',
  permissions: ['editToken'],
  enabledIn: (host, args) => hasKey(host, args) && blockIdOf(host, args) !== undefined,
  reason: () => NO_BLOCK,
  run: (host, args) => {
    const id = blockIdOf(host, args);
    const control = id === undefined ? undefined : blockControl(host.session, id);
    const kind = control === undefined ? undefined : parsedControl(control)?.kind;
    const { key } = args;
    if (control === undefined || kind === undefined || key === undefined) return false;
    return writingAt(host, () =>
      renameControl(control, { kind, key, label: host.placeholders.nameOf(key) }),
    );
  },
};

const removeBlockSpec: AreaSpec<BlockArgs> = {
  id: 'docier.command.placeholder.removeBlock',
  label: 'Remove repeat or condition',
  category: 'placeholder',
  permissions: ['editToken'],
  enabledIn: (host, args) => blockIdOf(host, args) !== undefined,
  reason: () => NO_BLOCK,
  run: (host, args) => {
    const id = blockIdOf(host, args);
    return id !== undefined && writingAt(host, () => removeBlock(host.session, id));
  },
};

export const placeholderCommands = (
  host: AreaHost,
): readonly CommandDefinition<never, void>[] => [
  areaCommand<InsertPlaceholderArgs>(host, insertSpec),
  areaCommand<KeyArgs>(host, replaceSpec),
  areaCommand<PlaceholderFormat>(host, formatSpec),
  areaCommand<StepArgs>(host, stepSpec(1)),
  areaCommand<StepArgs>(host, stepSpec(-1)),
  areaCommand<KeyArgs>(host, blockSpec('loop')),
  areaCommand<KeyArgs>(host, blockSpec('if')),
  areaCommand<BlockArgs>(host, setBlockSpec),
  areaCommand<BlockArgs>(host, removeBlockSpec),
];
