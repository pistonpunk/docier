import type { Mp } from '../units/index.js';
import { deferKeys } from './freeze.js';
import type { CaretStop, DocPos, DocSpan, FragmentRef, LayoutIndices } from './types.js';

export interface LineRef {
  readonly start: DocPos;
  readonly end: DocPos;
  readonly page: number;
  readonly block: number;
  readonly line: number;
  readonly paint: number;
  readonly x: Mp;
  readonly baselineY: Mp;
  readonly caretStops: readonly CaretStop[];
}

export interface IndexInput {
  readonly lines: () => readonly LineRef[];
  readonly pageCount: number;
}

const search = (lines: readonly LineRef[], pos: DocPos): number => {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const line = lines[middle];
    if (line === undefined) break;
    if (line.start <= pos) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
};

const pageSpansOf = (
  lines: readonly LineRef[],
  pageCount: number,
): readonly (DocSpan | undefined)[] => {
  const starts: (DocPos | undefined)[] = [];
  const ends: (DocPos | undefined)[] = [];
  for (const line of lines) {
    if (starts[line.page] === undefined) starts[line.page] = line.start;
    ends[line.page] = line.end;
  }
  const spans: (DocSpan | undefined)[] = [];
  for (let page = 0; page < pageCount; page += 1) {
    const start = starts[page];
    const end = ends[page];
    spans.push(start === undefined || end === undefined ? undefined : { start, end });
  }
  return spans;
};

const refOf = (line: LineRef): FragmentRef => ({
  page: line.page,
  block: line.block,
  line: line.line,
  paint: line.paint,
  x: line.x,
  baselineY: line.baselineY,
});

export const memo = <T>(build: () => T): (() => T) => {
  let built: { readonly value: T } | undefined;
  return () => {
    built ??= { value: build() };
    return built.value;
  };
};

const INDEX_KEYS: ReadonlySet<string> = new Set(['caretStops']);

export const buildIndices = (input: IndexInput): LayoutIndices => {
  const linesOf = memo(input.lines);
  const spansOf = memo(() => pageSpansOf(linesOf(), input.pageCount));
  const stopsOf = memo((): readonly CaretStop[] =>
    Object.freeze(linesOf().flatMap((line) => line.caretStops)),
  );

  const positionToFragment = (pos: DocPos): FragmentRef | undefined => {
    const lines = linesOf();
    const index = search(lines, pos);
    if (index < 0) return undefined;
    const line = lines[index];
    if (line === undefined) return undefined;
    const next = lines[index + 1];
    if (pos >= line.end && next !== undefined && line.end === next.start) return refOf(next);
    return refOf(line);
  };

  const fragmentToPage = (pos: DocPos): number => positionToFragment(pos)?.page ?? -1;

  const pageToFragmentRange = (page: number): DocSpan | undefined => spansOf()[page];

  return deferKeys(
    {
      positionToFragment,
      fragmentToPage,
      pageToFragmentRange,
      get caretStops(): readonly CaretStop[] {
        return stopsOf();
      },
    },
    INDEX_KEYS,
  );
};
