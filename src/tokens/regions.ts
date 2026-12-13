import type { LoopSpec, TokenData } from './types.js';

const isRow = (value: unknown): value is TokenData =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const compare = (a: TokenData, b: TokenData, spec: LoopSpec | undefined): number => {
  if (spec?.sort === undefined) return 0;
  const left = a[spec.sort.key];
  const right = b[spec.sort.key];
  const direction = spec.sort.direction === 'desc' ? -1 : 1;
  if (left === right) return 0;
  if (left === undefined) return -direction;
  if (right === undefined) return direction;
  return (String(left) < String(right) ? -1 : 1) * direction;
};

export const rowsFor = (
  value: unknown,
  spec: LoopSpec | undefined,
): readonly TokenData[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const rows = value.map((row: unknown): TokenData => (isRow(row) ? row : { value: row }));
  rows.sort((a, b) => compare(a, b, spec));
  return spec?.maxRows === undefined ? rows : rows.slice(0, spec.maxRows);
};

export const holds = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== '' && value !== false && value !== 0;
};
