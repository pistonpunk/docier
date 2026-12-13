import type { CommandDefinition, LocalizedString, PermissionKey } from '../../api/types.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import type { DocumentModel } from '../../model/index.js';
import type { ListFormatRequest, ListKind, ListLevelRequest, ListNeighbours } from '../list.js';
import {
  applyList,
  continueList,
  listKindAt,
  listPreset,
  previousList,
  removeList,
  restartList,
  restyleList,
  setListFormat,
  setListLevel,
} from '../list.js';
import { docPos } from '../../layout/index.js';
import { ParagraphProperties } from '../../model/index.js';
import { autoformatAt } from '../autoformat.js';
import { caretSelection } from '../selection.js';
import { selectedSlots } from '../scope.js';
import type { ParagraphSlot } from '../session.js';
import { NEEDS_VALUE, areaCommand } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

export interface ListLevelArgs {
  readonly level?: number | undefined;
  readonly delta?: number | undefined;
}

export interface RestartListArgs {
  readonly value?: number | undefined;
}

export type NumberingFormatArgs = ListFormatRequest;

const NUMBERING_PERMISSIONS: readonly PermissionKey[] = ['format'];
const NO_SELECTION: LocalizedString = 'Select the paragraphs to put in a list';
const NOT_A_LIST: LocalizedString =
  'No paragraph in the selection is in a list, so it has no numbering to change';

const isBlank = (slot: ParagraphSlot): boolean => slot.textEnd === slot.start;

const slotsIn = (host: AreaHost): readonly ParagraphSlot[] => {
  const slots = selectedSlots(host.session, host.selection);
  const filled = slots.filter((slot) => !isBlank(slot));
  return filled.length === 0 ? slots : filled;
};

const elementsIn = (host: AreaHost): readonly XmlElement[] =>
  slotsIn(host).map((slot) => slot.element);

const anyInList = (host: AreaHost): boolean =>
  elementsIn(host).some((element) => listKindAt(host.session.model, element) !== undefined);

const allInListOf = (host: AreaHost, kind: ListKind): boolean => {
  const model = host.session.model;
  const slots = slotsIn(host);
  return slots.length > 0 && slots.every((slot) => listKindAt(model, slot.element) === kind);
};

const neighboursOf = (host: AreaHost): ListNeighbours => {
  const chosen = slotsIn(host);
  const first = chosen[0];
  const last = chosen[chosen.length - 1];
  if (first === undefined || last === undefined) return {};
  const all = host.session.slots();
  const before = all[all.indexOf(first) - 1];
  const after = all[all.indexOf(last) + 1];
  return {
    before: before?.container === first.container ? before.element : undefined,
    after: after?.container === last.container ? after.element : undefined,
  };
};

const storyElements = (host: AreaHost, slot: ParagraphSlot): readonly XmlElement[] =>
  host.session
    .slots()
    .filter((entry) => entry.story === slot.story)
    .map((entry) => entry.element);

const firstListed = (host: AreaHost): ParagraphSlot | undefined =>
  slotsIn(host).find((slot) => listKindAt(host.session.model, slot.element) !== undefined);

export const mutateList = (
  host: AreaHost,
  elements: readonly XmlElement[],
  write: (model: DocumentModel) => boolean,
): boolean => {
  if (elements.length === 0) return false;
  const model = host.session.model;
  let bodyChanged = false;
  let partChanged = false;
  const regionsChanged = host.session.changeRegions(() => {
    partChanged = host.session.changeNumbering(() => {
      bodyChanged = write(model);
    });
  });
  return bodyChanged || partChanged || regionsChanged;
};

export interface ListArgs {
  readonly preset?: string | undefined;
}

const listSpec = (id: string, label: LocalizedString, kind: ListKind): AreaSpec<ListArgs> => ({
  id,
  label,
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host, args) =>
    slotsIn(host).length > 0 && (args?.preset === undefined || listPreset(args.preset) !== undefined),
  reason: () => NO_SELECTION,
  activeIn: (host) => allInListOf(host, kind),
  run: (host, args) => {
    const elements = elementsIn(host);
    const wanted = args?.preset;
    if (wanted !== undefined && elements.some((element) => listKindAt(host.session.model, element) !== undefined)) {
      return mutateList(host, elements, (model) => {
        const listed = elements.filter((element) => listKindAt(model, element) !== undefined);
        const restyled = restyleList(model, listed, wanted);
        const rest = elements.filter((element) => !listed.includes(element));
        return applyList(model, rest, { kind, preset: wanted, before: listed[0] }) || restyled;
      });
    }
    const off = wanted === undefined && allInListOf(host, kind);
    return mutateList(host, elements, (model) =>
      off
        ? removeList(model, elements, 'clear')
        : applyList(model, elements, { kind, preset: wanted, ...neighboursOf(host) }),
    );
  },
});

const removeSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.numbering.remove',
  label: 'No list',
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host) => anyInList(host),
  reason: () => NOT_A_LIST,
  activeIn: (host) => elementsIn(host).length > 0 && !anyInList(host),
  run: (host) => {
    const elements = elementsIn(host);
    return mutateList(host, elements, (model) => removeList(model, elements));
  },
};

