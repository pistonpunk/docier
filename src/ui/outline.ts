import type { Ui } from './context.js';
import { button } from './controls.js';
import { el } from './dom.js';
import type { ViewControls } from './view.js';

export const createOutline = (ui: Ui, view: ViewControls): HTMLElement => {
  const list = el('nav', { class: 'dx-outline-list', 'aria-label': ui.t('outline') });
  const element = el(
    'aside',
    { class: 'dx-side dx-side-left', hidden: true },
    el(
      'header',
      { class: 'dx-side-head' },
      el('h2', { text: ui.t('outline') }),
      button({ icon: 'close', label: ui.t('close'), run: () => view.toggleOutline() }),
    ),
    list,
  );
  let key = '';
  const draw = (): void => {
    if (!view.outline) return;
    const headings = ui.handle.headings();
    const caret = ui.look()?.range.end ?? 0;
    const current = headings.findLast((heading) => heading.pos <= caret);
    const next = JSON.stringify([headings, current?.pos]);
    if (next === key) return;
    key = next;
    list.replaceChildren(
      ...(headings.length === 0
        ? [el('p', { class: 'dx-hint', text: ui.t('noHeadings') })]
        : headings.map((heading) =>
            el('button', {
              class: 'dx-outline-item',
              type: 'button',
              text: heading.text,
              title: heading.text,
              'aria-current': heading === current ? 'true' : undefined,
              style: { '--level': String(heading.level - 1) },
              on: { click: () => void ui.run('selection.setCaret', { pos: heading.pos }) },
            }),
          )),
    );
  };
  let timer: number | undefined;
  ui.onUpdate(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(draw, 120);
  });
  view.onChange(() => {
    element.hidden = !view.outline;
    key = '';
    draw();
  });
  ui.onDispose(() => window.clearTimeout(timer));
  return element;
};
