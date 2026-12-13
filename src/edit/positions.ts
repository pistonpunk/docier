import type {
  BlockFragment,
  CellRef,
  DocPos,
  DocRange,
  LayoutResult,
  LineFragment,
  StoryId,
} from '../layout/index.js';
import type { TextAffinity } from '../api/types.js';
import { docPos } from '../layout/index.js';
import type { Mp } from '../units/index.js';
import { mp } from '../units/index.js';

export interface ParagraphSpan {
  readonly index: number;
  readonly blockId: number;
  readonly story: StoryId;
  readonly start: DocPos;
  readonly textEnd: DocPos;
  readonly end: DocPos;
  readonly inCell: boolean;
  readonly cell: CellRef | undefined;
  readonly fragments: readonly BlockFragment[];
  // The paragraph's text indexed the way its positions are, filled in by whoever
  // pairs the span with its element. Absent on an index built without a model.
  readonly text?: string | undefined;
}

export interface StorySpan {
  readonly id: StoryId;
  readonly kind: string;
  readonly start: DocPos;
  readonly end: DocPos;
}

export interface CaretStopEntry {
  readonly pos: DocPos;
  readonly x: Mp;
  readonly baselineY: Mp;
  readonly height: Mp;
  readonly affinity: TextAffinity;
  readonly level: number;
  readonly page: number;
  readonly blockId: number;
  readonly lineId: number;
  readonly story: StoryId;
}

export interface LineEntry {
  readonly page: number;
  readonly blockId: number;
  readonly lineId: number;
  readonly story: StoryId;
  readonly start: DocPos;
  readonly end: DocPos;
  readonly box: LineFragment['box'];
  readonly fragment: LineFragment;
}

export interface PositionIndex {
  readonly result: LayoutResult;
  readonly paragraphs: readonly ParagraphSpan[];
  readonly stops: readonly CaretStopEntry[];
  readonly lines: readonly LineEntry[];
  readonly stories: readonly StorySpan[];
  readonly documentStart: DocPos;
  readonly documentEnd: DocPos;
  paragraphAt(pos: DocPos): ParagraphSpan | undefined;
  paragraphIndexOf(pos: DocPos): number;
  clamp(pos: DocPos): DocPos;
  lineAt(pos: DocPos, affinity?: TextAffinity, page?: number | undefined): LineEntry | undefined;
  stopAt(
    pos: DocPos,
    affinity: TextAffinity,
    page?: number | undefined,
  ): CaretStopEntry | undefined;
  nearestStop(
    pos: DocPos,
    affinity: TextAffinity,
    page?: number | undefined,
  ): CaretStopEntry | undefined;
  storyAt(pos: DocPos): StorySpan | undefined;
  storySpan(id: StoryId): StorySpan | undefined;
  linesOnPage(page: number, story?: StoryId | undefined): readonly LineEntry[];
  linesOfSpan(span: ParagraphSpan, page?: number | undefined): readonly LineEntry[];
  stopsOfLine(line: LineEntry): readonly CaretStopEntry[];
  pagesOf(id: StoryId): readonly number[];
}

interface PendingSpan {
  readonly blockId: number;
  readonly story: StoryId;
  readonly start: DocPos;
  readonly textEnd: DocPos;
  readonly end: DocPos;
  readonly inCell: boolean;
  readonly cell: CellRef | undefined;
  readonly fragments: BlockFragment[];
}

const bodyStoryIdOf = (result: LayoutResult): StoryId => {
  for (const [id, story] of result.stories) {
    if (story.kind === 'body') return id;
  }
  return 'body';
};

const extentOf = (blocks: readonly BlockFragment[]): { readonly origin: number; readonly limit: number } => {
  const first = blocks[0];
  if (first === undefined) return { origin: 0, limit: 0 };
  let origin = first.docRange.start as number;
  let limit = first.docRange.end as number;
  for (const block of blocks) {
    origin = Math.min(origin, block.docRange.start);
    limit = Math.max(limit, block.docRange.end);
  }
  return { origin, limit };
};

const spanKey = (story: StoryId, start: number): string => `${story}|${String(start)}`;

interface StoryInstance {
  readonly page: number | undefined;
  readonly blocks: readonly BlockFragment[];
}

interface PlacedStory {
  readonly span: StorySpan;
  readonly shift: number;
  readonly instances: readonly StoryInstance[];
}

