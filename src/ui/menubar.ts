import { MARGIN_PRESETS } from '../edit/page/paper.js';
import { actionItem } from './actions.js';
import type { Ui } from './context.js';
import { openPageLook, openPageSetup, marginName } from './dialogs/page.js';
import { openParagraphBorders, openParagraphPanel } from './dialogs/paragraph.js';
import { openListPanel } from './dialogs/list.js';
import { openPageNumbers, openRegionOptions } from './dialogs/region.js';
import { openSplitCells, openTableBorders, openTablePanel } from './dialogs/table.js';
import { openTextPanel } from './dialogs/text.js';
import { el } from './dom.js';
import { openFind } from './find-bar.js';
import { chooseImage } from './image.js';
import { openLinkEditor } from './link.js';
import type { MenuEntry } from './menu.js';
import { openMenu } from './menu.js';
import type { StringKey } from './strings.js';
import { symbolPanel } from './symbols.js';
import { tablePicker } from './table-picker.js';
import type { ViewControls } from './view.js';

export interface FileActions {
  readonly open?: (() => void) | undefined;
  readonly save?: (() => void) | undefined;
  readonly downloadDocx?: (() => void) | undefined;
  readonly downloadPdf?: (() => void) | undefined;
  readonly print?: (() => void) | undefined;
}

export interface MenuHooks {
  readonly file: FileActions;
  readonly view: ViewControls;
  readonly placeholders?: (() => void) | undefined;
}

const pasteText = async (ui: Ui): Promise<void> => {
  const text = await navigator.clipboard.readText().catch(() => undefined);
  if (text === undefined) ui.notify(ui.t('pasteBlocked'));
  else if (text !== '') await ui.run('edit.insertText', { text });
};

export const tableEntries = (ui: Ui): readonly MenuEntry[] => {
  const table = ui.look()?.table;
  const off = table === undefined;
  return [
    actionItem(ui, 'rowAbove'),
    actionItem(ui, 'rowBelow'),
    actionItem(ui, 'columnLeft'),
    actionItem(ui, 'columnRight'),
    'separator',
    actionItem(ui, 'mergeCells'),
    { label: ui.t('splitCells'), icon: 'split', disabled: off, run: () => openSplitCells(ui) },
    {
      label: ui.t('select'),
      disabled: off,
      items: () => [actionItem(ui, 'selectRow'), actionItem(ui, 'selectColumn'), actionItem(ui, 'selectTable')],
    },
    {
      label: ui.t('arrange'),
      disabled: off,
      items: () => [
        actionItem(ui, 'distributeRows'),
        actionItem(ui, 'distributeColumns'),
        'separator',
        actionItem(ui, 'sortUp'),
        actionItem(ui, 'sortDown'),
        'separator',
        actionItem(ui, 'splitTable'),
      ],
    },
    'separator',
    { label: ui.t('tableBorders'), icon: 'borders', disabled: off, run: () => openTableBorders(ui) },
    { label: ui.t('tableSettings'), icon: 'settings', disabled: off, run: () => openTablePanel(ui) },
    'separator',
    actionItem(ui, 'deleteRow'),
    actionItem(ui, 'deleteColumn'),
    actionItem(ui, 'deleteTable'),
  ];
};

