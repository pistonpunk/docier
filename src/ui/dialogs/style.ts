import type { Ui } from '../context.js';
import { colourField } from '../colour.js';
import { checkbox, field, numberField, segments, select, textField } from '../controls.js';
import { group, openPanel, row } from '../dialog.js';
import { styleChoices, styleName } from '../styles-menu.js';
import { unitName } from '../units.js';

type Align = 'left' | 'center' | 'right' | 'both';

export const openStylePanel = (ui: Ui, styleId: string | undefined): void => {
  const look = ui.look();
  const style = ui.handle.styles().find((entry) => entry.id === (styleId ?? look?.paragraph.styleId));
  if (style === undefined) return;
  const creating = styleId === undefined;
  const text = creating ? { ...style.look, ...look?.text } : style.look;
  const known = styleName(ui, style.name);
  let name = creating ? '' : known;
  const nameField = textField({
    label: ui.t('name'),
    value: name,
    change: (value) => {
      name = value;
      nameField.removeAttribute('aria-invalid');
    },
  });
  const define = (patch: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => ({ styleId, ...patch });

  openPanel(ui, {
    title: creating ? ui.t('newStyle') : ui.t('changeStyle', { name: known }),
    done: creating ? ui.t('create') : undefined,
    submit: async (panel) => {
      const wanted = name.trim();
      if (creating) {
        if (wanted === '') {
          nameField.setAttribute('aria-invalid', 'true');
          nameField.focus();
          return false;
        }
        return panel.preview.run('style.define', { name: wanted, fromSelection: true });
      }
      if (wanted !== '' && wanted !== known) await panel.preview.run('style.define', { styleId, name: wanted });
      return true;
    },
    build: (panel) => {
      if (creating) return [field(ui.t('name'), nameField), ui.t('newStyleHint')];
      const run = (patch: Readonly<Record<string, unknown>>): void => panel.apply('style.define', define({ run: patch }));
      const paragraph = (patch: Readonly<Record<string, unknown>>): void =>
        panel.apply('style.define', define({ paragraph: patch }));
      const others = styleChoices(ui);
      const families = [...new Set([...ui.handle.fonts(), ...ui.fonts.map((entry) => entry.family)])];
      const space = (label: 'before' | 'after', key: 'spaceBeforeTwips' | 'spaceAfterTwips'): HTMLElement =>
        field(
          ui.t(label),
          numberField({
            label: ui.t(label),
            value: style[label === 'before' ? 'beforePoints' : 'afterPoints'],
            max: 1584,
            digits: 1,
            suffix: unitName('pt'),
            change: (points) => paragraph({ [key]: Math.round(points * 20) }),
          }).element,
        );
      return [
        field(ui.t('name'), nameField),
        row(
          field(
            ui.t('font'),
            select<string>(ui, {
              label: ui.t('font'),
              value: text.fontFamily,
              search: ui.t('searchFonts'),
              choices: families.map((family) => ({
                value: family,
                label: family,
                style: { 'font-family': `"${family}", sans-serif` },
              })),
              change: (fontFamily) => run({ fontFamily }),
            }).element,
          ),
          field(
            ui.t('fontSize'),
            numberField({
              label: ui.t('fontSize'),
              value: text.sizeHalfPoints === undefined ? undefined : text.sizeHalfPoints / 2,
              min: 1,
              max: 400,
              step: 0.5,
              digits: 1,
              suffix: unitName('pt'),
              change: (points) => run({ sizeHalfPoints: Math.round(points * 2) }),
            }).element,
          ),
        ),
        row(
          checkbox(ui.t('bold'), text.bold === true, (bold) => run({ bold })).element,
          checkbox(ui.t('italic'), text.italic === true, (italic) => run({ italic })).element,
          checkbox(ui.t('underline'), text.underline === true, (underline) => run({ underline })).element,
        ),
        field(
          ui.t('textColour'),
          colourField(ui, {
            label: ui.t('textColour'),
            none: ui.t('automatic'),
            value: text.color,
            change: (colour) => run({ color: colour ?? 'auto' }),
          }).element,
        ),
        group(
          ui.t('paragraph'),
          segments<Align>({
            label: ui.t('alignment'),
            value: (['center', 'right', 'both'] as const).find((value) => value === style.alignment) ?? 'left',
            choices: [
              { value: 'left', label: ui.t('alignLeft'), icon: 'alignLeft' },
              { value: 'center', label: ui.t('alignCenter'), icon: 'alignCenter' },
              { value: 'right', label: ui.t('alignRight'), icon: 'alignRight' },
              { value: 'both', label: ui.t('alignJustify'), icon: 'alignJustify' },
            ],
            change: (alignment) => paragraph({ alignment }),
          }).element,
          row(space('before', 'spaceBeforeTwips'), space('after', 'spaceAfterTwips')),
        ),
        row(
          style.id !== 'Normal' &&
            field(
              ui.t('basedOn'),
              select<string>(ui, {
                label: ui.t('basedOn'),
                value: style.basedOn,
                choices: others.filter((entry) => entry.value !== style.id),
                change: (basedOn) => panel.apply('style.define', define({ basedOn })),
              }).element,
            ),
          field(
            ui.t('nextStyle'),
            select<string>(ui, {
              label: ui.t('nextStyle'),
              value: style.next ?? style.id,
              choices: others,
              change: (next) => panel.apply('style.define', define({ next })),
            }).element,
          ),
        ),
      ];
    },
  });
};
