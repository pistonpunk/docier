import type { CommandDefinition } from '../../api/types.js';
import type { BordersProperties, PageOrientation, SectionBreakType, SectionProperties } from '../../model/index.js';
import { setWAttr } from '../../model/index.js';
import { docPos } from '../../layout/index.js';
import type { EighthPoint } from '../../units/index.js';
import { twip } from '../../units/index.js';
import { refitting } from '../page/refit.js';
import { MAX_PAGE_TWIPS, minContentOf, MIN_PAGE_TWIPS, PAPER_SIZES } from '../page/paper.js';
import { sectionsOf } from '../page/section-model.js';
import type { PageScope } from '../page/sections.js';
import { breakSectionAt, canBreakSection, pageStateOf, sectionsFor } from '../page/sections.js';
import { caretSelection, selectionOf } from '../selection.js';
import { DOCUMENT_INVALIDATION, areaCommand, rangeOfSelection } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

type Side = 'top' | 'right' | 'bottom' | 'left';

export interface Scoped {
  readonly scope?: PageScope | undefined;
}

export interface PageSetupArgs extends Scoped {
  readonly paper?: string | undefined;
  readonly widthTwips?: number | undefined;
  readonly heightTwips?: number | undefined;
  readonly orientation?: PageOrientation | undefined;
  readonly topTwips?: number | undefined;
  readonly rightTwips?: number | undefined;
  readonly bottomTwips?: number | undefined;
  readonly leftTwips?: number | undefined;
  readonly headerTwips?: number | undefined;
  readonly footerTwips?: number | undefined;
}

export interface MarginArgs extends Scoped {
  readonly side?: Side | undefined;
  readonly twips?: number | undefined;
  readonly topTwips?: number | undefined;
  readonly rightTwips?: number | undefined;
  readonly bottomTwips?: number | undefined;
  readonly leftTwips?: number | undefined;
}

export interface OrientationArgs extends Scoped {
  readonly orientation?: PageOrientation | undefined;
  readonly landscape?: boolean | undefined;
}

export interface PageSizeArgs extends Scoped {
  readonly preset?: string | undefined;
  readonly widthTwips?: number | undefined;
  readonly heightTwips?: number | undefined;
}

export interface ColumnArgs extends Scoped {
  readonly count?: number | undefined;
  readonly spaceTwips?: number | undefined;
}

export interface SectionBreakArgs {
  readonly type?: SectionBreakType | undefined;
}

export interface PageNumberingArgs extends Scoped {
  readonly start?: number | 'continue' | undefined;
  readonly format?: string | undefined;
}

export interface PageBorderArgs extends Scoped {
  readonly none?: boolean | undefined;
  readonly style?: string | undefined;
  readonly sizeEighths?: number | undefined;
  readonly color?: string | undefined;
  readonly spacePoints?: number | undefined;
  readonly sides?: readonly Side[] | undefined;
}

const SIDES: readonly Side[] = ['top', 'left', 'bottom', 'right'];

const clamp = (value: number, low: number, high: number): number =>
  Math.round(Math.max(low, Math.min(high, value)));

const defaultScope = (host: AreaHost): PageScope =>
  pageStateOf(host.session, host.selection)?.mixed === true ? 'section' : 'document';

const applyTo = (
  host: AreaHost,
  scope: PageScope | undefined,
  write: (section: SectionProperties) => boolean,
): boolean => {
  const { session, selection } = host;
  const before = sectionsOf(session.model).length;
  const ends = [selection.anchor, selection.focus].map((pos) => {
    const target = session.resolve(pos);
    return target === undefined ? undefined : { element: target.slot.element, offset: target.offset };
  });
  let changed = false;
  for (const section of sectionsFor(host.session, host.selection, scope ?? defaultScope(host))) {
    if (write(section.properties)) changed = true;
  }
  if (sectionsOf(session.model).length === before) return changed;
  const [anchor, focus] = ends.map((end) => {
    const slot = session.slots().find((entry) => entry.element === end?.element);
    return slot === undefined || end === undefined ? undefined : docPos(slot.start + end.offset);
  });
  if (anchor !== undefined && focus !== undefined) {
    host.setSelection(selectionOf(anchor, focus, 'downstream'), 'set');
  }
  return true;
};

const fitted = (low: number, high: number, room: number): readonly [number, number] => {
  const first = Math.max(0, Math.round(low));
  const second = Math.max(0, Math.round(high));
  const most = Math.max(0, room - minContentOf(room));
  if (first + second <= most) return [first, second];
  const left = Math.min(first, Math.round((first / (first + second)) * most));
  return [left, most - left];
};