export const createMenubar = (ui: Ui, hooks: MenuHooks): HTMLElement => {
  const { file, view } = hooks;
  const editable = (): boolean => ui.enabled('edit.insertText', { text: 'a' });

  const menus: readonly { readonly name: StringKey; readonly entries: () => readonly MenuEntry[] }[] = [
    {
      name: 'menuFile',
      entries: () => [
        file.open !== undefined && { label: ui.t('open'), icon: 'upload', run: file.open },
        file.save !== undefined && { label: ui.t('save'), icon: 'check', shortcut: 'Ctrl+S', run: file.save },
        'separator',
        file.downloadDocx !== undefined && { label: ui.t('downloadWord'), icon: 'download', run: file.downloadDocx },
        file.downloadPdf !== undefined && { label: ui.t('downloadPdf'), icon: 'download', run: file.downloadPdf },
        file.print !== undefined && { label: ui.t('print'), icon: 'print', shortcut: 'Ctrl+P', run: file.print },
        'separator',
        { label: ui.t('pageSetup'), icon: 'page', disabled: !editable(), run: () => openPageSetup(ui) },
      ],
    },
    {
      name: 'menuEdit',
      entries: () => [
        actionItem(ui, 'undo'),
        actionItem(ui, 'redo'),
        'separator',
        { ...actionItem(ui, 'cut'), run: () => void document.execCommand('cut') },
        { ...actionItem(ui, 'copy'), run: () => void document.execCommand('copy') },
        { label: ui.t('pasteText'), icon: 'paste', disabled: !editable(), run: () => void pasteText(ui) },
        actionItem(ui, 'selectAll'),
        'separator',
        { label: ui.t('findReplace'), icon: 'search', shortcut: 'Ctrl+F', run: () => openFind(ui) },
      ],
    },
    { name: 'menuView', entries: () => view.entries() },
    {
      name: 'menuInsert',
      entries: () => {
        const off = !editable();
        return [
          hooks.placeholders !== undefined && {
            label: ui.t('placeholder'),
            icon: 'placeholder',
            disabled: off,
            run: hooks.placeholders,
          },
          'separator',
          { label: ui.t('image'), icon: 'image', disabled: off, run: () => void chooseImage(ui) },
          {
            label: ui.t('table'),
            icon: 'table',
            disabled: off,
            panel: (close) =>
              tablePicker(ui, (rows, columns) => {
                close();
                void ui.run('insert.table', { rows, columns });
              }),
          },
          { label: ui.t('link'), icon: 'link', shortcut: 'Ctrl+K', disabled: off, run: () => openLinkEditor(ui) },
          actionItem(ui, 'horizontalLine'),
          { label: ui.t('symbol'), icon: 'symbol', disabled: off, panel: (close) => symbolPanel(ui, close) },
          actionItem(ui, 'date'),
          'separator',
          {
            label: ui.t('headersFooters'),
            icon: 'header',
            disabled: off,
            items: () => [
              actionItem(ui, 'header'),
              actionItem(ui, 'footer'),
              'separator',
              { label: ui.t('headerFooterOptions'), icon: 'settings', run: () => openRegionOptions(ui) },
              {
                label: ui.t('removeHeader'),
                disabled: !ui.enabled('doc.removeHeaderFooter', { kind: 'header' }),
                run: () => void ui.run('doc.removeHeaderFooter', { kind: 'header' }),
              },
              {
                label: ui.t('removeFooter'),
                disabled: !ui.enabled('doc.removeHeaderFooter', { kind: 'footer' }),
                run: () => void ui.run('doc.removeHeaderFooter', { kind: 'footer' }),
              },
            ],
          },
          { label: ui.t('pageNumbers'), icon: 'number', disabled: off, run: () => openPageNumbers(ui) },
          {
            label: ui.t('breaks'),
            icon: 'pageBreak',
            disabled: off,
            items: () => [
              actionItem(ui, 'pageBreak'),
              actionItem(ui, 'columnBreak'),
              actionItem(ui, 'sectionNext'),
              actionItem(ui, 'sectionContinuous'),
            ],
          },
        ];
      },
    },
    {
      name: 'menuFormat',
      entries: () => {
        const off = !editable();
        return [
          {
            label: ui.t('text'),
            icon: 'text',
            disabled: off,
            items: () => [
              actionItem(ui, 'bold'),
              actionItem(ui, 'italic'),
              actionItem(ui, 'underline'),
              actionItem(ui, 'strike'),
              actionItem(ui, 'superscript'),
              actionItem(ui, 'subscript'),
              'separator',
              actionItem(ui, 'allCaps'),
              actionItem(ui, 'smallCaps'),
              'separator',
              { label: ui.t('textSettings'), icon: 'settings', run: () => openTextPanel(ui) },
            ],
          },
          {
            label: ui.t('changeCase'),
            disabled: off,
            items: () =>
              (['upper', 'lower', 'capitalize', 'sentence'] as const).map((mode) => ({
                label: ui.t(`case_${mode}`),
                run: () => void ui.run('format.changeCase', { mode }),
              })),
          },
          {
            label: ui.t('alignment'),
            icon: 'alignLeft',
            disabled: off,
            items: () => [
              actionItem(ui, 'alignLeft'),
              actionItem(ui, 'alignCenter'),
              actionItem(ui, 'alignRight'),
              actionItem(ui, 'alignJustify'),
              'separator',
              actionItem(ui, 'indent'),
              actionItem(ui, 'outdent'),
            ],
          },
          { label: ui.t('paragraphSettings'), icon: 'spacing', disabled: off, run: () => openParagraphPanel(ui) },
          { label: ui.t('bordersAndShading'), icon: 'borders', disabled: off, run: () => openParagraphBorders(ui) },
          {
            label: ui.t('lists'),
            icon: 'bullets',
            disabled: off,
            items: () => [
              actionItem(ui, 'bullets'),
              actionItem(ui, 'numbers'),
              'separator',
              actionItem(ui, 'continueList'),
              actionItem(ui, 'removeList'),
              {
                label: ui.t('listSettings'),
                icon: 'settings',
                disabled: ui.look()?.paragraph.list === undefined,
                run: () => openListPanel(ui),
              },
            ],
          },
          'separator',
          {
            label: ui.t('margins'),
            icon: 'page',
            disabled: off,
            items: () => [
              ...MARGIN_PRESETS.map((preset) => ({
                label: marginName(ui, preset.id),
                run: () =>
                  void ui.run('doc.setMargins', {
                    topTwips: preset.top,
                    rightTwips: preset.right,
                    bottomTwips: preset.bottom,
                    leftTwips: preset.left,
                  }),
              })),
              'separator',
              { label: ui.t('pageSetup'), icon: 'settings' as const, run: () => openPageSetup(ui) },
            ],
          },
          {
            label: ui.t('columns'),
            icon: 'columns',
            disabled: off,
            items: () =>
              [1, 2, 3].map((count) => ({
                label: String(count),
                checked: ui.look()?.page?.columns === count,
                run: () => void ui.run('doc.setColumns', { count }),
              })),
          },
          { label: ui.t('pageLook'), icon: 'watermark', disabled: off, run: () => openPageLook(ui) },
          'separator',
          actionItem(ui, 'clear'),
        ];
      },
    },
    {
      name: 'menuTable',
      entries: () => [
        {
          label: ui.t('insertTable'),
          icon: 'table',
          disabled: !editable(),
          panel: (close) =>
            tablePicker(ui, (rows, columns) => {
              close();
              void ui.run('insert.table', { rows, columns });
            }),
        },
        'separator',
        ...tableEntries(ui),
      ],
    },
  ];

  const buttons: HTMLButtonElement[] = [];
  let shown = -1;
  const open = (at: number, focus: boolean): void => {
    const index = (at + menus.length) % menus.length;
    const menu = menus[index];
    const node = buttons[index];
    if (menu === undefined || node === undefined) return;
    ui.layers.closeAll(false);
    shown = index;
    openMenu(ui, node, menu.entries(), ui.t(menu.name), !focus);
    if (!focus) node.focus();
  };
  const bar = el('div', { class: 'dx-menubar', role: 'menubar', 'aria-label': ui.t('menu') });
  for (const [at, menu] of menus.entries()) {
    const node = el('button', {
      class: 'dx-menu-button',
      type: 'button',
      role: 'menuitem',
      'aria-haspopup': 'true',
      'aria-expanded': 'false',
      tabindex: at === 0 ? '0' : '-1',
      text: ui.t(menu.name),
    });
    node.addEventListener('mousedown', (event) => event.preventDefault());
    node.addEventListener('click', () => {
      if (node.getAttribute('aria-expanded') === 'true') ui.layers.closeAll(true);
      else open(at, true);
    });
    node.addEventListener('pointerenter', (event) => {
      const any = buttons.some((entry) => entry.getAttribute('aria-expanded') === 'true');
      if (any && event.pointerType === 'mouse' && node.getAttribute('aria-expanded') !== 'true') open(at, true);
    });
    buttons.push(node);
    bar.append(node);
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const expanded = buttons.findIndex((node) => node.getAttribute('aria-expanded') === 'true');
    const focused = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    if (expanded >= 0) {
      if (!ui.layers.contains(document.activeElement) && focused < 0) return;
      if (document.activeElement instanceof HTMLInputElement) return;
      if (document.activeElement?.closest('.dx-table-grid') !== null) return;
      event.preventDefault();
      if (ui.layers.count > 1 && step < 0) {
        const opener = document.activeElement?.closest('.dx-layer')?.previousElementSibling?.querySelector<HTMLElement>(
          '[aria-expanded="true"]',
        );
        ui.layers.closeTop();
        opener?.focus();
        return;
      }
      open(shown + step, true);
    } else if (focused >= 0) {
      event.preventDefault();
      buttons[(focused + step + buttons.length) % buttons.length]?.focus();
    }
  };
  ui.root.addEventListener('keydown', onKey);
  return bar;
};
