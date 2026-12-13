import type { PlaceholderChoice } from '../edit/placeholders/suggest.js';
import type { Ui } from './context.js';
import { el, raise, toggleAttribute } from './dom.js';
import { icon } from './icons.js';
import { placeBeside } from './layers.js';
import { typeIcon } from './placeholder-cards.js';

const LIMIT = 50;

export const attachSuggestions = (ui: Ui, host: HTMLElement): void => {
  const { placeholders } = ui.handle;
  const list = el('div', { class: 'dx-list dx-suggest', role: 'listbox', 'aria-label': ui.t('insertPlaceholder') });
  const layer = el('div', { class: 'dx-layer dx-suggest-layer' }, list);
  let shown: readonly PlaceholderChoice[] = [];
  let active = 0;
  let dismissedAt: number | undefined;

  const mark = (index: number): void => {
    active = (index + shown.length) % Math.max(1, shown.length);
    const nodes = [...list.querySelectorAll<HTMLElement>('.dx-option')];
    for (const [at, node] of nodes.entries()) {
      toggleAttribute(node, 'data-active', at === active);
      node.setAttribute('aria-selected', String(at === active));
    }
    nodes[active]?.scrollIntoView({ block: 'nearest' });
  };
  const close = (): void => {
    if (layer.isConnected) layer.remove();
    shown = [];
  };
  const pick = (choice: PlaceholderChoice | undefined): void => {
    const trigger = placeholders.trigger();
    close();
    if (choice === undefined || trigger === undefined) return;
    void ui.run('placeholder.insert', { key: choice.key, replace: trigger.range });
  };

  const update = (): void => {
    const trigger = ui.focused ? placeholders.trigger() : undefined;
    if (trigger === undefined) {
      dismissedAt = undefined;
      close();
      return;
    }
    if (dismissedAt === trigger.range.start) return;
    const choices = placeholders.choices(trigger.query).slice(0, LIMIT);
    if (choices.length === 0) {
      close();
      return;
    }
    const same =
      layer.isConnected && choices.length === shown.length && choices.every((choice, at) => choice.key === shown[at]?.key);
    if (!same) {
      shown = choices;
      let group = '';
      const children: Node[] = [];
      for (const [at, choice] of choices.entries()) {
        if (trigger.query === '' && choice.group !== group) {
          group = choice.group;
          children.push(el('div', { class: 'dx-list-group', text: group }));
        }
        const node = el(
          'div',
          { class: 'dx-option', role: 'option' },
          icon(typeIcon(choice), 16),
          el('span', { class: 'dx-option-label', text: choice.name }),
          el('span', { class: 'dx-option-hint', text: choice.sample ?? choice.group }),
        );
        node.addEventListener('mousedown', (event) => event.preventDefault());
        node.addEventListener('pointermove', () => {
          if (active !== at) mark(at);
        });
        node.addEventListener('click', () => pick(choice));
        children.push(node);
      }
      list.replaceChildren(...children);
      if (!layer.isConnected) raise(host, layer);
      mark(0);
    }
    const box = ui.handle.boxesOf({ start: trigger.range.start, end: trigger.range.start })[0];
    if (box !== undefined) placeBeside(layer, box);
  };

  const release = ui.handle.filterKeys((event) => {
    if (!layer.isConnected || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === 'ArrowDown') mark(active + 1);
    else if (event.key === 'ArrowUp') mark(active - 1);
    else if (event.key === 'Enter' || event.key === 'Tab') pick(shown[active]);
    else if (event.key === 'Escape') {
      dismissedAt = placeholders.trigger()?.range.start;
      close();
    } else return false;
    return true;
  });
  const onScroll = (): void => {
    if (layer.isConnected) update();
  };
  ui.handle.root.addEventListener('scroll', onScroll, { passive: true });
  ui.onUpdate(update);
  ui.onDispose(() => {
    release();
    ui.handle.root.removeEventListener('scroll', onScroll);
    close();
  });
};
