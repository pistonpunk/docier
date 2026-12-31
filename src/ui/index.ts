import type { EditorHandle } from '../api/editor.js';
import type { EditorLook } from '../edit/state.js';
import { attachContextMenu } from './context-menu.js';
import type { FontChoice, Language, Ui } from './context.js';
import { closePanel } from './dialog.js';
import { openPageSetup } from './dialogs/page.js';
import { el, raise, toggleAttribute } from './dom.js';
import { openFind } from './find-bar.js';
import { createFloating } from './floating.js';
import { createLayers } from './layers.js';
import { openLinkEditor } from './link.js';
import type { FileActions } from './menubar.js';
import { createMenubar } from './menubar.js';
import { createOutline } from './outline.js';
import { createPlaceholderPanel } from './placeholder-panel.js';
import { createRulers } from './ruler.js';
import { createStatusBar } from './status.js';
import { STRINGS } from './strings.js';
import type { StringKey } from './strings.js';
import { injectStyles } from './stylesheet.js';
import { attachSuggestions } from './suggestions.js';
import { createToolbar } from './toolbar.js';
import type { UiKey } from './keys.js';
import { uiKeyFor } from './keys.js';
import { createTableGrips } from './table-grips.js';
import { attachTooltips } from './tooltip.js';
import { setDecimalSeparator, setUnitLanguage } from './units.js';
import type { LengthUnit } from './units.js';
import { createView } from './view.js';

export type { FileActions } from './menubar.js';
export type { FontChoice, Language } from './context.js';
export type { LengthUnit } from './units.js';
export { renderStyles } from './stylesheet.js';

export type InterfaceMode = 'document' | 'template' | 'fill' | 'view';

export interface InterfaceOptions {
  readonly mode?: InterfaceMode | undefined;
  readonly language?: string | undefined;
  readonly fonts?: readonly (string | FontChoice)[] | undefined;
  readonly unit?: LengthUnit | undefined;
  readonly theme?: 'light' | 'dark' | 'auto' | undefined;
  readonly file?: FileActions | undefined;
  readonly fillable?: boolean | undefined;
  readonly menubar?: boolean | undefined;
  readonly styles?: 'inject' | 'none' | undefined;
  readonly onData?: ((data: Readonly<Record<string, unknown>>) => void) | undefined;
}

export interface InterfaceHandle {
  readonly root: HTMLElement;
  openPlaceholders(tab?: 'insert' | 'fill'): void;
  openFind(): void;
  openPageSetup(): void;
  setZoom(zoom: number): void;
  fitWidth(): void;
  setTheme(theme: 'light' | 'dark' | 'auto'): void;
  dispose(): void;
}

const DEFAULT_FONTS: readonly string[] = [
  'Arial',
  'Calibri',
  'Cambria',
  'Courier New',
  'Georgia',
  'Times New Roman',
  'Verdana',
];

const TOAST_MS = 3500;
const LANGUAGES: readonly Language[] = ['en', 'ro', 'ru'];

const languageOf = (wanted: string | undefined): Language => {
  const short = (wanted ?? document.documentElement.lang ?? '').slice(0, 2).toLowerCase();
  return LANGUAGES.find((language) => language === short) ?? 'en';
};

