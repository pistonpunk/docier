import { NOOP } from '../../api/constants.js';
import type {
  CommandDefinition,
  CommandRegistry,
  Disposable,
  DocierErrorCode,
  LocalizedString,
} from '../../api/types.js';
import type { DocPos, DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import type { DocumentModel } from '../../model/index.js';
import type { AreaHost, AreaSpec } from '../areas/support.js';
import { areaCommand, installAll, writingAt } from '../areas/support.js';
import { imageArgsOf } from '../image-file.js';
import { clearObjectSelection, findObjectBox, objectSelectionOf, objectsInPage, selectObject } from '../objects.js';
import { removeSelected } from '../removal.js';
import { cellBlockOf, scopeOf } from '../scope.js';
import type { EditSelection } from '../selection.js';
import { caretSelection, isCollapsed, rangeAsDocRange, selectionOf } from '../selection.js';
import type { EditSession } from '../session.js';
import type { TableTarget } from '../table/target.js';
import { fixWidths, gridFor, roomFor, selectCells, tableTargetOf } from '../table/target.js';
import { totalWidth } from '../table/grid.js';
import { plainText, sliceHtml } from './export.js';
import { sliceOfHtml } from './import.js';
import type { Placed } from './insert.js';
import { fillCells, insertSlice } from './insert.js';
import type { Slice } from './slice.js';
import { isTable, sliceOfCells, sliceOfRange, sliceOfText } from './slice.js';
import type { Clip, ClipboardBuffer, ClipboardDataLike } from './transfer.js';
import {
  canReadSystem,
  isEmptyClip,
  readClip,
  readSystemClip,
  writeClip,
  writeSystemClip,
} from './transfer.js';

export interface ClipboardCommandHost extends AreaHost {
  readonly buffer: ClipboardBuffer;
  announceCopied(flavours: readonly string[]): void;
  announceBlocked(id: string, code: DocierErrorCode, reason: LocalizedString): void;
}

export interface CopyArgs {
  readonly data?: ClipboardDataLike | undefined;
}

export interface PasteArgs {
  readonly data?: ClipboardDataLike | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  readonly at?: DocPos | undefined;
}

export interface MoveRangeArgs {
  readonly from?: DocRange | undefined;
  readonly to?: DocPos | undefined;
  readonly copy?: boolean | undefined;
}

const SELECT_FIRST: LocalizedString = 'Select something first';
const NOTHING_TO_PASTE: LocalizedString = 'There is nothing to paste';
const NOWHERE_TO_MOVE: LocalizedString = 'Drop the selection somewhere outside itself';

const names = new WeakMap<DocumentModel, string>();

const nameOf = (model: DocumentModel): string => {
  const known = names.get(model);
  if (known !== undefined) return known;
  const name = Math.random().toString(36).slice(2) + Date.now().toString(36);
  names.set(model, name);
  return name;
};

export const sliceOfSelection = (
  session: EditSession,
  selection: EditSelection,
): Slice | undefined => {
  const block = cellBlockOf(session, selection);
  const slice =
    block === undefined
      ? sliceOfRange(session, rangeAsDocRange(selection))
      : sliceOfCells(session, block);
  return slice === undefined ? undefined : { ...slice, source: nameOf(session.model) };
};

const chosenIn = (host: AreaHost): EditSelection => {
  const id = isCollapsed(host.selection) ? objectSelectionOf(host.session) : undefined;
  const picture = id === undefined ? undefined : findObjectBox(host.session, id);
  return picture === undefined ? host.selection : selectionOf(picture.range.start, picture.range.end);
};

const copy = (host: ClipboardCommandHost, data: ClipboardDataLike | undefined): boolean => {
  const slice = sliceOfSelection(host.session, chosenIn(host));
  if (slice === undefined) return false;
  const clip: Clip = {
    slice,
    html: sliceHtml(host.session.model, slice),
    text: plainText(slice.blocks),
  };
  host.buffer.clip = clip;
  if (data === undefined) void writeSystemClip(clip);
  else writeClip(data, clip);
  host.announceCopied(['slice', 'html', 'plain']);
  return true;
};

const copySpec = (host: ClipboardCommandHost): AreaSpec<CopyArgs | undefined> => ({
  id: 'docier.command.clipboard.copy',
  label: 'Copy',
  category: 'clipboard',
  code: 'EMPTY_SELECTION',
  layer: 'chrome',
  chrome: true,
  undoable: false,
  enabledIn: () => !isCollapsed(chosenIn(host)),
  reason: () => SELECT_FIRST,
  run: (_host, args) => copy(host, args?.data),
});

const removing = (
  host: AreaHost,
  mode: 'content' | 'structure',
  selection: EditSelection = host.selection,
): DocPos | undefined => {
  let at: DocPos | undefined;
  writingAt(host, () => {
    at = removeSelected(host.session, selection, mode);
    return at !== undefined;
  });
  if (at !== undefined) host.session.relayout();
  return at === undefined ? undefined : host.session.index.clamp(at);
};

const cutSpec = (host: ClipboardCommandHost): AreaSpec<CopyArgs | undefined> => ({
  id: 'docier.command.clipboard.cut',
  label: 'Cut',
  category: 'clipboard',
  code: 'EMPTY_SELECTION',
  permissions: ['paste'],
  enabledIn: () => !isCollapsed(chosenIn(host)),
  reason: () => SELECT_FIRST,
  run: (_host, args) => {
    if (!copy(host, args?.data)) return false;
    const at = removing(host, 'structure', chosenIn(host));
    clearObjectSelection(host.session);
    if (at === undefined) return false;
    host.setSelection(caretSelection(at, 'downstream'), 'input');
    return true;
  },
});

const sliceOfClip = (clip: Clip, plain: boolean): Slice | undefined => {
  if (!plain) {
    if (clip.slice !== undefined) return clip.slice;
    const rich = clip.html === undefined ? undefined : sliceOfHtml(clip.html);
    if (rich !== undefined) return rich;
  }
  if (clip.text !== undefined) return sliceOfText(clip.text);
  const rich = clip.html === undefined ? undefined : sliceOfHtml(clip.html);
  if (rich !== undefined) return sliceOfText(plainText(rich.blocks));
  return clip.slice === undefined ? undefined : sliceOfText(plainText(clip.slice.blocks));
};

const cellTarget = (
  host: AreaHost,
  at: DocPos | undefined,
): { target: TableTarget; chosen: boolean } | undefined => {
  if (at === undefined) {
    const chosen = cellBlockOf(host.session, host.selection);
    const target = tableTargetOf(host);
    return target === undefined ? undefined : { target, chosen: chosen !== undefined };
  }
  const target = tableTargetOf(host, at);
  return target === undefined ? undefined : { target, chosen: false };
};

const finish = (host: AreaHost, placed: Placed | undefined, select: boolean): boolean => {
  if (placed === undefined) return false;
  if (placed.cells !== undefined && placed.cells[0] !== placed.cells[1]) {
    if (selectCells(host, placed.cells[0], placed.cells[1])) return true;
  }
  const { start, end } = placed.range;
  host.setSelection(
    select && end > start ? selectionOf(start, end) : caretSelection(end, 'upstream'),
    'input',
  );
  return true;
};

const put = (
  host: AreaHost,
  slice: Slice,
  at: DocPos | undefined,
  select = false,
): boolean => {
  const { session } = host;
  const here = slice.source !== undefined && slice.source === nameOf(session.model);
  const only = slice.blocks.length === 1 && isTable(slice.blocks[0]);
  const cell = only ? cellTarget(host, at) : undefined;
  let placed: Placed | undefined;
  if (cell !== undefined) {
    const { target, chosen } = cell;
    const grid = gridFor(host, target);
    const room = roomFor(host, target);
    writingAt(host, () => {
      fixWidths(grid.table, totalWidth(grid));
      placed = fillCells(session, target.block, chosen, slice, room, grid, here);
      return placed !== undefined;
    });
    return finish(host, placed, false);
  }
  const replaced = at === undefined && !isCollapsed(host.selection);
  const start = at ?? (replaced ? removing(host, 'content') : host.selection.focus);
  if (start === undefined) return false;
  writingAt(host, () => {
    placed = insertSlice(session, start, slice, here);
    return placed !== undefined;
  });
  return finish(host, placed, select) || replaced;
};

const clipOfArgs = (args: PasteArgs | undefined): Clip | undefined => {
  if (args?.data !== undefined) return readClip(args.data);
  if (args?.html === undefined && args?.text === undefined) return undefined;
  return { html: args.html, text: args.text };
};

const pasteSpec = (
  host: ClipboardCommandHost,
  registry: CommandRegistry,
  plain: boolean,
): AreaSpec<PasteArgs | undefined> => {
  const id = plain ? 'docier.command.clipboard.pastePlain' : 'docier.command.clipboard.paste';
  const fetch = async (at: DocPos | undefined): Promise<void> => {
    const read = await readSystemClip();
    if (!host.loaded) return;
    if (read?.image !== undefined && !plain) {
      const args = await imageArgsOf(read.image).catch(() => undefined);
      if (args !== undefined) await registry.execute('docier.command.object.insertImage', args);
      return;
    }
    const kept = host.buffer.clip;
    const fresh = read?.clip;
    const same = (value: string | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();
    const own = kept !== undefined && (isEmptyClip(fresh) || same(fresh?.text) === same(kept.text));
    const clip = own ? kept : fresh;
    if (clip === undefined || isEmptyClip(clip)) {
      host.announceBlocked(id, 'CLIPBOARD_UNAVAILABLE', NOTHING_TO_PASTE);
      return;
    }
    await registry.execute(id, { clip, at });
  };
  const clipOf = (args: (PasteArgs & { readonly clip?: Clip }) | undefined): Clip | undefined =>
    args?.clip ?? clipOfArgs(args);
  return {
    id,
    label: plain ? 'Paste without formatting' : 'Paste',
    category: 'clipboard',
    code: 'CLIPBOARD_UNAVAILABLE',
    permissions: ['paste'],
    enabledIn: (_host, args) =>
      !isEmptyClip(clipOf(args)) || host.buffer.clip !== undefined || (clipOf(args) === undefined && canReadSystem()),
    reason: () => NOTHING_TO_PASTE,
    run: (_host, args) => {
      const given = clipOf(args);
      if (given === undefined && canReadSystem()) {
        void fetch(args?.at);
        return NOOP;
      }
      const clip = isEmptyClip(given) ? host.buffer.clip : given;
      const slice = clip === undefined ? undefined : sliceOfClip(clip, plain);
      return slice !== undefined && put(host, slice, args?.at);
    },
  };
};

const selectMovedPicture = (host: AreaHost, slice: Slice): void => {
  const { session } = host;
  const { start, end } = rangeAsDocRange(host.selection);
  if (slice.media.length !== 1 || end - start !== 1) return;
  for (const page of session.layout.pages) {
    const box = objectsInPage(session, page).find((entry) => entry.range.start === start);
    if (box === undefined) continue;
    selectObject(session, box.objectId);
    host.setSelection(caretSelection(end, 'upstream'), 'input');
    return;
  }
};

const endOf = (session: EditSession): number => session.index.documentEnd;

const moveSpec: AreaSpec<MoveRangeArgs> = {
  id: 'docier.command.clipboard.moveRange',
  label: 'Move the selection',
  category: 'clipboard',
  code: 'INAPPLICABLE',
  permissions: ['edit', 'paste'],
  enabledIn: (_host, args) =>
    args?.from !== undefined &&
    args.to !== undefined &&
    args.from.end > args.from.start &&
    (args.to < args.from.start || args.to > args.from.end),
  reason: () => NOWHERE_TO_MOVE,
  run: (host, args) => {
    const { from, to } = args;
    if (from === undefined || to === undefined) return false;
    const { session } = host;
    const selection = selectionOf(from.start, from.end);
    const slice = sliceOfSelection(session, selection);
    if (slice === undefined) return false;
    let at = to;
    if (args.copy !== true) {
      const before = endOf(session);
      const whole = scopeOf(session, selection).kind === 'cells' ? 'content' : 'structure';
      writingAt(host, () => removeSelected(session, selection, whole) !== undefined);
      session.relayout();
      if (to >= from.end) at = docPos(to - (before - endOf(session)));
    }
    if (!put(host, slice, session.index.clamp(at), true)) return false;
    selectMovedPicture(host, slice);
    return true;
  },
};

export const installClipboardCommands = (
  registry: CommandRegistry,
  host: ClipboardCommandHost,
): readonly Disposable[] =>
  installAll(registry, [
    areaCommand(host, copySpec(host)),
    areaCommand(host, cutSpec(host)),
    areaCommand(host, pasteSpec(host, registry, false)),
    areaCommand(host, pasteSpec(host, registry, true)),
    areaCommand(host, moveSpec),
  ] as readonly CommandDefinition<never, void>[]);
