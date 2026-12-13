export type {
  LevelJustification,
  LevelSuffix,
  LevelTextSegment,
  MultiLevelType,
  NumberFormat,
} from './level.js';
export {
  MAX_NUMBERING_LEVEL,
  NumberingLevel,
  levelReferences,
  parseLevelText,
} from './level.js';

export { AbstractNumbering } from './abstract-numbering.js';

export type { LevelOverride } from './instance.js';
export {
  NumberingInstance,
  isNumberingRemoved,
  resolveLevel,
  resolveStart,
} from './instance.js';

export { NumberingPart } from './numbering-part.js';