const writeSetup = (section: SectionProperties, args: PageSetupArgs): boolean => {
  const size = section.pageSize;
  const margins = section.margins;
  const paper = PAPER_SIZES.find((entry) => entry.id === args.paper);
  let width = paper?.width ?? clamp(args.widthTwips ?? size.width, MIN_PAGE_TWIPS, MAX_PAGE_TWIPS);
  let height = paper?.height ?? clamp(args.heightTwips ?? size.height, MIN_PAGE_TWIPS, MAX_PAGE_TWIPS);
  const custom = paper === undefined && (args.widthTwips !== undefined || args.heightTwips !== undefined);
  const landscape =
    args.orientation === undefined
      ? custom
        ? width > height
        : size.width > size.height
      : args.orientation === 'landscape';
  if (landscape !== width > height) [width, height] = [height, width];
  const [left, right] = fitted(
    args.leftTwips ?? margins.left,
    args.rightTwips ?? margins.right,
    width - margins.gutter,
  );
  const [top, bottom] = fitted(
    args.topTwips ?? Math.abs(margins.top),
    args.bottomTwips ?? Math.abs(margins.bottom),
    height,
  );
  const next = {
    top,
    right,
    bottom,
    left,
    header: clamp(args.headerTwips ?? margins.header, 0, Math.round(height / 3)),
    footer: clamp(args.footerTwips ?? margins.footer, 0, Math.round(height / 3)),
  };
  const resized = width !== size.width || height !== size.height;
  const keys = ['top', 'right', 'bottom', 'left', 'header', 'footer'] as const;
  const moved = keys.some((key) => next[key] !== margins[key]);
  const orientation: PageOrientation = width > height ? 'landscape' : 'portrait';
  if (!resized && !moved && orientation === size.orientation) return false;
  if (resized || orientation !== size.orientation) {
    section.pageSize = { width: twip(width), height: twip(height), orientation };
  }
  if (moved) {
    section.margins = {
      top: twip(next.top),
      right: twip(next.right),
      bottom: twip(next.bottom),
      left: twip(next.left),
      header: twip(next.header),
      footer: twip(next.footer),
      gutter: margins.gutter,
    };
  }
  return true;
};

const hasSetup = (args: PageSetupArgs | undefined): boolean => {
  if (args === undefined) return false;
  const { scope: _scope, ...rest } = args;
  return Object.values(rest).some((value) => value !== undefined);
};

const setupSpec = <A extends Scoped>(
  id: string,
  label: string,
  needs: string,
  toSetup: (args: A) => PageSetupArgs,
): AreaSpec<A> => ({
  id,
  label,
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (_host, args) => args !== undefined && hasSetup(toSetup(args)),
  reason: () => needs,
  run: (host, args) => {
    const setup = toSetup(args);
    return refitting(host, () => applyTo(host, args.scope, (section) => writeSetup(section, setup)));
  },
});

const marginsOf = (args: MarginArgs): PageSetupArgs => {
  const named = (side: Side): number | undefined => (args.side === side ? args.twips : undefined);
  return {
    topTwips: args.topTwips ?? named('top'),
    rightTwips: args.rightTwips ?? named('right'),
    bottomTwips: args.bottomTwips ?? named('bottom'),
    leftTwips: args.leftTwips ?? named('left'),
  };
};

const orientationOf = (args: OrientationArgs): PageSetupArgs => ({
  orientation:
    args.orientation ??
    (args.landscape === undefined ? undefined : args.landscape ? 'landscape' : 'portrait'),
});

const sizeOf = (args: PageSizeArgs): PageSetupArgs =>
  args.widthTwips !== undefined && args.heightTwips !== undefined
    ? { widthTwips: args.widthTwips, heightTwips: args.heightTwips }
    : { paper: PAPER_SIZES.find((entry) => entry.id === args.preset)?.id };

const DEFAULT_COLUMN_GAP = 720;

const columnsSpec: AreaSpec<ColumnArgs> = {
  id: 'docier.command.doc.setColumns',
  label: 'Columns',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (_host, args) => args?.count !== undefined,
  reason: () => 'This control needs a column count',
  run: (host, args) =>
    refitting(host, () =>
      applyTo(host, args.scope, (section) => {
        const count = clamp(args.count ?? 1, 1, 12);
        const space = Math.max(0, Math.round(args.spaceTwips ?? section.columnSpacing));
        const gap = space > 0 ? space : DEFAULT_COLUMN_GAP;
        if (section.columnCount === count && section.columnSpacing === gap) return false;
        section.columnCount = count;
        section.columnSpacing = twip(gap);
        return true;
      }),
    ),
};

const BREAKS: readonly SectionBreakType[] = ['nextPage', 'continuous', 'evenPage', 'oddPage'];

