import { actionItem } from './actions.js';
import type { Ui } from './context.js';
import { openImagePanel } from './dialogs/image.js';
import { openParagraphPanel } from './dialogs/paragraph.js';
import { openPageNumbers, openRegionOptions } from './dialogs/region.js';
import { openSplitCells, openTableBorders, openTablePanel } from './dialogs/table.js';
import { replaceImage } from './image.js';
import { openLinkEditor } from './link.js';
import type { MenuEntry } from './menu.js';
import { openMenu } from './menu.js';
import { listbox } from './controls.js';
import { placeholderChoices } from './placeholder-cards.js';

const pasteItem = (ui: Ui): MenuEntry => ({
  label: ui.t('paste'),
  icon: 'paste',
  shortcut: 'Ctrl+V',
  disabled: !ui.enabled('edit.insertText', { text: 'a' }),
  run: () => {
    void (async () => {
      try {
        const [item] = await navigator.clipboard.read();
        const read = async (type: string): Promise<string> =>
          item?.types.includes(type) === true ? (await item.getType(type)).text() : '';
        const html = await read('text/html');
        const text = await read('text/plain');
        const kept: Readonly<Record<string, string>> = { 'text/html': html, 'text/plain': text };
        const data = {
          types: Object.keys(kept).filter((type) => kept[type] !== ''),
          files: [],
          getData: (type: string) => kept[type] ?? '',
        };
        if (data.types.length > 0) await ui.run('clipboard.paste', { data });
      } catch {
        ui.notify(ui.t('pasteBlocked'));
      }
    })();
  },
});

const wrapItem = (ui: Ui, kind: 'loop' | 'if'): MenuEntry => ({
  label: ui.t(kind === 'loop' ? 'repeatFor' : 'showOnlyIf'),
  icon: kind === 'loop' ? 'repeat' : 'condition',
  panel: (close) =>
    listbox({
      label: ui.t(kind === 'loop' ? 'repeatFor' : 'showOnlyIf'),
      search: ui.t('searchPlaceholders'),
      empty: ui.t('nothingFound'),
      choices: placeholderChoices(ui, kind === 'loop' ? ['loop'] : ['field', 'image', 'loop']),
      pick: (key) => {
        close();
        void ui.run(kind === 'loop' ? 'placeholder.repeat' : 'placeholder.condition', { key });
      },
    }),
});

const entriesFor = (ui: Ui): readonly MenuEntry[] => {
  const look = ui.look();
  if (look === undefined) return [];
  const editable = ui.enabled('edit.insertText', { text: 'a' });
  const clipboard: readonly MenuEntry[] = [
    { ...actionItem(ui, 'cut'), disabled: !editable || (look.collapsed && look.picture === undefined), run: () => void document.execCommand('cut') },
    { ...actionItem(ui, 'copy'), disabled: look.collapsed && look.picture === undefined, run: () => void document.execCommand('copy') },
    pasteItem(ui),
  ];
  if (!editable) return clipboard.slice(1, 2);
  if (look.picture !== undefined) {
    return [
      ...clipboard,
      'separator',
      { label: ui.t('replaceImage'), icon: 'replace', run: () => void replaceImage(ui) },
      actionItem(ui, 'resetImage'),
      { label: ui.t('imageSettings'), icon: 'settings', run: () => openImagePanel(ui) },
      'separator',
      actionItem(ui, 'deleteImage'),
    ];
  }
  const rules: readonly MenuEntry[] = ui.template ? ['separator', wrapItem(ui, 'loop'), wrapItem(ui, 'if')] : [];
  if (look.table !== undefined) {
    const several = look.table.selectedCells > 1;
    return [
      ...clipboard,
      'separator',
      actionItem(ui, 'rowAbove'),
      actionItem(ui, 'rowBelow'),
      actionItem(ui, 'columnLeft'),
      actionItem(ui, 'columnRight'),
      'separator',
      several
        ? actionItem(ui, 'mergeCells')
        : { label: ui.t('splitCells'), icon: 'split', run: () => openSplitCells(ui) },
      { label: ui.t('tableBorders'), icon: 'borders', run: () => openTableBorders(ui) },
      { label: ui.t('tableSettings'), icon: 'settings', run: () => openTablePanel(ui) },
      ...rules,
      'separator',
      actionItem(ui, 'deleteRow'),
      actionItem(ui, 'deleteColumn'),
      actionItem(ui, 'deleteTable'),
    ];
  }
  if (look.region !== undefined) {
    return [
      ...clipboard,
      'separator',
      { label: ui.t('pageNumbers'), icon: 'number', run: () => openPageNumbers(ui) },
      { label: ui.t('headerFooterOptions'), icon: 'settings', run: () => openRegionOptions(ui) },
      actionItem(ui, 'closeRegion'),
    ];
  }
  return [
    ...clipboard,
    'separator',
    look.link === undefined
      ? { label: ui.t('link'), icon: 'link', shortcut: 'Ctrl+K', run: () => openLinkEditor(ui) }
      : { label: ui.t('editLink'), icon: 'link', run: () => openLinkEditor(ui) },
    look.link !== undefined && actionItem(ui, 'removeLink'),
    { label: ui.t('paragraphSettings'), icon: 'spacing', run: () => openParagraphPanel(ui) },
    ...rules,
    look.paragraph.list !== undefined && 'separator',
    look.paragraph.list !== undefined && actionItem(ui, 'continueList'),
    look.paragraph.list !== undefined && {
      label: ui.t('restartList'),
      run: () => void ui.run('numbering.restart', { value: 1 }),
    },
  ];
};

export const attachContextMenu = (ui: Ui): void => {
  const { root } = ui.handle;
  const onMenu = (event: MouseEvent): void => {
    event.preventDefault();
    const { clientX: x, clientY: y } = event;
    requestAnimationFrame(() => {
      ui.refresh();
      const entries = entriesFor(ui);
      const point = x === 0 && y === 0 ? (caretPoint(ui) ?? { x, y }) : { x, y };
      if (entries.length > 0) openMenu(ui, point, entries, ui.t('menu'));
    });
  };
  root.addEventListener('contextmenu', onMenu);
  ui.onDispose(() => root.removeEventListener('contextmenu', onMenu));
};

const caretPoint = (ui: Ui): { readonly x: number; readonly y: number } | undefined => {
  const range = ui.look()?.range;
  const box = range === undefined ? undefined : ui.handle.boxesOf({ start: range.end, end: range.end })[0];
  return box === undefined ? undefined : { x: box.left, y: box.bottom + 4 };
};
