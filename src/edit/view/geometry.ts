import type { DocPos, PageFragment } from '../../layout/index.js';
import type { TextAffinity } from '../../api/types.js';
import { ATTR } from '../../render/dom.js';
import type { Mp } from '../../units/index.js';
import { fromCssPx, mp, toCssPx } from '../../units/index.js';
import type { CaretStopEntry, LineEntry, PositionIndex } from '../positions.js';
import type { PagePoint } from '../caret.js';

export interface PageView {
  readonly index: number;
  readonly fragment: PageFragment;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface SurfacePoint {
  readonly left: number;
  readonly top: number;
}

export interface LocatedPoint {
  readonly page: PageView;
  readonly point: PagePoint;
  readonly inside: boolean;
}

export interface Geometry {
  invalidate(): void;
  pages(): readonly PageView[];
  page(index: number): PageView | undefined;
  surface(clientX: number, clientY: number): SurfacePoint;
  place(page: PageView, x: Mp, y: Mp): SurfacePoint;
  locate(clientX: number, clientY: number, target?: EventTarget | null): LocatedPoint | undefined;
  visible(scroller: HTMLElement | undefined): { readonly from: number; readonly to: number };
  px(value: Mp): number;
}

export interface GeometrySource {
  readonly rendered: HTMLElement;
  readonly zoom: number;
  pages(): readonly PageFragment[];
}

export const createGeometry = (source: GeometrySource): Geometry => {
  let cached: readonly PageView[] | undefined;

  const zoomOf = (): number => (source.zoom === 0 ? 1 : source.zoom);

  const build = (): readonly PageView[] => {
    const base = source.rendered.getBoundingClientRect();
    const sheets = new Map<number, HTMLElement>();
    for (const sheet of source.rendered.querySelectorAll<HTMLElement>(`[${ATTR.page}]`)) {
      sheets.set(Number(sheet.getAttribute(ATTR.page) ?? '-1'), sheet);
    }
    const out: PageView[] = [];
    for (const fragment of source.pages()) {
      const sheet = sheets.get(fragment.index);
      if (sheet === undefined) continue;
      const box = sheet.getBoundingClientRect();
      out.push({
        index: fragment.index,
        fragment,
        left: box.left - base.left,
        top: box.top - base.top,
        width: box.width > 0 ? box.width : toCssPx(fragment.page.width, zoomOf()),
        height: box.height > 0 ? box.height : toCssPx(fragment.page.height, zoomOf()),
      });
    }
    return out;
  };

  const pages = (): readonly PageView[] => {
    cached ??= build();
    return cached;
  };

  const surface = (clientX: number, clientY: number): SurfacePoint => {
    const base = source.rendered.getBoundingClientRect();
    return { left: clientX - base.left, top: clientY - base.top };
  };

  const distance = (page: PageView, at: SurfacePoint): number => {
    const dx = Math.max(page.left - at.left, 0, at.left - (page.left + page.width));
    const dy = Math.max(page.top - at.top, 0, at.top - (page.top + page.height));
    return dy * 4 + dx;
  };

  return {
    invalidate: () => {
      cached = undefined;
    },
    pages,
    page: (index) => pages().find((page) => page.index === index),
    surface,
    px: (value) => toCssPx(value, zoomOf()),
    place: (page, x, y) => ({
      left: page.left + toCssPx(mp(x - page.fragment.page.x), zoomOf()),
      top: page.top + toCssPx(mp(y - page.fragment.page.y), zoomOf()),
    }),
    locate: (clientX, clientY, target) => {
      const at = surface(clientX, clientY);
      const sheet = target instanceof Element ? target.closest(`[${ATTR.page}]`) : null;
      const named = sheet === null ? undefined : Number(sheet.getAttribute(ATTR.page));
      const all = pages();
      const own = all.filter((page) => page.index === named && distance(page, at) === 0);
      let best: PageView | undefined;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const page of own.length > 0 ? own : all) {
        const away = distance(page, at);
        if (away < bestDistance) {
          best = page;
          bestDistance = away;
        }
      }
      if (best === undefined) return undefined;
      const left = Math.min(Math.max(at.left - best.left, 0), best.width);
      const top = Math.min(Math.max(at.top - best.top, 0), best.height);
      return {
        page: best,
        inside: bestDistance === 0,
        point: {
          x: mp(best.fragment.page.x + fromCssPx(left, zoomOf())),
          y: mp(best.fragment.page.y + fromCssPx(top, zoomOf())),
        },
      };
    },
    visible: (scroller) => {
      const all = pages();
      const last = all.length - 1;
      if (scroller === undefined || all.length === 0) return { from: 0, to: last };
      const view = scroller.getBoundingClientRect();
      if (view.height <= 0) return { from: 0, to: last };
      const base = source.rendered.getBoundingClientRect();
      const top = view.top - base.top;
      const bottom = view.bottom - base.top;
      let from = last;
      let to = 0;
      all.forEach((page, at) => {
        if (page.top + page.height < top || page.top > bottom) return;
        from = Math.min(from, at);
        to = Math.max(to, at);
      });
      return from > to ? { from: 0, to: 0 } : { from, to };
    },
  };
};

export const lineXAt = (
  index: PositionIndex,
  line: LineEntry,
  pos: DocPos,
  affinity: TextAffinity,
): Mp => {
  const stops = index.stopsOfLine(line);
  const first: CaretStopEntry | undefined = stops[0];
  const last: CaretStopEntry | undefined = stops[stops.length - 1];
  if (first === undefined || last === undefined) return line.box.x;
  if (pos <= first.pos) return first.x;
  if (pos >= last.pos) return last.x;
  if (affinity === 'downstream') return stops.find((stop) => stop.pos >= pos)?.x ?? last.x;
  let found = first;
  for (const stop of stops) if (stop.pos <= pos) found = stop;
  return found.x;
};
