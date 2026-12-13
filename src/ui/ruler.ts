import type { LivePreview } from '../api/editor.js';
import type { EditorLook } from '../edit/state.js';
import type { Ui } from './context.js';
import { el, setText, toggleAttribute } from './dom.js';
import { lengthText, numberText } from './units.js';
import type { LengthUnit } from './units.js';
import type { ViewControls } from './view.js';

const SIZE_PX = 22;
const PX_PER_TWIP = 96 / 1440;
const UNIT_TWIPS: Readonly<Record<LengthUnit, number>> = {
  cm: 1440 / 2.54,
  mm: 1440 / 2.54,
  in: 1440,
  pt: 720,
};
const DIVISIONS: Readonly<Record<LengthUnit, number>> = { cm: 4, mm: 4, in: 8, pt: 4 };
const DROP_TAB_PX = 28;

interface Span {
  readonly start: number;
  readonly scale: number;
  readonly length: number;
  readonly low: number;
  readonly high: number;
}

type Axis = 'x' | 'y';

interface Strip {
  readonly element: HTMLElement;
  readonly handles: HTMLElement;
  draw(span: Span | undefined, unit: LengthUnit): void;
}

const strip = (axis: Axis): Strip => {
  const canvas = el('canvas', { class: 'dx-ruler-canvas' });
  const handles = el('div', { class: 'dx-ruler-handles' });
  const element = el('div', { class: `dx-ruler dx-ruler-${axis}`, 'aria-hidden': 'true' }, canvas, handles);
  let key = '';
  return {
    element,
    handles,
    draw: (span, unit) => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      const style = getComputedStyle(element);
      const paper = style.getPropertyValue('--dx-paper-strip').trim();
      const ink = style.getPropertyValue('--dx-muted').trim();
      const next = JSON.stringify([width, height, ratio, paper, ink, span, unit]);
      if (next === key) return;
      key = next;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const pen = canvas.getContext('2d');
      if (pen === null) return;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      if (span === undefined) return;
      const along = axis === 'x';
      const box = (from: number, to: number, colour: string, alpha: number): void => {
        pen.globalAlpha = alpha;
        pen.fillStyle = colour;
        if (along) pen.fillRect(from, 4, to - from, SIZE_PX - 8);
        else pen.fillRect(4, from, SIZE_PX - 8, to - from);
        pen.globalAlpha = 1;
      };
      const { start, scale, length, low, high } = span;
      box(start, start + length * scale, ink, 0.16);
      box(start + low * scale, start + high * scale, paper, 1);
      pen.fillStyle = ink;
      pen.strokeStyle = ink;
      pen.font = '9px system-ui, sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      const major = UNIT_TWIPS[unit];
      const parts = DIVISIONS[unit] * (scale * major < 26 ? 0.5 : 1);
      const minor = major / parts;
      const limit = along ? width : height;
      const first = Math.ceil((0 - low) / minor);
      const last = Math.floor((length - low) / minor);
      const labelEvery = scale * major < 18 ? 2 : 1;
      for (let at = first; at <= last; at += 1) {
        const spot = start + (low + at * minor) * scale;
        if (spot < -10 || spot > limit + 10 || at === 0) continue;
        if (at % parts === 0) {
          const value = Math.abs(at / parts);
          if (value % labelEvery !== 0) continue;
          const label = numberText(unit === 'mm' ? value * 10 : unit === 'pt' ? value * 36 : value);
          if (along) pen.fillText(label, spot, SIZE_PX / 2 + 0.5);
          else {
            pen.save();
            pen.translate(SIZE_PX / 2, spot);
            pen.rotate(-Math.PI / 2);
            pen.fillText(label, 0, 0.5);
            pen.restore();
          }
        } else {
          const half = at % (parts / 2) === 0 ? 3 : 1.5;
          pen.beginPath();
          if (along) {
            pen.moveTo(Math.round(spot) + 0.5, SIZE_PX / 2 - half);
            pen.lineTo(Math.round(spot) + 0.5, SIZE_PX / 2 + half);
          } else {
            pen.moveTo(SIZE_PX / 2 - half, Math.round(spot) + 0.5);
            pen.lineTo(SIZE_PX / 2 + half, Math.round(spot) + 0.5);
          }
          pen.lineWidth = 1;
          pen.globalAlpha = 0.6;
          pen.stroke();
          pen.globalAlpha = 1;
        }
      }
    },
  };
};

