import { el, focusable, raise } from './dom.js';

export type Anchor = Element | { readonly x: number; readonly y: number } | DOMRect;

export interface LayerOptions {
  readonly anchor: Anchor;
  readonly class?: string | undefined;
  readonly label?: string | undefined;
  readonly role?: string | undefined;
  readonly side?: 'below' | 'above' | 'beside' | undefined;
  readonly align?: 'start' | 'center' | 'end' | undefined;
  readonly keepFocus?: boolean | undefined;
  readonly matchWidth?: boolean | undefined;
  readonly onClose?: (() => void) | undefined;
}

export interface Layer {
  readonly element: HTMLElement;
  readonly open: boolean;
  place(anchor?: Anchor): void;
  close(refocus?: boolean): void;
}

export interface Layers {
  open(content: Node, options: LayerOptions): Layer;
  closeAll(refocus?: boolean): void;
  closeTop(): void;
  contains(node: Node | null): boolean;
  readonly count: number;
  dispose(): void;
}

const GAP_PX = 4;
const EDGE_PX = 8;

const rectOf = (anchor: Anchor): DOMRect => {
  if (anchor instanceof Element) return anchor.getBoundingClientRect();
  if (anchor instanceof DOMRect) return anchor;
  return new DOMRect(anchor.x, anchor.y, 0, 0);
};

export const placeBeside = (
  element: HTMLElement,
  anchor: Anchor,
  side: LayerOptions['side'] = 'below',
  align: LayerOptions['align'] = 'start',
): void => {
  const at = rectOf(anchor);
  const { innerWidth, innerHeight } = window;
  element.style.maxHeight = `${String(innerHeight - EDGE_PX * 2)}px`;
  const { offsetWidth: width, offsetHeight: height } = element;
  let left: number;
  let top: number;
  if (side === 'beside') {
    left = at.right + width + GAP_PX > innerWidth - EDGE_PX ? at.left - width - GAP_PX : at.right + GAP_PX;
    top = at.top - EDGE_PX / 2;
  } else {
    left =
      align === 'center' ? at.left + (at.width - width) / 2 : align === 'end' ? at.right - width : at.left;
    const below = at.bottom + GAP_PX;
    const above = at.top - height - GAP_PX;
    const fitsBelow = below + height <= innerHeight - EDGE_PX;
    const fitsAbove = above >= EDGE_PX;
    top = side === 'above' ? (fitsAbove ? above : below) : fitsBelow || !fitsAbove ? below : above;
  }
  const x = Math.max(EDGE_PX, Math.min(left, innerWidth - width - EDGE_PX));
  const y = Math.max(EDGE_PX, Math.min(top, innerHeight - height - EDGE_PX));
  element.style.left = `${String(Math.round(x))}px`;
  element.style.top = `${String(Math.round(y))}px`;
};

interface Entry extends Layer {
  readonly anchor: Anchor;
  readonly options: LayerOptions;
}

export const createLayers = (host: HTMLElement, refocusEditor: () => void): Layers => {
  const stack: Entry[] = [];

  const closeFrom = (index: number, refocus: boolean): void => {
    const closing = stack.splice(index);
    if (closing.length === 0) return;
    const held = closing.some((entry) => entry.element.contains(document.activeElement));
    for (const entry of closing.reverse()) {
      entry.element.remove();
      const { anchor, options } = entry;
      if (anchor instanceof Element && anchor.hasAttribute('aria-expanded')) {
        anchor.setAttribute('aria-expanded', 'false');
      }
      options.onClose?.();
    }
    if (refocus && (held || document.activeElement === document.body)) refocusEditor();
  };

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Node | null;
    const inside = stack.findLastIndex((entry) => entry.element.contains(target));
    const keep = inside + 1;
    const opener = stack[keep]?.anchor;
    if (opener instanceof Element && opener.contains(target)) return;
    if (stack.length > keep) closeFrom(keep, false);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const top = stack.at(-1);
    if (top === undefined) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const { anchor } = top;
      closeFrom(stack.length - 1, stack.length === 1);
      if (stack.length > 0 && anchor instanceof HTMLElement) anchor.focus();
      return;
    }
    if (event.key !== 'Tab' || !top.element.contains(document.activeElement)) return;
    const items = focusable(top.element);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length];
    if (next === undefined) return;
    event.preventDefault();
    next.focus();
  };

  const onScroll = (event: Event): void => {
    if (stack.some((entry) => entry.element.contains(event.target as Node))) return;
    const loose = stack.findIndex((entry) => !(entry.anchor instanceof Element));
    if (loose >= 0) closeFrom(loose, true);
    for (const entry of stack) entry.place();
  };

  const onResize = (): void => {
    for (const entry of stack) entry.place();
  };

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onResize);

  return {
    open: (content, options) => {
      const element = el('div', {
        class: `dx-layer ${options.class ?? ''}`,
        role: options.role,
        'aria-label': options.label,
      });
      element.append(content);
      const { anchor } = options;
      const within = stack.findLastIndex(
        (entry) => anchor instanceof Element && entry.element.contains(anchor),
      );
      closeFrom(within + 1, false);
      raise(host, element);
      if (options.matchWidth === true && anchor instanceof Element) {
        element.style.minWidth = `${String(anchor.getBoundingClientRect().width)}px`;
      }
      const entry: Entry = {
        element,
        anchor,
        options,
        get open(): boolean {
          return stack.includes(entry);
        },
        place: (next) => placeBeside(element, next ?? anchor, options.side, options.align),
        close: (refocus = true) => {
          const at = stack.indexOf(entry);
          if (at >= 0) closeFrom(at, refocus);
        },
      };
      stack.push(entry);
      entry.place();
      if (anchor instanceof Element && anchor.hasAttribute('aria-expanded')) {
        anchor.setAttribute('aria-expanded', 'true');
      }
      if (options.keepFocus !== true) {
        const wanted = element.querySelector<HTMLElement>('[data-autofocus]') ?? focusable(element)[0];
        wanted?.focus({ preventScroll: true });
        if (wanted instanceof HTMLInputElement) wanted.select();
      }
      return entry;
    },
    closeAll: (refocus = false) => closeFrom(0, refocus),
    closeTop: () => closeFrom(Math.max(0, stack.length - 1), false),
    contains: (node) => node !== null && stack.some((entry) => entry.element.contains(node)),
    get count(): number {
      return stack.length;
    },
    dispose: () => {
      closeFrom(0, false);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    },
  };
};