const levelSpec = (
  id: string,
  label: LocalizedString,
  request: (args: ListLevelArgs | undefined) => ListLevelRequest,
  needs: (args: ListLevelArgs | undefined) => boolean,
): AreaSpec<ListLevelArgs> => ({
  id,
  label,
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host, args) => anyInList(host) && needs(args),
  reason: (host, args) => (anyInList(host) && !needs(args) ? NEEDS_VALUE : NOT_A_LIST),
  run: (host, args) => {
    const elements = elementsIn(host);
    return mutateList(host, elements, (model) => setListLevel(model, elements, request(args)));
  },
});

const hasFormatValue = (args: NumberingFormatArgs | undefined): boolean =>
  args !== undefined &&
  (args.format !== undefined ||
    args.prefix !== undefined ||
    args.suffix !== undefined ||
    args.start !== undefined ||
    args.font !== undefined ||
    args.alignment !== undefined ||
    args.suff !== undefined ||
    args.indentTwips !== undefined);

const formatSpec: AreaSpec<NumberingFormatArgs> = {
  id: 'docier.command.numbering.setFormat',
  label: 'Numbering format',
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host, args) => anyInList(host) && hasFormatValue(args),
  reason: (host, args) => (hasFormatValue(args) && !anyInList(host) ? NOT_A_LIST : NEEDS_VALUE),
  run: (host, args) => {
    if (args === undefined || !hasFormatValue(args)) return false;
    const elements = elementsIn(host);
    return mutateList(host, elements, (model) => setListFormat(model, elements, args));
  },
};

const restartSpec: AreaSpec<RestartListArgs> = {
  id: 'docier.command.numbering.restart',
  label: 'Restart numbering',
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host) => anyInList(host),
  reason: () => NOT_A_LIST,
  run: (host, args) => {
    const first = firstListed(host);
    if (first === undefined) return false;
    const scope = storyElements(host, first);
    return mutateList(host, [first.element], (model) =>
      restartList(model, scope, first.element, args?.value ?? 1),
    );
  },
};

const continueSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.numbering.continue',
  label: 'Continue previous numbering',
  category: 'numbering',
  permissions: NUMBERING_PERMISSIONS,
  enabledIn: (host) => {
    const first = firstListed(host);
    return (
      first !== undefined &&
      previousList(host.session.model, storyElements(host, first), first.element) !== undefined
    );
  },
  reason: () => 'There is no earlier list to continue',
  run: (host) => {
    const first = firstListed(host);
    if (first === undefined) return false;
    const scope = storyElements(host, first);
    return mutateList(host, [first.element], (model) => continueList(model, scope, first.element));
  },
};

const autoformatSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.edit.autoformat',
  label: 'Format as typed',
  category: 'edit',
  permissions: ['edit'],
  enabledIn: (host) => autoformatAt(host.session, host.selection.focus) !== undefined,
  reason: () => 'There is nothing to format here',
  run: (host) => {
    const session = host.session;
    const match = autoformatAt(session, host.selection.focus);
    if (match === undefined) return false;
    const { slot } = match;
    const element = slot.element;
    if (match.kind === 'style') {
      const styles = session.model.styles;
      if (styles === undefined) return false;
      session.changeStyles(() => {
        styles.ensure(match.styleId);
      });
    }
    const near = neighboursOf(host);
    session.deleteRange({ start: slot.start, end: docPos((slot.start as number) + match.length) });
    const changed = mutateList(host, [element], (model) => {
      if (match.kind === 'style') {
        ParagraphProperties.inOwner(element).styleId = match.styleId;
        return true;
      }
      return applyList(model, [element], { kind: match.list, preset: match.preset, ...near });
    });
    host.setSelection(caretSelection(slot.start, 'downstream'), 'input');
    return changed;
  },
};

export const numberingCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<ListArgs>(host, listSpec('docier.command.numbering.bullets', 'Bullets', 'bullet')),
  areaCommand<ListArgs>(host, listSpec('docier.command.numbering.numbers', 'Numbering', 'number')),
  areaCommand<ListArgs>(
    host,
    listSpec('docier.command.numbering.multilevel', 'Multilevel list', 'multilevel'),
  ),
  areaCommand<Record<string, never>>(host, removeSpec),
  areaCommand<ListLevelArgs>(
    host,
    levelSpec(
      'docier.command.numbering.setLevel',
      'List level',
      (args) => ({ level: args?.level }),
      (args) => typeof args?.level === 'number',
    ),
  ),
  areaCommand<ListLevelArgs>(
    host,
    levelSpec('docier.command.numbering.promote', 'Promote', () => ({ delta: -1 }), () => true),
  ),
  areaCommand<ListLevelArgs>(
    host,
    levelSpec('docier.command.numbering.demote', 'Demote', () => ({ delta: 1 }), () => true),
  ),
  areaCommand<RestartListArgs>(host, restartSpec),
  areaCommand<Record<string, never>>(host, continueSpec),
  areaCommand<NumberingFormatArgs>(host, formatSpec),
  areaCommand<Record<string, never>>(host, autoformatSpec),
];