export const mountInterface = (handle: EditorHandle, options: InterfaceOptions = {}): InterfaceHandle => {
  const mode = options.mode ?? (handle.config.tokenization.enabled ? 'template' : 'document');
  const editing = mode === 'document' || mode === 'template';
  const language = languageOf(options.language);
  setDecimalSeparator(language === 'en' ? '.' : ',');
  setUnitLanguage(language);
  if (options.styles !== 'none') injectStyles(document);

  const { root: page } = handle;
  const home = page.parentElement;
  const root = el('div', { class: 'dx-root', lang: language, 'data-mode': mode, 'data-theme': options.theme ?? 'light' });
  const updates: ((look: EditorLook | undefined) => void)[] = [];
  const tasks: (() => void)[] = [];
  const toast = el('div', { class: 'dx-toast', role: 'status' });
  let toastTimer: number | undefined;
  let cached: { readonly look: EditorLook | undefined } | undefined;
  let frame: number | undefined;
  let disposed = false;

  const layers = createLayers(root, () => handle.focus());
  const refresh = (): void => {
    if (disposed) return;
    cached = undefined;
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      const look = ui.look();
      for (const listener of updates) listener(look);
    });
  };
  const ui: Ui = {
    handle,
    root,
    layers,
    language,
    template: mode === 'template',
    shortcut: (command, args) => handle.commands.shortcutOf(`docier.command.${command}`, args),
    previewFonts: () => {
      void handle.config.layout.fonts?.load(ui.fonts.map(({ family }) => ({ family, bold: false, italic: false })));
    },
    fonts: (options.fonts ?? handle.config.layout.fonts?.offered ?? DEFAULT_FONTS).map((font) => (typeof font === 'string' ? { family: font } : font)),
    unit: options.unit ?? 'cm',
    painting: false,
    get zoom(): number {
      return view.zoom;
    },
    get focused(): boolean {
      return handle.focused;
    },
    t: (key: StringKey, values) => {
      const text = STRINGS[key][LANGUAGES.indexOf(language)] ?? STRINGS[key][0];
      return values === undefined
        ? text
        : text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
    },
    look: () => {
      cached ??= { look: handle.look() };
      return cached.look;
    },
    run: async (command, args) => {
      const result = await handle.commands.execute(`docier.command.${command}`, args, { source: 'ui' });
      const active = document.activeElement;
      if (active?.closest('.dx-panel,.dx-find,.dx-side') == null) handle.focus();
      return result.status === 'ok';
    },
    enabled: (command, args) => handle.commands.isEnabled(`docier.command.${command}`, args),
    focus: () => handle.focus(),
    onUpdate: (listener) => {
      updates.push(listener);
    },
    onDispose: (task) => {
      tasks.push(task);
    },
    refresh,
    notify: (message) => {
      toast.textContent = message;
      toast.remove();
      raise(root, toast);
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.remove(), TOAST_MS);
    },
    openPageSetup: () => openPageSetup(ui),
  };
  const view = createView(ui, true);

  const showPanel = (): void => toggleAttribute(root, 'data-side', panel.shown);
  const panel = createPlaceholderPanel(
    ui,
    {
      insert: mode === 'template',
      fill: mode === 'fill' || (mode === 'template' && options.fillable === true),
      onData: options.onData,
    },
    showPanel,
  );
  const openPlaceholders = (): void => panel.open('insert');
  const file = options.file ?? {};

  const dock = el('div', { class: 'dx-dock' });
  const top = editing
    ? el(
        'div',
        { class: 'dx-top' },
        el(
          'div',
          { class: 'dx-head', 'data-bare': options.menubar === false },
          options.menubar !== false && createMenubar(ui, { file, view, placeholders: mode === 'template' ? openPlaceholders : undefined }),
          dock,
        ),
        createToolbar(ui, { placeholders: mode === 'template' ? panel.toggle : undefined }).element,
      )
    : undefined;
  const rulers = editing ? createRulers(ui, view) : undefined;
  const stage = el('div', { class: 'dx-stage' });
  const outline = createOutline(ui, view);
  const middle = el(
    'div',
    { class: 'dx-middle' },
    outline,
    el('div', { class: 'dx-center' }, rulers?.corner, rulers?.horizontal, rulers?.vertical, stage),
    panel.element,
  );
  home?.insertBefore(root, page);
  stage.append(page);
  if (rulers !== undefined) stage.append(rulers.guide);
  if (editing) {
    stage.append(createTableGrips(ui, stage), createFloating(ui, dock));
    attachContextMenu(ui);
    if (mode === 'template') attachSuggestions(ui, root);
  }
  root.append(...[top, middle, createStatusBar(ui, view)].filter((node) => node !== undefined));
  tasks.push(attachTooltips(root));

  if (!editing) handle.updateConfig({ permissions: { readOnly: true } });
  if (mode === 'fill') panel.open('fill');

  const events = [
    'docier:selection:change',
    'docier:doc:change',
    'docier:history:change',
    'docier:placeholders:change',
    'docier:render:layoutend',
    'docier:ready',
    'docier:configchange',
  ] as const;
  for (const event of events) tasks.push(handle.events.on(event, refresh));
  tasks.push(
    handle.events.on('docier:command:blocked', ({ code }) => {
      if (code === 'CLIPBOARD_UNAVAILABLE') ui.notify(ui.t('pasteBlocked'));
    }),
  );
  page.addEventListener('focusin', refresh);
  page.addEventListener('focusout', refresh);

  const keyTasks: Readonly<Record<UiKey, (() => void) | undefined>> = {
    find: () => openFind(ui),
    replace: editing ? () => openFind(ui, true) : undefined,
    save: file.save,
    print: file.print,
    link: editing ? () => openLinkEditor(ui) : undefined,
  };
  const shortcut = (event: KeyboardEvent): boolean => {
    const name = uiKeyFor(event);
    const task = name === undefined ? undefined : keyTasks[name];
    task?.();
    return task !== undefined;
  };
  tasks.push(handle.filterKeys(shortcut));
  root.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || page.contains(event.target as Node)) return;
    if (shortcut(event)) event.preventDefault();
  });
  refresh();

  return {
    root,
    openPlaceholders: (tab) => panel.open(tab),
    openFind: () => openFind(ui),
    openPageSetup: () => openPageSetup(ui),
    setZoom: (zoom) => view.setZoom(zoom),
    fitWidth: () => view.fit(),
    setTheme: (theme) => {
      root.dataset['theme'] = theme;
    },
    dispose: () => {
      if (disposed) return;
      closePanel();
      disposed = true;
      layers.dispose();
      for (const task of tasks) task();
      window.clearTimeout(toastTimer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      page.removeEventListener('focusin', refresh);
      page.removeEventListener('focusout', refresh);
      if (root.isConnected) home?.insertBefore(page, root);
      root.remove();
    },
  };
};
