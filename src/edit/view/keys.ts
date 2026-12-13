export interface KeyAction {
  readonly command: string;
  readonly args?: Readonly<Record<string, unknown>>;
  readonly movement?: boolean;
}

interface KeyRule extends KeyAction {
  readonly key: string;
  readonly mod?: boolean;
  readonly shift?: boolean | 'any';
  readonly alt?: boolean;
  readonly control?: boolean;
}

const PREFIX = 'docier.command.';

const move = (key: string, command: string, extra: Partial<KeyRule> = {}): KeyRule => ({
  key,
  command: `selection.${command}`,
  movement: true,
  shift: 'any',
  ...extra,
});

const SHARED: readonly KeyRule[] = [
  move('arrowleft', 'moveLeft'),
  move('arrowright', 'moveRight'),
  move('arrowup', 'moveUp'),
  move('arrowdown', 'moveDown'),
  move('home', 'moveLineStart'),
  move('end', 'moveLineEnd'),
  move('home', 'moveStoryStart', { mod: true }),
  move('end', 'moveStoryEnd', { mod: true }),
  { key: 'backspace', shift: 'any', command: 'edit.deleteBackward' },
  { key: 'delete', command: 'edit.deleteForward' },
  { key: 'enter', command: 'edit.splitParagraph' },
  { key: 'enter', shift: true, command: 'edit.insertLineBreak' },
  { key: 'enter', mod: true, command: 'edit.insertPageBreak' },
  { key: 'enter', mod: true, shift: true, command: 'edit.insertColumnBreak' },
  { key: 'a', mod: true, command: 'edit.selectAll' },
  { key: 'z', mod: true, command: 'history.undo' },
  { key: 'z', mod: true, shift: true, command: 'history.redo' },
  { key: 'y', mod: true, command: 'history.redo' },
  { key: 'b', mod: true, command: 'format.bold' },
  { key: 'i', mod: true, command: 'format.italic' },
  { key: 'u', mod: true, command: 'format.underline' },
  { key: '5', alt: true, shift: true, command: 'format.strike' },
  { key: 'x', mod: true, shift: true, command: 'format.strike' },
  { key: '.', mod: true, command: 'format.superscript' },
  { key: ',', mod: true, command: 'format.subscript' },
  { key: '.', mod: true, shift: true, command: 'format.growFont' },
  { key: ',', mod: true, shift: true, command: 'format.shrinkFont' },
  { key: '\\', mod: true, command: 'format.clearCharacterFormatting' },
  { key: ' ', mod: true, command: 'format.clearCharacterFormatting' },
  { key: 'l', mod: true, command: 'format.alignLeft' },
  { key: 'e', mod: true, command: 'format.alignCenter' },
  { key: 'r', mod: true, command: 'format.alignRight' },
  { key: 'j', mod: true, command: 'format.alignJustify' },
  { key: 'l', mod: true, shift: true, command: 'format.alignLeft' },
  { key: 'e', mod: true, shift: true, command: 'format.alignCenter' },
  { key: 'r', mod: true, shift: true, command: 'format.alignRight' },
  { key: 'j', mod: true, shift: true, command: 'format.alignJustify' },
  { key: ']', mod: true, command: 'format.increaseIndent' },
  { key: '[', mod: true, command: 'format.decreaseIndent' },
  { key: '7', mod: true, shift: true, command: 'numbering.numbers' },
  { key: '8', mod: true, shift: true, command: 'numbering.bullets' },
  { key: '0', mod: true, alt: true, command: 'style.apply', args: { styleId: 'Normal' } },
  ...[1, 2, 3, 4, 5, 6].map(
    (level): KeyRule => ({
      key: String(level),
      mod: true,
      alt: true,
      command: 'style.apply',
      args: { styleId: `Heading${String(level)}` },
    }),
  ),
  { key: ' ', mod: true, shift: true, command: 'edit.insertText', args: { text: ' ' } },
  { key: '-', mod: true, shift: true, command: 'edit.insertText', args: { text: '‑' } },
];

