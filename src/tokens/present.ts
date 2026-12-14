import type { LocaleCode } from '../api/types.js';

export const DATE_FORMATS = ['short', 'long', 'month', 'year', 'iso'] as const;
export const NUMBER_FORMATS = ['number', 'number2', 'plain'] as const;
export const CASE_FORMATS = ['upper', 'lower', 'title', 'sentence'] as const;

export const PICTURE_WIDTHS_MM = [20, 30, 40, 60, 80, 120, 160] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];
export type NumberFormat = (typeof NUMBER_FORMATS)[number];
export type CaseFormat = (typeof CASE_FORMATS)[number];

export interface PlaceholderFormat {
  readonly date?: DateFormat | undefined;
  readonly number?: NumberFormat | undefined;
  readonly case?: CaseFormat | undefined;
  readonly widthMm?: number | undefined;
}

const WIDTH = /^w([1-9]\d{0,2})$/;

interface MonthNames {
  readonly inDate: readonly string[];
  readonly alone: readonly string[];
}

const names = (list: string): readonly string[] => list.split(' ');

const EN = names(
  'January February March April May June July August September October November December',
);
const RO = names(
  'ianuarie februarie martie aprilie mai iunie iulie august septembrie octombrie noiembrie decembrie',
);

const MONTHS: Readonly<Record<string, MonthNames>> = {
  en: { inDate: EN, alone: EN },
  ro: { inDate: RO, alone: RO },
  ru: {
    inDate: names(
      'января февраля марта апреля мая июня июля августа сентября октября ноября декабря',
    ),
    alone: names(
      'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь',
    ),
  },
};

const NBSP = '\u00a0';

const MARKS: Readonly<Record<string, readonly [string, string]>> = {
  en: [',', '.'],
  ro: ['.', ','],
  ru: [NBSP, ','],
};

const languageOf = (locale: LocaleCode): string => {
  const language = locale.slice(0, 2).toLowerCase();
  return language in MONTHS ? language : 'en';
};

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

export const parseFormat = (text: string | undefined): PlaceholderFormat => {
  const out: { date?: DateFormat; number?: NumberFormat; case?: CaseFormat; widthMm?: number } = {};
  for (const part of (text ?? '').split(',')) {
    if (isOneOf(DATE_FORMATS, part)) out.date = part;
    else if (isOneOf(NUMBER_FORMATS, part)) out.number = part;
    else if (isOneOf(CASE_FORMATS, part)) out.case = part;
    else if (WIDTH.test(part)) out.widthMm = Number(part.slice(1));
  }
  return out;
};

export const formatText = (format: PlaceholderFormat): string =>
  [format.date, format.number, format.case, format.widthMm === undefined ? undefined : `w${String(format.widthMm)}`]
    .filter((part) => part !== undefined).join(',');

interface PlainDate {
  readonly day: number;
  readonly month: number;
  readonly year: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;
const BARE_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/;

export const readDate = (text: string): PlainDate | undefined => {
  const iso = ISO_DATE.exec(text);
  const local = iso === null ? LOCAL_DATE.exec(text) : null;
  const parts = iso === null ? local?.slice(1).reverse() : iso.slice(1);
  if (parts === undefined) return undefined;
  const [year, month, day] = parts.map(Number);
  if (year === undefined || month === undefined || day === undefined) return undefined;
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return { year, month, day };
};

const padded = (value: number, size = 2): string => String(value).padStart(size, '0');

const dateText = (date: PlainDate, format: DateFormat, locale: LocaleCode): string => {
  const months = MONTHS[languageOf(locale)] ?? { inDate: EN, alone: EN };
  switch (format) {
    case 'short':
      return `${padded(date.day)}.${padded(date.month)}.${padded(date.year, 4)}`;
    case 'iso':
      return `${padded(date.year, 4)}-${padded(date.month)}-${padded(date.day)}`;
    case 'year':
      return String(date.year);
    case 'month':
      return `${months.alone[date.month - 1] ?? ''} ${String(date.year)}`;
    case 'long':
      return `${String(date.day)} ${months.inDate[date.month - 1] ?? ''} ${String(date.year)}`;
  }
};

const NUMBER = /^-?\d+(?:\.\d+)?$/;

export const readNumber = (text: string): string | undefined => {
  const bare = text.replace(/[\s\u00a0\u202f]/g, '');
  if (NUMBER.test(bare)) return bare;
  const comma = bare.lastIndexOf(',');
  const dot = bare.lastIndexOf('.');
  if (comma < 0) return undefined;
  const candidate =
    comma > dot ? bare.replace(/\./g, '').replace(',', '.') : bare.replace(/,/g, '');
  return NUMBER.test(candidate) ? candidate : undefined;
};

const rounded = (digits: string, places: number): string => {
  const negative = digits.startsWith('-');
  const [whole = '0', fraction = ''] = digits.replace('-', '').split('.');
  const kept = `${whole}${fraction.padEnd(places, '0').slice(0, places)}`;
  const up = (fraction.charCodeAt(places) || 0) >= 0x35;
  const scaled = (BigInt(kept) + (up ? 1n : 0n)).toString().padStart(places + 1, '0');
  const head = scaled.slice(0, scaled.length - places);
  const tail = scaled.slice(scaled.length - places);
  const sign = negative && /[1-9]/.test(scaled) ? '-' : '';
  return `${sign}${head}${places === 0 ? '' : `.${tail}`}`;
};

const numberText = (digits: string, format: NumberFormat, locale: LocaleCode): string => {
  const fixed = format === 'number2' ? rounded(digits, 2) : digits;
  const [group, point] = MARKS[languageOf(locale)] ?? [',', '.'];
  const [whole = '', fraction] = fixed.split('.');
  const grouped = format === 'plain' ? whole : whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return fraction === undefined ? grouped : `${grouped}${point}${fraction}`;
};

const raiseFirst = (word: string): string => {
  const [first = ''] = word;
  return `${first.toUpperCase()}${word.slice(first.length)}`;
};

const caseText = (text: string, format: CaseFormat): string => {
  if (format === 'upper') return text.toUpperCase();
  if (format === 'lower') return text.toLowerCase();
  if (format === 'sentence') return raiseFirst(text);
  return text.toLowerCase().replace(/(^|[\s\-])(\S)/g, (_all, gap: string, letter: string) => `${gap}${letter.toUpperCase()}`);
};

export const presentText = (
  text: string,
  format: PlaceholderFormat,
  locale: LocaleCode,
): string => {
  let out = text;
  const trimmed = text.trim();
  const date = format.date === undefined && !BARE_ISO_DATE.test(trimmed) ? undefined : readDate(trimmed);
  if (date !== undefined) out = dateText(date, format.date ?? 'short', locale);
  const digits = format.number === undefined ? undefined : readNumber(trimmed);
  if (format.number !== undefined && digits !== undefined) {
    out = numberText(digits, format.number, locale);
  }
  return format.case === undefined ? out : caseText(out, format.case);
};
