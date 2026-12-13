import type { CommandDefinition } from '../../api/types.js';
import { ParagraphProperties } from '../../model/index.js';
import { eighthPoint } from '../../units/index.js';
import { setRunFormat } from '../actions.js';
import type { ParagraphFormatPatch, RunFormatPatch } from '../mutation.js';
import { splitParagraphAt } from '../mutation.js';
import { caretSelection } from '../selection.js';
import { NEEDS_VALUE, areaCommand, forEachSlot, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

type Side = 'top' | 'right' | 'bottom' | 'left';

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export interface ParagraphBordersArgs {
  readonly sides?: readonly Side[] | undefined;
  readonly style?: string | undefined;
  readonly sizeEighths?: number | undefined;
  readonly color?: string | undefined;
}

export interface ParagraphShadingArgs {
  readonly fill?: string | undefined;
}

export interface PaintArgs {
  readonly run?: RunFormatPatch | undefined;
  readonly paragraph?: ParagraphFormatPatch | undefined;
}

const decorate = (element: Parameters<typeof ParagraphProperties.inOwner>[0], args: ParagraphBordersArgs): boolean => {
  const { borders } = ParagraphProperties.inOwner(element);
  borders.remove();
  for (const name of SIDES) {
    if (args.sides?.includes(name) !== true) continue;
    const side = borders.side(name);
    side.style = args.style ?? 'single';
    side.size = eighthPoint(args.sizeEighths ?? 6);
    side.space = name === 'left' || name === 'right' ? 4 : 1;
    side.color = args.color ?? 'auto';
  }
  return true;
};

const bordersSpec: AreaSpec<ParagraphBordersArgs> = {
  id: 'docier.command.format.setParagraphBorders',
  label: 'Paragraph borders',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.sides !== undefined,
  reason: () => NEEDS_VALUE,
  run: (host, args) => forEachSlot(host, (slot) => decorate(slot.element, args)),
};

const shadingSpec: AreaSpec<ParagraphShadingArgs> = {
  id: 'docier.command.format.setParagraphShading',
  label: 'Paragraph background',
  category: 'format',
  permissions: ['format'],
  run: (host, args) =>
    forEachSlot(host, (slot) => {
      const { shading } = ParagraphProperties.inOwner(slot.element);
      if (shading.fill === args?.fill) return false;
      shading.pattern = args?.fill === undefined ? undefined : 'clear';
      shading.color = args?.fill === undefined ? undefined : 'auto';
      shading.fill = args?.fill;
      return true;
    }),
};

const lineSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.insert.horizontalLine',
  label: 'Horizontal line',
  category: 'insert',
  permissions: ['insert'],
  run: (host) =>
    writingAt(host, () => {
      const { session } = host;
      const target = session.resolve(host.selection.focus);
      if (target === undefined) return false;
      const { slot } = target;
      const next = splitParagraphAt(session.model, slot.element, target.offset);
      if (next === undefined) return false;
      ParagraphProperties.inOwner(next).borders.remove();
      decorate(slot.element, { sides: ['bottom'] });
      const at = (slot.start + target.offset + 1) as typeof slot.start;
      host.setSelection(caretSelection(at, 'downstream', host.selection.page), 'input');
      return true;
    }),
};

const paintSpec: AreaSpec<PaintArgs> = {
  id: 'docier.command.format.paint',
  label: 'Paint format',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.run !== undefined,
  reason: () => NEEDS_VALUE,
  run: (host, args) => {
    const text = args.run === undefined ? false : setRunFormat(host, args.run).changed;
    const { paragraph } = args;
    const blocks =
      paragraph !== undefined &&
      forEachSlot(host, (slot) => {
        return host.session.applyParagraphFormat({ start: slot.start, end: slot.textEnd }, paragraph);
      });
    return text || blocks;
  },
};

export const decorationCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<ParagraphBordersArgs>(host, bordersSpec),
  areaCommand<ParagraphShadingArgs>(host, shadingSpec),
  areaCommand<Record<string, never>>(host, lineSpec),
  areaCommand<PaintArgs>(host, paintSpec),
];
