import type { Ui } from '../context.js';
import { checkbox, field, lengthField, numberField, segments, select } from '../controls.js';
import { group, openPanel, row } from '../dialog.js';

export const openRegionOptions = (ui: Ui): void => {
  const look = ui.look();
  const page = look?.page;
  const region = look?.region;
  if (page === undefined) return;
  openPanel(ui, {
    title: ui.t('headerFooterOptions'),
    build: (panel) => {
      const scope = { scope: 'document' };
      return [
        checkbox(ui.t('differentFirst'), page.differentFirst, (differentFirst) =>
          panel.apply('doc.setHeaderFooter', { differentFirst }),
        ).element,
        checkbox(ui.t('differentOddEven'), page.differentOddEven, (differentOddEven) =>
          panel.apply('doc.setHeaderFooter', { differentOddEven }),
        ).element,
        region !== undefined &&
          region.section > 0 &&
          checkbox(ui.t('sameAsPrevious'), region.linked, (linked) =>
            panel.apply('doc.setHeaderFooter', { linked }),
          ).element,
        group(
          ui.t('distanceFromEdge'),
          row(
            field(
              ui.t('header'),
              lengthField({
                label: ui.t('header'),
                unit: ui.unit,
                twips: page.headerDistance,
                change: (headerTwips) => panel.apply('doc.pageSetup', { ...scope, headerTwips }),
              }).element,
            ),
            field(
              ui.t('footer'),
              lengthField({
                label: ui.t('footer'),
                unit: ui.unit,
                twips: page.footerDistance,
                change: (footerTwips) => panel.apply('doc.pageSetup', { ...scope, footerTwips }),
              }).element,
            ),
          ),
        ),
      ];
    },
  });
};

type Align = 'left' | 'center' | 'right';

export const openPageNumbers = (ui: Ui): void => {
  const page = ui.look()?.page;
  if (page === undefined) return;
  let region: 'header' | 'footer' = 'footer';
  let align: Align = 'center';
  const words = { plain: '{page}', long: ui.t('pageOfTemplate'), short: '{page} / {pages}' };
  let template = words.plain;
  let first = true;
  openPanel(ui, {
    title: ui.t('pageNumbers'),
    build: (panel) => {
      const write = (): void => panel.apply('insert.pageNumbers', { region, align, template, first });
      write();
      return [
        ...[
          field(
            ui.t('position'),
            segments<'header' | 'footer'>({
              label: ui.t('position'),
              value: region,
              choices: [
                { value: 'header', label: ui.t('topOfPage') },
                { value: 'footer', label: ui.t('bottomOfPage') },
              ],
              change: (next) => {
                panel.apply('doc.removePageNumbers', { kind: region });
                region = next;
                write();
              },
            }).element,
          ),
          field(
            ui.t('alignment'),
            segments<Align>({
              label: ui.t('alignment'),
              value: align,
              choices: [
                { value: 'left', label: ui.t('left'), icon: 'alignLeft' },
                { value: 'center', label: ui.t('center'), icon: 'alignCenter' },
                { value: 'right', label: ui.t('right'), icon: 'alignRight' },
              ],
              change: (next) => {
                align = next;
                write();
              },
            }).element,
          ),
        ],
        field(
          ui.t('looksLike'),
          segments<string>({
            label: ui.t('looksLike'),
            value: template,
            choices: [
              { value: words.plain, label: '1' },
              { value: words.short, label: '1 / 5' },
              { value: words.long, label: words.long.replace('{page}', '1').replace('{pages}', '5') },
            ],
            change: (next) => {
              template = next;
              write();
            },
          }).element,
        ),
        checkbox(ui.t('numberOnFirst'), first, (on) => {
          first = on;
          if (!on) panel.apply('doc.setHeaderFooter', { differentFirst: true });
          write();
        }).element,
        row(
          field(
            ui.t('numberFormat'),
            select<string>(ui, {
              label: ui.t('numberFormat'),
              value: page.numberFormat,
              choices: [
                { value: 'decimal', label: '1, 2, 3' },
                { value: 'lowerRoman', label: 'i, ii, iii' },
                { value: 'upperRoman', label: 'I, II, III' },
                { value: 'lowerLetter', label: 'a, b, c' },
                { value: 'upperLetter', label: 'A, B, C' },
              ],
              change: (format) => panel.apply('doc.setPageNumbering', { format }),
            }).element,
          ),
          field(
            ui.t('startAt'),
            numberField({
              label: ui.t('startAt'),
              value: page.startAt ?? 1,
              min: 0,
              max: 9999,
              digits: 0,
              change: (start) => panel.apply('doc.setPageNumbering', { start }),
            }).element,
          ),
        ),
      ];
    },
  });
};
