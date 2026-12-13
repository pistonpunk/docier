import { emu, mp, pt, roundHalfEven, twip } from './brand.js';
import type { EighthPoint, Emu, HalfPoint, Mp, PercentFiftieth, Point, Twip } from './brand.js';
import {
  EMU_PER_TWIP,
  EMU_TO_MP_DEN,
  EMU_TO_MP_NUM,
  MP_PER_EIGHTH_POINT,
  MP_PER_HALF_POINT,
  MP_PER_POINT,
  MP_PER_TWIP,
  PERCENT_FIFTIETHS_PER_PERCENT,
} from './constants.js';

export const twipToMp = (value: Twip): Mp => mp(value * MP_PER_TWIP);
export const mpToTwip = (value: Mp): Twip => twip(roundHalfEven(value / MP_PER_TWIP));

export const pointToMp = (value: Point): Mp => mp(roundHalfEven(value * MP_PER_POINT));
export const mpToPoint = (value: Mp): Point => pt(value / MP_PER_POINT);

export const halfPointToMp = (value: HalfPoint): Mp => mp(value * MP_PER_HALF_POINT);

export const eighthPointToMp = (value: EighthPoint): Mp => mp(value * MP_PER_EIGHTH_POINT);

export const emuToMp = (value: Emu): Mp => mp(roundHalfEven((value * EMU_TO_MP_NUM) / EMU_TO_MP_DEN));

export const twipToEmu = (value: Twip): Emu => emu(value * EMU_PER_TWIP);
export const emuToTwip = (value: Emu): Twip => twip(roundHalfEven(value / EMU_PER_TWIP));

export const percentFiftiethToRatio = (value: PercentFiftieth): number =>
  value / PERCENT_FIFTIETHS_PER_PERCENT / 100;
