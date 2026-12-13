import type { CommandDefinition, LocalizedString } from '../../api/types.js';
import type { DocRange } from '../../layout/index.js';
import { docPos } from '../../layout/index.js';
import { childElements, createWElement, isWElement, setWAttr } from '../../model/index.js';
import { R_NAMESPACE, xml } from '../../ooxml/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { removeElement } from '../../model/xml.js';
import { HYPERLINK_TYPE, safeLink } from '../link.js';
import { runSpans } from '../mutation.js';
import type { EditSelection } from '../selection.js';
import { caretSelection, isCollapsed, rangeAsDocRange } from '../selection.js';
import type { EditSession, ParagraphSlot } from '../session.js';
import { unwrapInto, wrapInline } from '../wrap.js';
import { appendRun, giveProperties, insertContainerAt } from './content.js';
import { areaCommand, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

export const HYPERLINK_STYLE = 'Hyperlink';

const NEEDS_ADDRESS: LocalizedString = 'Type a web address or an email address';
const NO_LINK: LocalizedString = 'Place the caret in a link first';

export interface LinkArgs {
  readonly url?: string | undefined;
  readonly text?: string | undefined;
}

export interface LinkState {
  readonly url: string;
  readonly text: string;
  readonly range: DocRange;
}

interface FoundLink {
  readonly element: XmlElement;
  readonly slot: ParagraphSlot;
  readonly range: DocRange;
}

const linkOf = (run: XmlElement): XmlElement | undefined => {
  let current = run.parent;
  while (current !== undefined && !isWElement(current, 'p')) {
    if (isWElement(current, 'hyperlink')) return current;
    current = current.parent;
  }
  return undefined;
};

const linksIn = (session: EditSession, range: DocRange): readonly FoundLink[] => {
  const found = new Map<XmlElement, FoundLink>();
  for (const slot of session.slots()) {
    if (slot.end < range.start || slot.start > range.end) continue;
    for (const span of runSpans(session.model, slot.element)) {
      const element = linkOf(span.element);
      if (element === undefined) continue;
      const known = found.get(element);
      found.set(element, {
        element,
        slot,
        range: {
          start: known?.range.start ?? docPos(slot.start + span.start),
          end: docPos(slot.start + span.end),
        },
      });
    }
  }
  return [...found.values()].filter((link) =>
    range.start === range.end
      ? link.range.start <= range.start && link.range.end >= range.end
      : link.range.start < range.end && link.range.end > range.start,
  );
};

const ownerPart = (session: EditSession, slot: ParagraphSlot): string =>
  session.model.story(slot.story)?.partName ?? session.model.package.mainDocumentPartName;

const addressOf = (session: EditSession, link: FoundLink): string => {
  const id = link.element.attributes.find((entry) => entry.localName === 'id')?.value;
  if (id === undefined) return '';
  return (
    session.model.package
      .getRelationships(ownerPart(session, link.slot))
      .find((entry) => entry.id === id)?.target ?? ''
  );
};

export const linkStateOf = (
  session: EditSession,
  selection: EditSelection,
): LinkState | undefined => {
  const link = linksIn(session, rangeAsDocRange(selection))[0];
  if (link === undefined) return undefined;
  return { url: addressOf(session, link), text: session.textOf(link.range), range: link.range };
};

export const addressFrom = (typed: string | undefined): string | undefined => {
  const text = (typed ?? '').trim();
  if (text === '') return undefined;
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(text)) return safeLink(`mailto:${text}`);
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) || text.startsWith('#')) return safeLink(text);
  return /\s/.test(text) ? undefined : safeLink(`https://${text}`);
};

const relationshipFor = (session: EditSession, slot: ParagraphSlot, url: string): string => {
  const pkg = session.model.package;
  const owner = ownerPart(session, slot);
  const existing = pkg
    .getRelationships(owner, HYPERLINK_TYPE)
    .find((entry) => entry.target === url && entry.targetMode === 'External');
  if (existing !== undefined) return existing.id;
  return pkg.addRelationship(owner, { type: HYPERLINK_TYPE, target: url, targetMode: 'External' }).id;
};

const pointAt = (session: EditSession, slot: ParagraphSlot, element: XmlElement, url: string): void => {
  xml.setAttribute(element, 'id', relationshipFor(session, slot, url), 'r', R_NAMESPACE);
};

