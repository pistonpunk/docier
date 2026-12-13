import type { Mp } from '../units/index.js';
import { mp } from '../units/index.js';
import type { AtomKind, AtomPlacement, LineFragment, LineRun } from '../layout/types.js';

export const PAINTED_ATOM_KINDS: ReadonlySet<AtomKind> = new Set<AtomKind>(['word', 'space', 'symbol']);

export interface TextSegment {
  readonly x: Mp;
  readonly width: Mp;
  readonly text: string;
  readonly size: Mp;
  readonly wordSpacing: number;
  readonly atoms: readonly AtomPlacement[];
}

const isMarker = (run: LineRun): boolean => run.text !== '' && run.source.start === run.source.end;

const markerOf = (run: LineRun, size: Mp): TextSegment => ({
  x: run.x,
  width: run.width,
  text: run.text,
  size,
  wordSpacing: 0,
  atoms: [
    {
      atomId: -1,
      kind: 'symbol',
      paint: run.paint,
      x: run.x,
      width: run.width,
      size,
      object: undefined,
      text: run.text,
      source: run.source,
      level: 0,
    },
  ],
});

const spacingOf = (line: LineFragment, atom: AtomPlacement): number | undefined =>
  atom.kind === 'space' ? line.stretch / atom.text.length : undefined;

export const textSegmentsOf = (line: LineFragment, run: LineRun, size: Mp): readonly TextSegment[] => {
  if (isMarker(run)) return [markerOf(run, size)];
  const segments: TextSegment[] = [];
  let atoms: AtomPlacement[] = [];
  let spacing: number | undefined;
  const close = (): void => {
    const first = atoms[0];
    const last = atoms.at(-1);
    if (first === undefined || last === undefined) return;
    segments.push({
      x: first.x,
      width: mp(last.x + last.width - first.x),
      text: atoms.map((atom) => atom.text).join(''),
      size: first.size,
      wordSpacing: spacing ?? 0,
      atoms,
    });
    atoms = [];
    spacing = undefined;
  };
  for (const atom of line.atoms) {
    if (atom.source.start < run.source.start || atom.source.end > run.source.end) continue;
    if (!PAINTED_ATOM_KINDS.has(atom.kind) || atom.text === '') continue;
    const previous = atoms.at(-1);
    const own = spacingOf(line, atom);
    const joins =
      previous !== undefined &&
      atom.x === previous.x + previous.width &&
      atom.size === previous.size &&
      (own === undefined || spacing === undefined || own === spacing);
    if (!joins) close();
    atoms.push(atom);
    spacing ??= own;
  }
  close();
  return segments;
};
