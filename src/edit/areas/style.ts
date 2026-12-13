import type { CommandDefinition } from '../../api/types.js';
import { ParagraphProperties, ensureOrderedChild } from '../../model/index.js';
import { builtinStyle } from '../../model/styles/builtin.js';
import { formatOf } from '../copied-format.js';
import {
  applyRunPatchToElement,
  clearRunFormattingOnRange,
  setParagraphProperties,
} from '../mutation.js';
import type { ParagraphFormatPatch, RunFormatPatch } from '../mutation.js';
import type { ParagraphSlot } from '../session.js';
import { areaCommand, forEachSlot, NEEDS_VALUE, slotsOf } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

export interface StyleArgs {
  readonly styleId?: string | undefined;
}

const styleOf = (host: AreaHost, styleId: string): boolean => {
  const styles = host.session.model.styles;
  return styles !== undefined && styles.style(styleId) !== undefined;
};

const definable = (host: AreaHost, styleId: string): boolean => {
  const styles = host.session.model.styles;
  return styles !== undefined && builtinStyle(styleId) !== undefined;
};

const applySpec: AreaSpec<StyleArgs> = {
  id: 'docier.command.style.apply',
  label: 'Style',
  category: 'style',
  permissions: ['format'],
  code: 'STYLE_NOT_FOUND',
  enabledIn: (host, args) =>
    args?.styleId !== undefined &&
    (styleOf(host, args.styleId) || definable(host, args.styleId)),
  reason: (_host, args) =>
    args?.styleId === undefined
      ? NEEDS_VALUE
      : `There is no style called "${args.styleId}" in this document`,
  run: (active, args) => {
    const styleId = args.styleId;
    if (styleId === undefined) return false;
    const styles = active.session.model.styles;
    if (styles === undefined) return false;
    if (!styleOf(active, styleId)) {
      active.session.changeStyles(() => {
        styles.ensure(styleId);
      });
    }
    return forEachSlot(active, (slot) => {
      const properties = ParagraphProperties.inOwner(slot.element);
      if (properties.styleId === styleId) return false;
      properties.styleId = styleId;
      return true;
    });
  },
};

export interface DefineStyleArgs {
  readonly styleId?: string | undefined;
  readonly name?: string | undefined;
  readonly basedOn?: string | undefined;
  readonly next?: string | undefined;
  readonly fromSelection?: boolean | undefined;
  readonly run?: RunFormatPatch | undefined;
  readonly paragraph?: ParagraphFormatPatch | undefined;
}

const DIRECT_PROPERTIES = ['jc', 'spacing', 'ind', 'keepNext', 'keepLines', 'pageBreakBefore'];

const freeStyleId = (host: AreaHost, name: string): string => {
  const base = name.replace(/[^\p{L}\p{N}]/gu, '') || 'Style';
  let id = base;
  for (let at = 2; styleOf(host, id) || builtinStyle(id) !== undefined; at += 1) {
    id = `${base}${String(at)}`;
  }
  return id;
};

const dropDirectFormatting = (host: AreaHost, slot: ParagraphSlot): void => {
  const { model } = host.session;
  clearRunFormattingOnRange(model, slot.element, 0, slot.length);
  const properties = ParagraphProperties.inOwner(slot.element).element;
  if (properties === undefined) return;
  properties.children = properties.children.filter(
    (child) => child.kind !== 'element' || !DIRECT_PROPERTIES.includes(child.localName),
  );
  model.context.forgetSubtree(slot.element);
};

const defineSpec: AreaSpec<DefineStyleArgs> = {
  id: 'docier.command.style.define',
  label: 'Change style',
  category: 'style',
  permissions: ['format'],
  enabledIn: (host, args) =>
    args !== undefined &&
    (args.styleId === undefined
      ? (args.name ?? '').trim() !== ''
      : styleOf(host, args.styleId) || definable(host, args.styleId)),
  reason: () => NEEDS_VALUE,
  run: (host, args) => {
    const { session } = host;
    const { styles } = session.model;
    const [first] = slotsOf(host);
    if (styles === undefined || first === undefined) return false;
    const id = args.styleId ?? freeStyleId(host, args.name ?? '');
    const copied = args.fromSelection === true ? formatOf(host) : undefined;
    const changed = session.changeStyles(() => {
      const style = styles.ensure(id) ?? styles.createStyle(id, 'paragraph', args.name?.trim());
      if (args.styleId === undefined) {
        style.basedOn = ParagraphProperties.inOwner(first.element).styleId ?? 'Normal';
        ensureOrderedChild(style.element, 'qFormat');
      }
      if (args.name !== undefined) style.name = args.name.trim();
      if (args.basedOn !== undefined && args.basedOn !== id) style.basedOn = args.basedOn;
      if (args.next !== undefined) style.next = args.next;
      for (const patch of [copied?.run, args.run]) {
        if (patch !== undefined) applyRunPatchToElement(style.element, patch);
      }
      for (const patch of [copied?.paragraph, args.paragraph]) {
        if (patch !== undefined) setParagraphProperties(style.element, patch);
      }
    });
    if (args.fromSelection !== true) return changed;
    forEachSlot(host, (slot) => {
      dropDirectFormatting(host, slot);
      ParagraphProperties.inOwner(slot.element).styleId = id;
      return true;
    });
    return true;
  },
};

export const styleCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<StyleArgs>(host, applySpec),
  areaCommand<DefineStyleArgs>(host, defineSpec),
];
