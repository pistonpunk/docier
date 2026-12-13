export interface PaperSize {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

const paper = (id: string, name: string, width: number, height: number): PaperSize => ({
  id,
  name,
  width,
  height,
});

export const PAPER_SIZES: readonly PaperSize[] = [
  paper('a4', 'A4', 11906, 16838),
  paper('a3', 'A3', 16838, 23811),
  paper('a5', 'A5', 8391, 11906),
  paper('b5', 'B5', 9978, 14173),
  paper('letter', 'Letter', 12240, 15840),
  paper('legal', 'Legal', 12240, 20160),
  paper('tabloid', 'Tabloid', 15840, 24480),
  paper('executive', 'Executive', 10440, 15120),
];

const NEAR_TWIPS = 30;

export const paperOf = (width: number, height: number): PaperSize | undefined => {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return PAPER_SIZES.find(
    (size) => Math.abs(size.width - short) <= NEAR_TWIPS && Math.abs(size.height - long) <= NEAR_TWIPS,
  );
};

export interface Margins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface MarginPreset extends Margins {
  readonly id: string;
}

export const MARGIN_PRESETS: readonly MarginPreset[] = [
  { id: 'normal', top: 1440, right: 1440, bottom: 1440, left: 1440 },
  { id: 'narrow', top: 720, right: 720, bottom: 720, left: 720 },
  { id: 'moderate', top: 1440, right: 1080, bottom: 1440, left: 1080 },
  { id: 'wide', top: 1440, right: 2880, bottom: 1440, left: 2880 },
];

export const marginPresetOf = (margins: Margins): MarginPreset | undefined =>
  MARGIN_PRESETS.find((preset) =>
    (['top', 'right', 'bottom', 'left'] as const).every(
      (side) => Math.abs(preset[side] - margins[side]) <= 12,
    ),
  );

export const minContentOf = (page: number): number => Math.round(page / 25);
export const MIN_PAGE_TWIPS = 1440;
export const MAX_PAGE_TWIPS = 31680;
