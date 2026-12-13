import type { EditorLook } from '../edit/state.js';
import type { Ui } from './context.js';
import type { ButtonOptions } from './controls.js';
import { button, setEnabled } from './controls.js';
import { setPressed } from './dom.js';
import type { IconName } from './icons.js';
import type { MenuItem } from './menu.js';
import type { StringKey } from './strings.js';

interface Action {
  readonly label: StringKey;
  readonly command: string;
  readonly args?: unknown;
  readonly icon?: IconName;
  readonly shortcut?: string;
  readonly danger?: boolean;
  readonly active?: (look: EditorLook) => boolean;
}

const aligned = (alignment: string) => (look: EditorLook) => look.paragraph.alignment === alignment;
const vertical = (value: string) => (look: EditorLook) => look.table?.vertical === value;
const wrapped = (wrap: string) => (look: EditorLook) => look.picture?.wrap === wrap;

export const ACTIONS = {
  undo: { label: 'undo', command: 'history.undo', icon: 'undo', shortcut: 'Ctrl+Z' },
  redo: { label: 'redo', command: 'history.redo', icon: 'redo', shortcut: 'Ctrl+Y' },
  cut: { label: 'cut', command: 'clipboard.cut', icon: 'cut', shortcut: 'Ctrl+X' },
  copy: { label: 'copy', command: 'clipboard.copy', icon: 'copy', shortcut: 'Ctrl+C' },
  selectAll: { label: 'selectAll', command: 'edit.selectAll', shortcut: 'Ctrl+A' },
  bold: { label: 'bold', command: 'format.bold', icon: 'bold', shortcut: 'Ctrl+B', active: (look) => look.text.bold === true },
  italic: { label: 'italic', command: 'format.italic', icon: 'italic', shortcut: 'Ctrl+I', active: (look) => look.text.italic === true },
  underline: { label: 'underline', command: 'format.underline', icon: 'underline', shortcut: 'Ctrl+U', active: (look) => look.text.underline === true },
  strike: { label: 'strike', command: 'format.strike', icon: 'strike', shortcut: 'Alt+Shift+5', active: (look) => look.text.strike === true },
  superscript: { label: 'superscript', command: 'format.superscript', icon: 'superscript', shortcut: 'Ctrl+.', active: (look) => look.text.verticalAlign === 'superscript' },
  subscript: { label: 'subscript', command: 'format.subscript', icon: 'subscript', shortcut: 'Ctrl+,', active: (look) => look.text.verticalAlign === 'subscript' },
  allCaps: { label: 'allCaps', command: 'format.allCaps', active: (look) => look.text.allCaps === true },
  smallCaps: { label: 'smallCaps', command: 'format.smallCaps', active: (look) => look.text.smallCaps === true },
  clear: { label: 'clearFormatting', command: 'format.clearCharacterFormatting', icon: 'clear', shortcut: 'Ctrl+\\' },
  alignLeft: { label: 'alignLeft', command: 'format.alignLeft', icon: 'alignLeft', shortcut: 'Ctrl+Shift+L', active: aligned('left') },
  alignCenter: { label: 'alignCenter', command: 'format.alignCenter', icon: 'alignCenter', shortcut: 'Ctrl+Shift+E', active: aligned('center') },
  alignRight: { label: 'alignRight', command: 'format.alignRight', icon: 'alignRight', shortcut: 'Ctrl+Shift+R', active: aligned('right') },
  alignJustify: { label: 'alignJustify', command: 'format.alignJustify', icon: 'alignJustify', shortcut: 'Ctrl+Shift+J', active: aligned('justify') },
  indent: { label: 'increaseIndent', command: 'format.increaseIndent', icon: 'indent', shortcut: 'Ctrl+]' },
  outdent: { label: 'decreaseIndent', command: 'format.decreaseIndent', icon: 'outdent', shortcut: 'Ctrl+[' },
  bullets: { label: 'bullets', command: 'numbering.bullets', icon: 'bullets', shortcut: 'Ctrl+Shift+8', active: (look) => look.paragraph.list === 'bullet' },
  numbers: { label: 'numbers', command: 'numbering.numbers', icon: 'numbers', shortcut: 'Ctrl+Shift+7', active: (look) => look.paragraph.list === 'number' },
  pageBreak: { label: 'pageBreak', command: 'edit.insertPageBreak', icon: 'pageBreak', shortcut: 'Ctrl+Enter' },
  columnBreak: { label: 'columnBreak', command: 'edit.insertColumnBreak' },
  sectionNext: { label: 'sectionNext', command: 'insert.sectionBreak', args: { type: 'nextPage' } },
  sectionContinuous: { label: 'sectionContinuous', command: 'insert.sectionBreak', args: { type: 'continuous' } },
  horizontalLine: { label: 'horizontalLine', command: 'insert.horizontalLine', icon: 'line' },
  header: { label: 'header', command: 'insert.header', icon: 'header' },
  footer: { label: 'footer', command: 'insert.footer', icon: 'footer' },
  closeRegion: { label: 'closeHeaderFooter', command: 'insert.closeHeaderFooter' },
  date: { label: 'dateToday', command: 'insert.dateTime', icon: 'calendar' },
  pageNumber: { label: 'pageNumber', command: 'insert.pageNumber', icon: 'number' },
  pageCount: { label: 'pageCount', command: 'insert.pageCount' },
  rowAbove: { label: 'rowAbove', command: 'table.insertRowsAbove', icon: 'rowAbove' },
  rowBelow: { label: 'rowBelow', command: 'table.insertRowsBelow', icon: 'rowBelow' },
  columnLeft: { label: 'columnLeft', command: 'table.insertColumnsLeft', icon: 'columnLeft' },
  columnRight: { label: 'columnRight', command: 'table.insertColumnsRight', icon: 'columnRight' },
  deleteRow: { label: 'deleteRow', command: 'table.deleteRow', icon: 'deleteRow', danger: true },
  deleteColumn: { label: 'deleteColumn', command: 'table.deleteColumn', icon: 'deleteColumn', danger: true },
  deleteTable: { label: 'deleteTable', command: 'table.delete', icon: 'trash', danger: true },
  mergeCells: { label: 'mergeCells', command: 'table.mergeCells', icon: 'merge' },
  selectRow: { label: 'selectRow', command: 'table.selectRow' },
  selectColumn: { label: 'selectColumn', command: 'table.selectColumn' },
  selectTable: { label: 'selectTable', command: 'table.selectTable' },
  distributeRows: { label: 'distributeRows', command: 'table.distributeRows' },
  distributeColumns: { label: 'distributeColumns', command: 'table.distributeColumns' },
  splitTable: { label: 'splitTable', command: 'table.splitTable' },
  sortUp: { label: 'sortUp', command: 'table.sort' },
  sortDown: { label: 'sortDown', command: 'table.sort', args: { descending: true } },
  cellTop: { label: 'top', command: 'table.setCellProperties', args: { vertical: 'top' }, icon: 'top', active: vertical('top') },
  cellMiddle: { label: 'middle', command: 'table.setCellProperties', args: { vertical: 'center' }, icon: 'middle', active: vertical('center') },
  cellBottom: { label: 'bottom', command: 'table.setCellProperties', args: { vertical: 'bottom' }, icon: 'bottom', active: vertical('bottom') },
  deleteImage: { label: 'deleteImage', command: 'object.delete', icon: 'trash', danger: true },
  resetImage: { label: 'resetSize', command: 'object.resetSize' },
  wrapInline: { label: 'wrapInline', command: 'object.setWrap', args: { wrap: 'inline' }, icon: 'wrapInline', active: wrapped('inline') },
  wrapSquare: { label: 'wrapSquare', command: 'object.setWrap', args: { wrap: 'square' }, icon: 'wrapSquare', active: wrapped('square') },
  wrapTop: { label: 'wrapTop', command: 'object.setWrap', args: { wrap: 'topAndBottom' }, icon: 'wrapTop', active: wrapped('topAndBottom') },
  wrapBehind: { label: 'wrapBehind', command: 'object.setWrap', args: { wrap: 'behind' }, icon: 'wrapBehind', active: wrapped('behind') },
  wrapFront: { label: 'wrapFront', command: 'object.setWrap', args: { wrap: 'front' }, icon: 'wrapFront', active: wrapped('front') },
  removeLink: { label: 'removeLink', command: 'format.removeLink', icon: 'unlink' },
  continueList: { label: 'continueList', command: 'numbering.continue' },
  removeList: { label: 'removeList', command: 'numbering.remove' },
} as const satisfies Readonly<Record<string, Action>>;

