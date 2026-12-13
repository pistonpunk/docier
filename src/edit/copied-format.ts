import { Paragraph } from '../model/index.js';
import type { LineSpacingRule } from '../model/index.js';
import type { AreaHost } from './areas/support.js';
import { activeMarks } from './actions.js';
import type { ParagraphFormatPatch, RunFormatPatch } from './mutation.js';

export interface CopiedFormat {
  readonly run: RunFormatPatch;
  readonly paragraph: ParagraphFormatPatch;
}

const defined = <T extends object>(source: T): { [K in keyof T]: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

const RULES: readonly string[] = ['auto', 'exact', 'atLeast'];

export const formatOf = (host: AreaHost): CopiedFormat | undefined => {
  const { session, selection } = host;
  const { model } = session;
  const marks = activeMarks(host);
  const slot = session.resolve(selection.focus)?.slot;
  if (marks === undefined || slot === undefined) return undefined;
  const look = model.resolveParagraphProperties(Paragraph.of(model.context, slot.element));
  const hanging = look.indentHanging;
  const rule = look.lineSpacingRule;
  return {
    run: defined({ ...marks, color: marks.color ?? 'auto', highlight: marks.highlight ?? 'none' }),
    paragraph: defined({
      alignment: (look.justification ?? 'left') as 'left',
      spaceBeforeTwips: look.spacingBefore ?? 0,
      spaceAfterTwips: look.spacingAfter ?? 0,
      indentLeftTwips: look.indentStart ?? 0,
      indentRightTwips: look.indentEnd ?? 0,
      indentFirstLineTwips: hanging === undefined ? (look.indentFirstLine ?? 0) : -hanging,
      line: look.lineSpacing ?? 240,
      lineRule: (rule !== undefined && RULES.includes(rule) ? rule : 'auto') as LineSpacingRule,
    }),
  };
};
