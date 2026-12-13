export interface KeyAction {
  readonly command: string;
  readonly args?: Readonly<Record<string, unknown>>;
  readonly movement?: boolean;
}

export interface Keymap {
  actionFor(event: KeyboardEvent): KeyAction | undefined;
  shortcutOf(command: string, args?: unknown): string | undefined;
}

export interface KeymapOptions {
  readonly bindings: Readonly<Record<string, string>>;
  readonly shortcutsEnabled: boolean;
}

export interface Chord {
  readonly key: string;
  readonly mod: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly control: boolean;
}

interface KeyRule extends KeyAction {
  readonly text: string;
  readonly native?: boolean;
  readonly chord: Chord;
}

const PREFIX = 'docier.command.';

export const chordOf = (text: string): Chord => {
  const parts = text.split('+').map((part) => part.trim().toLowerCase());
  return {
    key: parts.at(-1) === 'space' ? ' ' : (parts.at(-1) ?? ''),
    mod: parts.includes('ctrl'),
    alt: parts.includes('alt'),
    shift: parts.includes('shift'),
    control: parts.includes('control'),
  };
};

const key = (text: string, command: string, args?: Readonly<Record<string, unknown>>): KeyRule => ({
  text,
  chord: chordOf(text),
  command: command.startsWith(PREFIX) ? command : `${PREFIX}${command}`,
  ...(args === undefined ? {} : { args }),
});

const move = (text: string, command: string): KeyRule => ({
  ...key(text, `selection.${command}`),
  movement: true,
});

const native = (text: string, command: string): KeyRule => ({ ...key(text, command), native: true });

const SHARED: readonly KeyRule[] = [
  move('ArrowLeft', 'moveLeft'),
  move('ArrowRight', 'moveRight'),
  move('ArrowUp', 'moveUp'),
  move('ArrowDown', 'moveDown'),
  move('Home', 'moveLineStart'),
  move('End', 'moveLineEnd'),
  move('Ctrl+Home', 'moveStoryStart'),
  move('Ctrl+End', 'moveStoryEnd'),
  key('Backspace', 'edit.deleteBackward'),
  key('Shift+Backspace', 'edit.deleteBackward'),
  key('Delete', 'edit.deleteForward'),
  key('Enter', 'edit.splitParagraph'),
  key('Shift+Enter', 'edit.insertLineBreak'),
  key('Ctrl+Enter', 'edit.insertPageBreak'),
  key('Ctrl+Shift+Enter', 'edit.insertColumnBreak'),
  key('Ctrl+A', 'edit.selectAll'),
  key('Ctrl+Z', 'history.undo'),
  key('Ctrl+Y', 'history.redo'),
  key('Ctrl+Shift+Z', 'history.redo'),
  native('Ctrl+X', 'clipboard.cut'),
  native('Ctrl+C', 'clipboard.copy'),
  native('Ctrl+V', 'clipboard.paste'),
  native('Ctrl+Shift+V', 'clipboard.pastePlain'),
  key('Ctrl+B', 'format.bold'),
  key('Ctrl+I', 'format.italic'),
  key('Ctrl+U', 'format.underline'),
  key('Alt+Shift+5', 'format.strike'),
  key('Ctrl+Shift+X', 'format.strike'),
  key('Ctrl+.', 'format.superscript'),
  key('Ctrl+,', 'format.subscript'),
  key('Ctrl+Shift+.', 'format.growFont'),
  key('Ctrl+Shift+,', 'format.shrinkFont'),
  key('Ctrl+\\', 'format.clearCharacterFormatting'),
  key('Ctrl+Space', 'format.clearCharacterFormatting'),
  key('Ctrl+Shift+L', 'format.alignLeft'),
  key('Ctrl+Shift+E', 'format.alignCenter'),
  key('Ctrl+Shift+R', 'format.alignRight'),
  key('Ctrl+Shift+J', 'format.alignJustify'),
  key('Ctrl+L', 'format.alignLeft'),
  key('Ctrl+E', 'format.alignCenter'),
  key('Ctrl+R', 'format.alignRight'),
  key('Ctrl+J', 'format.alignJustify'),
  key('Ctrl+]', 'format.increaseIndent'),
  key('Ctrl+[', 'format.decreaseIndent'),
  key('Ctrl+Shift+7', 'numbering.numbers'),
  key('Ctrl+Shift+8', 'numbering.bullets'),
  key('Ctrl+Alt+0', 'style.apply', { styleId: 'Normal' }),
  ...[1, 2, 3, 4, 5, 6].map((level) =>
    key(`Ctrl+Alt+${String(level)}`, 'style.apply', { styleId: `Heading${String(level)}` }),
  ),
  key('Ctrl+Shift+Space', 'edit.insertText', { text: '\u00a0' }),
  key('Ctrl+Shift+-', 'edit.insertText', { text: '\u2011' }),
];