interface Grip {
  readonly kind: string;
  readonly at: number;
  readonly label: string;
  readonly mirror?: boolean;
}

export const createRulers = (
  ui: Ui,
  view: ViewControls,
): { readonly horizontal: HTMLElement; readonly vertical: HTMLElement; readonly corner: HTMLElement; readonly guide: HTMLElement } => {
  const across = strip('x');
  const down = strip('y');
  const corner = el('div', { class: 'dx-ruler-corner' });
  const guideText = el('span', {});
  const guide = el('div', { class: 'dx-guide', hidden: true }, guideText);
  const { root } = ui.handle;
  let xSpan: Span | undefined;
  let ySpan: Span | undefined;
  let textStart = 0;
  let textEnd = 0;
  let dragging = false;

  const snap = (twips: number): number => {
    const step = ui.unit === 'in' ? 90 : ui.unit === 'pt' ? 100 : (1440 / 2.54) * 0.25;
    return Math.round(Math.round(twips / step) * step);
  };

  const apply = (
    preview: LivePreview,
    look: EditorLook,
    kind: string,
    twips: number,
    grip: Grip,
  ): { readonly text: string } => {
    const { page, paragraph } = look;
    if (page === undefined) return { text: '' };
    const left = paragraph.leftTwips ?? 0;
    const first = paragraph.firstLineTwips ?? 0;
    const unit = ui.unit;
    const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
    const send = (command: string, args: unknown): void => void preview.run(command, args);
    const room = 720;
    switch (kind) {
      case 'left': {
        const value = clamp(snap(twips), 0, page.width - page.margins.right - room);
        send('doc.setMargins', { leftTwips: value });
        return { text: lengthText(value, unit) };
      }
      case 'right': {
        const value = clamp(snap(page.width - twips), 0, page.width - page.margins.left - room);
        send('doc.setMargins', { rightTwips: value });
        return { text: lengthText(value, unit) };
      }
      case 'top': {
        const value = clamp(snap(twips), 0, page.height - page.margins.bottom - room);
        send('doc.setMargins', { topTwips: value });
        return { text: lengthText(value, unit) };
      }
      case 'bottom': {
        const value = clamp(snap(page.height - twips), 0, page.height - page.margins.top - room);
        send('doc.setMargins', { bottomTwips: value });
        return { text: lengthText(value, unit) };
      }
      case 'indent': {
        const value = clamp(snap(twips - textStart), 0, textEnd - textStart - room);
        send('format.setParagraphIndent', { leftTwips: value });
        return { text: lengthText(value, unit) };
      }
      case 'first': {
        const value = clamp(snap(twips - textStart), 0, textEnd - textStart - room);
        send('format.setParagraphIndent', { firstLineTwips: value - left });
        return { text: lengthText(value - left, unit) };
      }
      case 'hanging': {
        const value = clamp(snap(twips - textStart), 0, textEnd - textStart - room);
        send('format.setParagraphIndent', { leftTwips: value, firstLineTwips: left + first - value });
        return { text: lengthText(value, unit) };
      }
      case 'end': {
        const value = clamp(snap(textEnd - twips), 0, textEnd - textStart - room);
        send('format.setParagraphIndent', { rightTwips: value });
        return { text: lengthText(value, unit) };
      }
      default: {
        const value = clamp(snap(twips - textStart), 0, textEnd - textStart);
        const from = Number(kind.slice(4));
        const stop = paragraph.tabs?.find((entry) => entry.position === from);
        send('format.setTabs', { positionTwips: grip.at, remove: true });
        send('format.setTabs', { positionTwips: value, alignment: stop?.alignment ?? 'left', leader: stop?.leader });
        return { text: lengthText(value, unit) };
      }
    }
  };

  const drag = (axis: Axis, grip: Grip, event: PointerEvent): void => {
    const span = axis === 'x' ? xSpan : ySpan;
    const look = ui.look();
    const area = axis === 'x' ? across.element : down.element;
    if (span === undefined || look === undefined || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
    let preview = ui.handle.preview();
    let frame: number | undefined;
    let point = event;
    let moved = false;
    const isTab = grip.kind.startsWith('tab:');
    const box = area.getBoundingClientRect();
    const held: { grip: Grip } = { grip };
    const update = (): void => {
      frame = undefined;
      const along = axis === 'x' ? point.clientX - box.left : point.clientY - box.top;
      const twips = (along - span.start) / span.scale;
      const away = isTab && Math.abs(point.clientY - (box.top + box.height / 2)) > DROP_TAB_PX;
      if (isTab) {
        preview.cancel();
        preview = ui.handle.preview();
      }
      let text: string;
      if (away) {
        void preview.run('format.setTabs', { positionTwips: grip.at, remove: true });
        text = ui.t('removeTab');
      } else text = apply(preview, look, grip.kind, twips, held.grip).text;
      guide.hidden = false;
      guide.setAttribute('data-axis', axis);
      guide.style.setProperty('--at', `${String(Math.round(along))}px`);
      setText(guideText, text);
    };
    const move = (next: PointerEvent): void => {
      point = next;
      if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 3) return;
      moved = true;
      frame ??= requestAnimationFrame(update);
    };
    const stop = (cancelled: boolean): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', abort);
      window.removeEventListener('keydown', onKey, true);
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        if (!cancelled) update();
      }
      if (cancelled) preview.cancel();
      guide.hidden = true;
      dragging = false;
      ui.refresh();
      ui.focus();
    };
    const done = (): void => stop(false);
    const abort = (): void => stop(true);
    const onKey = (key: KeyboardEvent): void => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      stop(true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', abort);
    window.addEventListener('keydown', onKey, true);
  };

  const pool = new Map<string, HTMLElement>();
  const place = (axis: Axis, host: HTMLElement, span: Span | undefined, grips: readonly Grip[]): void => {
    const wanted = new Set(grips.map((grip) => `${axis}:${grip.kind}`));
    for (const [key, node] of pool) {
      if (key.startsWith(`${axis}:`) && (!wanted.has(key) || span === undefined)) {
        node.remove();
        pool.delete(key);
      }
    }
    if (span === undefined) return;
    for (const grip of grips) {
      const key = `${axis}:${grip.kind}`;
      let node = pool.get(key);
      if (node === undefined) {
        node = el('span', { class: `dx-grip dx-grip-${grip.kind.split(':')[0] ?? ''}` });
        pool.set(key, node);
        host.append(node);
      }
      const held = grip;
      node.onpointerdown = (event) => drag(axis, held, event);
      node.setAttribute('data-tip', grip.label);
      const base = grip.kind === 'left' || grip.kind === 'right' || axis === 'y' ? grip.at : textStart + grip.at;
      node.style.setProperty('--at', `${String(Math.round((span.start + base * span.scale) * 10) / 10)}px`);
    }
  };

  const draw = (): void => {
    const look = ui.look();
    const page = look?.page;
    const on = view.ruler && page !== undefined && ui.enabled('doc.setMargins', { leftTwips: 1440 });
    toggleAttribute(ui.root, 'data-ruler', on);
    if (!on || look === undefined) return;
    const sheet = root.querySelector(`[data-docier-page="${String(page.page)}"]`)?.getBoundingClientRect();
    const scale = PX_PER_TWIP * view.zoom;
    if (sheet === undefined) return;
    const xBox = across.element.getBoundingClientRect();
    const yBox = down.element.getBoundingClientRect();
    xSpan = { start: sheet.left - xBox.left, scale, length: page.width, low: page.margins.left, high: page.width - page.margins.right };
    ySpan = { start: sheet.top - yBox.top, scale, length: page.height, low: page.margins.top, high: page.height - page.margins.bottom };
    across.draw(xSpan, ui.unit);
    down.draw(ySpan, ui.unit);

    const inner = page.width - page.margins.left - page.margins.right;
    const columnWidth = (inner - (page.columns - 1) * page.columnSpace) / page.columns;
    const caret = page.columns > 1 ? ui.handle.boxesOf({ start: look.range.end, end: look.range.end })[0] : undefined;
    const column =
      caret === undefined
        ? 0
        : Math.max(
            0,
            Math.min(
              page.columns - 1,
              Math.floor(((caret.left - sheet.left) / scale - page.margins.left) / (columnWidth + page.columnSpace)),
            ),
          );
    textStart = page.margins.left + column * (columnWidth + page.columnSpace);
    textEnd = textStart + columnWidth;

    const { paragraph } = look;
    const left = paragraph.leftTwips ?? 0;
    const first = paragraph.firstLineTwips ?? 0;
    const right = paragraph.rightTwips ?? 0;
    const indents: readonly Grip[] =
      look.table !== undefined || look.picture !== undefined
        ? []
        : [
            { kind: 'first', at: left + first, label: ui.t('firstLineIndent') },
            { kind: 'hanging', at: left, label: ui.t('hangingIndent') },
            { kind: 'indent', at: left, label: ui.t('leftIndent') },
            { kind: 'end', at: columnWidth - right, label: ui.t('rightIndent') },
            ...(paragraph.tabs ?? []).map((stop) => ({
              kind: `tab:${String(stop.position)}`,
              at: stop.position,
              label: ui.t('tabStop'),
            })),
          ];
    place('x', across.handles, xSpan, [
      { kind: 'left', at: page.margins.left, label: ui.t('leftMargin') },
      { kind: 'right', at: page.width - page.margins.right, label: ui.t('rightMargin') },
      ...indents,
    ]);
    place('y', down.handles, ySpan, [
      { kind: 'top', at: page.margins.top, label: ui.t('topMargin') },
      { kind: 'bottom', at: page.height - page.margins.bottom, label: ui.t('bottomMargin') },
    ]);
  };

  let pressed = false;
  across.element.addEventListener('pointerdown', (event) => {
    pressed = (event.target as Element).closest('.dx-grip') === null;
  });
  across.element.addEventListener('click', (event) => {
    const look = ui.look();
    if (!pressed || dragging || xSpan === undefined || look === undefined || look.table !== undefined) return;
    if ((event.target as Element).closest('.dx-grip') !== null) return;
    const along = event.clientX - across.element.getBoundingClientRect().left;
    const twips = (along - xSpan.start) / xSpan.scale;
    if (twips <= textStart || twips >= textEnd) return;
    void ui.run('format.setTabs', { positionTwips: snap(twips - textStart), alignment: 'left' });
  });
  across.element.addEventListener('mousedown', (event) => event.preventDefault());
  down.element.addEventListener('mousedown', (event) => event.preventDefault());
  across.element.addEventListener('dblclick', (event) => {
    const grip = (event.target as Element).closest('.dx-grip');
    if (grip !== null && !grip.className.includes('dx-grip-tab')) ui.openPageSetup();
  });

  let frame: number | undefined;
  const schedule = (): void => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      draw();
    });
  };
  root.addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(root);
  ui.onUpdate(draw);
  view.onChange(() => {
    draw();
    schedule();
  });
  ui.onDispose(() => {
    root.removeEventListener('scroll', schedule);
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  });
  return { horizontal: across.element, vertical: down.element, corner, guide };
};
