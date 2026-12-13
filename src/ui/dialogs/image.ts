import type { PictureAlign, PictureWrap } from '../../edit/picture/drawing.js';
import type { Ui } from '../context.js';
import { checkbox, field, lengthField, segments, textField } from '../controls.js';
import { openPanel, row } from '../dialog.js';

const WRAPS = [
  { value: 'inline', label: 'wrapInline', icon: 'wrapInline' },
  { value: 'square', label: 'wrapSquare', icon: 'wrapSquare' },
  { value: 'topAndBottom', label: 'wrapTop', icon: 'wrapTop' },
  { value: 'behind', label: 'wrapBehind', icon: 'wrapBehind' },
  { value: 'front', label: 'wrapFront', icon: 'wrapFront' },
] as const;

const ALIGN = [
  { value: 'left', label: 'left', icon: 'alignLeft' },
  { value: 'center', label: 'center', icon: 'alignCenter' },
  { value: 'right', label: 'right', icon: 'alignRight' },
] as const;

export const openImagePanel = (ui: Ui): void => {
  const picture = ui.look()?.picture;
  if (picture === undefined) return;
  const { objectId } = picture;
  let width = picture.widthTwips;
  let height = picture.heightTwips;
  let keep = true;
  openPanel(ui, {
    title: ui.t('imageSettings'),
    build: (panel) => {
      const resize = (next: { readonly width?: number; readonly height?: number }): void => {
        const ratio = width / Math.max(1, height);
        if (next.width !== undefined) {
          width = next.width;
          if (keep) height = Math.round(width / ratio);
        }
        if (next.height !== undefined) {
          height = next.height;
          if (keep) width = Math.round(height * ratio);
        }
        widthField.set(width);
        heightField.set(height);
        panel.apply('object.setSize', { objectId, widthTwips: width, heightTwips: height, keepRatio: false });
      };
      const size = { unit: ui.unit, min: 20 };
      const widthField = lengthField({ ...size, label: ui.t('width'), twips: width, change: (value) => resize({ width: value }) });
      const heightField = lengthField({ ...size, label: ui.t('height'), twips: height, change: (value) => resize({ height: value }) });
      return [
        row(field(ui.t('width'), widthField.element), field(ui.t('height'), heightField.element)),
        checkbox(ui.t('keepRatio'), keep, (on) => {
          keep = on;
        }).element,
        field(
          ui.t('textWrap'),
          segments<PictureWrap>({
            label: ui.t('textWrap'),
            value: picture.wrap,
            choices: WRAPS.map((entry) => ({ ...entry, label: ui.t(entry.label) })),
            change: (wrap) => panel.apply('object.setWrap', { objectId, wrap }),
          }).element,
        ),
        field(
          ui.t('alignment'),
          segments<PictureAlign>({
            label: ui.t('alignment'),
            value: picture.align,
            choices: ALIGN.map((entry) => ({ ...entry, label: ui.t(entry.label) })),
            change: (align) => panel.apply('object.align', { objectId, align }),
          }).element,
        ),
        field(
          ui.t('altText'),
          textField({
            label: ui.t('altText'),
            value: picture.alt,
            placeholder: ui.t('altHint'),
            multiline: true,
            change: (alt) => panel.apply('object.setAlt', { objectId, alt }),
          }),
        ),
      ];
    },
  });
};