const styleRuns = (element: XmlElement, linked: boolean): void => {
  for (const child of childElements(element)) {
    if (!isWElement(child, 'r')) {
      styleRuns(child, linked);
      continue;
    }
    let properties = childElements(child).find((entry) => isWElement(entry, 'rPr'));
    const old = properties === undefined
      ? undefined
      : childElements(properties).find((entry) => isWElement(entry, 'rStyle'));
    if (old !== undefined) removeElement(old);
    if (!linked) continue;
    if (properties === undefined) {
      properties = createWElement(child, 'rPr');
      child.children.unshift(properties);
    }
    const style = createWElement(properties, 'rStyle');
    setWAttr(style, 'val', HYPERLINK_STYLE);
    properties.children.unshift(style);
    properties.selfClosing = false;
  }
};

const unlink = (session: EditSession, links: readonly FoundLink[]): void => {
  for (const link of links) {
    styleRuns(link.element, false);
    unwrapInto(session.model, link.element, link.element);
  }
};

const replaceText = (session: EditSession, link: FoundLink, text: string): void => {
  const properties = childElements(link.element)
    .filter((child) => isWElement(child, 'r'))
    .map((run) => childElements(run).find((child) => isWElement(child, 'rPr')))[0];
  for (const child of link.element.children) child.parent = undefined;
  link.element.children = [];
  giveProperties(appendRun(link.element, text), properties);
  session.model.context.forgetSubtree(link.slot.element);
};

const insertLink = (host: AreaHost, url: string, text: string): boolean => {
  const { session } = host;
  const target = session.resolve(host.selection.focus);
  if (target === undefined) return false;
  const made = insertContainerAt(
    session.model,
    target.slot.element,
    target.offset,
    'hyperlink',
    (container, properties) => {
      pointAt(session, target.slot, container, url);
      giveProperties(appendRun(container, text), properties);
      styleRuns(container, true);
    },
  );
  if (made === undefined) return false;
  const end = docPos(host.selection.focus + text.length);
  host.setSelection(caretSelection(end, 'downstream', host.selection.page), 'input');
  return true;
};

const linkSpec: AreaSpec<LinkArgs> = {
  id: 'docier.command.insert.link',
  label: 'Link',
  category: 'insert',
  permissions: ['insert'],
  enabledIn: (_host, args) => addressFrom(args?.url) !== undefined,
  reason: () => NEEDS_ADDRESS,
  run: (host, args) => {
    const url = addressFrom(args.url);
    if (url === undefined) return false;
    const { session } = host;
    const range = rangeAsDocRange(host.selection);
    const text = args.text?.trim() ?? '';
    return writingAt(host, () => {
      session.model.styles?.ensure(HYPERLINK_STYLE);
      const links = linksIn(session, range);
      const [only] = links;
      if (only !== undefined && links.length === 1 && only.range.start <= range.start && only.range.end >= range.end) {
        pointAt(session, only.slot, only.element, url);
        if (text !== '' && text !== session.textOf(only.range)) replaceText(session, only, text);
        return true;
      }
      if (isCollapsed(host.selection)) return insertLink(host, url, text === '' ? args.url?.trim() ?? url : text);
      unlink(session, links);
      let changed = links.length > 0;
      for (const slot of session.slots()) {
        if (slot.end <= range.start || slot.start >= range.end) continue;
        const from = Math.max(0, range.start - slot.start);
        const to = Math.min(slot.length, range.end - slot.start);
        const made = wrapInline(session.model, slot.element, from, to, 'hyperlink', (wrapper) => {
          pointAt(session, slot, wrapper, url);
          return wrapper;
        });
        if (made === undefined) continue;
        styleRuns(made, true);
        changed = true;
      }
      return changed;
    });
  },
};

const unlinkSpec: AreaSpec<Record<string, never>> = {
  id: 'docier.command.format.removeLink',
  label: 'Remove link',
  category: 'format',
  permissions: ['format'],
  enabledIn: (host) => linksIn(host.session, rangeAsDocRange(host.selection)).length > 0,
  reason: () => NO_LINK,
  run: (host) =>
    writingAt(host, () => {
      const links = linksIn(host.session, rangeAsDocRange(host.selection));
      unlink(host.session, links);
      return links.length > 0;
    }),
};

export const linkCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<LinkArgs>(host, linkSpec),
  areaCommand<Record<string, never>>(host, unlinkSpec),
];
