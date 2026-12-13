import { R_NAMESPACE } from '../ooxml/index.js';

export const HYPERLINK_TYPE = `${R_NAMESPACE}/hyperlink`;

export const safeLink = (href: string | undefined): string | undefined => {
  const value = href?.trim() ?? '';
  return /^(https?|mailto|tel):/i.test(value) ? value : undefined;
};