const memo = <T>(build: () => T): (() => T) => {
  let built: { readonly value: T } | undefined;
  return () => {
    built ??= { value: build() };
    return built.value;
  };
};

const lastAtOrBefore = <T>(items: readonly T[], pos: number, startOf: (item: T) => number): number => {
  let low = 0;
  let high = items.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const item = items[middle];
    if (item === undefined) break;
    if (startOf(item) <= pos) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
};

export const buildPositionIndex = (result: LayoutResult): PositionIndex => {
  const bodyId = bodyStoryIdOf(result);
  const order: StoryId[] = [bodyId];
  const kinds = new Map<StoryId, string>([[bodyId, 'body']]);
  const instancesOf = new Map<StoryId, StoryInstance[]>();

  const bodyBlocks: BlockFragment[] = [];
  for (const page of result.pages) {
    for (const block of page.blocks) bodyBlocks.push(block);
    for (const region of [page.header, page.footer]) {
      if (region === undefined || region.blocks.length === 0) continue;
      let list = instancesOf.get(region.storyId);
      if (list === undefined) {
        list = [];
        instancesOf.set(region.storyId, list);
        kinds.set(region.storyId, region.kind);
        order.push(region.storyId);
      }
      list.push({ page: page.index, blocks: region.blocks });
    }
  }
  if (bodyBlocks.length > 0) instancesOf.set(bodyId, [{ page: undefined, blocks: bodyBlocks }]);

  const placed: PlacedStory[] = [];
  const pending = new Map<string, PendingSpan>();
  let cursor = 0;
  for (const storyId of order) {
    const instances = instancesOf.get(storyId) ?? [];
    const canonical = instances[0]?.blocks ?? [];
    if (canonical.length === 0) continue;
    const { origin, limit } = extentOf(canonical);
    const shift = cursor - origin;
    const span: StorySpan = {
      id: storyId,
      kind: kinds.get(storyId) ?? 'body',
      start: docPos(cursor),
      end: docPos(cursor + (limit - origin) - 1),
    };
    placed.push({ span, shift, instances });
    cursor = (span.end as number) + 1;
    for (const block of canonical) {
      const start = (block.docRange.start as number) + shift;
      const key = spanKey(storyId, start);
      const known = pending.get(key);
      if (known !== undefined) {
        known.fragments.push(block);
        continue;
      }
      pending.set(key, {
        blockId: block.id,
        story: storyId,
        start: docPos(start),
        textEnd: docPos((block.docRange.end as number) - 1 + shift),
        end: docPos((block.docRange.end as number) + shift),
        inCell: block.cell !== undefined,
        cell: block.cell,
        fragments: [block],
      });
    }
  }
  const stories = placed.map((entry) => entry.span);
  const placedById = new Map(placed.map((entry) => [entry.span.id, entry] as const));

  const ordered: ParagraphSpan[] = [...pending.values()]
    .sort((first, second) => first.start - second.start)
    .map((entry, index) => ({ ...entry, index }));

  const documentStart = docPos(0);
  const lastStory = stories[stories.length - 1];
  const documentEnd = docPos(lastStory === undefined ? 0 : (lastStory.end as number));

  const linesByBlock = new Map<BlockFragment, readonly LineEntry[]>();
  const stopsByLine = new Map<LineEntry, readonly CaretStopEntry[]>();

  const mapOf = (story: PlacedStory, canonical: boolean) => (value: number): DocPos =>
    canonical
      ? docPos(value + story.shift)
      : docPos(Math.max(story.span.start, Math.min(story.span.end, value + story.shift)));

  const linesOf = (story: PlacedStory, block: BlockFragment, canonical: boolean): readonly LineEntry[] => {
    const known = linesByBlock.get(block);
    if (known !== undefined) return known;
    const map = mapOf(story, canonical);
    const entries = block.lines.map((line): LineEntry => ({
      page: block.page,
      blockId: block.id,
      lineId: line.id,
      story: story.span.id,
      start: map(line.caretStops[0]?.docPos ?? block.docRange.start),
      end: map(line.caretStops[line.caretStops.length - 1]?.docPos ?? block.docRange.start),
      box: line.box,
      fragment: line,
    }));
    linesByBlock.set(block, entries);
    return entries;
  };

  const isCanonical = (story: PlacedStory, page: number): boolean => {
    const first = story.instances[0];
    return first === undefined || first.page === undefined || first.page === page;
  };

  const stopsOfLine = (line: LineEntry): readonly CaretStopEntry[] => {
    const known = stopsByLine.get(line);
    if (known !== undefined) return known;
    const story = placedById.get(line.story);
    if (story === undefined) return [];
    const map = mapOf(story, isCanonical(story, line.page));
    const height = mp(line.fragment.ascent + line.fragment.descent);
    const entries = line.fragment.caretStops.map((stop): CaretStopEntry => ({
      pos: map(stop.docPos),
      x: stop.x,
      baselineY: stop.baselineY,
      height,
      affinity: stop.affinity,
      level: stop.level,
      page: line.page,
      blockId: line.blockId,
      lineId: line.lineId,
      story: line.story,
    }));
    stopsByLine.set(line, entries);
    return entries;
  };

  const paragraphIndexOf = (pos: DocPos): number =>
    lastAtOrBefore(ordered, pos as number, (span) => span.start as number);

  const fragmentsOnPage = (
    story: PlacedStory,
    span: ParagraphSpan,
    page: number | undefined,
  ): readonly BlockFragment[] => {
    const first = story.instances[0];
    if (first === undefined || first.page === undefined || page === undefined || first.page === page) {
      return span.fragments;
    }
    const instance = story.instances.find((entry) => entry.page === page);
    if (instance === undefined) return span.fragments;
    const out: BlockFragment[] = [];
    for (const fragment of span.fragments) {
      const other = instance.blocks[first.blocks.indexOf(fragment)];
      if (other !== undefined) out.push(other);
    }
    return out;
  };

  const linesOfSpan = (span: ParagraphSpan, page?: number | undefined): readonly LineEntry[] => {
    const story = placedById.get(span.story);
    if (story === undefined) return [];
    const canonical = page === undefined || isCanonical(story, page);
    const out: LineEntry[] = [];
    for (const fragment of fragmentsOnPage(story, span, page)) {
      for (const line of linesOf(story, fragment, canonical)) {
        if (line.fragment.caretStops.length > 0) out.push(line);
      }
    }
    return out;
  };

  const stopsOfSpan = (span: ParagraphSpan, page: number | undefined): readonly CaretStopEntry[] =>
    linesOfSpan(span, page).flatMap(stopsOfLine);

  const edgeStop = (from: number, delta: 1 | -1): CaretStopEntry | undefined => {
    for (let at = from; at >= 0 && at < ordered.length; at += delta) {
      const span = ordered[at];
      if (span === undefined) return undefined;
      const stops = stopsOfSpan(span, undefined);
      const stop = delta > 0 ? stops[0] : stops[stops.length - 1];
      if (stop !== undefined) return stop;
    }
    return undefined;
  };

  const stopAt = (
    pos: DocPos,
    affinity: TextAffinity,
    page?: number | undefined,
  ): CaretStopEntry | undefined => {
    const at = paragraphIndexOf(pos);
    const span = ordered[at];
    if (span === undefined) return edgeStop(0, 1);
    const stops = stopsOfSpan(span, page);
    let exactFirst: CaretStopEntry | undefined;
    let exactLast: CaretStopEntry | undefined;
    let before: CaretStopEntry | undefined;
    let after: CaretStopEntry | undefined;
    for (const stop of stops) {
      if (stop.pos === pos) {
        exactFirst = exactFirst === undefined || stop.affinity === 'downstream' ? stop : exactFirst;
        exactLast ??= stop;
        continue;
      }
      if (stop.pos < pos) {
        if (before === undefined || stop.pos >= before.pos) before = stop;
      } else if (after === undefined || stop.pos < after.pos) {
        after = stop;
      }
    }
    if (affinity === 'downstream') {
      return exactFirst ?? after ?? edgeStop(at + 1, 1) ?? before ?? edgeStop(at - 1, -1);
    }
    return exactLast ?? before ?? after ?? edgeStop(at - 1, -1) ?? edgeStop(at + 1, 1);
  };

  const lineAt = (
    pos: DocPos,
    affinity: TextAffinity = 'downstream',
    page?: number | undefined,
  ): LineEntry | undefined => {
    const at = Math.max(0, paragraphIndexOf(pos));
    const span = ordered[at];
    if (span === undefined) return undefined;
    const lines = linesOfSpan(span, page);
    let found: LineEntry | undefined;
    for (const line of lines) {
      if (line.start > pos) continue;
      if (affinity === 'upstream' && found !== undefined && line.start === pos && found.end === pos) {
        continue;
      }
      found = line;
    }
    return found ?? lines[0];
  };

  const storyAt = (pos: DocPos): StorySpan | undefined => {
    let found: StorySpan | undefined;
    for (const story of stories) {
      if (story.start <= pos) found = story;
    }
    return found;
  };

  const allLines = memo((): readonly LineEntry[] =>
    placed.flatMap((story) =>
      story.instances.flatMap((instance, at) =>
        instance.blocks.flatMap((block) => linesOf(story, block, at === 0)),
      ),
    ),
  );

  const allStops = memo((): readonly CaretStopEntry[] =>
    allLines()
      .flatMap(stopsOfLine)
      .sort((first, second) => first.pos - second.pos),
  );

  const linesOnPage = (page: number, only?: StoryId | undefined): readonly LineEntry[] => {
    const target = result.pages.find((entry) => entry.index === page);
    if (target === undefined) return [];
    const out: LineEntry[] = [];
    const take = (storyId: StoryId, blocks: readonly BlockFragment[]): void => {
      if (only !== undefined && storyId !== only) return;
      const story = placedById.get(storyId);
      if (story === undefined) return;
      const canonical = isCanonical(story, page);
      for (const block of blocks) {
        for (const line of linesOf(story, block, canonical)) out.push(line);
      }
    };
    take(bodyId, target.blocks);
    if (target.header !== undefined) take(target.header.storyId, target.header.blocks);
    if (target.footer !== undefined) take(target.footer.storyId, target.footer.blocks);
    return out;
  };

  return {
    result,
    paragraphs: ordered,
    get stops(): readonly CaretStopEntry[] {
      return allStops();
    },
    get lines(): readonly LineEntry[] {
      return allLines();
    },
    stories,
    documentStart,
    documentEnd,
    paragraphAt: (pos) => ordered[paragraphIndexOf(pos)],
    paragraphIndexOf,
    clamp: (pos) =>
      docPos(Math.min(documentEnd as number, Math.max(documentStart as number, pos as number))),
    lineAt,
    stopAt,
    nearestStop: stopAt,
    storyAt,
    storySpan: (id) => stories.find((story) => story.id === id),
    linesOnPage,
    linesOfSpan,
    stopsOfLine,
    pagesOf: (id) => {
      const story = placedById.get(id);
      if (story === undefined) return [];
      if (id === bodyId) return result.pages.map((page) => page.index);
      return story.instances.flatMap((instance) => (instance.page === undefined ? [] : [instance.page]));
    },
  };
};

