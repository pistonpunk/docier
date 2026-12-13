export interface DragPoint {
  readonly x: number;
  readonly y: number;
  readonly shift: boolean;
  readonly copy: boolean;
}

export interface DragHandlers {
  readonly move: (point: DragPoint) => void;
  readonly end: (point: DragPoint, cancelled: boolean) => void;
}

export interface DragOptions {
  readonly owner: Document;
  readonly scroller: () => HTMLElement | undefined;
  readonly autoscroll: boolean;
}

const EDGE_PX = 36;
const MAX_STEP_PX = 28;

const pointOf = (event: PointerEvent): DragPoint => ({
  x: event.clientX,
  y: event.clientY,
  shift: event.shiftKey,
  copy: event.ctrlKey || event.altKey || event.metaKey,
});

const speed = (at: number, from: number, to: number): number => {
  if (at < from + EDGE_PX) return -Math.min(1, (from + EDGE_PX - at) / (EDGE_PX * 2));
  if (at > to - EDGE_PX) return Math.min(1, (at - (to - EDGE_PX)) / (EDGE_PX * 2));
  return 0;
};

export const startDrag = (
  event: PointerEvent,
  options: DragOptions,
  handlers: DragHandlers,
): (() => void) => {
  const view = options.owner.defaultView;
  const target: EventTarget = view ?? options.owner;
  let last = pointOf(event);
  let frame: number | undefined;
  let finished = false;

  const tick = (): void => {
    frame = undefined;
    if (finished || view === null) return;
    const scroller = options.scroller();
    if (scroller === undefined) return;
    const box = scroller.getBoundingClientRect();
    const dy = speed(last.y, box.top, box.bottom) * MAX_STEP_PX;
    const dx =
      scroller.scrollWidth > scroller.clientWidth
        ? speed(last.x, box.left, box.right) * MAX_STEP_PX
        : 0;
    if (dx === 0 && dy === 0) return;
    const before = `${String(scroller.scrollLeft)},${String(scroller.scrollTop)}`;
    scroller.scrollLeft += dx;
    scroller.scrollTop += dy;
    if (`${String(scroller.scrollLeft)},${String(scroller.scrollTop)}` !== before) {
      handlers.move(last);
    }
    frame = view.requestAnimationFrame(tick);
  };

  const finish = (point: DragPoint, cancelled: boolean): void => {
    if (finished) return;
    finished = true;
    if (frame !== undefined) view?.cancelAnimationFrame(frame);
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
    target.removeEventListener('keydown', onKey, true);
    handlers.end(point, cancelled);
  };

  const onMove = (raw: Event): void => {
    const moved = raw as PointerEvent;
    if (moved.pointerType === 'mouse' && moved.buttons === 0) {
      finish(last, false);
      return;
    }
    last = pointOf(moved);
    handlers.move(last);
    if (options.autoscroll && frame === undefined && view !== null) {
      frame = view.requestAnimationFrame(tick);
    }
  };
  const onUp = (raw: Event): void => finish(pointOf(raw as PointerEvent), false);
  const onCancel = (): void => finish(last, true);
  const onKey = (raw: Event): void => {
    const key = raw as KeyboardEvent;
    if (key.key !== 'Escape') return;
    key.preventDefault();
    key.stopPropagation();
    finish(last, true);
  };

  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('keydown', onKey, true);
  return () => finish(last, true);
};