export type ActionName = keyof typeof ACTIONS;

export const actionOf = (name: ActionName): Action => ACTIONS[name];

export const runAction = (ui: Ui, name: ActionName): void => {
  const { command, args } = actionOf(name);
  void ui.run(command, args);
};

export const actionItem = (ui: Ui, name: ActionName): MenuItem => {
  const action = actionOf(name);
  const look = ui.look();
  return {
    label: ui.t(action.label),
    icon: action.icon,
    shortcut: action.shortcut,
    danger: action.danger,
    disabled: !ui.enabled(action.command, action.args),
    ...(action.active === undefined ? {} : { checked: look !== undefined && action.active(look) }),
    run: () => runAction(ui, name),
  };
};

export const actionButton = (
  ui: Ui,
  name: ActionName,
  extra: Partial<ButtonOptions> = {},
): HTMLButtonElement => {
  const action = actionOf(name);
  const node = button({
    icon: action.icon,
    label: ui.t(action.label),
    shortcut: action.shortcut,
    toggle: action.active !== undefined,
    class: action.danger === true ? 'dx-danger' : undefined,
    run: () => runAction(ui, name),
    ...extra,
  });
  ui.onUpdate((look) => {
    setEnabled(node, ui.enabled(action.command, action.args));
    if (action.active !== undefined) setPressed(node, look !== undefined && action.active(look));
  });
  return node;
};
