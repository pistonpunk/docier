export type LengthUnit = 'cm' | 'mm' | 'in' | 'pt';

const TWIPS: Readonly<Record<LengthUnit, number>> = { cm: 1440 / 2.54, mm: 144 / 2.54, in: 1440, pt: 20 };
const DIGITS: Readonly<Record<LengthUnit, number>> = { cm: 2, mm: 1, in: 2, pt: 1 };
export const UNIT_STEP: Readonly<Record<LengthUnit, number>> = { cm: 0.1, mm: 1, in: 0.1, pt: 1 };

const NAMES: Readonly<Record<string, LengthUnit>> = {
  cm: 'cm',
  см: 'cm',
  mm: 'mm',
  мм: 'mm',
  in: 'in',
  inch: 'in',
  дюйм: 'in',
  '"': 'in',
  pt: 'pt',
  пт: 'pt',
};

export const decimalOf = (text: string): number | undefined => {
  const value = Number(text.trim().replace(/\s/g, '').replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(value) ? undefined : value;
};

export const readLength = (text: string, unit: LengthUnit): number | undefined => {
  const match = /^\s*(-?[\d.,\s]+?)\s*([a-zа-я"]*)\s*$/iu.exec(text);
  const value = match === null ? undefined : decimalOf(match[1] ?? '');
  const named = match?.[2] === '' ? unit : NAMES[match?.[2]?.toLowerCase() ?? ''];
  return value === undefined || named === undefined ? undefined : Math.round(value * TWIPS[named]);
};

let separator = '.';
let russian = false;

const RUSSIAN: Readonly<Record<LengthUnit, string>> = { cm: 'см', mm: 'мм', in: 'дюйм', pt: 'пт' };

export const unitName = (unit: LengthUnit): string => (russian ? RUSSIAN[unit] : unit);

export const setUnitLanguage = (language: string): void => {
  russian = language === 'ru';
};

export const setDecimalSeparator = (mark: '.' | ','): void => {
  separator = mark;
};

export const numberText = (value: number, digits = 2): string =>
  String(Number(value.toFixed(digits))).replace('.', separator);

export const inUnit = (twips: number, unit: LengthUnit): number =>
  Number((twips / TWIPS[unit]).toFixed(DIGITS[unit]));

export const toTwips = (value: number, unit: LengthUnit): number => Math.round(value * TWIPS[unit]);

export const lengthText = (twips: number, unit: LengthUnit): string =>
  `${numberText(inUnit(twips, unit))} ${unitName(unit)}`;
