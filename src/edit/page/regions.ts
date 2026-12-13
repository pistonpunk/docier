import type { HeaderFooterRegionKind, PageFragment } from '../../layout/index.js';
import type { HeaderFooterKind, Story } from '../../model/index.js';
import { childElements, createWElement, isWElement } from '../../model/index.js';
import { RELATIONSHIP_TYPES } from '../../ooxml/namespaces.js';
import { createDeclaration, createDocument } from '../../ooxml/xml/index.js';
import type { XmlElement } from '../../ooxml/xml/index.js';
import { cloneNode } from '../../ooxml/xml/tree.js';
import type { EditSelection } from '../selection.js';
import type { EditSession } from '../session.js';
import { sectionsOf } from './section-model.js';
import { pageAt, sectionIndexAt } from './sections.js';

export interface RegionSlot {
  readonly kind: HeaderFooterRegionKind;
  readonly variant: HeaderFooterKind;
  readonly section: number;
}

export interface RegionOwner {
  readonly section: number;
  readonly relationshipId: string;
  readonly story: Story;
}

const isFirstOfSection = (session: EditSession, page: PageFragment): boolean =>
  session.layout.pages.find((entry) => entry.section === page.section)?.index === page.index;

export const variantOfPage = (session: EditSession, page: PageFragment): HeaderFooterKind => {
  const section = sectionsOf(session.model)[page.section]?.properties;
  if (section?.titlePage === true && isFirstOfSection(session, page)) return 'first';
  const alternate = session.model.settings?.evenAndOddHeaders === true;
  return alternate && page.kind === 'even' ? 'even' : 'default';
};

export const slotOfPage = (
  session: EditSession,
  page: PageFragment,
  kind: HeaderFooterRegionKind,
): RegionSlot => ({ kind, variant: variantOfPage(session, page), section: page.section });

const storyFor = (session: EditSession, relationshipId: string): Story | undefined => {
  const part = session.model.relationshipTarget(relationshipId);
  return session.model.stories().find((story) => story.partName === part && story.isHeaderFooter);
};

export const ownerOf = (session: EditSession, slot: RegionSlot): RegionOwner | undefined => {
  const sections = sectionsOf(session.model);
  for (let section = slot.section; section >= 0; section -= 1) {
    const reference = sections[section]?.properties.reference(slot.kind, slot.variant);
    const relationshipId = reference?.relationshipId;
    if (relationshipId === undefined) continue;
    const story = storyFor(session, relationshipId);
    return story === undefined ? undefined : { section, relationshipId, story };
  }
  return undefined;
};

const emptyRoot = (session: EditSession, kind: HeaderFooterRegionKind): XmlElement => {
  const root = createWElement(session.model.body().element, kind === 'header' ? 'hdr' : 'ftr');
  root.parent = undefined;
  root.selfClosing = false;
  const paragraph = createWElement(root, 'p');
  paragraph.parent = root;
  root.children.push(paragraph);
  return root;
};