const PC: readonly KeyRule[] = [
  move('Ctrl+ArrowLeft', 'moveWordLeft'),
  move('Ctrl+ArrowRight', 'moveWordRight'),
  move('Ctrl+ArrowUp', 'moveParagraphStart'),
  move('Ctrl+ArrowDown', 'moveParagraphEnd'),
  key('Ctrl+Backspace', 'edit.deleteWordBackward'),
  key('Ctrl+Delete', 'edit.deleteWordForward'),
];

const MAC: readonly KeyRule[] = [
  move('Alt+ArrowLeft', 'moveWordLeft'),
  move('Alt+ArrowRight', 'moveWordRight'),
  move('Alt+ArrowUp', 'moveParagraphStart'),
  move('Alt+ArrowDown', 'moveParagraphEnd'),
  move('Ctrl+ArrowLeft', 'moveLineStart'),
  move('Ctrl+ArrowRight', 'moveLineEnd'),
  move('Ctrl+ArrowUp', 'moveStoryStart'),
  move('Ctrl+ArrowDown', 'moveStoryEnd'),
  key('Alt+Backspace', 'edit.deleteWordBackward'),
  key('Alt+Delete', 'edit.deleteWordForward'),
  key('Ctrl+Backspace', 'edit.deleteLineBackward'),
  key('Ctrl+Delete', 'edit.deleteLineForward'),
  move('Control+A', 'moveLineStart'),
  move('Control+E', 'moveLineEnd'),
  key('Control+D', 'edit.deleteForward'),
  key('Control+H', 'edit.deleteBackward'),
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

export const chordMatches = (
  chord: Chord,
  event: KeyboardEvent,
  mac: boolean = isMacPlatform(),
  anyShift = false,
): boolean =>
  (mac || !event.metaKey) &&
  chord.key === keyNameOf(event) &&
  chord.mod === (mac ? event.metaKey : event.ctrlKey) &&
  chord.control === (mac && event.ctrlKey) &&
  chord.alt === event.altKey &&
  (anyShift || chord.shift === event.shiftKey);

const isPlain = ({ movement, command }: KeyRule): boolean =>
  movement === true || /\.(edit|history|clipboard)\./.test(command);

const sameArgs = (rule: KeyRule, args: unknown): boolean =>
  JSON.stringify(rule.args ?? {}) === JSON.stringify(args ?? {});

export const createKeymap = (options: KeymapOptions, mac: boolean = isMacPlatform()): Keymap => {
  const custom = Object.entries(options.bindings).map(([text, command]) => key(text, command));
  const replaced = new Set(custom.map((rule) => JSON.stringify(rule.chord)));
  const standard = [...SHARED, ...(mac ? MAC : PC)].filter(
    (rule) => !replaced.has(JSON.stringify(rule.chord)) && (options.shortcutsEnabled || isPlain(rule)),
  );
  const rules = [...custom.filter((rule) => rule.command !== PREFIX), ...standard];
  return {
    actionFor: (event) => {
      const rule = rules.find((entry) => entry.native !== true && chordMatches(entry.chord, event, mac, entry.movement));
      if (rule === undefined) return undefined;
      const { command, args, movement } = rule;
      if (movement === true) return { command, movement, args: { ...args, extend: event.shiftKey } };
      return { command, ...(args === undefined ? {} : { args }) };
    },
    shortcutOf: (command, args) => rules.find((rule) => rule.command === command && sameArgs(rule, args))?.text,
  };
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
