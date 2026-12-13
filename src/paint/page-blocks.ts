import type { BlockFragment, PageFragment } from '../layout/index.js';

export const blocksById = (page: PageFragment): ReadonlyMap<number, BlockFragment> => {
  const map = new Map<number, BlockFragment>();
  for (const block of page.blocks) map.set(block.id, block);
  return map;
};

export const blocksOfPage = (page: PageFragment): readonly BlockFragment[] => {
  const out: BlockFragment[] = [...page.blocks];
  if (page.header !== undefined) out.push(...page.header.blocks);
  if (page.footer !== undefined) out.push(...page.footer.blocks);
  if (page.footnotes !== undefined) out.push(...page.footnotes.blocks);
  return out;
};
