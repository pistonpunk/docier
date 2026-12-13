import type { LayoutResult } from '../layout/types.js';
import type { FontWanted } from './library.js';

export const createFontSurvey = (): ((layout: LayoutResult) => readonly FontWanted[]) => {
  const seen = new Set<string>();
  return (layout) => {
    const found: FontWanted[] = [];
    for (const { family, requestedFamily, bold, italic } of layout.paint) {
      for (const name of new Set([family, requestedFamily])) {
        const key = `${name}|${String(bold)}|${String(italic)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ family: name, bold, italic });
      }
    }
    return found;
  };
};