const sectionBreakSpec: AreaSpec<SectionBreakArgs> = {
  id: 'docier.command.insert.sectionBreak',
  label: 'Section break',
  category: 'insert',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['insert'],
  enabledIn: (host) => canBreakSection(host.session, rangeOfSelection(host.selection).start),
  reason: () => 'Place the caret in the text, outside a table, to start a new section',
  run: (host, args) => {
    const { start } = rangeOfSelection(host.selection);
    const type = BREAKS.find((entry) => entry === args?.type) ?? 'nextPage';
    const next = breakSectionAt(host.session, start, type);
    if (next === undefined) return false;
    const slot = host.session.slots().find((entry) => entry.element === next);
    if (slot !== undefined) host.setSelection(caretSelection(slot.start, 'downstream'), 'input');
    return true;
  },
};

const NUMBER_FORMATS: readonly string[] = [
  'decimal',
  'lowerRoman',
  'upperRoman',
  'lowerLetter',
  'upperLetter',
];

const pageNumberingSpec: AreaSpec<PageNumberingArgs> = {
  id: 'docier.command.doc.setPageNumbering',
  label: 'Page numbering',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (_host, args) => args?.start !== undefined || args?.format !== undefined,
  reason: () => 'This control needs a first number or a number format',
  run: (host, args) =>
    applyTo(host, args.scope ?? 'section', (section) => {
      const start =
        args.start === undefined
          ? section.pageNumberStart
          : args.start === 'continue'
            ? undefined
            : clamp(args.start, 0, 99999);
      const wanted = args.format ?? section.pageNumberFormat;
      const format = wanted !== 'decimal' && NUMBER_FORMATS.includes(wanted ?? '') ? wanted : undefined;
      if (start === section.pageNumberStart && format === section.pageNumberFormat) return false;
      section.setPageNumbering({ start, format });
      return true;
    }),
};

const writeBorders = (borders: BordersProperties, args: PageBorderArgs): boolean => {
  const sides = args.sides ?? SIDES;
  if (args.none === true) {
    if (borders.element === undefined) return false;
    borders.remove();
    return true;
  }
  if (args.style === undefined && args.color !== undefined) {
    if (borders.element === undefined) return false;
    const colour = args.color;
    let recoloured = false;
    for (const side of sides) {
      const edge = borders.side(side);
      if (edge.style === undefined || edge.color === colour) continue;
      edge.color = colour;
      recoloured = true;
    }
    return recoloured;
  }
  const style = args.style;
  if (style === undefined) return false;
  const size = (args.sizeEighths ?? 4) as EighthPoint;
  const space = Math.max(0, Math.min(31, Math.round(args.spacePoints ?? 24)));
  let changed = false;
  for (const side of sides) {
    const edge = borders.side(side);
    if (
      edge.style === style &&
      edge.color === args.color &&
      edge.size === size &&
      edge.space === space
    ) {
      continue;
    }
    edge.style = style;
    if (args.color === undefined) edge.color = undefined;
    else edge.color = args.color;
    edge.size = size;
    edge.space = space;
    changed = true;
  }
  if (changed && borders.element !== undefined) setWAttr(borders.element, 'offsetFrom', 'page');
  return changed;
};

const pageBordersSpec = (): AreaSpec<PageBorderArgs> => ({
  id: 'docier.command.doc.setPageBorders',
  label: 'Page borders',
  category: 'doc',
  invalidation: DOCUMENT_INVALIDATION,
  permissions: ['format'],
  enabledIn: (_host, args) =>
    args?.none === true || args?.style !== undefined || args?.color !== undefined,
  reason: () =>
    'This control needs a border style, a colour, or an explicit request to remove borders',
  run: (active, args) =>
    applyTo(active, args.scope ?? 'document', (section) => writeBorders(section.borders, args)),
});

export const pageCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<PageSetupArgs>(
    host,
    setupSpec(
      'docier.command.doc.pageSetup',
      'Page setup',
      'This control needs a paper size, an orientation or a margin',
      (args: PageSetupArgs) => args,
    ),
  ),
  areaCommand<MarginArgs>(
    host,
    setupSpec(
      'docier.command.doc.setMargins',
      'Page margins',
      'This control needs a margin measurement to apply',
      marginsOf,
    ),
  ),
  areaCommand<OrientationArgs>(
    host,
    setupSpec(
      'docier.command.doc.setOrientation',
      'Page orientation',
      'This control needs an orientation of portrait or landscape',
      orientationOf,
    ),
  ),
  areaCommand<PageSizeArgs>(
    host,
    setupSpec(
      'docier.command.doc.setPageSize',
      'Paper size',
      'This control needs a paper size',
      sizeOf,
    ),
  ),
  areaCommand<ColumnArgs>(host, columnsSpec),
  areaCommand<SectionBreakArgs>(host, sectionBreakSpec),
  areaCommand<PageNumberingArgs>(host, pageNumberingSpec),
  areaCommand<PageBorderArgs>(host, pageBordersSpec()),
];