const addPart = (
  session: EditSession,
  slot: RegionSlot,
  root: XmlElement,
  source?: string | undefined,
): Story => {
  const { model } = session;
  const pkg = model.package;
  const partName = pkg.allocateName(slot.kind, { extension: 'xml' });
  const document = createDocument(createDeclaration());
  root.parent = undefined;
  document.children.push(root);
  pkg.createDocumentPart(partName, document, { role: slot.kind });
  if (source !== undefined) {
    for (const { id, type, target, targetMode } of pkg.getRelationships(source)) {
      pkg.addRelationship(partName, { id, type, target, targetMode });
    }
  }
  const relationship = pkg.addRelationship(pkg.mainDocumentPartName, {
    type: RELATIONSHIP_TYPES[slot.kind] ?? '',
    target: partName.replace(/^word\//, ''),
    targetMode: 'Internal',
  });
  sectionsOf(model)[slot.section]?.properties.setReference(slot.kind, slot.variant, relationship.id);
  return model.adoptStory(slot.kind, partName, root);
};

const bodyChanged = (session: EditSession): void => {
  const body = session.model.body();
  session.model.context.forgetSubtree(body.element);
  session.touched(body.id);
};

const hasParagraph = (element: XmlElement): boolean =>
  childElements(element).some((child) => isWElement(child, 'p') || hasParagraph(child));

export const needsWriting = (session: EditSession, slot: RegionSlot): boolean => {
  const owner = ownerOf(session, slot);
  return owner === undefined || !hasParagraph(owner.story.element);
};

export const ensureRegion = (session: EditSession, slot: RegionSlot): Story => {
  const owner = ownerOf(session, slot);
  if (owner === undefined) {
    let made: Story | undefined;
    session.changeRegions(() => {
      made = addPart(session, { ...slot, section: 0 }, emptyRoot(session, slot.kind));
    });
    bodyChanged(session);
    session.relayout();
    return made as Story;
  }
  const { element, id } = owner.story;
  if (!hasParagraph(element)) {
    session.changeRegions(() => {
      const paragraph = createWElement(element, 'p');
      paragraph.parent = element;
      element.children.push(paragraph);
      element.selfClosing = false;
    });
    session.model.context.forgetSubtree(element);
    session.touched(id);
    session.relayout();
  }
  return owner.story;
};

const referenced = (session: EditSession, kind: HeaderFooterRegionKind): ReadonlySet<string> =>
  new Set(
    sectionsOf(session.model).flatMap((section) =>
      section.properties
        .references(kind)
        .flatMap((reference) =>
          reference.relationshipId === undefined
            ? []
            : [session.model.relationshipTarget(reference.relationshipId) ?? ''],
        ),
    ),
  );

const dropUnused = (session: EditSession, kind: HeaderFooterRegionKind): void => {
  const used = referenced(session, kind);
  for (const story of session.model.stories()) {
    if (story.kind !== kind || used.has(story.partName)) continue;
    session.model.dropStory(story.partName);
    session.model.package.removePart(story.partName);
  }
};

export const removeRegions = (session: EditSession, kind: HeaderFooterRegionKind): boolean => {
  if (referenced(session, kind).size === 0) return false;
  session.changeRegions(() => {
    for (const { properties } of sectionsOf(session.model)) {
      for (const reference of properties.references(kind)) {
        properties.removeReference(kind, reference.kind);
      }
    }
    dropUnused(session, kind);
  });
  bodyChanged(session);
  session.relayout();
  return true;
};

export const isLinked = (session: EditSession, slot: RegionSlot): boolean => {
  if (slot.section === 0) return false;
  return (
    sectionsOf(session.model)[slot.section]?.properties.reference(slot.kind, slot.variant) ===
    undefined
  );
};

export const linkRegion = (session: EditSession, slot: RegionSlot, linked: boolean): boolean => {
  if (slot.section === 0 || isLinked(session, slot) === linked) return false;
  session.changeRegions(() => {
    if (linked) {
      sectionsOf(session.model)[slot.section]?.properties.removeReference(slot.kind, slot.variant);
      dropUnused(session, slot.kind);
      return;
    }
    const owner = ownerOf(session, slot);
    const root =
      owner === undefined
        ? emptyRoot(session, slot.kind)
        : (cloneNode(owner.story.element) as XmlElement);
    addPart(session, slot, root, owner?.story.partName);
  });
  bodyChanged(session);
  session.relayout();
  return true;
};

export const usedSlots = (
  session: EditSession,
  kind: HeaderFooterRegionKind,
): readonly RegionSlot[] => {
  const alternate = session.model.settings?.evenAndOddHeaders === true;
  return sectionsOf(session.model).flatMap(({ index, properties }) => [
    { kind, variant: 'default' as const, section: index },
    ...(properties.titlePage === true ? [{ kind, variant: 'first' as const, section: index }] : []),
    ...(alternate ? [{ kind, variant: 'even' as const, section: index }] : []),
  ]);
};

export interface RegionState {
  readonly kind: HeaderFooterRegionKind;
  readonly variant: HeaderFooterKind;
  readonly section: number;
  readonly page: number;
  readonly linked: boolean;
}

export const regionStateOf = (
  session: EditSession,
  selection: EditSelection,
): RegionState | undefined => {
  const story = session.index.storyAt(selection.focus);
  if (story?.kind !== 'header' && story?.kind !== 'footer') return undefined;
  const page = pageAt(session, selection);
  if (page === undefined) return undefined;
  const slot = slotOfPage(session, page, story.kind);
  return { ...slot, page: page.index, linked: isLinked(session, slot) };
};

export const regionSlotAt = (
  session: EditSession,
  selection: EditSelection,
  kind: HeaderFooterRegionKind,
): RegionSlot => {
  const page = pageAt(session, selection);
  if (page !== undefined) return slotOfPage(session, page, kind);
  return { kind, variant: 'default', section: sectionIndexAt(session, selection) };
};