export const withParagraphs = (
  index: PositionIndex,
  paragraphs: readonly ParagraphSpan[],
): PositionIndex => ({
  ...index,
  paragraphs,
  paragraphAt: (pos) => paragraphs[index.paragraphIndexOf(pos)],
  get stops(): readonly CaretStopEntry[] {
    return index.stops;
  },
  get lines(): readonly LineEntry[] {
    return index.lines;
  },
});

export const rangeOf = (anchor: DocPos, focus: DocPos): DocRange => ({
  start: docPos(Math.min(anchor, focus)),
  end: docPos(Math.max(anchor, focus)),
});

// The text of a span, preferring the exact per-position text when the index was
// built with a model behind it. Rebuilding from the atoms is the fallback, and it
// is lossy: the line breaker drops the spaces it breaks at, so the result is
// shorter than the paragraph and any index into it is off by that much.
export const spanText = (span: ParagraphSpan): string => span.text ?? blockText(span);

export const blockText = (span: ParagraphSpan): string => {
  const seen = new Map<number, { readonly text: string; readonly end: number }>();
  for (const block of span.fragments) {
    for (const line of block.lines) {
      for (const atom of line.atoms) {
        if (!seen.has(atom.source.start)) {
          seen.set(atom.source.start, { text: atom.text, end: atom.source.end as number });
        }
      }
    }
  }
  const ordered = [...seen.entries()].sort((first, second) => first[0] - second[0]);
  let out = '';
  let reached = Number.NEGATIVE_INFINITY;
  for (const [start, atom] of ordered) {
    // A gap between one atom's end and the next one's start is whitespace the line
    // breaker consumed at a wrap. Dropping it shortens the string, and everything
    // that indexes this text by position then reads the wrong characters.
    if (start > reached && reached !== Number.NEGATIVE_INFINITY) {
      out += ' '.repeat(Math.max(0, start - reached));
    }
    out += atom.text;
    reached = Math.max(reached, atom.end);
  }
  return out;
};