const PC: readonly KeyRule[] = [
  move('arrowleft', 'moveWordLeft', { mod: true }),
  move('arrowright', 'moveWordRight', { mod: true }),
  move('arrowup', 'moveParagraphStart', { mod: true }),
  move('arrowdown', 'moveParagraphEnd', { mod: true }),
  { key: 'backspace', mod: true, command: 'edit.deleteWordBackward' },
  { key: 'delete', mod: true, command: 'edit.deleteWordForward' },
];

const MAC: readonly KeyRule[] = [
  move('arrowleft', 'moveWordLeft', { alt: true }),
  move('arrowright', 'moveWordRight', { alt: true }),
  move('arrowup', 'moveParagraphStart', { alt: true }),
  move('arrowdown', 'moveParagraphEnd', { alt: true }),
  move('arrowleft', 'moveLineStart', { mod: true }),
  move('arrowright', 'moveLineEnd', { mod: true }),
  move('arrowup', 'moveStoryStart', { mod: true }),
  move('arrowdown', 'moveStoryEnd', { mod: true }),
  { key: 'backspace', alt: true, command: 'edit.deleteWordBackward' },
  { key: 'delete', alt: true, command: 'edit.deleteWordForward' },
  { key: 'a', control: true, command: 'selection.moveLineStart', movement: true },
  { key: 'e', control: true, command: 'selection.moveLineEnd', movement: true },
  { key: 'd', control: true, command: 'edit.deleteForward' },
  { key: 'h', control: true, command: 'edit.deleteBackward' },
];

const CODE_KEYS: Readonly<Record<string, string>> = {
  Period: '.',
  Comma: ',',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Space: ' ',
};

export const isMacPlatform = (): boolean =>
  /mac|iphone|ipad/i.test(globalThis.navigator?.platform ?? '');

export const keyNameOf = (event: KeyboardEvent): string => {
  const chord = event.ctrlKey || event.metaKey || event.altKey;
  const code = event.code ?? '';
  if (chord || event.shiftKey) {
    if (/^Digit\d$/.test(code)) return code.slice(5);
    const named = CODE_KEYS[code];
    if (named !== undefined) return named;
  }
  if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
  if (chord && /^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return event.key.toLowerCase();
};

export const actionFor = (
  event: KeyboardEvent,
  mac: boolean = isMacPlatform(),
): KeyAction | undefined => {
  const key = keyNameOf(event);
  const mod = mac ? event.metaKey : event.ctrlKey;
  const control = mac && event.ctrlKey;
  if (!mac && event.metaKey) return undefined;
  for (const rule of [...SHARED, ...(mac ? MAC : PC)]) {
    if (rule.key !== key) continue;
    if ((rule.mod ?? false) !== mod || (rule.alt ?? false) !== event.altKey) continue;
    if ((rule.control ?? false) !== control) continue;
    if (rule.shift !== 'any' && (rule.shift ?? false) !== event.shiftKey) continue;
    const args =
      rule.movement === true ? { ...rule.args, extend: event.shiftKey } : rule.args;
    return {
      command: `${PREFIX}${rule.command}`,
      ...(args === undefined ? {} : { args }),
      ...(rule.movement === undefined ? {} : { movement: rule.movement }),
    };
  }
  return undefined;
};

const INPUT_COMMANDS: Readonly<Record<string, string>> = {
  insertLineBreak: 'edit.insertLineBreak',
  insertParagraph: 'edit.splitParagraph',
  deleteContent: 'edit.deleteForward',
  deleteContentBackward: 'edit.deleteBackward',
  deleteContentForward: 'edit.deleteForward',
  deleteWordBackward: 'edit.deleteWordBackward',
  deleteWordForward: 'edit.deleteWordForward',
  deleteSoftLineBackward: 'edit.deleteLineBackward',
  deleteHardLineBackward: 'edit.deleteLineBackward',
  deleteSoftLineForward: 'edit.deleteLineForward',
  deleteHardLineForward: 'edit.deleteLineForward',
  historyUndo: 'history.undo',
  historyRedo: 'history.redo',
  formatBold: 'format.bold',
  formatItalic: 'format.italic',
  formatUnderline: 'format.underline',
};

export const commandForInput = (inputType: string): string | undefined => {
  const command = INPUT_COMMANDS[inputType];
  return command === undefined ? undefined : `${PREFIX}${command}`;
};
