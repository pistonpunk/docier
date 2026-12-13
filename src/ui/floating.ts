import type { EditorLook } from '../edit/state.js';
import { BLOCK_EVENT } from '../edit/placeholders/outline.js';
import { actionButton } from './actions.js';
import { colourPanel } from './colour.js';
import type { Ui } from './context.js';
import { button, setEnabled, togglePopup } from './controls.js';
import { openImagePanel } from './dialogs/image.js';
import { openPageNumbers, openRegionOptions } from './dialogs/region.js';
import { openSplitCells, openTableBorders, openTablePanel } from './dialogs/table.js';
import { el, setText } from './dom.js';
import { replaceImage } from './image.js';
import { openLinkEditor } from './link.js';
import { openMenu } from './menu.js';
import { blockCard, chipCard } from './placeholder-cards.js';
import { tableEntries } from './menubar.js';

type Where = 'above' | 'below';

interface Card {
  readonly element: HTMLElement;
  readonly side: Where | 'docked';
  readonly box?: (look: EditorLook) => DOMRect | undefined;
  readonly key: (look: EditorLook) => string | undefined;
  readonly update?: (look: EditorLook) => void;
}

const GAP_PX = 8;
const EDGE_PX = 6;

const line = (): HTMLElement => el('span', { class: 'dx-bar-line' });

const bar = (label: string, ...children: readonly (HTMLElement | false)[]): HTMLElement =>
  el('div', { class: 'dx-float', role: 'toolbar', 'aria-label': label }, ...children);

