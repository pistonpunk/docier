import type { Ui } from './context.js';
import type { MenuEntry } from './menu.js';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const MAX_FIT = 2.5;
const SIDE_PX = 48;
export const ZOOM_STEPS: readonly number[] = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];

export interface ViewControls {
  readonly zoom: number;
  readonly fitting: boolean;
  readonly ruler: boolean;
  readonly outline: boolean;
  setZoom(zoom: number, at?: { readonly x: number; readonly y: number }): void;
  step(direction: 1 | -1): void;
  fit(): void;
  toggleRuler(): void;
  toggleOutline(): void;
  entries(): readonly MenuEntry[];
  onChange(listener: () => void): void;
}

export const createView = (ui: Ui, startFitted: boolean): ViewControls => {
  const { root } = ui.handle;
  let zoom = 1;
  let fitting = startFitted;
  let widest = 1;
  let ruler = true;
  let outline = false;
  const listeners: (() => void)[] = [];
  const changed = (): void => {
    for (const listener of listeners) listener();
  };

  const apply = (next: number, at?: { readonly x: number; readonly y: number }): void => {
    const wanted = Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next)) * 100) / 100;
    if (wanted === zoom) return;
    const frame = root.getBoundingClientRect();
    const point = at ?? { x: frame.left + frame.width / 2, y: frame.top + frame.height / 3 };
    const sheet = [...root.querySelectorAll<HTMLElement>('[data-docier-page]')].find((page) => {
      const box = page.getBoundingClientRect();
      return box.bottom >= point.y;
    });
    const before = sheet?.getBoundingClientRect();
    const index = sheet?.getAttribute('data-docier-page');
    const ratio = wanted / zoom;
    zoom = wanted;
    ui.handle.setZoom(wanted);
    const after =
      index == null ? undefined : root.querySelector(`[data-docier-page="${index}"]`)?.getBoundingClientRect();
    if (before !== undefined && after !== undefined) {
      root.scrollTop += after.top + (point.y - before.top) * ratio - point.y;
      root.scrollLeft += after.left + (point.x - before.left) * ratio - point.x;
    }
    changed();
  };

  const fitZoom = (): number | undefined => {
    const width = ui.look()?.page?.width;
    if (width === undefined || root.clientWidth === 0) return undefined;
    const pagePx = (width / 1440) * 96;
    return Math.min(widest, Math.max(MIN_ZOOM, (root.clientWidth - (root.clientWidth < 600 ? 16 : SIDE_PX)) / pagePx));
  };

  const refit = (): void => {
    const wanted = fitting ? fitZoom() : undefined;
    if (wanted !== undefined) apply(Math.floor(wanted * 100) / 100);
  };

  const observer = new ResizeObserver(refit);
  observer.observe(root);
  ui.onDispose(() => observer.disconnect());
  let width: number | undefined;
  ui.onUpdate((look) => {
    if (look?.page?.width === width) return;
    width = look?.page?.width;
    refit();
  });

  const onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    fitting = false;
    const speed = event.deltaMode === 0 ? 0.0025 : 0.05;
    const step = Math.abs(event.deltaY) < 4 ? Math.sign(event.deltaY) * 4 : event.deltaY;
    apply(zoom * Math.exp(-Math.max(-60, Math.min(60, step)) * speed), { x: event.clientX, y: event.clientY });
  };
  root.addEventListener('wheel', onWheel, { passive: false });

  let pinch: { readonly distance: number; readonly zoom: number } | undefined;
  const spread = (touches: TouchList): number => {
    const [a, b] = [touches[0], touches[1]];
    return a === undefined || b === undefined ? 0 : Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };
  const onTouchStart = (event: TouchEvent): void => {
    pinch = event.touches.length === 2 ? { distance: spread(event.touches), zoom } : undefined;
  };
  const onTouchMove = (event: TouchEvent): void => {
    const [a, b] = [event.touches[0], event.touches[1]];
    if (pinch === undefined || pinch.distance === 0 || a === undefined || b === undefined) return;
    event.preventDefault();
    fitting = false;
    apply(pinch.zoom * (spread(event.touches) / pinch.distance), {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    });
  };
  root.addEventListener('touchstart', onTouchStart, { passive: true });
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  ui.onDispose(() => {
    root.removeEventListener('wheel', onWheel);
    root.removeEventListener('touchstart', onTouchStart);
    root.removeEventListener('touchmove', onTouchMove);
  });

  const view: ViewControls = {
    get zoom(): number {
      return zoom;
    },
    get fitting(): boolean {
      return fitting;
    },
    get ruler(): boolean {
      return ruler;
    },
    get outline(): boolean {
      return outline;
    },
    setZoom: (next, at) => {
      fitting = false;
      apply(next, at);
      changed();
    },
    step: (direction) => {
      fitting = false;
      const next =
        direction > 0
          ? ZOOM_STEPS.find((value) => value > zoom + 0.01)
          : ZOOM_STEPS.findLast((value) => value < zoom - 0.01);
      apply(next ?? zoom);
    },
    fit: () => {
      fitting = true;
      widest = MAX_FIT;
      refit();
      changed();
    },
    toggleRuler: () => {
      ruler = !ruler;
      changed();
    },
    toggleOutline: () => {
      outline = !outline;
      changed();
    },
    entries: () => [
      {
        label: ui.t('zoom'),
        icon: 'search',
        items: () => [
          { label: ui.t('fitWidth'), checked: fitting && widest > 1, run: view.fit },
          'separator',
          ...ZOOM_STEPS.map((value) => ({
            label: `${String(Math.round(value * 100))}%`,
            checked: !(fitting && widest > 1) && Math.abs(value - zoom) < 0.005,
            run: () => view.setZoom(value),
          })),
        ],
      },
      'separator',
      { label: ui.t('ruler'), checked: ruler, run: view.toggleRuler },
      { label: ui.t('outline'), checked: outline, run: view.toggleOutline },
      {
        label: ui.t('formattingMarks'),
        checked: ui.handle.showMarks,
        run: () => ui.handle.setMarks(!ui.handle.showMarks),
      },
    ],
    onChange: (listener) => {
      listeners.push(listener);
    },
  };
  return view;
};
