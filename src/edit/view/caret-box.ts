import type { LineRun, Rect } from '../../layout/index.js';
import type { Mp } from '../../units/index.js';
import { mp } from '../../units/index.js';
import type { CaretStopEntry, LineEntry, PositionIndex } from '../positions.js';

export interface CaretBox {
  readonly x: Mp;
  readonly y: Mp;
  readonly height: Mp;
  readonly italic: boolean;
}

const runAt = (line: LineEntry, pos: number, shift: number): LineRun | undefined => {
  const runs = line.fragment.runs;
  const local = pos - shift;
  const before = runs.find((run) => run.source.start < local && run.source.end >= local);
  const after = runs.find((run) => run.source.start <= local && run.source.end > local);
  const textual = (run: LineRun | undefined): LineRun | undefined =>
    run === undefined || run.object !== undefined ? undefined : run;
  return (
    textual(before) ??
    textual(after) ??
    runs.find((run) => run.object === undefined)
  );
};

const FALLBACK_ASCENT = 0.8;

const objectLineBox = (line: LineEntry, stop: CaretStopEntry): Rect => ({
  x: stop.x,
  y: line.box.y,
  width: mp(0),
  height: line.box.height,
});

export const caretBoxOf = (index: PositionIndex, stop: CaretStopEntry): CaretBox => {
  const line = index
    .linesOnPage(stop.page, stop.story)
    .find((entry) => entry.blockId === stop.blockId && entry.lineId === stop.lineId);
  if (line === undefined) {
    const ascent = Math.round(stop.height * FALLBACK_ASCENT);
    return { x: stop.x, y: mp(stop.baselineY - ascent), height: stop.height, italic: false };
  }
  const first = line.fragment.caretStops[0];
  const shift = first === undefined ? 0 : line.start - first.docPos;
  const run = runAt(line, stop.pos, shift);
  if (run === undefined) {
    if (line.fragment.runs.some((entry) => entry.object !== undefined)) {
      const box = objectLineBox(line, stop);
      return { x: box.x, y: box.y, height: box.height, italic: false };
    }
    return {
      x: stop.x,
      y: mp(line.fragment.baselineY - line.fragment.ascent),
      height: mp(line.fragment.ascent + line.fragment.descent),
      italic: false,
    };
  }
  return {
    x: stop.x,
    y: mp(line.fragment.baselineY - run.ascent),
    height: mp(run.ascent + run.descent),
    italic: index.result.paint[run.paint]?.italic === true,
  };
};
