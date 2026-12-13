import type { DocumentModel, Paragraph, ParagraphProperties } from '../model/index.js';
import { twipToMp } from '../units/index.js';
import type { ParagraphFormat, TabStopSpec } from './format.js';
import { tabStopOf } from './format.js';
import { borderSideOf, shadingOfElement } from './table-borders.js';

type Layered = Pick<ParagraphFormat, 'tabStops' | 'borders' | 'shading'>;

const layersOf = (
  model: DocumentModel,
  paragraph: Paragraph,
): readonly ParagraphProperties[] => {
  const direct = paragraph.properties;
  const { styles } = model;
  if (styles === undefined) return [direct];
  const styleId = direct.styleId ?? styles.defaultStyle('paragraph')?.styleId;
  const inherited = styles
    .chain(styleId)
    .flatMap((style) => (style.paragraphProperties === undefined ? [] : [style.paragraphProperties]));
  return [...inherited, direct];
};

const tabsOf = (layers: readonly ParagraphProperties[]): readonly TabStopSpec[] => {
  const stops = new Map<number, TabStopSpec>();
  for (const layer of layers) {
    for (const stop of layer.tabStops) {
      if (stop.alignment === 'clear') stops.delete(stop.position);
      else {
        const position = twipToMp(stop.position);
        stops.set(stop.position, tabStopOf(position, stop.alignment, stop.leader));
      }
    }
  }
  return [...stops.values()].sort((left, right) => left.position - right.position);
};

export const layeredFormatOf = (model: DocumentModel, paragraph: Paragraph): Layered => {
  const layers = layersOf(model, paragraph);
  const nearest = [...layers].reverse();
  const edge = (side: 'top' | 'right' | 'bottom' | 'left'): ParagraphFormat['borders'][typeof side] =>
    borderSideOf(
      nearest.find((layer) => layer.borders.side(side).element !== undefined)?.borders,
      side,
    );
  return {
    tabStops: tabsOf(layers),
    borders: {
      top: edge('top'),
      right: edge('right'),
      bottom: edge('bottom'),
      left: edge('left'),
    },
    shading: shadingOfElement(
      nearest.find((layer) => layer.shading.element !== undefined)?.shading.element,
    ),
  };
};
