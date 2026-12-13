import type { CommandDefinition } from '../../api/types.js';
import type { DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import type { DocumentModel, LineSpacingRule, TabStop } from '../../model/index.js';
import {
  Paragraph,
  ParagraphProperties,
  RunProperties,
  findOrderedChild,
} from '../../model/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { twip } from '../../units/index.js';
import { activeMarks, setRunFormat } from '../actions.js';
import { marksFrom } from '../inspect.js';
import { listKindAt, setListLevel } from '../list.js';
import { overwriteText, paragraphTextOf, runSpans } from '../mutation.js';
import { selectedRanges } from '../scope.js';
import { isCollapsed } from '../selection.js';
import { applyCase, isCaseMode } from '../text-case.js';
import type { CaseMode } from '../text-case.js';
import { wordAt } from '../words.js';
import { mutateList } from './numbering.js';
import { NEEDS_VALUE, areaCommand, forEachSlot, slotsOf, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

export interface IndentArgs {
  readonly leftTwips?: number | undefined;
  readonly rightTwips?: number | undefined;
  readonly firstLineTwips?: number | undefined;
  readonly deltaTwips?: number | undefined;
  readonly target?: 'left' | 'right' | 'firstLine' | undefined;
}

export interface LineSpacingArgs {
  readonly lineSpacing?: number | undefined;
  readonly line?: number | undefined;
  readonly rule?: LineSpacingRule | undefined;
}

export interface SpacingArgs {
  readonly twips?: number | undefined;
  readonly points?: number | undefined;
}

export interface TabArgs {
  readonly remove?: boolean | undefined;
  readonly clearAll?: boolean | undefined;
  readonly positionTwips?: number | undefined;
  readonly alignment?: string | undefined;
  readonly leader?: string | undefined;
}

const INDENT_STEP = 720;
const DEFAULT_FONT_HALF_POINTS = 22;
const FONT_LADDER: readonly number[] = [
  16, 18, 20, 21, 22, 24, 28, 32, 36, 40, 44, 48, 52, 56, 72, 96, 144,
];

const absoluteIndent = (args: IndentArgs): boolean =>
  args.leftTwips !== undefined ||
  args.rightTwips !== undefined ||
  args.firstLineTwips !== undefined;

const applyIndent = (element: XmlElement, args: IndentArgs): boolean => {
  const indentation = ParagraphProperties.inOwner(element).indentation;
  const currentLeft = indentation.left as number | undefined;
  const currentRight = indentation.right as number | undefined;
  const currentFirst = indentation.firstLine as number | undefined;
  const delta = args.deltaTwips;
  const target = args.target ?? 'left';
  let left = currentLeft;
  let right = currentRight;
  let firstLine = currentFirst;
  if (delta === undefined) {
    if (args.leftTwips !== undefined) left = args.leftTwips;
    if (args.rightTwips !== undefined) right = args.rightTwips;
    if (args.firstLineTwips !== undefined) firstLine = args.firstLineTwips;
  } else {
    const base =
      target === 'right'
        ? (currentRight ?? 0)
        : target === 'firstLine'
          ? (currentFirst ?? 0)
          : (currentLeft ?? 0);
    const next = Math.max(0, base + delta);
    if (target === 'right') right = next;
    else if (target === 'firstLine') firstLine = next;
    else left = next;
  }
  const clampedLeft = left === undefined ? undefined : Math.max(0, left);
  const clampedRight = right === undefined ? undefined : Math.max(0, right);
  if (clampedLeft === currentLeft && clampedRight === currentRight && firstLine === currentFirst) {
    return false;
  }
  if (clampedLeft !== currentLeft) {
    indentation.left = clampedLeft === undefined ? undefined : twip(clampedLeft);
  }
  if (clampedRight !== currentRight) {
    indentation.right = clampedRight === undefined ? undefined : twip(clampedRight);
  }
  if (firstLine !== currentFirst) {
    if (firstLine === undefined) {
      indentation.firstLine = undefined;
      indentation.hanging = undefined;
    } else if (firstLine < 0) {
      indentation.firstLine = undefined;
      indentation.hanging = twip(-firstLine);
    } else {
      indentation.firstLine = twip(firstLine);
      indentation.hanging = undefined;
    }
  }
  return true;
};

const indentSpec: AreaSpec<IndentArgs> = {
  id: 'docier.command.format.setParagraphIndent',
  label: 'Paragraph indents',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) =>
    args !== undefined && (absoluteIndent(args) || args.deltaTwips !== undefined),
  reason: () => 'This control needs an indent measurement to apply',
  run: (active, args) => forEachSlot(active, (slot) => applyIndent(slot.element, args)),
};

export interface DirectionArgs {
  readonly direction?: 'ltr' | 'rtl';
}

const directionSpec: AreaSpec<DirectionArgs> = {
  id: 'docier.command.format.setDirection',
  label: 'Text direction',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.direction !== undefined,
  reason: () => 'This control needs a text direction to apply',
  run: (active, args) => {
    const wanted = args?.direction;
    if (wanted === undefined) return false;
    return forEachSlot(active, (slot) => {
      const properties = ParagraphProperties.inOwner(slot.element);
      const current = properties.bidi === true;
      if (current === (wanted === 'rtl')) return false;
      properties.bidi = wanted === 'rtl';
      for (const run of slot.element.children) {
        if (run.kind !== 'element' || run.localName !== 'r') continue;
        RunProperties.inOwner(run).rightToLeft = wanted === 'rtl';
      }
      return true;
    });
  },
};

const nudgeIndent = (
  id: string,
  label: string,
  delta: number,
): AreaSpec<IndentArgs> => ({
  id,
  label,
  category: 'format',
  permissions: ['format'],
  run: (active, args) => {
    const model = active.session.model;
    const step = args?.deltaTwips ?? delta;
    const target = args?.target ?? 'left';
    const slots = slotsOf(active);
    const listed =
      target === 'left'
        ? slots
            .map((slot) => slot.element)
            .filter((element) => listKindAt(model, element) !== undefined)
        : [];
    const levels =
      listed.length > 0 &&
      mutateList(active, listed, () => setListLevel(model, listed, { delta: Math.sign(step) }));
    const moved = forEachSlot(active, (slot) => {
      if (listed.includes(slot.element)) return false;
      const resolved = model
        .resolveParagraphProperties(Paragraph.of(model.context, slot.element))
        .integer('ind', 'left');
      const direct = ParagraphProperties.inOwner(slot.element).indentation.left;
      if (target !== 'left' || direct !== undefined || resolved === undefined) {
        return applyIndent(slot.element, { deltaTwips: step, target });
      }
      return applyIndent(slot.element, { leftTwips: Math.max(0, resolved + step) });
    });
    return levels || moved;
  },
});

const spacingSpec = (
  id: string,
  label: string,
  before: boolean,
): AreaSpec<SpacingArgs> => ({
  id,
  label,
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.twips !== undefined || args?.points !== undefined,
  reason: () => NEEDS_VALUE,
  run: (active, args) => {
    const raw = args.twips ?? (args.points === undefined ? undefined : args.points * 20);
    if (raw === undefined) return false;
    const value = Math.max(0, Math.round(raw));
    return forEachSlot(active, (slot) => {
      const spacing = ParagraphProperties.inOwner(slot.element).spacing;
      const current = before
        ? (spacing.before as number | undefined)
        : (spacing.after as number | undefined);
      if (current === value) return false;
      if (before) spacing.before = twip(value);
      else spacing.after = twip(value);
      return true;
    });
  },
});

const lineSpacingSpec: AreaSpec<LineSpacingArgs> = {
  id: 'docier.command.format.setLineSpacing',
  label: 'Line spacing',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.lineSpacing !== undefined || args?.line !== undefined,
  reason: () => 'This control needs a line spacing to apply',
  run: (active, args) => {
    const multiple = args.lineSpacing;
    const line = multiple === undefined ? args.line : Math.round(multiple * 240);
    if (line === undefined || line <= 0) return false;
    const rule: LineSpacingRule = multiple === undefined ? (args.rule ?? 'auto') : 'auto';
    return forEachSlot(active, (slot) => {
      const spacing = ParagraphProperties.inOwner(slot.element).spacing;
      if (spacing.line === line && spacing.lineRule === rule) return false;
      spacing.line = line;
      spacing.lineRule = rule;
      return true;
    });
  },
};

export interface ParagraphFlowArgs {
  readonly keepNext?: boolean | undefined;
  readonly keepLines?: boolean | undefined;
  readonly pageBreakBefore?: boolean | undefined;
  readonly widowControl?: boolean | undefined;
  readonly contextualSpacing?: boolean | undefined;
}

const FLOW_KEYS = [
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'widowControl',
  'contextualSpacing',
] as const;

const flowSpec: AreaSpec<ParagraphFlowArgs> = {
  id: 'docier.command.format.setParagraphFlow',
  label: 'Paragraph flow',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => FLOW_KEYS.some((key) => args?.[key] !== undefined),
  reason: () => NEEDS_VALUE,
  run: (host, args) => {
    const { model } = host.session;
    return forEachSlot(host, (slot) => {
      const properties = ParagraphProperties.inOwner(slot.element);
      const resolved = model.resolveParagraphProperties(Paragraph.of(model.context, slot.element));
      let changed = false;
      for (const key of FLOW_KEYS) {
        const wanted = args[key];
        const current = resolved.boolean(key) ?? key === 'widowControl';
        if (wanted === undefined || wanted === current) continue;
        properties[key] = wanted;
        changed = true;
      }
      return changed;
    });
  },
};

const sameStop = (stop: TabStop, position: number, alignment: string, leader: string | undefined): boolean =>
  (stop.position as number) === position &&
  stop.alignment === alignment &&
  (stop.leader ?? undefined) === leader;

const tabsSpec: AreaSpec<TabArgs> = {
  id: 'docier.command.format.setTabs',
  label: 'Tab stops',
  category: 'format',
  permissions: ['format'],
  enabledIn: (_host, args) => args?.clearAll === true || args?.positionTwips !== undefined,
  reason: () => 'This control needs a tab stop position',
  run: (active, args) =>
    forEachSlot(active, (slot) => {
      const tabs = ParagraphProperties.inOwner(slot.element).tabs;
      const current = tabs.list();
      if (args.clearAll === true) {
        if (current.length === 0) return false;
        tabs.remove();
        return true;
      }
      const position = args.positionTwips;
      if (position === undefined) return false;
      const alignment = args.alignment ?? 'left';
      const leader = args.leader;
      const others = current.filter((stop) => (stop.position as number) !== position);
      if (args.remove === true) {
        if (others.length === current.length) return false;
        tabs.set(others);
        return true;
      }
      if (
        others.length === current.length - 1 &&
        current.some((stop) => sameStop(stop, position, alignment, leader))
      ) {
        return false;
      }
      const stop: TabStop = { alignment, position: twip(position), leader };
      tabs.set([...others, stop]);
      return true;
    }),
};

const stepOf = (size: number, grow: boolean): number => {
  const ladder = grow ? FONT_LADDER : [...FONT_LADDER].reverse();
  return ladder.find((value) => (grow ? value > size : value < size)) ?? size;
};

const stepSizes = (active: AreaHost, grow: boolean): boolean => {
  const session = active.session;
  const model = session.model;
  let changed = false;
  for (const range of selectedRanges(session, active.selection)) {
    for (const slot of session.slots()) {
      const from = Math.max(range.start as number, slot.start as number);
      const to = Math.min(range.end as number, slot.textEnd as number);
      if (to <= from) continue;
      const base = slot.start as number;
      const pieces = runSpans(model, slot.element).flatMap((span) => {
        const start = Math.max(from, base + span.start);
        const end = Math.min(to, base + span.end);
        if (end <= start) return [];
        const size = marksFrom(
          model.resolveRunProperties(
            Paragraph.of(model.context, slot.element),
            findOrderedChild(span.element, 'rPr'),
          ),
        ).sizeHalfPoints;
        return [{ start: docPos(start), end: docPos(end), size: size ?? DEFAULT_FONT_HALF_POINTS }];
      });
      for (const piece of pieces) {
        const next = stepOf(piece.size, grow);
        if (next === piece.size) continue;
        if (session.applyRunFormat({ start: piece.start, end: piece.end }, { sizeHalfPoints: next })) {
          changed = true;
        }
      }
    }
  }
  return changed;
};

const stepFontSpec = (id: string, label: string, grow: boolean): AreaSpec<Record<string, never>> => ({
  id,
  label,
  category: 'format',
  permissions: ['format'],
  run: (active) => {
    if (!isCollapsed(active.selection)) return stepSizes(active, grow);
    const current = activeMarks(active)?.sizeHalfPoints ?? DEFAULT_FONT_HALF_POINTS;
    const next = stepOf(current, grow);
    return next !== current && setRunFormat(active, { sizeHalfPoints: next }).changed;
  },
});

export interface CaseArgs {
  readonly mode?: CaseMode | undefined;
}

const recase = (model: DocumentModel, paragraph: XmlElement, from: number, to: number, mode: CaseMode): boolean => {
  const before = paragraphTextOf(model, paragraph).slice(from, to);
  const after = applyCase(before, mode);
  if (after === before || after.length !== before.length) return false;
  overwriteText(model, paragraph, from, after);
  return true;
};

const wordRange = (host: AreaHost): readonly DocRange[] => {
  const target = host.session.resolve(host.selection.focus);
  if (target === undefined) return [];
  const word = wordAt(paragraphTextOf(host.session.model, target.slot.element), target.offset);
  const base = target.slot.start as number;
  return [{ start: docPos(base + word.start), end: docPos(base + word.end) }];
};

const changeCaseSpec: AreaSpec<CaseArgs> = {
  id: 'docier.command.format.changeCase',
  label: 'Change Case',
  category: 'format',
  permissions: ['edit'],
  enabledIn: (host, args) => host.loaded && host.editable && isCaseMode(args?.mode),
  reason: (host, args) => {
    if (!isCaseMode(args?.mode)) return NEEDS_VALUE;
    if (!host.loaded) return 'No document is loaded';
    return 'The document is read-only';
  },
  run: (host, args) => {
    const mode = args?.mode;
    if (!isCaseMode(mode) || !host.editable) return false;
    const session = host.session;
    const ranges = isCollapsed(host.selection)
      ? wordRange(host)
      : selectedRanges(session, host.selection);
    return writingAt(host, () => {
      let changed = false;
      for (const range of ranges) {
        for (const slot of session.slots()) {
          const from = Math.max(range.start as number, slot.start as number);
          const to = Math.min(range.end as number, slot.textEnd as number);
          if (to <= from) continue;
          const base = slot.start as number;
          if (recase(session.model, slot.element, from - base, to - base, mode)) {
            session.touched(slot.story);
            changed = true;
          }
        }
      }
      return changed;
    });
  },
};

export const paragraphCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<CaseArgs>(host, changeCaseSpec),
  areaCommand<DirectionArgs>(host, directionSpec),
  areaCommand<IndentArgs>(host, indentSpec),
  areaCommand<IndentArgs>(
    host,
    nudgeIndent('docier.command.format.increaseIndent', 'Increase the indent', INDENT_STEP),
  ),
  areaCommand<IndentArgs>(
    host,
    nudgeIndent('docier.command.format.decreaseIndent', 'Decrease the indent', -INDENT_STEP),
  ),
  areaCommand<SpacingArgs>(host, spacingSpec('docier.command.format.setSpaceBefore', 'Space before', true)),
  areaCommand<SpacingArgs>(host, spacingSpec('docier.command.format.setSpaceAfter', 'Space after', false)),
  areaCommand<LineSpacingArgs>(host, lineSpacingSpec),
  areaCommand<ParagraphFlowArgs>(host, flowSpec),
  areaCommand<TabArgs>(host, tabsSpec),
  areaCommand<Record<string, never>>(
    host,
    stepFontSpec('docier.command.format.growFont', 'Grow the font size', true),
  ),
  areaCommand<Record<string, never>>(
    host,
    stepFontSpec('docier.command.format.shrinkFont', 'Shrink the font size', false),
  ),
];
