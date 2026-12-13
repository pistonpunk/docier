import type { EditorHandle } from '../api/editor.js';
import type { EditorLook } from '../edit/state.js';
import type { Layers } from './layers.js';
import type { StringKey } from './strings.js';
import type { LengthUnit } from './units.js';

export type Language = 'en' | 'ro' | 'ru';

export interface FontChoice {
  readonly family: string;
  readonly label?: string | undefined;
}

export interface Ui {
  readonly handle: EditorHandle;
  readonly root: HTMLElement;
  readonly layers: Layers;
  readonly language: Language;
  readonly fonts: readonly FontChoice[];
  previewFonts(): void;
  readonly template: boolean;
  unit: LengthUnit;
  painting: boolean;
  readonly focused: boolean;
  readonly zoom: number;
  t(key: StringKey, values?: Readonly<Record<string, string | number>>): string;
  look(): EditorLook | undefined;
  run(command: string, args?: unknown): Promise<boolean>;
  enabled(command: string, args?: unknown): boolean;
  shortcut(command: string, args?: unknown): string | undefined;
  focus(): void;
  onUpdate(listener: (look: EditorLook | undefined) => void): void;
  onDispose(task: () => void): void;
  refresh(): void;
  notify(message: string): void;
  openPageSetup(): void;
}
