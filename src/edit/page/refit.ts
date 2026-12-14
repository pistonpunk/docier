import type { XmlElement } from '../../ooxml/xml/index.js';
import { emu, emuToTwip, twip, twipToEmu } from '../../units/index.js';
import type { AreaHost } from '../areas/support.js';
import { writingAt } from '../areas/support.js';
import { extentOf, setExtent, wrapOfDrawing } from '../picture/drawing.js';
import type { TwipSize } from '../picture/size.js';
import { fitInside } from '../picture/size.js';
import { drawingsIn, roomAt } from '../picture/target.js';
import { cellTrailOf } from '../scope.js';
import type { ParagraphSlot } from '../session.js';
import { MIN_COLUMN_TWIPS, scaleWidths } from '../table/structure.js';
import type { TableTarget } from '../table/target.js';
import { commitShape, gridFor, roomFor, tableTargetOf } from '../table/target.js';

interface Fit<S, R> {
  readonly size: S;
  readonly room: R;
}

interface Fitted<S, R> extends Fit<S, R> {
  readonly written: S;
}

interface PlacedTable extends Fit<readonly number[], number> {
  readonly target: TableTarget;
  readonly depth: number;
}

interface PlacedPicture extends Fit<TwipSize, TwipSize> {
  readonly slot: ParagraphSlot;
}

const FILLED = 0.98;
const SLACK_TWIPS = 20;

const tablesFitted = new WeakMap<XmlElement, Fitted<readonly number[], number>>();
const picturesFitted = new WeakMap<XmlElement, Fitted<TwipSize, TwipSize>>();

const sum = (widths: readonly number[]): number => widths.reduce((total, width) => total + width, 0);

const sameWidths = (one: readonly number[], other: readonly number[]): boolean =>
  one.length === other.length && one.every((width, at) => Math.abs(width - (other[at] ?? 0)) <= 1);

const sameSize = (one: TwipSize, other: TwipSize): boolean =>
  Math.abs(one.widthTwips - other.widthTwips) <= 1 && Math.abs(one.heightTwips - other.heightTwips) <= 1;

const originalOf = <S, R>(
  known: Fitted<S, R> | undefined,
  now: Fit<S, R>,
  same: (one: S, other: S) => boolean,
): Fit<S, R> => (known !== undefined && same(known.written, now.size) ? known : now);

const followsRoom = ({ target, size, room }: PlacedTable): boolean => {
  const { type } = target.table.properties.width;
  return type === 'pct' || (type !== 'dxa' && sum(size) <= room + SLACK_TWIPS);
};

const tablesOf = (host: AreaHost): Map<XmlElement, PlacedTable> => {
  const out = new Map<XmlElement, PlacedTable>();
  for (const slot of host.session.slots()) {
    if (slot.cell === undefined) continue;
    const trail = cellTrailOf(slot.element);
    const element = trail[trail.length - 1]?.table;
    if (element === undefined || out.has(element)) continue;
    const target = tableTargetOf(host, slot.start);
    if (target === undefined) continue;
    const room = roomFor(host, target) - Math.max(0, target.table.properties.indentation ?? 0);
    if (!Number.isFinite(room) || room <= 0) continue;
    out.set(element, { target, depth: trail.length, size: gridFor(host, target).widths, room });
  }
  return out;
};

const picturesOf = (host: AreaHost): Map<XmlElement, PlacedPicture> => {
  const out = new Map<XmlElement, PlacedPicture>();
  for (const slot of host.session.slots()) {
    for (const { element } of drawingsIn(host.session.model, slot.element)) {
      const extent = extentOf(element);
      if (extent === undefined || ['front', 'behind'].includes(wrapOfDrawing(element))) continue;
      out.set(element, {
        slot,
        size: { widthTwips: emuToTwip(emu(extent.cx)), heightTwips: emuToTwip(emu(extent.cy)) },
        room: roomAt(host.session, slot.start),
      });
    }
  }
  return out;
};

const tableWidths = ({ size, room }: Fit<readonly number[], number>, next: number): readonly number[] => {
  const width = sum(size);
  const wanted = width >= room * FILLED ? (width * next) / room : Math.min(width, next);
  return Math.abs(wanted - width) < 1
    ? size
    : scaleWidths(size, Math.max(size.length * MIN_COLUMN_TWIPS, Math.round(wanted)));
};

const pictureSize = ({ size, room }: Fit<TwipSize, TwipSize>, next: TwipSize): TwipSize =>
  fitInside(size, {
    widthTwips: size.widthTwips <= room.widthTwips + SLACK_TWIPS ? next.widthTwips : Infinity,
    heightTwips: size.heightTwips <= room.heightTwips + SLACK_TWIPS ? next.heightTwips : Infinity,
  });

const refitTables = (host: AreaHost, before: ReadonlyMap<XmlElement, PlacedTable>): void => {
  const deepest = Math.max(0, ...[...before.values()].map((table) => table.depth));
  for (let depth = 1; depth <= deepest; depth += 1) {
    let changed = false;
    for (const [element, now] of tablesOf(host)) {
      const old = before.get(element);
      if (old === undefined || now.depth !== depth || Math.abs(now.room - old.room) <= 1) continue;
      if (followsRoom(now)) continue;
      const original = originalOf(tablesFitted.get(element), old, sameWidths);
      const written = tableWidths(original, now.room);
      if (sameWidths(written, now.size)) continue;
      const grid = gridFor(host, now.target);
      grid.widths = [...written];
      commitShape(host, now.target, grid);
      host.session.model.context.forgetSubtree(element);
      tablesFitted.set(element, { size: original.size, room: original.room, written });
      changed = true;
    }
    if (changed) host.session.relayout();
  }
};

const refitPictures = (host: AreaHost, before: ReadonlyMap<XmlElement, PlacedPicture>): void => {
  writingAt(host, () => {
    let changed = false;
    for (const [element, now] of picturesOf(host)) {
      const old = before.get(element);
      if (old === undefined || sameSize(now.room, old.room)) continue;
      const original = originalOf(picturesFitted.get(element), old, sameSize);
      const written = pictureSize(original, now.room);
      if (sameSize(written, now.size)) continue;
      setExtent(element, twipToEmu(twip(written.widthTwips)), twipToEmu(twip(written.heightTwips)));
      host.session.model.context.forgetSubtree(now.slot.element);
      host.session.touched(now.slot.story);
      picturesFitted.set(element, { size: original.size, room: original.room, written });
      changed = true;
    }
    return changed;
  });
};

export const refitting = (host: AreaHost, write: () => boolean): boolean => {
  const tables = tablesOf(host);
  const pictures = picturesOf(host);
  if (!write()) return false;
  if (tables.size === 0 && pictures.size === 0) return true;
  host.session.relayout();
  refitTables(host, tables);
  refitPictures(host, pictures);
  return true;
};
