import type { StyleSummary } from '../edit/survey.js';
import type { Ui } from './context.js';
import type { Choice } from './controls.js';
import { button } from './controls.js';
import { openStylePanel } from './dialogs/style.js';
import { el } from './dom.js';
import { menuList } from './menu.js';
import type { StringKey } from './strings.js';

const NAMES: Readonly<Record<string, StringKey>> = {
  normal: 'styleNormal',
  title: 'styleTitle',
  subtitle: 'styleSubtitle',
  header: 'header',
  footer: 'footer',
  'list paragraph': 'styleListParagraph',
  'no spacing': 'styleNoSpacing',
  quote: 'styleQuote',
  'intense quote': 'styleIntenseQuote',
  caption: 'styleCaption',
};

export const styleName = (ui: Ui, name: string): string => {
  const known = NAMES[name.toLowerCase()];
  if (known !== undefined) return ui.t(known);
  const level = /^heading ([1-9])$/i.exec(name)?.[1];
  return level === undefined ? name : ui.t('styleHeading', { level });
};

const MAX_PREVIEW_PX = 24;

const previewStyle = (style: StyleSummary): Readonly<Record<string, string>> => {
  const { look } = style;
  const size = Math.max(12, Math.min(MAX_PREVIEW_PX, ((look.sizeHalfPoints ?? 22) / 2) * 1.15));
  const plain = look.color === undefined || look.color === 'auto' || /^(000000|FFFFFF)$/i.test(look.color);
  return {
    'font-size': `${String(size)}px`,
    'font-weight': look.bold ? '700' : '400',
    'font-style': look.italic ? 'italic' : 'normal',
    'font-variant-caps': look.smallCaps ? 'small-caps' : 'normal',
    'text-transform': look.allCaps ? 'uppercase' : 'none',
    'text-decoration': look.underline ? 'underline' : 'none',
    ...(look.fontFamily === undefined ? {} : { 'font-family': `"${look.fontFamily}", sans-serif` }),
    ...(plain ? {} : { color: `#${look.color ?? ''}` }),
  };
};

const PROMINENT = /^(Normal|Title|Subtitle|Heading[1-4])$/;

export const styleChoices = (ui: Ui): readonly Choice<string>[] =>
  ui.handle.styles().map((style) => ({ value: style.id, label: styleName(ui, style.name) }));

export const styleMenu = (ui: Ui, close: () => void): HTMLElement => {
  const current = ui.look()?.paragraph.styleId;
  const styles = ui.handle.styles();
  const main = styles.filter((style) => style.used || PROMINENT.test(style.id) || style.id === current);
  const rest = styles.filter((style) => !main.includes(style));
  const option = (style: StyleSummary): HTMLElement => {
    const name = styleName(ui, style.name);
    const node = el(
      'div',
      { class: 'dx-style-row', 'data-selected': style.id === current },
      el('button', {
        class: 'dx-style-apply',
        type: 'button',
        'data-autofocus': style.id === current,
        'aria-pressed': String(style.id === current),
        text: name,
        style: previewStyle(style),
        on: {
          mousedown: (event: MouseEvent) => event.preventDefault(),
          click: () => {
            close();
            void ui.run('style.apply', { styleId: style.id });
          },
        },
      }),
      button({
        icon: 'edit',
        label: ui.t('changeStyle', { name }),
        class: 'dx-style-edit',
        run: () => {
          close();
          openStylePanel(ui, style.id);
        },
      }),
    );
    return node;
  };
  const list = el('div', { class: 'dx-style-list' }, ...main.map(option));
  if (rest.length > 0) {
    const more = el('details', { class: 'dx-style-rest' }, el('summary', { text: ui.t('moreStyles') }), ...rest.map(option));
    list.append(more);
  }
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const rows = [...list.querySelectorAll<HTMLElement>('.dx-style-apply')].filter((node) => node.offsetParent !== null);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
  });
  const chosen = styles.find((style) => style.id === current);
  const foot = menuList(
    ui,
    [
      chosen !== undefined && {
        label: ui.t('updateStyle', { name: styleName(ui, chosen.name) }),
        run: () => void ui.run('style.define', { styleId: chosen.id, fromSelection: true }),
      },
      { label: ui.t('newStyle'), icon: 'plus', run: () => openStylePanel(ui, undefined) },
    ],
    ui.t('textStyle'),
  );
  foot.querySelector('[data-autofocus]')?.removeAttribute('data-autofocus');
  return el('div', {}, list, foot);
};