export const createFloating = (ui: Ui, dock: HTMLElement): HTMLElement => {
  const layer = el('div', { class: 'dx-floats' });
  const { root } = ui.handle;

  const sheetOf = (page: number): DOMRect | undefined =>
    root.querySelector(`[data-docier-page="${String(page)}"]`)?.getBoundingClientRect();
  const around = (boxes: readonly DOMRect[]): DOMRect | undefined => {
    const first = boxes[0];
    if (first === undefined) return undefined;
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  };

  const fill = button({
    icon: 'fill',
    label: ui.t('cellColour'),
    menu: true,
    class: 'dx-icon-menu',
    run: (node) => {
      togglePopup(
        ui,
        node,
        (close) =>
          colourPanel(ui, {
            value: ui.look()?.table?.fill,
            none: ui.t('noColour'),
            pick: (colour) => {
              close();
              void ui.run('table.setShading', { fill: colour ?? 'none' });
            },
          }),
        { class: 'dx-colour-layer' },
      );
    },
  });
  const more = button({
    icon: 'more',
    label: ui.t('more'),
    run: (node) => {
      node.setAttribute('aria-expanded', 'false');
      openMenu(ui, node, tableEntries(ui), ui.t('table'));
    },
  });
  const merge = actionButton(ui, 'mergeCells');
  const split = button({ icon: 'split', label: ui.t('splitCells'), run: () => openSplitCells(ui) });

  const table: Card = {
    element: bar(
      ui.t('table'),
      actionButton(ui, 'rowAbove'),
      actionButton(ui, 'rowBelow'),
      actionButton(ui, 'columnLeft'),
      actionButton(ui, 'columnRight'),
      line(),
      merge,
      split,
      fill,
      button({ icon: 'borders', label: ui.t('tableBorders'), run: () => openTableBorders(ui) }),
      line(),
      actionButton(ui, 'deleteRow'),
      actionButton(ui, 'deleteColumn'),
      actionButton(ui, 'deleteTable'),
      line(),
      button({ icon: 'settings', label: ui.t('tableSettings'), run: () => openTablePanel(ui) }),
      more,
    ),
    side: 'docked',
    key: (look) => (look.table?.box === undefined || look.picture !== undefined ? undefined : 'table'),
    update: (look) => {
      const several = (look.table?.selectedCells ?? 0) > 1;
      merge.hidden = !several;
      setEnabled(split, look.table !== undefined);
    },
  };

  const picture: Card = {
    element: bar(
      ui.t('image'),
      actionButton(ui, 'wrapInline'),
      actionButton(ui, 'wrapSquare'),
      actionButton(ui, 'wrapTop'),
      actionButton(ui, 'wrapBehind'),
      actionButton(ui, 'wrapFront'),
      line(),
      button({ icon: 'alignLeft', label: ui.t('left'), run: () => void ui.run('object.align', { align: 'left' }) }),
      button({ icon: 'alignCenter', label: ui.t('center'), run: () => void ui.run('object.align', { align: 'center' }) }),
      button({ icon: 'alignRight', label: ui.t('right'), run: () => void ui.run('object.align', { align: 'right' }) }),
      line(),
      button({ icon: 'replace', label: ui.t('replaceImage'), run: () => void replaceImage(ui) }),
      button({ icon: 'settings', label: ui.t('imageSettings'), run: () => openImagePanel(ui) }),
      actionButton(ui, 'deleteImage'),
    ),
    side: 'docked',
    key: (look) => look.picture?.objectId,
  };

  const address = el('a', { class: 'dx-link-url', target: '_blank', rel: 'noopener noreferrer' });
  const link: Card = {
    element: bar(
      ui.t('link'),
      address,
      button({
        icon: 'copy',
        label: ui.t('copyLink'),
        run: () => {
          const url = ui.look()?.link?.url;
          if (url === undefined) return;
          void navigator.clipboard.writeText(url).then(
            () => ui.notify(ui.t('copied')),
            () => ui.notify(ui.t('copyBlocked')),
          );
        },
      }),
      button({ icon: 'edit', label: ui.t('editLink'), run: () => openLinkEditor(ui) }),
      button({ icon: 'unlink', label: ui.t('removeLink'), run: () => void ui.run('format.removeLink') }),
    ),
    side: 'below',
    key: (look) =>
      look.link === undefined || look.picture !== undefined || !look.collapsed ? undefined : `link:${String(look.link.range.start)}`,
    box: (look) => (look.link === undefined ? undefined : around(ui.handle.boxesOf(look.link.range))),
    update: (look) => {
      const url = look.link?.url ?? '';
      setText(address, url.replace(/^(https?:\/\/|mailto:)/, ''));
      if (/^(https?:|mailto:|tel:)/i.test(url)) address.href = url;
      else address.removeAttribute('href');
    },
  };

  const chip = chipCard(ui);
  const chipEntry: Card = {
    element: chip.element,
    side: 'below',
    key: (look) => (look.placeholder === undefined ? undefined : `chip:${String(look.placeholder.id)}`),
    box: (look) =>
      look.placeholder === undefined ? undefined : around(ui.handle.boxesOf(look.placeholder.range)),
    update: (look) => {
      if (look.placeholder !== undefined) chip.show(look.placeholder);
    },
  };

  const regionName = el('b', { class: 'dx-region-name' });
  const region: Card = {
    element: bar(
      ui.t('headersFooters'),
      regionName,
      button({ label: ui.t('pageNumbers'), text: ui.t('pageNumbers'), icon: 'number', run: () => openPageNumbers(ui) }),
      button({ label: ui.t('options'), text: ui.t('options'), icon: 'settings', run: () => openRegionOptions(ui) }),
      button({
        label: ui.t('done'),
        text: ui.t('done'),
        class: 'dx-primary',
        run: () => void ui.run('insert.closeHeaderFooter'),
      }),
    ),
    side: 'below',
    key: (look) => (look.region === undefined ? undefined : 'region'),
    box: (look) => {
      const { region: at, page } = look;
      if (at === undefined || page === undefined) return undefined;
      const sheet = sheetOf(at.page);
      if (sheet === undefined) return undefined;
      const scale = (96 / 1440) * ui.zoom;
      const edge = at.kind === 'header' ? page.margins.top * scale : sheet.height - page.margins.bottom * scale - 44;
      return new DOMRect(sheet.left + page.margins.left * scale, sheet.top + edge - GAP_PX, 10, 0);
    },
    update: (look) => {
      const at = look.region;
      if (at === undefined) return;
      const name = ui.t(at.kind === 'header' ? 'header' : 'footer');
      const variant = at.variant === 'first' ? ui.t('firstPage') : at.variant === 'even' ? ui.t('evenPages') : undefined;
      const parts = [name, variant, at.section > 0 ? ui.t('sectionNumber', { number: at.section + 1 }) : undefined];
      setText(regionName, parts.filter((part) => part !== undefined).join(' · '));
    },
  };

  const cards: readonly Card[] = [region, picture, table, chipEntry, link];
  let dismissed: string | undefined;

  const place = (): void => {
    const look = ui.look();
    const stage = layer.getBoundingClientRect();
    const live = look !== undefined && !ui.painting;
    const chosen = live
      ? cards.filter((card) => {
          const key = card.key(look);
          return key !== undefined && key !== dismissed && ui.enabled('edit.insertText', { text: 'a' });
        })
      : [];
    const shown = chosen.includes(picture) || chosen.includes(chipEntry) ? chosen.filter((card) => card !== link) : chosen;
    const taken: { top: number; bottom: number; left: number; right: number }[] = [];
    for (const card of cards) {
      const { element } = card;
      if (card.side === 'docked') {
        const on = look !== undefined && shown.includes(card);
        if (on) card.update?.(look);
        if (on !== element.isConnected) {
          if (on) dock.append(element);
          else element.remove();
        }
        continue;
      }
      const box = look !== undefined && shown.includes(card) ? card.box?.(look) : undefined;
      if (look === undefined || box === undefined || box.bottom < stage.top - 4 || box.top > stage.bottom + 4) {
        if (element.isConnected) element.remove();
        continue;
      }
      if (!element.isConnected) layer.append(element);
      card.update?.(look);
      const { offsetWidth: width, offsetHeight: height } = element;
      const above = box.top - height - GAP_PX;
      const below = box.bottom + GAP_PX;
      const fits = (top: number): boolean => top >= stage.top + EDGE_PX && top + height <= stage.bottom - EDGE_PX;
      const order = card.side === 'above' ? [above, below] : [below, above];
      let top = order.find(fits) ?? stage.top + EDGE_PX;
      const left = Math.max(stage.left + EDGE_PX, Math.min(box.left, stage.right - width - EDGE_PX));
      for (const other of taken) {
        if (top < other.bottom && top + height > other.top && left < other.right && left + width > other.left) {
          top = fits(other.bottom + 4) ? other.bottom + 4 : other.top - height - 4;
        }
      }
      taken.push({ top, bottom: top + height, left, right: left + width });
      element.style.transform = `translate(${String(Math.round(left - stage.left))}px, ${String(Math.round(top - stage.top))}px)`;
    }
  };

  let key = '';
  ui.onUpdate((look) => {
    const next = `${String(look?.range.start)}:${String(look?.range.end)}:${look?.picture?.objectId ?? ''}`;
    if (next !== key) dismissed = undefined;
    key = next;
    place();
  });
  const release = ui.handle.filterKeys((event) => {
    const look = ui.look();
    if (event.key !== 'Escape' || look === undefined || look.region !== undefined) return false;
    const card = [chipEntry, link].find((entry) => entry.element.isConnected);
    if (card === undefined) return false;
    dismissed = card.key(look);
    place();
    return true;
  });
  let frame: number | undefined;
  const schedule = (): void => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      place();
    });
  };
  root.addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(root);

  const onBlock = (event: Event): void => {
    const { id } = (event as CustomEvent<{ readonly id: number }>).detail;
    const target = event.target as Element;
    const layerOf = ui.layers.open(
      blockCard(ui, id, () => layerOf.close()),
      { anchor: target === root ? root.getBoundingClientRect() : target, class: 'dx-card-layer', role: 'dialog', label: ui.t('rule') },
    );
  };
  root.addEventListener(BLOCK_EVENT, onBlock);
  ui.onDispose(() => {
    root.removeEventListener('scroll', schedule);
    root.removeEventListener(BLOCK_EVENT, onBlock);
    observer.disconnect();
    release();
    if (frame !== undefined) cancelAnimationFrame(frame);
  });
  return layer;
};
