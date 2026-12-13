import type { TokenCatalogue, TokenCatalogueEntry } from 'docier/tokens';

const field = (
  key: string,
  label: string,
  group: string,
  type: TokenCatalogueEntry['type'],
  sampleValue: unknown,
): TokenCatalogueEntry => ({ key, kind: type === 'image' ? 'image' : 'field', label, group, type, sampleValue });

export const demoCatalogue: TokenCatalogue = {
  version: '1',
  revision: 1,
  generatedAt: '2026-01-01T00:00:00Z',
  defaultLocale: 'en',
  tokens: [
    field('first_name', 'First name', 'Person', 'text', 'Ana'),
    field('last_name', 'Last name', 'Person', 'text', 'Munteanu'),
    field('birth_date', 'Date of birth', 'Person', 'date', '1994-03-08'),
    field('position', 'Position', 'Job', 'text', 'Accountant'),
    field('salary', 'Monthly salary', 'Job', 'number', '18500'),
    field('start_date', 'Start date', 'Job', 'date', '2027-01-11'),
    field('company_name', 'Company name', 'Company', 'text', 'Example SRL'),
    field('company_logo', 'Company logo', 'Company', 'image', ''),
    field('is_remote', 'Works remotely', 'Job', 'boolean', true),
    field('child_name', 'Child name', 'Children', 'text', 'Matei'),
    field('child_birth', 'Child date of birth', 'Children', 'date', '2020-05-01'),
    {
      key: 'children',
      kind: 'loop',
      label: 'Children',
      group: 'Person',
      type: 'rows',
      loop: { rowType: 'object', fields: ['child_name', 'child_birth'] },
      sampleValue: [
        { child_name: 'Matei', child_birth: '2020-05-01' },
        { child_name: 'Ioana', child_birth: '2022-09-14' },
      ],
    },
  ],
};
