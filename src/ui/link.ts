import type { Ui } from './context.js';
import { button, textField } from './controls.js';
import { el } from './dom.js';

const PLACE_RE = /^[\w.+-]+@[\w-]+\.[\w.-]+$/;

export const tidyAddress = (text: string): string => {
  const plain = text.trim();
  if (plain === '' || /^(https?:|mailto:|tel:|#)/i.test(plain)) return plain;
  return PLACE_RE.test(plain) ? `mailto:${plain}` : `https://${plain}`;
};

const anchorOf = (ui: Ui): DOMRect => {
  const look = ui.look();
  const range = look?.link?.range ?? look?.range;
  const boxes = range === undefined ? [] : ui.handle.boxesOf(range);
  const frame = ui.handle.root.getBoundingClientRect();
  const shown = boxes.find((box) => box.bottom > frame.top && box.top < frame.bottom) ?? boxes[0];
  return shown ?? new DOMRect(frame.left + frame.width / 2 - 160, frame.top + 40, 0, 0);
};

export const openLinkEditor = (ui: Ui): void => {
  const look = ui.look();
  if (look === undefined) return;
  const { link } = look;
  const asksText = look.collapsed || link !== undefined;
  let text = link?.text ?? '';
  let url = link?.url ?? '';
  const apply = (): void => {
    const address = tidyAddress(url);
    if (address === '') {
      place.setAttribute('aria-invalid', 'true');
      place.focus();
      return;
    }
    layer.close();
    const label = text.trim() === '' ? url.trim() : text;
    void ui.run('insert.link', { url: address, ...(asksText ? { text: label } : {}) });
  };
  const place = textField({
    label: ui.t('linkAddress'),
    value: url,
    placeholder: ui.t('linkAddress'),
    change: (value) => {
      url = value;
      place.removeAttribute('aria-invalid');
    },
  });
  const words = textField({
    label: ui.t('linkText'),
    value: text,
    placeholder: ui.t('linkText'),
    change: (value) => {
      text = value;
    },
  });
  (asksText && text === '' ? words : place).setAttribute('data-autofocus', '');
  const form = el(
    'div',
    { class: 'dx-link-form' },
    asksText && words,
    place,
    el(
      'div',
      { class: 'dx-row dx-end' },
      link !== undefined &&
        button({
          label: ui.t('removeLink'),
          text: ui.t('removeLink'),
          run: () => {
            layer.close();
            void ui.run('format.removeLink');
          },
        }),
      button({ label: ui.t('apply'), text: ui.t('apply'), class: 'dx-primary', run: apply }),
    ),
  );
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    apply();
  });
  const layer = ui.layers.open(form, {
    anchor: anchorOf(ui),
    role: 'dialog',
    label: ui.t('link'),
    class: 'dx-card-layer',
  });
};
