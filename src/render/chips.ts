import type { LineFragment } from '../layout/index.js';
import type { TokenAnnotation } from '../model/index.js';
import type { Mp } from '../units/index.js';
import { mp } from '../units/index.js';
import { ATTR, box, geometryAt, stamp } from './dom.js';
import type { PaintScale } from './scale.js';
import { applyStyle, positionStyle } from './style.js';
import type { Frame } from './types.js';

const COLOURS: Readonly<Record<TokenAnnotation['state'], readonly [string, string]>> = {
  stored: ['rgba(24, 90, 189, 0.08)', 'transparent'],
  name: ['rgba(24, 90, 189, 0.11)', 'transparent'],
  value: ['rgba(24, 90, 189, 0.06)', 'transparent'],
  missing: ['rgba(217, 119, 6, 0.14)', 'transparent'],
  unknown: ['rgba(200, 30, 30, 0.10)', 'rgba(200, 30, 30, 0.55)'],
};

interface Chip {
  readonly token: TokenAnnotation;
  readonly start: number;
  end: number;
  ascent: number;
  descent: number;
}

const chipsOf = (line: LineFragment): readonly Chip[] => {
  const chips: Chip[] = [];
  for (const run of line.runs) {
    const token = run.token;
    if (token === undefined || token.kind === 'if' || token.kind === 'loop') continue;
    const last = chips[chips.length - 1];
    if (last?.token.id === token.id) {
      last.end = run.x + run.width;
      last.ascent = Math.max(last.ascent, run.ascent);
      last.descent = Math.max(last.descent, run.descent);
      continue;
    }
    chips.push({
      token,
      start: run.x,
      end: run.x + run.width,
      ascent: run.ascent,
      descent: run.descent,
    });
  }
  return chips;
};

export const paintChips = (
  parent: HTMLElement,
  input: { readonly line: LineFragment; readonly frame: Frame; readonly scale: PaintScale },
): void => {
  const { line, frame, scale } = input;
  for (const chip of chipsOf(line)) {
    const { state } = chip.token;
    const node = box('docier-chip');
    stamp(node, {
      [ATTR.chip]: String(chip.token.id),
      [ATTR.token]: chip.token.key,
      [ATTR.tokenKind]: chip.token.kind,
      [ATTR.tokenState]: state,
    });
    const rect = {
      x: mp(chip.start),
      y: mp(line.baselineY - chip.ascent) as Mp,
      width: mp(chip.end - chip.start),
      height: mp(chip.ascent + chip.descent),
    };
    const [fill, edge] = COLOURS[state];
    const background = `var(--docier-chip-${state}, ${fill})`;
    applyStyle(node, {
      ...positionStyle(geometryAt(rect, frame, scale)),
      'box-shadow': `0 0 0 2px ${background}`,
      'background-color': background,
      outline: `1px solid var(--docier-chip-${state}-edge, ${edge})`,
      'outline-offset': '1.5px',
      'border-radius': '2px',
      'pointer-events': 'none',
    });
    parent.appendChild(node);
  }
};
