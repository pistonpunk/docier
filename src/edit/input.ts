import type { CommandRegistry, ExecuteOptions, TextAffinity } from '../api/types.js';
import type { DocPos, DocRange, Rect, StoryId } from '../layout/index.js';
import { docPos } from '../layout/index.js';
import type { Mp } from '../units/index.js';
import { MP_PER_POINT, fromCssPx, mp, toCssPx } from '../units/index.js';
import { ATTR } from '../render/dom.js';
import type { PagePoint } from './caret.js';
import { safeLink } from './link.js';
import { regionStateOf } from './page/regions.js';
import type { ClipboardDataLike } from './clipboard/transfer.js';
import { imageArgsOf, imageFilesOf } from './image-file.js';
import { listKindAt } from './list.js';
import type { HandleBox, ObjectHandle } from './object-resize.js';
import {
  HANDLE_CURSORS,
  HANDLE_SIZE_PX,
  OBJECT_HANDLES,
  handleAtPoint,
  handlePointsOf,
  aspectLocked,
  commitSizeOf,
  resizeObjectBox,
} from './object-resize.js';
import type { ObjectBox } from './objects.js';
import { clearObjectSelection, findObjectBox, objectBoxAt, objectPageOf, objectSelectionOf } from './objects.js';
import { tableIndentOf } from './areas/table-format.js';
import { cellTrailOf } from './scope.js';
import type { EditSelection } from './selection.js';
import { selectionOf, isCollapsed, rangeAsDocRange } from './selection.js';
import type { EditSession } from './session.js';
import type { DragPoint } from './view/drag.js';
import { startDrag } from './view/drag.js';
import type { Geometry, LocatedPoint, PageView } from './view/geometry.js';
import { createGeometry } from './view/geometry.js';
import { hitAt, lineAtPoint, tablesOf } from './view/hit.js';
import type { Keymap } from './view/keys.js';
import { commandForInput, keyNameOf } from './view/keys.js';
import { createCaretLayer, placedCaret, px, selectionBoxes, styleOf } from './view/paint.js';
import type { TableEdge } from './view/table-edges.js';
import { anchorPointOf, resizeColumns, resizeRow, tableEdgeAt } from './view/table-edges.js';
import { wordAt } from './words.js';
import { spanText } from './positions.js';
import { blocksOf } from './placeholders/blocks.js';
import type { TemplateBlock } from './placeholders/blocks.js';
import type { PlaceholderBook } from './placeholders/book.js';
import { paintOutlines } from './placeholders/outline.js';
import { closedMarkerAt } from './placeholders/trigger.js';
import { unitAround } from './units.js';

export interface Highlights {
  readonly ranges: readonly DocRange[];
  readonly active: number;
}

export interface InputHost {
  readonly highlights: Highlights;
  readonly root: HTMLElement;
  readonly rendered: HTMLElement;
  readonly commands: CommandRegistry;
  readonly keymap: Keymap;
  readonly session: EditSession | undefined;
  readonly selection: EditSelection;
  readonly zoom: number;
  readonly editable: boolean;
  readonly placeholders: PlaceholderBook;
  readonly keyFilters: ReadonlySet<(event: KeyboardEvent) => boolean>;
}

export interface InputHandle {
  refresh(): void;
  reveal(): void;
  readonly caretInView: boolean;
  show(pos: DocPos): void;
  boxesOf(range: DocRange): readonly DOMRect[];
  focus(): void;
  readonly focused: boolean;
  dispose(): void;
}

type Unit = 'character' | 'word' | 'paragraph' | 'line';

interface Hit {
  readonly pos: DocPos;
  readonly affinity: TextAffinity;
  readonly page: number;
}

export const PLACEHOLDER_TYPE = 'application/x-docier-placeholder';

const PREFIX = 'docier.command.';
const DRAG_THRESHOLD_PX = 4;
const CLICK_WINDOW_MS = 500;
const CLICK_RADIUS_PX = 5;
const LONG_PRESS_MS = 450;
const EDGE_TOLERANCE_PX = 4;
const MARGIN_SLACK_PX = 12;
const REVEAL_MARGIN_PX = 24;
const SNAP_PX = 6;
const MP_PER_CM = (MP_PER_POINT * 72) / 2.54;
const FIELD_FILL = ' ';

const dataOf = (event: Event, key: 'clipboardData' | 'dataTransfer'): ClipboardDataLike | undefined =>
  ((event as unknown as Record<string, ClipboardDataLike | null | undefined>)[key] ?? undefined) as
    | ClipboardDataLike
    | undefined;

const scrollable = (owner: Document, from: HTMLElement): HTMLElement | undefined => {
  let node: HTMLElement | null = from;
  while (node !== null) {
    const overflow = owner.defaultView?.getComputedStyle(node).overflowY ?? '';
    if (overflow === 'auto' || overflow === 'scroll') return node;
    node = node.parentElement;
  }
  return undefined;
};

const REGION_RULES = `
[data-docier-region="header"] .docier-page > :not(.docier-header, .docier-overlay),
[data-docier-region="footer"] .docier-page > :not(.docier-footer, .docier-overlay) { opacity: 0.42; }
@media print { .docier-page > * { opacity: 1 !important; } }
`;

