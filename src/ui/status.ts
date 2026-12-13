import type { Ui } from './context.js';
import { button, togglePopup } from './controls.js';
import { el, setText } from './dom.js';
import { openMenu } from './menu.js';
import type { StringKey } from './strings.js';
import type { ViewControls } from './view.js';

export const createStatusBar = (ui: Ui, view: ViewControls): HTMLElement => {
  const number = new Intl.NumberFormat(ui.language);
  const page = el('span', { class: 'dx-status-page' });
  const words = button({
    label: ui.t('wordCount'),
    text: ' ',
    class: 'dx-status-words',
    run: (node) => {
      togglePopup(ui, node, () => {
        const count = ui.handle.count();
        const line = (label: StringKey, value: number | undefined): HTMLElement =>
          el('div', { class: 'dx-count-line' }, el('span', { text: ui.t(label) }), el('b', { text: number.format(value ?? 0) }));
        return el(
          'div',
          { class: 'dx-count', tabindex: '-1', 'data-autofocus': true },
          el('h3', { class: 'dx-group-title', text: ui.t(ui.look()?.collapsed === false ? 'inSelection' : 'inThisDocument') }),
          line('pages', ui.look()?.page?.pages),
          line('words', count?.words),
          line('characters', count?.characters),
          line('charactersWithoutSpaces', count?.charactersWithoutSpaces),
          line('paragraphs', count?.paragraphs),
        );
      });
    },
  });
  words.setAttribute('aria-expanded', 'false');
  const text = words.querySelector('.dx-button-text') as HTMLElement;

  let timer: number | undefined;
  const count = (): void => {
    timer = undefined;
    const found = ui.handle.count()?.words ?? 0;
    const label = ui.t('wordsCount', { count: number.format(found) });
    setText(text, ui.look()?.collapsed === false ? `${label} · ${ui.t('selected')}` : label);
  };

  const zoom = button({
    label: ui.t('zoom'),
    text: '100%',
    class: 'dx-zoom-value',
    run: (node) => {
      const zoomMenu = view.entries()[0];
      if (typeof zoomMenu === 'object' && zoomMenu.items !== undefined) openMenu(ui, node, zoomMenu.items(), ui.t('zoom'));
    },
  });
  zoom.setAttribute('aria-expanded', 'false');
  const zoomText = zoom.querySelector('.dx-button-text') as HTMLElement;
  const showZoom = (): void => setText(zoomText, `${String(Math.round(view.zoom * 100))}%`);
  view.onChange(showZoom);

  const shownPage = (): number => {
    const frame = ui.handle.root.getBoundingClientRect();
    const middle = frame.top + frame.height / 2;
    const sheet = [...ui.handle.root.querySelectorAll('[data-docier-page]')].find(
      (node) => node.getBoundingClientRect().bottom >= middle,
    );
    return Number(sheet?.getAttribute('data-docier-page') ?? '0') + 1;
  };
  let total = 1;
  let frame: number | undefined;
  const showPage = (): void => {
    frame = undefined;
    setText(page, ui.t('pageOf', { page: Math.min(total, shownPage()), pages: total }));
  };
  const onScroll = (): void => {
    frame ??= requestAnimationFrame(showPage);
  };
  ui.handle.root.addEventListener('scroll', onScroll, { passive: true });

  ui.onUpdate((look) => {
    total = look?.page?.pages ?? 1;
    onScroll();
    window.clearTimeout(timer);
    timer = window.setTimeout(count, 200);
  });
  ui.onDispose(() => {
    window.clearTimeout(timer);
    if (frame !== undefined) cancelAnimationFrame(frame);
    ui.handle.root.removeEventListener('scroll', onScroll);
  });

  return el(
    'footer',
    { class: 'dx-status' },
    page,
    words,
    el('span', { class: 'dx-grow' }),
    button({ icon: 'minus', label: ui.t('zoomOut'), run: () => view.step(-1) }),
    zoom,
    button({ icon: 'plus', label: ui.t('zoomIn'), run: () => view.step(1) }),
  );
};
