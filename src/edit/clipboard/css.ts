export type Declarations = ReadonlyMap<string, string>;

export const declarationsIn = (text: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const chunk of text.split(';')) {
    const at = chunk.indexOf(':');
    if (at <= 0) continue;
    const name = chunk.slice(0, at).trim().toLowerCase();
    const value = chunk
      .slice(at + 1)
      .replace(/!important/i, '')
      .trim();
    if (value !== '') out.set(name, value);
  }
  return out;
};

export type Rules = ReadonlyMap<string, Declarations>;

export const rulesIn = (sheets: readonly string[]): Rules => {
  const rules = new Map<string, Map<string, string>>();
  for (const sheet of sheets) {
    const text = sheet.replace(/<!--|-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const declared = declarationsIn(match[2] ?? '');
      for (const raw of (match[1] ?? '').split(',')) {
        const selector = raw.trim().toLowerCase();
        if (!/^[a-z0-9]*(\.[\w-]+)?$/.test(selector) || selector === '') continue;
        const own = rules.get(selector) ?? new Map<string, string>();
        for (const [name, value] of declared) own.set(name, value);
        rules.set(selector, own);
      }
    }
  }
  return rules;
};

export const declarationsOf = (element: Element, rules: Rules): Declarations => {
  const inline = declarationsIn(element.getAttribute('style') ?? '');
  if (rules.size === 0) return inline;
  const out = new Map<string, string>();
  const tag = element.localName.toLowerCase();
  const names = [...element.classList].map((name) => name.toLowerCase());
  for (const key of [tag, ...names.map((name) => `.${name}`), ...names.map((name) => `${tag}.${name}`)]) {
    for (const [name, value] of rules.get(key) ?? []) out.set(name, value);
  }
  for (const [name, value] of inline) out.set(name, value);
  return out;
};

const TWIPS: ReadonlyMap<string, number> = new Map([
  ['pt', 20],
  ['px', 15],
  ['in', 1440],
  ['cm', 567],
  ['mm', 56.7],
  ['pc', 240],
  ['em', 240],
  ['rem', 240],
]);

export const twipsOf = (value: string | undefined): number | undefined => {
  const match = /^(-?[\d.]+)\s*([a-z]*)$/i.exec(value?.trim() ?? '');
  if (match === null) return undefined;
  const amount = Number.parseFloat(match[1] ?? '');
  if (!Number.isFinite(amount)) return undefined;
  if (amount === 0) return 0;
  const factor = TWIPS.get((match[2] ?? '').toLowerCase());
  return factor === undefined ? undefined : Math.round(amount * factor);
};

const NAMED: ReadonlyMap<string, string> = new Map(
  Object.entries({
    black: '000000', white: 'FFFFFF', red: 'FF0000', lime: '00FF00', green: '008000',
    blue: '0000FF', yellow: 'FFFF00', cyan: '00FFFF', aqua: '00FFFF', magenta: 'FF00FF',
    fuchsia: 'FF00FF', gray: '808080', grey: '808080', silver: 'C0C0C0', maroon: '800000',
    navy: '000080', olive: '808000', purple: '800080', teal: '008080', orange: 'FFA500',
    windowtext: '000000',
  }),
);

export const colourOf = (value: string | undefined): string | undefined => {
  const text = value?.trim().toLowerCase() ?? '';
  const named = NAMED.get(text);
  if (named !== undefined) return named;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})\b/.exec(text)?.[1];
  if (hex !== undefined) {
    return (hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex).toUpperCase();
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?/.exec(text);
  if (rgb === null || rgb[4] === '0') return undefined;
  return rgb
    .slice(1, 4)
    .map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
};
