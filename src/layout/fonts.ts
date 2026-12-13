import type { Mp } from '../units/index.js';
import { mp, roundHalfEven } from '../units/index.js';
import type { LineBox, LineSpacing, ScaledFontMetrics, TextMeasurer } from '../measure/index.js';
import { lineBoxOf, scaleFontMetrics } from '../measure/index.js';
import type { RunFormat } from './format.js';
import type { LayoutDiagnostic } from './types.js';

export interface FontFace {
  readonly requestedFamily: string;
  readonly family: string;
  readonly faceId: string;
  readonly size: Mp;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly unitsPerEm: number;
  readonly metrics: ScaledFontMetrics;
  readonly lineBox: LineBox;
  readonly shift: Mp;
}

const SUPERSCRIPT_SHIFT_DIVISOR = 3;

const shiftOf = (format: RunFormat): Mp => {
  let shift: number = format.position;
  if (format.verticalAlign === 'superscript') {
    shift += roundHalfEven(format.size / SUPERSCRIPT_SHIFT_DIVISOR);
  } else if (format.verticalAlign === 'subscript') {
    shift -= roundHalfEven(format.size / SUPERSCRIPT_SHIFT_DIVISOR);
  }
  return mp(shift);
};

interface ResolvedFace {
  readonly face: FontFace;
  readonly notes: readonly LayoutDiagnostic[];
}

const NO_NOTES: readonly LayoutDiagnostic[] = [];

export class FontResolver {
  private readonly measurer: TextMeasurer;
  private readonly sink: LayoutDiagnostic[] | undefined;
  private readonly cache = new Map<string, ResolvedFace>();
  private readonly missing = new Map<string, LayoutDiagnostic>();
  private reported = new Set<LayoutDiagnostic>();

  constructor(measurer: TextMeasurer, sink?: LayoutDiagnostic[]) {
    this.measurer = measurer;
    this.sink = sink;
  }

  private missingFont(requested: string): LayoutDiagnostic {
    const known = this.missing.get(requested);
    if (known !== undefined) return known;
    const created: LayoutDiagnostic = {
      code: 'missingFont',
      severity: 'warning',
      message: `font "${requested}" is not registered; falling back to "${this.measurer.fallbackFamily}"`,
      docPos: undefined,
    };
    this.missing.set(requested, created);
    return created;
  }

  private report(notes: readonly LayoutDiagnostic[]): void {
    for (const note of notes) {
      if (this.reported.has(note)) continue;
      this.reported.add(note);
      this.sink?.push(note);
    }
  }

  begin(): void {
    this.reported = new Set();
  }

  reports(): readonly LayoutDiagnostic[] {
    return [...this.reported];
  }

  replay(notes: readonly LayoutDiagnostic[]): void {
    if (notes.length > 0) this.report(notes);
  }

  collect<T>(run: () => T): { readonly value: T; readonly notes: readonly LayoutDiagnostic[] } {
    const outer = this.reported;
    this.reported = new Set();
    const value = run();
    const notes = this.reported.size === 0 ? NO_NOTES : [...this.reported];
    this.reported = outer;
    for (const note of notes) outer.add(note);
    return { value, notes };
  }

  face(format: RunFormat, spacing: LineSpacing): FontFace {
    const shift = shiftOf(format);
    const key = `${format.requestedFamily}|${format.bold ? 'b' : ''}${
      format.italic ? 'i' : ''
    }|${format.size}|${spacing.rule}|${
      spacing.rule === 'auto' ? spacing.multiple240 : spacing.height
    }|${shift}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      if (cached.notes.length > 0) this.report(cached.notes);
      return cached.face;
    }
    const notes: LayoutDiagnostic[] = [];
    const known = this.measurer.has(format.requestedFamily);
    const family = known ? format.requestedFamily : this.measurer.fallbackFamily;
    if (!known) notes.push(this.missingFont(format.requestedFamily));
    const metrics = scaleFontMetrics(this.measurer.metrics(family), format.size);
    if (spacing.rule === 'exact' && spacing.height < metrics.naturalHeight) {
      notes.push({
        code: 'lineRuleDegenerate',
        severity: 'warning',
        message: `exact line height ${spacing.height} mp clips the ${format.size} mp "${family}" text`,
        docPos: undefined,
      });
    }
    const face: FontFace = {
      requestedFamily: format.requestedFamily,
      family,
      faceId: this.measurer.faceId(family),
      size: format.size,
      bold: format.bold,
      italic: format.italic,
      unitsPerEm: metrics.unitsPerEm,
      metrics,
      lineBox: lineBoxOf(metrics, spacing),
      shift,
    };
    this.cache.set(key, { face, notes });
    if (notes.length > 0) this.report(notes);
    return face;
  }
}
