import type { Ui } from './context.js';
import { el, setText, toggleAttribute } from './dom.js';

const START_ROWS = 8;
const COLUMNS = 10;
const MAX_ROWS = 20;

export const tablePicker = (ui: Ui, pick: (rows: number, columns: number) => void): HTMLElement => {
  let rows = 1;
  let columns = 1;
  const grid = el('div', {
    class: 'dx-table-grid',
    role: 'application',
    tabindex: '0',
    'data-autofocus': true,
    'aria-label': ui.t('insertTable'),
  });
  const caption = el('div', { class: 'dx-table-caption', 'aria-live': 'polite' });
  const cells: HTMLElement[] = [];
  const grow = (count: number): void => {
    while (cells.length < count * COLUMNS) {
      const at = cells.length;
      const cell = el('span', { class: 'dx-table-cell' });
      cell.addEventListener('pointerenter', () => show(Math.floor(at / COLUMNS) + 1, (at % COLUMNS) + 1));
      cell.addEventListener('click', () => pick(Math.floor(at / COLUMNS) + 1, (at % COLUMNS) + 1));
      cells.push(cell);
      grid.append(cell);
    }
  };
  const show = (nextRows: number, nextColumns: number): void => {
    rows = Math.max(1, Math.min(MAX_ROWS, nextRows));
    columns = Math.max(1, Math.min(COLUMNS, nextColumns));
    grow(Math.min(MAX_ROWS, Math.max(START_ROWS, rows + 1)));
    for (const [at, cell] of cells.entries()) {
      toggleAttribute(cell, 'data-on', Math.floor(at / COLUMNS) < rows && at % COLUMNS < columns);
    }
    setText(caption, ui.t('tableSize', { rows, columns }));
  };
  grid.addEventListener('mousedown', (event) => event.preventDefault());
  grid.addEventListener('keydown', (event) => {
    const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      show(rows + (step[0] ?? 0), columns + (step[1] ?? 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(rows, columns);
    }
  });
  show(1, 1);
  return el('div', { class: 'dx-table-picker' }, grid, caption);
};
