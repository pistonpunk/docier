import type { LivePreview } from '../api/editor.js';
import type { Ui } from './context.js';
import { button } from './controls.js';
import { el, focusable, raise } from './dom.js';
import type { Child } from './dom.js';

export interface PanelContext {
  readonly preview: LivePreview;
  readonly close: () => void;
  apply(command: string, args?: unknown): void;
  settled(task: () => void): void;
}

export interface PanelOptions {
  readonly title: string;
  readonly wide?: boolean | undefined;
  readonly done?: string | undefined;
  readonly plain?: boolean | undefined;
  readonly canApply?: (() => boolean) | undefined;
  readonly submit?: ((context: PanelContext) => Promise<boolean> | boolean) | undefined;
  readonly build: (context: PanelContext) => readonly Child[];
}

let open: (() => void) | undefined;

const EDGE_PX = 12;

export const openPanel = (ui: Ui, options: PanelOptions): void => {
  open?.();
  ui.layers.closeAll(false);
  const preview = ui.handle.preview();
  let last: Promise<unknown> = Promise.resolve();

  const close = (): void => {
    if (open !== close) return;
    open = undefined;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', hold);
    ui.handle.root.removeEventListener('pointerdown', onPage, true);
    element.remove();
    ui.focus();
  };
  const cancel = (): void => {
    void last.finally(() => preview.cancel());
    close();
  };
  const submit = (): void => {
    void last.then(async () => {
      if (options.submit !== undefined && !(await options.submit(context))) return;
      close();
    });
  };
  const context: PanelContext = {
    preview,
    close,
    apply: (command, args) => {
      last = last.then(() => preview.run(command, args));
    },
    settled: (task) => {
      void last.then(() => {
        if (open === close) task();
      });
    },
  };

  const title = el('h2', { class: 'dx-panel-title', text: options.title });
  const header = el(
    'header',
    { class: 'dx-panel-head' },
    title,
    button({ icon: 'close', label: ui.t('close'), run: options.plain === true ? close : cancel }),
  );
  const body = el('div', { class: 'dx-panel-body' }, ...options.build(context));
  const footer =
    options.plain === true
      ? undefined
      : el(
          'footer',
          { class: 'dx-panel-foot' },
          button({ label: ui.t('cancel'), text: ui.t('cancel'), run: cancel }),
          button({ label: options.done ?? ui.t('done'), text: options.done ?? ui.t('done'), class: 'dx-primary', run: submit }),
        );
  const element = el(
    'section',
    {
      class: `dx-panel ${options.wide === true ? 'dx-panel-wide' : ''}`,
      role: 'dialog',
      'aria-label': options.title,
    },
    header,
    body,
    footer,
  );

  const place = (left: number, top: number): void => {
    const { offsetWidth, offsetHeight } = element;
    const x = Math.max(EDGE_PX, Math.min(left, window.innerWidth - offsetWidth - EDGE_PX));
    const y = Math.max(EDGE_PX, Math.min(top, window.innerHeight - offsetHeight - EDGE_PX));
    element.style.left = `${String(Math.round(x))}px`;
    element.style.top = `${String(Math.round(y))}px`;
  };
  const onPage = (): void => {
    if (options.submit === undefined) close();
    else cancel();
  };
  const hold = (): void => place(element.offsetLeft, element.offsetTop);

  const onKey = (event: KeyboardEvent): void => {
    if (ui.layers.count > 0 || !element.contains(document.activeElement)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (options.plain === true) close();
      else cancel();
    } else if (event.key === 'Enter' && options.plain !== true) {
      const target = document.activeElement;
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLButtonElement) return;
      event.preventDefault();
      event.stopPropagation();
      (target as HTMLElement | null)?.blur();
      submit();
    } else if (event.key === 'Tab') {
      const items = focusable(element);
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length];
      event.preventDefault();
      next?.focus();
    }
  };

  header.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('button') !== null || event.button !== 0) return;
    event.preventDefault();
    const dx = event.clientX - element.offsetLeft;
    const dy = event.clientY - element.offsetTop;
    header.setPointerCapture(event.pointerId);
    const move = (moving: PointerEvent): void => place(moving.clientX - dx, moving.clientY - dy);
    const stop = (): void => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', stop);
      header.removeEventListener('pointercancel', stop);
    };
    header.addEventListener('pointermove', move);
    header.addEventListener('pointerup', stop);
    header.addEventListener('pointercancel', stop);
  });

  open = close;
  raise(ui.root, element);
  const frame = ui.root.getBoundingClientRect();
  place(frame.right - element.offsetWidth - 24, frame.top + 112);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', hold);
  ui.handle.root.addEventListener('pointerdown', onPage, true);
  const start = element.querySelector<HTMLElement>('[data-autofocus]') ?? focusable(body)[0];
  start?.focus({ preventScroll: true });
  if (start instanceof HTMLInputElement) start.select();
};

export const closePanel = (): void => open?.();

export const group = (title: string, ...children: readonly Child[]): HTMLElement =>
  el('section', { class: 'dx-group' }, el('h3', { class: 'dx-group-title', text: title }), ...children);

export const row = (...children: readonly Child[]): HTMLElement =>
  el('div', { class: 'dx-row' }, ...children);