export const attachInput = (host: InputHost): InputHandle => {
  const owner = host.root.ownerDocument;
  const view = owner.defaultView;
  const removers: (() => void)[] = [];
  let disposed = false;
  let gestures = 0;

  const listen = <E extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
    options?: AddEventListenerOptions,
  ): void => {
    const listener = handler as unknown as EventListener;
    target.addEventListener(type, listener, options);
    removers.push(() => target.removeEventListener(type, listener, options));
  };

  const geometry: Geometry = createGeometry({
    rendered: host.rendered,
    get zoom() {
      return host.zoom;
    },
    pages: () => host.session?.layout.pages ?? [],
  });

  const overlay = owner.createElement('div');
  overlay.className = 'docier-overlay';
  styleOf(overlay, {
    position: 'absolute',
    inset: '0',
    'pointer-events': 'none',
    overflow: 'hidden',
    'z-index': '2',
  });
  const selectionLayer = owner.createElement('div');
  selectionLayer.className = 'docier-selection';
  const caret = createCaretLayer(owner);
  const dropCaret = owner.createElement('div');
  dropCaret.className = 'docier-drop-caret';
  styleOf(dropCaret, {
    position: 'absolute',
    display: 'none',
    width: '2px',
    'background-color': 'var(--docier-accent, #1a73e8)',
  });
  const composing = owner.createElement('div');
  composing.className = 'docier-composing';
  const objectFrame = owner.createElement('div');
  objectFrame.className = 'docier-object-frame';
  styleOf(objectFrame, {
    position: 'absolute',
    display: 'none',
    outline: '2px solid var(--docier-accent, #1a73e8)',
  });
  const handles = new Map<ObjectHandle, HTMLElement>();
  for (const name of OBJECT_HANDLES) {
    const node = owner.createElement('div');
    node.className = `docier-object-handle docier-object-handle-${name}`;
    styleOf(node, {
      position: 'absolute',
      display: 'none',
      width: px(HANDLE_SIZE_PX),
      height: px(HANDLE_SIZE_PX),
      'background-color': 'var(--docier-accent, #1a73e8)',
      border: '1px solid #ffffff',
      'box-sizing': 'border-box',
    });
    handles.set(name, node);
  }
  const label = owner.createElement('div');
  label.className = 'docier-object-size';
  styleOf(label, {
    position: 'absolute',
    display: 'none',
    transform: 'translateX(-50%)',
    padding: '3px 8px',
    'border-radius': '4px',
    'background-color': '#202124',
    color: '#ffffff',
    font: '500 12px/16px system-ui, sans-serif',
    'white-space': 'nowrap',
  });
  const guide = owner.createElement('div');
  guide.className = 'docier-object-guide';
  styleOf(guide, {
    position: 'absolute',
    display: 'none',
    width: '1px',
    'background-color': 'var(--docier-accent, #1a73e8)',
  });
  const highlightLayer = owner.createElement('div');
  highlightLayer.className = 'docier-highlights';
  const outlineLayer = owner.createElement('div');
  outlineLayer.className = 'docier-blocks';
  const regionEdge = owner.createElement('div');
  regionEdge.className = 'docier-region-edge';
  styleOf(regionEdge, {
    position: 'absolute',
    display: 'none',
    height: '0',
    'border-top': '1px dashed var(--docier-accent, #1a73e8)',
  });
  const regionStyle = owner.createElement('style');
  regionStyle.textContent = REGION_RULES;
  overlay.append(
    regionStyle,
    regionEdge,
    outlineLayer,
    highlightLayer,
    selectionLayer,
    composing,
    caret.element,
    dropCaret,
    objectFrame,
    ...handles.values(),
    guide,
    label,
  );
  host.rendered.appendChild(overlay);

  const field = owner.createElement('textarea');
  field.className = 'docier-input';
  for (const [name, value] of [
    ['autocorrect', 'off'],
    ['autocapitalize', 'off'],
    ['autocomplete', 'off'],
    ['spellcheck', 'false'],
    ['wrap', 'off'],
    ['rows', '1'],
    ['aria-label', 'Document text'],
  ] as const) {
    field.setAttribute(name, value);
  }
  styleOf(field, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: '1px',
    height: '1em',
    padding: '0',
    margin: '0',
    border: '0',
    outline: 'none',
    resize: 'none',
    overflow: 'hidden',
    opacity: '0',
    color: 'transparent',
    background: 'transparent',
    'caret-color': 'transparent',
    'white-space': 'pre',
    'z-index': '3',
    'pointer-events': 'none',
  });
  host.rendered.appendChild(field);

  const fillField = (): void => {
    if (composition !== undefined) return;
    field.value = FIELD_FILL;
    const from = isCollapsed(host.selection) ? FIELD_FILL.length : 0;
    field.setSelectionRange(from, FIELD_FILL.length);
  };

  const run = (command: string, args?: unknown, options?: ExecuteOptions): void => {
    const id = command.startsWith(PREFIX) ? command : `${PREFIX}${command}`;
    void host.commands.execute(id, args, { source: 'ui', ...options });
  };

  const inGesture = (key: string): ExecuteOptions => ({
    transaction: { coalesceKey: `gesture:${key}:${String(gestures)}` },
  });

  const focused = (): boolean => owner.activeElement === field;

  const focus = (): void => {
    if (!focused()) field.focus({ preventScroll: true });
    fillField();
  };

  let knownScroller: HTMLElement | undefined;
  const scroller = (): HTMLElement | undefined => {
    if (knownScroller === undefined || !knownScroller.contains(host.rendered)) {
      knownScroller = scrollable(owner, host.root);
    }
    return knownScroller;
  };

  const bodyStory = (): StoryId => host.session?.index.stories[0]?.id ?? 'body';
  const activeStory = (): StoryId =>
    host.session?.index.storyAt(host.selection.anchor)?.id ?? bodyStory();

  const selectedObject = (): string | undefined =>
    host.session === undefined ? undefined : objectSelectionOf(host.session);

  let composition: { readonly start: DocPos; end: DocPos; readonly key: string } | undefined;

  const paintCaret = (): void => {
    const session = host.session;
    const placed =
      session === undefined
        ? undefined
        : placedCaret(session, geometry, host.selection.focus, host.selection.affinity, host.selection.page);
    if (placed === undefined) {
      caret.hide();
      return;
    }
    const visible =
      host.editable && isCollapsed(host.selection) && selectedObject() === undefined;
    if (visible) caret.show(placed.box, placed.italic);
    else caret.hide();
    styleOf(field, {
      left: px(placed.box.left),
      top: px(placed.box.top),
      height: px(Math.max(8, placed.box.height)),
    });
  };

  let paintedRange = '';
  const paintSelection = (): void => {
    const session = host.session;
    const range = geometry.visible(scroller());
    const from = Math.max(0, range.from - 1);
    const to = range.to + 1;
    paintedRange = `${String(from)}:${String(to)}`;
    const boxes =
      session === undefined || isCollapsed(host.selection) || selectedObject() !== undefined
        ? []
        : selectionBoxes(session, host.selection, geometry, { from, to });
    selectionLayer.replaceChildren(
      ...boxes.map((box) => {
        const node = owner.createElement('div');
        node.style.cssText = `position:absolute;left:${px(box.left)};top:${px(box.top)};width:${px(box.width)};height:${px(box.height)};background-color:var(--docier-selection,rgba(26,115,232,.26))`;
        return node;
      }),
    );
  };

  const paintHighlights = (): void => {
    const session = host.session;
    const { ranges, active } = host.highlights;
    if (session === undefined || ranges.length === 0) {
      highlightLayer.replaceChildren();
      return;
    }
    const range = geometry.visible(scroller());
    const pages = { from: Math.max(0, range.from - 1), to: range.to + 1 };
    highlightLayer.replaceChildren(
      ...ranges.flatMap((found, at) => {
        const page = session.index.stopAt(found.start, 'downstream')?.page ?? -1;
        if (page < pages.from || page > pages.to) return [];
        const colour =
          at === active
            ? 'var(--docier-find-active, rgba(255,150,50,.6))'
            : 'var(--docier-find, rgba(255,220,0,.4))';
        return selectionBoxes(session, selectionOf(found.start, found.end), geometry, pages).map(
          (box) => {
            const node = owner.createElement('div');
            node.style.cssText = `position:absolute;left:${px(box.left)};top:${px(box.top)};width:${px(box.width)};height:${px(box.height)};background-color:${colour}`;
            return node;
          },
        );
      }),
    );
  };

  let blocksAt = -1;
  let blocks: readonly TemplateBlock[] = [];
  const paintBlocks = (): void => {
    const session = host.session;
    if (session === undefined || host.placeholders.settings.mode === 'stored') {
      outlineLayer.replaceChildren();
      return;
    }
    if (blocksAt !== session.revision) {
      blocks = blocksOf(session, host.placeholders);
      blocksAt = session.revision;
    }
    if (blocks.length === 0 && outlineLayer.childElementCount === 0) return;
    const range = geometry.visible(scroller());
    const pages = { from: Math.max(0, range.from - 1), to: range.to + 1 };
    outlineLayer.replaceChildren(...paintOutlines(owner, session, geometry, blocks, pages));
  };

  const paintComposition = (): void => {
    const session = host.session;
    if (composition === undefined || session === undefined || composition.end <= composition.start) {
      composing.replaceChildren();
      return;
    }
    const first = placedCaret(session, geometry, composition.start, 'downstream', host.selection.page);
    const last = placedCaret(session, geometry, composition.end, 'upstream', host.selection.page);
    if (first === undefined || last === undefined || first.box.top !== last.box.top) {
      composing.replaceChildren();
      return;
    }
    const line = owner.createElement('div');
    styleOf(line, {
      position: 'absolute',
      left: px(first.box.left),
      top: px(first.box.top + first.box.height - 1),
      width: px(Math.max(1, last.box.left - first.box.left)),
      height: '1px',
      'background-color': 'var(--docier-caret, #111111)',
    });
    composing.replaceChildren(line);
  };

  const objectBox = (): HandleBox | undefined => {
    const id = selectedObject();
    const session = host.session;
    const found = id === undefined || session === undefined ? undefined : findObjectBox(session, id, objectPageOf(session));
    const page = found === undefined ? undefined : geometry.page(found.page);
    if (found === undefined || page === undefined) return undefined;
    return {
      ...geometry.place(page, found.box.x, found.box.y),
      width: geometry.px(found.box.width),
      height: geometry.px(found.box.height),
    };
  };

  const paintObject = (): void => {
    const box = objectBox();
    if (box === undefined) {
      objectFrame.style.display = 'none';
      for (const node of handles.values()) node.style.display = 'none';
      return;
    }
    styleOf(objectFrame, {
      display: 'block',
      left: px(box.left),
      top: px(box.top),
      width: px(box.width),
      height: px(box.height),
    });
    for (const point of handlePointsOf(box)) {
      const node = handles.get(point.handle);
      if (node === undefined) continue;
      styleOf(node, {
        display: host.editable ? 'block' : 'none',
        left: px(point.x - HANDLE_SIZE_PX / 2),
        top: px(point.y - HANDLE_SIZE_PX / 2),
      });
    }
  };

  const markStory = (): void => {
    const { session } = host;
    const kind = session?.index.storyAt(host.selection.anchor)?.kind ?? 'body';
    host.root.setAttribute('data-docier-region', kind);
    const region = session === undefined ? undefined : regionStateOf(session, host.selection);
    const page = region === undefined ? undefined : geometry.page(region.page);
    if (region === undefined || page === undefined) {
      regionEdge.style.display = 'none';
      return;
    }
    const { contentBox, page: sheet } = page.fragment;
    const edge = region.kind === 'header' ? contentBox.y : mp(contentBox.y + contentBox.height);
    const at = geometry.place(page, sheet.x, edge);
    styleOf(regionEdge, {
      display: 'block',
      left: px(page.left),
      top: px(at.top),
      width: px(page.width),
    });
  };

  const refresh = (): void => {
    if (disposed) return;
    geometry.invalidate();
    markStory();
    paintCaret();
    paintSelection();
    paintBlocks();
    paintHighlights();
    paintComposition();
    paintObject();
    caret.restart();
    if (focused()) fillField();
  };

  const scrollTo = (pos: DocPos, at?: number): void => {
    const pane = scroller();
    const session = host.session;
    if (pane === undefined || session === undefined) return;
    const placed = placedCaret(session, geometry, pos, host.selection.affinity, at);
    const area = pane.getBoundingClientRect();
    if (placed === undefined || area.height <= 0) return;
    const base = host.rendered.getBoundingClientRect();
    const top = base.top + placed.box.top;
    const bottom = top + placed.box.height;
    const left = base.left + placed.box.left;
    const margin = Math.min(REVEAL_MARGIN_PX, area.height / 4);
    if (top < area.top + margin) pane.scrollTop -= area.top + margin - top;
    else if (bottom > area.bottom - margin) pane.scrollTop += bottom - (area.bottom - margin);
    if (pane.scrollWidth <= pane.clientWidth) return;
    if (left < area.left + margin) pane.scrollLeft -= area.left + margin - left;
    else if (left > area.right - margin) pane.scrollLeft += left - (area.right - margin);
  };

  const scrollToFocus = (): void => {
    scrollTo(host.selection.focus, host.selection.page);
  };

  const dropObject = (): void => {
    const session = host.session;
    if (session === undefined || objectSelectionOf(session) === undefined) return;
    clearObjectSelection(session);
    refresh();
  };

  const hitIn = (located: LocatedPoint | undefined, story: StoryId = activeStory()): Hit | undefined => {
    const session = host.session;
    if (session === undefined || located === undefined) return undefined;
    const own = hitAt(session.index, located.page.fragment, located.point, story);
    if (own !== undefined) return own;
    const pages = geometry.pages();
    const at = pages.indexOf(located.page);
    for (let away = 1; away < pages.length; away += 1) {
      for (const page of [pages[at - away], pages[at + away]]) {
        if (page === undefined) continue;
        const found = hitAt(session.index, page.fragment, located.point, story);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  const hitClient = (x: number, y: number): Hit | undefined => hitIn(geometry.locate(x, y));

  const overText = (located: LocatedPoint): boolean => {
    const session = host.session;
    if (session === undefined) return false;
    const { x, y } = located.point;
    return session.index.linesOnPage(located.page.index, activeStory()).some(
      (line) =>
        y >= line.box.y &&
        y <= line.box.y + line.box.height &&
        line.fragment.runs.some(
          (run) => run.text.trim() !== '' && x >= run.x && x <= run.x + run.width,
        ),
    );
  };

  const objectAt = (located: LocatedPoint | undefined): ObjectBox | undefined => {
    const session = host.session;
    if (session === undefined || located === undefined || !located.inside) return undefined;
    const found = objectBoxAt(session, located.page.fragment, located.point);
    if (found === undefined || !found.behind || found.objectId === selectedObject()) return found;
    return overText(located) ? undefined : found;
  };

  const objectHandleAt = (x: number, y: number): ObjectHandle | undefined => {
    const box = host.editable ? objectBox() : undefined;
    if (box === undefined) return undefined;
    const at = geometry.surface(x, y);
    return handleAtPoint(box, at.left, at.top);
  };

  const edgeAt = (located: LocatedPoint | undefined): TableEdge | undefined => {
    if (located === undefined || !located.inside || !host.editable) return undefined;
    return tableEdgeAt(
      tablesOf(located.page.fragment, activeStory(), bodyStory()),
      located.point,
      fromCssPx(EDGE_TOLERANCE_PX, host.zoom === 0 ? 1 : host.zoom),
    );
  };

  const regionAt = (located: LocatedPoint | undefined): 'header' | 'footer' | 'body' | undefined => {
    if (located === undefined || !located.inside) return undefined;
    const { fragment } = located.page;
    const { y } = located.point;
    if (y < fragment.contentBox.y) return 'header';
    if (y > fragment.contentBox.y + fragment.contentBox.height) return 'footer';
    return 'body';
  };

  const inLineMargin = (located: LocatedPoint | undefined): boolean => {
    const session = host.session;
    if (session === undefined || located === undefined || !located.inside) return false;
    if (activeStory() !== bodyStory() || regionAt(located) !== 'body') return false;
    const { fragment } = located.page;
    const slack = fromCssPx(MARGIN_SLACK_PX, host.zoom === 0 ? 1 : host.zoom);
    const line = lineAtPoint(session.index, fragment, located.point, bodyStory());
    const left = Math.min(fragment.contentBox.x, line?.box.x ?? fragment.contentBox.x);
    return located.point.x < left - slack;
  };

  const rangeAround = (unit: Unit, hit: Hit, point?: PagePoint): DocRange => {
    const session = host.session;
    const caretRange = { start: hit.pos, end: hit.pos };
    if (session === undefined) return caretRange;
    const index = session.index;
    if (unit === 'line') {
      const page = geometry.page(hit.page);
      const line =
        page === undefined || point === undefined
          ? index.lineAt(hit.pos, hit.affinity, hit.page)
          : lineAtPoint(index, page.fragment, point, activeStory());
      if (line === undefined) return caretRange;
      const span = index.paragraphAt(line.start);
      return {
        start: line.start,
        end: span !== undefined && line.end >= span.textEnd ? nextStart(span.index, line.end) : line.end,
      };
    }
    const span = index.paragraphAt(hit.pos);
    if (span === undefined) return caretRange;
    if (unit === 'paragraph') return { start: span.start, end: span.textEnd };
    if (unit === 'character') return caretRange;
    const found = wordAt(spanText(span), hit.pos - span.start);
    return { start: docPos(span.start + found.start), end: docPos(span.start + found.end) };
  };

  const nextStart = (paragraph: number, fallback: DocPos): DocPos => {
    const spans = host.session?.index.paragraphs ?? [];
    const next = spans[paragraph + 1];
    const own = spans[paragraph];
    if (next === undefined || own === undefined || next.story !== own.story) return fallback;
    const same =
      next.cell?.table === own.cell?.table &&
      next.cell?.row === own.cell?.row &&
      next.cell?.column === own.cell?.column;
    return same ? next.start : fallback;
  };

  let clicks = { count: 0, at: 0, x: 0, y: 0 };
  const countClick = (event: PointerEvent): number => {
    const near =
      Math.abs(event.clientX - clicks.x) <= CLICK_RADIUS_PX &&
      Math.abs(event.clientY - clicks.y) <= CLICK_RADIUS_PX;
    const soon = event.timeStamp - clicks.at <= CLICK_WINDOW_MS;
    const count = near && soon ? clicks.count + 1 : 1;
    clicks = { count, at: event.timeStamp, x: event.clientX, y: event.clientY };
    return ((count - 1) % 3) + 1;
  };

  const setRange = (anchor: DocPos, to: DocPos, page?: number): void => {
    if (anchor === to) run('selection.setCaret', { pos: to, page });
    else run('selection.setRange', { anchor, focus: to });
  };

  const dragOptions = { owner, scroller, autoscroll: true };

  const selectBy = (event: PointerEvent, unit: Unit, from: DocRange): void => {
    startDrag(event, dragOptions, {
      move: (point) => {
        const located = geometry.locate(point.x, point.y);
        const hit = hitIn(located);
        if (hit === undefined) return;
        if (unit === 'character') {
          if (hit.pos === host.selection.focus) return;
          setRange(from.start, hit.pos, hit.page);
          return;
        }
        const reached = rangeAround(unit, hit, located?.point);
        if (reached.start < from.start) setRange(from.end, reached.start);
        else setRange(from.start, docPos(Math.max(from.end, reached.end)));
      },
      end: () => undefined,
    });
  };

  const showDrop = (hit: Hit | undefined): void => {
    const session = host.session;
    const placed =
      hit === undefined || session === undefined
        ? undefined
        : placedCaret(session, geometry, hit.pos, hit.affinity, hit.page);
    if (placed === undefined) {
      dropCaret.style.display = 'none';
      return;
    }
    styleOf(dropCaret, {
      display: 'block',
      left: px(placed.box.left - 1),
      top: px(placed.box.top),
      height: px(placed.box.height),
    });
  };

  const movePiece = (event: PointerEvent, range: DocRange, click: () => void): void => {
    let moving = false;
    let target: Hit | undefined;
    startDrag(event, dragOptions, {
      move: (point) => {
        if (!moving) {
          const away = Math.hypot(point.x - event.clientX, point.y - event.clientY);
          if (away < DRAG_THRESHOLD_PX) return;
          moving = true;
        }
        target = hitClient(point.x, point.y);
        host.rendered.style.cursor = point.copy ? 'copy' : 'move';
        showDrop(target);
      },
      end: (point, cancelled) => {
        showDrop(undefined);
        host.rendered.style.cursor = '';
        if (cancelled) return;
        if (!moving) {
          click();
          return;
        }
        if (target === undefined) return;
        if (target.pos >= range.start && target.pos <= range.end) return;
        dropObject();
        run('clipboard.moveRange', { from: range, to: target.pos, copy: point.copy });
      },
    });
  };

  const dragEdge = (
    event: PointerEvent,
    edge: TableEdge,
    located: LocatedPoint,
    click: () => void,
  ): void => {
    const at = anchorPointOf(edge);
    const session = host.session;
    if (at === undefined || session === undefined) return;
    const anchor = hitAt(session.index, located.page.fragment, at, activeStory())?.pos;
    if (anchor === undefined) return;
    const inner = session.resolve(anchor)?.slot;
    const trail = inner === undefined ? [] : cellTrailOf(inner.element);
    const element = trail[trail.length - 1]?.table;
    const indent = element === undefined ? 0 : tableIndentOf(element);
    gestures += 1;
    const zoom = host.zoom === 0 ? 1 : host.zoom;
    host.root.setAttribute('data-docier-dragging', edge.kind);
    let moved = false;
    const apply = (point: DragPoint): void => {
      if (edge.kind === 'column') {
        const delta = point.x - event.clientX;
        if (!moved && Math.abs(delta) < 2) return;
        moved = true;
        const { widths, indentDelta } = resizeColumns(edge, delta, zoom, located.page.fragment);
        const shifted = indentDelta === 0 ? {} : { indentTwips: indent + indentDelta };
        run('table.resize', { anchor, widths, ...shifted }, inGesture('table'));
        return;
      }
      const delta = point.y - event.clientY;
      if (!moved && Math.abs(delta) < 2) return;
      moved = true;
      run(
        'table.resize',
        { anchor, row: edge.row, heightTwips: resizeRow(edge, delta, zoom) },
        inGesture('table'),
      );
    };
    startDrag(event, { ...dragOptions, autoscroll: false }, {
      move: apply,
      end: (_point, cancelled) => {
        host.root.removeAttribute('data-docier-dragging');
        if (cancelled && moved) run('history.undo');
        if (!cancelled && !moved) click();
      },
    });
  };

  const sizeText = (box: Rect): string => {
    const side = (value: number): string => (value / MP_PER_CM).toFixed(1);
    return `${side(box.width)} × ${side(box.height)} cm`;
  };

  const showLabel = (text: string | undefined): void => {
    const box = text === undefined ? undefined : objectBox();
    label.style.display = box === undefined ? 'none' : 'block';
    if (box === undefined || text === undefined) return;
    label.textContent = text;
    styleOf(label, {
      left: px(box.left + box.width / 2),
      top: px(box.top + box.height + 8),
    });
  };

  const dragObjectHandle = (event: PointerEvent, handle: ObjectHandle): void => {
    const id = selectedObject();
    const session = host.session;
    const found =
      id === undefined || session === undefined
        ? undefined
        : findObjectBox(session, id, objectPageOf(session));
    if (id === undefined || found === undefined) return;
    gestures += 1;
    let moved = false;
    const zoom = host.zoom === 0 ? 1 : host.zoom;
    host.root.setAttribute('data-docier-dragging', handle);
    startDrag(event, { ...dragOptions, autoscroll: false }, {
      move: (point) => {
        const dx = point.x - event.clientX;
        const dy = point.y - event.clientY;
        if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        moved = true;
        const next = resizeObjectBox({
          handle,
          box: found.box,
          dx: fromCssPx(dx, zoom),
          dy: fromCssPx(dy, zoom),
          lockAspect: aspectLocked(handle, point.shift),
        }).box;
        const size = commitSizeOf(found.box, next);
        if (size === undefined) return;
        run('object.setSize', { objectId: id, ...size }, inGesture('picture'));
        const shifted = next.x !== found.box.x || next.y !== found.box.y;
        if (found.floating && shifted) {
          run(
            'object.move',
            { objectId: id, page: found.page, x: next.x, y: next.y },
            inGesture('picture'),
          );
        }
        showLabel(sizeText(next));
      },
      end: (_point, cancelled) => {
        host.root.removeAttribute('data-docier-dragging');
        showLabel(undefined);
        if (cancelled && moved) run('history.undo');
      },
    });
  };

  const showGuide = (page: PageView | undefined, x: Mp | undefined): void => {
    if (page === undefined || x === undefined) {
      guide.style.display = 'none';
      return;
    }
    const box = page.fragment.page;
    const top = geometry.place(page, x, box.y);
    styleOf(guide, {
      display: 'block',
      left: px(top.left),
      top: px(top.top),
      height: px(geometry.px(box.height)),
    });
  };

  const moveFloating = (event: PointerEvent, object: ObjectBox): void => {
    const start = geometry.locate(event.clientX, event.clientY);
    if (start === undefined) return;
    const holdX = start.point.x - object.box.x;
    const holdY = start.point.y - object.box.y;
    let moved = false;
    gestures += 1;
    startDrag(event, dragOptions, {
      move: (point) => {
        const away = Math.hypot(point.x - event.clientX, point.y - event.clientY);
        if (!moved && away < DRAG_THRESHOLD_PX) return;
        const at = geometry.locate(point.x, point.y);
        if (at === undefined) return;
        moved = true;
        const sheet = at.page.fragment;
        const width = object.box.width;
        const keep = (value: number, from: number, size: number, own: number): number =>
          Math.min(Math.max(value, from), Math.max(from, from + size - own));
        let x = keep(at.point.x - holdX, sheet.page.x, sheet.page.width, width);
        const y = keep(at.point.y - holdY, sheet.page.y, sheet.page.height, object.box.height);
        const content = sheet.contentBox;
        const reach = fromCssPx(SNAP_PX, host.zoom === 0 ? 1 : host.zoom);
        const snaps = [
          { x: content.x, at: content.x },
          { x: content.x + (content.width - width) / 2, at: content.x + content.width / 2 },
          { x: content.x + content.width - width, at: content.x + content.width },
        ];
        const snap = point.shift ? undefined : snaps.find((entry) => Math.abs(entry.x - x) <= reach);
        if (snap !== undefined) x = snap.x;
        run(
          'object.move',
          { objectId: object.objectId, page: sheet.index, x, y },
          inGesture('picture'),
        );
        showGuide(at.page, snap === undefined ? undefined : mp(Math.round(snap.at)));
      },
      end: (_point, cancelled) => {
        showGuide(undefined, undefined);
        if (cancelled && moved) run('history.undo');
      },
    });
  };

  const linkAt = (event: Event): string | undefined => {
    const target = event.target;
    const node = target instanceof Element ? target.closest(`[${ATTR.hyperlink}]`) : null;
    const id = node?.getAttribute(ATTR.hyperlink) ?? '';
    return id === '' ? undefined : safeLink(host.session?.model.relationshipTarget(id));
  };

  const chipUnder = (located: LocatedPoint): DocRange | undefined => {
    const session = host.session;
    if (session === undefined || !located.inside) return undefined;
    const { x, y } = located.point;
    const line = session.index
      .linesOnPage(located.page.index, activeStory())
      .find((entry) => y >= entry.box.y && y <= entry.box.y + entry.box.height);
    const run = line?.fragment.runs.find(
      (entry) => entry.token !== undefined && x >= entry.x && x <= entry.x + entry.width,
    );
    return run === undefined ? undefined : unitAround(session, run.source.start, 'after');
  };

  const enterRegion = (region: 'header' | 'footer', located: LocatedPoint): void => {
    run(`insert.${region}`, { page: located.page.index });
    const hit = hitIn(located);
    if (activeStory() !== bodyStory() && hit !== undefined) {
      run('selection.setCaret', { pos: hit.pos, page: hit.page });
    }
  };

  const leaveRegion = (located: LocatedPoint): void => {
    const hit = hitIn(located, bodyStory());
    if (hit !== undefined) run('selection.setCaret', { pos: hit.pos, page: hit.page });
  };

  const inSelection = (hit: Hit): boolean => {
    if (isCollapsed(host.selection)) return false;
    const range = rangeAsDocRange(host.selection);
    return hit.pos >= range.start && hit.pos <= range.end;
  };

  const overSelection = (event: PointerEvent): boolean => {
    const at = geometry.surface(event.clientX, event.clientY);
    for (const node of Array.from(selectionLayer.children)) {
      if (!(node instanceof HTMLElement)) continue;
      const left = Number.parseFloat(node.style.left);
      const top = Number.parseFloat(node.style.top);
      const right = left + Number.parseFloat(node.style.width);
      const bottom = top + Number.parseFloat(node.style.height);
      if (at.left >= left && at.left <= right && at.top >= top && at.top <= bottom) return true;
    }
    return false;
  };

  const onPress = (event: PointerEvent, located: LocatedPoint): void => {
    const primary = event.button === 0;
    if (primary && (event.ctrlKey || event.metaKey)) {
      const url = linkAt(event);
      if (url !== undefined) {
        view?.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    const count = primary ? countClick(event) : 1;
    const region = regionAt(located);
    const editingRegion = activeStory() !== bodyStory();
    if (primary && count === 2 && host.editable) {
      if (!editingRegion && (region === 'header' || region === 'footer')) {
        enterRegion(region, located);
        return;
      }
      if (editingRegion && region === 'body') {
        leaveRegion(located);
        return;
      }
    }
    if (editingRegion && region === 'body') {
      if (primary) leaveRegion(located);
      return;
    }
    if (primary) {
      const handle = objectHandleAt(event.clientX, event.clientY);
      if (handle !== undefined) {
        dragObjectHandle(event, handle);
        return;
      }
    }
    const object = objectAt(located);
    if (object !== undefined) {
      const additive = primary && (event.shiftKey || event.metaKey || event.ctrlKey);
      if (additive || selectedObject() !== object.objectId) {
        run('object.select', { objectId: object.objectId, page: object.page });
      }
      refresh();
      if (primary && host.editable) {
        if (object.floating) moveFloating(event, object);
        else movePiece(event, object.range, () => undefined);
      }
      return;
    }
    const edge = primary && count === 1 ? edgeAt(located) : undefined;
    if (edge !== undefined) {
      dropObject();
      dragEdge(event, edge, located, () => {
        const at = hitIn(located);
        if (at !== undefined) run('selection.setCaret', { pos: at.pos, page: at.page });
      });
      return;
    }
    const hit = hitIn(located);
    if (hit === undefined) return;
    dropObject();
    if (!primary) {
      if (!inSelection(hit) && !overSelection(event)) {
        run('selection.setCaret', { pos: hit.pos, page: hit.page });
      }
      return;
    }
    const chip = event.shiftKey || count === 3 ? undefined : chipUnder(located);
    if (chip !== undefined) {
      setRange(chip.start, chip.end, hit.page);
      if (host.editable) movePiece(event, chip, () => undefined);
      return;
    }
    if (event.shiftKey) {
      const anchor = host.selection.anchor;
      setRange(anchor, hit.pos, hit.page);
      selectBy(event, 'character', { start: anchor, end: anchor });
      return;
    }
    if (count === 1 && inLineMargin(located)) {
      const line = rangeAround('line', hit, located.point);
      setRange(line.start, line.end);
      selectBy(event, 'line', line);
      return;
    }
    if (count > 1) {
      const unit: Unit = count === 2 ? 'word' : 'paragraph';
      const range = rangeAround(unit, hit);
      setRange(range.start, range.end, hit.page);
      selectBy(event, unit, range);
      return;
    }
    const place = (): void => run('selection.setCaret', { pos: hit.pos, page: hit.page });
    if (host.editable && overSelection(event)) {
      movePiece(event, rangeAsDocRange(host.selection), place);
      return;
    }
    place();
    selectBy(event, 'character', { start: host.selection.anchor, end: host.selection.anchor });
  };

  let touch: { x: number; y: number; timer: number | undefined } | undefined;

  const endTouch = (): void => {
    if (touch?.timer !== undefined) view?.clearTimeout(touch.timer);
    touch = undefined;
  };

  const onTouchStart = (event: PointerEvent): void => {
    endTouch();
    const { clientX, clientY } = event;
    const timer = view?.setTimeout(() => {
      endTouch();
      const hit = hitClient(clientX, clientY);
      if (hit === undefined) return;
      const word = rangeAround('word', hit);
      setRange(word.start, word.end, hit.page);
      focus();
    }, LONG_PRESS_MS);
    touch = { x: clientX, y: clientY, timer };
  };

  const onTouchEnd = (event: PointerEvent): void => {
    if (touch === undefined) return;
    endTouch();
    const located = geometry.locate(event.clientX, event.clientY);
    if (located === undefined) return;
    const object = objectAt(located);
    if (object !== undefined) run('object.select', { objectId: object.objectId, page: object.page });
    else {
      dropObject();
      const region = regionAt(located);
      const count = countClick(event);
      if (count === 2 && activeStory() === bodyStory() && (region === 'header' || region === 'footer')) {
        enterRegion(region, located);
      } else {
        const hit = hitIn(located);
        if (hit !== undefined && count === 2) {
          const word = rangeAround('word', hit);
          setRange(word.start, word.end, hit.page);
        } else if (hit !== undefined) {
          run('selection.setCaret', { pos: hit.pos, page: hit.page });
        }
      }
    }
    focus();
  };

  const onScrollbar = (event: MouseEvent): boolean => {
    const pane = scroller();
    if (pane === undefined || event.target !== pane) return false;
    const box = pane.getBoundingClientRect();
    return (
      event.clientX > box.left + pane.clientLeft + pane.clientWidth ||
      event.clientY > box.top + pane.clientTop + pane.clientHeight
    );
  };

  const foreign = (event: Event): boolean =>
    event.target instanceof Element && event.target.closest('[data-docier-widget]') !== null;

  listen<PointerEvent>(host.root, 'pointerdown', (event) => {
    if (onScrollbar(event) || foreign(event) || event.button === 1) return;
    if (event.pointerType === 'touch') {
      onTouchStart(event);
      return;
    }
    const located = geometry.locate(event.clientX, event.clientY, event.target);
    if (located === undefined) return;
    event.preventDefault();
    focus();
    onPress(event, located);
  });
  listen<PointerEvent>(host.root, 'pointerup', (event) => {
    if (event.pointerType === 'touch') onTouchEnd(event);
  });
  listen(host.root, 'pointercancel', endTouch);
  listen<MouseEvent>(host.root, 'mousedown', (event) => {
    if (!onScrollbar(event) && !foreign(event)) event.preventDefault();
  });

  const cursorAt = (event: PointerEvent): string => {
    const located = geometry.locate(event.clientX, event.clientY);
    if (located === undefined || !located.inside) return 'default';
    const handle = objectHandleAt(event.clientX, event.clientY);
    if (handle !== undefined) return HANDLE_CURSORS[handle];
    if (objectAt(located) !== undefined) return host.editable ? 'move' : 'default';
    const edge = edgeAt(located);
    if (edge !== undefined) return edge.kind === 'row' ? 'row-resize' : 'col-resize';
    if ((event.ctrlKey || event.metaKey) && linkAt(event) !== undefined) return 'pointer';
    if (inLineMargin(located)) return 'default';
    if (chipUnder(located) !== undefined) return 'pointer';
    return 'text';
  };

  listen<PointerEvent>(host.root, 'pointermove', (event) => {
    if (touch !== undefined) {
      if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > CLICK_RADIUS_PX * 2) endTouch();
      return;
    }
    if (event.buttons !== 0 || event.pointerType === 'touch' || foreign(event)) return;
    host.rendered.style.cursor = cursorAt(event);
  });

  const caretCell = (): boolean => {
    const slot = host.session?.resolve(host.selection.focus)?.slot;
    return slot !== undefined && cellTrailOf(slot.element).length > 0;
  };

  const onTab = (event: KeyboardEvent): void => {
    const session = host.session;
    const target = session?.resolve(host.selection.focus);
    if (session === undefined || target === undefined) return;
    if (caretCell()) {
      run('table.navigate', { direction: event.shiftKey ? 'previous' : 'next' });
      return;
    }
    const wide = !isCollapsed(host.selection);
    const several = wide && session.resolve(host.selection.anchor)?.slot !== target.slot;
    const atStart = target.offset === 0;
    if (listKindAt(session.model, target.slot.element) !== undefined && (atStart || wide || event.shiftKey)) {
      run(event.shiftKey ? 'numbering.promote' : 'numbering.demote');
      return;
    }
    if (event.shiftKey) run('format.decreaseIndent');
    else if (several) run('format.increaseIndent');
    else run('edit.insertTab');
  };

  const pageStep = (): number => {
    const height = scroller()?.getBoundingClientRect().height ?? 0;
    const line = host.session?.index.lineAt(host.selection.focus, host.selection.affinity);
    const size = line === undefined ? 0 : toCssPx(line.box.height, host.zoom === 0 ? 1 : host.zoom);
    return height <= 0 || size <= 0 ? 1 : Math.max(1, Math.floor(height / size) - 2);
  };

  const onEscape = (event: KeyboardEvent): boolean => {
    if (selectedObject() !== undefined) {
      event.preventDefault();
      dropObject();
      return true;
    }
    if (activeStory() !== bodyStory()) {
      event.preventDefault();
      run('insert.closeHeaderFooter');
      return true;
    }
    return false;
  };

  let plainPaste = false;
  listen(field, 'keyup', () => {
    plainPaste = false;
  });
  listen<KeyboardEvent>(field, 'keydown', (event) => {
    plainPaste = (event.ctrlKey || event.metaKey) && event.shiftKey && keyNameOf(event) === 'v';
    if (event.defaultPrevented || event.isComposing || event.key === 'Process') return;
    for (const filter of host.keyFilters) {
      if (!filter(event)) continue;
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      onEscape(event);
      return;
    }
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    if (event.key === 'Tab' && plain) {
      event.preventDefault();
      dropObject();
      onTab(event);
      return;
    }
    if ((event.key === 'PageDown' || event.key === 'PageUp') && plain) {
      event.preventDefault();
      run(`selection.${event.key === 'PageDown' ? 'movePageDown' : 'movePageUp'}`, {
        lines: pageStep(),
        extend: event.shiftKey,
      });
      return;
    }
    const action = host.keymap.actionFor(event);
    if (action === undefined) return;
    event.preventDefault();
    const object = selectedObject();
    if (object !== undefined && /edit\.delete(Backward|Forward)$/.test(action.command)) {
      run('object.delete');
      refresh();
      return;
    }
    const steps = /selection\.move(Left|Right)$/.test(action.command) && !event.shiftKey;
    if ((action.movement === true && !steps) || action.command.includes('.edit.')) dropObject();
    run(action.command, action.args);
  });

  const closeMarker = (): void => {
    const session = host.session;
    if (session === undefined || host.placeholders.settings.mode === 'stored') return;
    const marker = closedMarkerAt(session, host.selection);
    if (marker === undefined) return;
    run('placeholder.insert', { key: marker.query, replace: marker.range });
  };

  const typeText = (text: string): void => {
    run('edit.insertText', { text });
    if (text.endsWith('}')) closeMarker();
    if (text === ' ' && host.commands.isEnabled(`${PREFIX}edit.autoformat`)) run('edit.autoformat');
  };

  listen<InputEvent>(field, 'beforeinput', (event) => {
    if (event.inputType.startsWith('insertComposition') || composition !== undefined) return;
    if (event.inputType === 'insertFromComposition') return;
    event.preventDefault();
    if (event.inputType.startsWith('insertFrom') || event.inputType.startsWith('deleteBy')) return;
    dropObject();
    if (event.inputType === 'insertText' || event.inputType === 'insertReplacementText') {
      const text = event.data ?? dataOf(event, 'dataTransfer')?.getData('text/plain') ?? '';
      if (text !== '') typeText(text);
      return;
    }
    const command = commandForInput(event.inputType);
    if (command !== undefined) run(command);
  });

  const compose = (text: string): void => {
    const active = composition;
    if (active === undefined) return;
    const replace = { start: active.start, end: active.end };
    run('edit.insertText', { text, replace }, { transaction: { coalesceKey: active.key } });
    active.end = docPos(active.start + text.length);
    paintComposition();
  };

  listen(field, 'compositionstart', () => {
    if (!host.editable) return;
    dropObject();
    gestures += 1;
    if (!isCollapsed(host.selection)) run('edit.deleteSelection');
    const at = host.selection.focus;
    composition = { start: at, end: at, key: `gesture:compose:${String(gestures)}` };
  });
  listen<CompositionEvent>(field, 'compositionupdate', (event) => compose(event.data ?? ''));
  listen<CompositionEvent>(field, 'compositionend', (event) => {
    if (composition !== undefined) compose(event.data ?? '');
    composition = undefined;
    paintComposition();
    queueMicrotask(fillField);
  });

  const insertImage = (data: ClipboardDataLike, at: DocPos | undefined): boolean => {
    const files = imageFilesOf(data.files);
    if (files.length === 0) return false;
    void (async () => {
      if (at !== undefined) run('selection.setCaret', { pos: at });
      for (const file of files) {
        const args = await imageArgsOf(file).catch(() => undefined);
        if (disposed) return;
        if (args !== undefined) run('object.insertImage', args);
      }
    })();
    return true;
  };

  listen(field, 'copy', (event) => {
    event.preventDefault();
    run('clipboard.copy', { data: dataOf(event, 'clipboardData') });
  });
  listen(field, 'cut', (event) => {
    event.preventDefault();
    run('clipboard.cut', { data: dataOf(event, 'clipboardData') });
  });
  listen(field, 'paste', (event) => {
    event.preventDefault();
    dropObject();
    const data = dataOf(event, 'clipboardData');
    if (plainPaste) {
      plainPaste = false;
      run('clipboard.pastePlain', { data });
      return;
    }
    const rich = data?.getData('text/html') ?? '';
    if (data !== undefined && rich === '' && insertImage(data, undefined)) return;
    run('clipboard.paste', { data });
  });

  listen(host.root, 'dragstart', (event) => event.preventDefault());
  listen<DragEvent>(host.root, 'dragover', (event) => {
    if (event.dataTransfer === null || !host.editable) return;
    event.preventDefault();
    showDrop(hitClient(event.clientX, event.clientY));
  });
  listen<DragEvent>(host.root, 'dragleave', (event) => {
    if (event.relatedTarget instanceof Node && host.root.contains(event.relatedTarget)) return;
    showDrop(undefined);
  });
  listen<DragEvent>(host.root, 'drop', (event) => {
    showDrop(undefined);
    const data = dataOf(event, 'dataTransfer');
    if (data === undefined || !host.editable) return;
    event.preventDefault();
    const hit = hitClient(event.clientX, event.clientY);
    focus();
    const key = data.getData(PLACEHOLDER_TYPE);
    if (key !== '') {
      if (hit !== undefined) run('selection.setCaret', { pos: hit.pos, page: hit.page });
      run('placeholder.insert', { key });
      return;
    }
    if (insertImage(data, hit?.pos)) return;
    run('clipboard.paste', hit === undefined ? { data } : { data, at: hit.pos });
  });

  const markFocus = (): void => {
    const on = focused();
    caret.setFocused(on);
    host.root.setAttribute('data-docier-focused', on ? 'true' : 'false');
  };
  listen(field, 'focus', markFocus);
  listen(field, 'blur', () => {
    if (composition !== undefined) {
      composition = undefined;
      paintComposition();
    }
    markFocus();
  });

  let frame: number | undefined;
  listen(
    host.root.ownerDocument,
    'scroll',
    () => {
      const idle =
        isCollapsed(host.selection) && blocks.length === 0 && host.highlights.ranges.length === 0;
      if (idle || frame !== undefined || view === null) return;
      frame = view.requestAnimationFrame(() => {
        frame = undefined;
        const range = geometry.visible(scroller());
        if (`${String(Math.max(0, range.from - 1))}:${String(range.to + 1)}` !== paintedRange) {
          paintSelection();
          paintBlocks();
          paintHighlights();
        }
      });
    },
    { capture: true, passive: true },
  );

  const Observer = view?.ResizeObserver;
  if (Observer !== undefined) {
    const observer = new Observer(() => refresh());
    observer.observe(host.rendered);
    removers.push(() => observer.disconnect());
  }

  refresh();
  markFocus();

  return {
    refresh,
    reveal: () => {
      refresh();
      scrollToFocus();
    },
    get caretInView(): boolean {
      const pane = scroller()?.getBoundingClientRect();
      if (pane === undefined || host.root.hasAttribute('data-docier-dragging')) return false;
      const { top, bottom } = field.getBoundingClientRect();
      return bottom > pane.top && top < pane.bottom;
    },
    boxesOf: (range) => {
      const session = host.session;
      if (session === undefined) return [];
      const base = host.rendered.getBoundingClientRect();
      const rect = (box: { left: number; top: number; width: number; height: number }): DOMRect =>
        new DOMRect(base.left + box.left, base.top + box.top, box.width, box.height);
      if (range.start === range.end) {
        const placed = placedCaret(session, geometry, range.start, 'downstream', host.selection.page);
        return placed === undefined
          ? []
          : [rect({ left: placed.box.left, top: placed.box.top, width: 0, height: placed.box.height })];
      }
      const pages = { from: 0, to: session.layout.pages.length };
      return selectionBoxes(session, selectionOf(range.start, range.end), geometry, pages).map(rect);
    },
    show: (pos) => {
      scrollTo(pos);
    },
    focus: () => {
      focus();
      refresh();
    },
    get focused(): boolean {
      return focused();
    },
    dispose: () => {
      disposed = true;
      endTouch();
      for (const remove of removers.splice(0)) remove();
      caret.dispose();
      overlay.remove();
      field.remove();
      host.rendered.style.cursor = '';
    },
  };
};
