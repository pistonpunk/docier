import type { XmlElement, XmlNode } from './nodes.js';
import { cloneNode } from './tree.js';

export interface Shadow {
  readonly node: XmlElement;
  readonly id: number;
}

const sameAttributes = (left: XmlElement, right: XmlElement): boolean => {
  const first = left.attributes;
  const second = right.attributes;
  if (first.length !== second.length) return false;
  for (let index = 0; index < first.length; index += 1) {
    const a = first[index];
    const b = second[index];
    if (a === undefined || b === undefined) return false;
    if (a.value !== b.value || a.localName !== b.localName || a.prefix !== b.prefix) return false;
  }
  return true;
};

export const sameNode = (left: XmlNode, right: XmlNode): boolean => {
  if (left === right) return true;
  if (left.kind === 'element') {
    if (right.kind !== 'element') return false;
    if (left.localName !== right.localName || left.prefix !== right.prefix) return false;
    if (left.uri !== right.uri) return false;
    if (left.namespaceBindings.length !== right.namespaceBindings.length) return false;
    if (!sameAttributes(left, right)) return false;
    const first = left.children;
    const second = right.children;
    if (first.length !== second.length) return false;
    for (let index = 0; index < first.length; index += 1) {
      const a = first[index];
      const b = second[index];
      if (a === undefined || b === undefined || !sameNode(a, b)) return false;
    }
    return true;
  }
  if (left.kind === 'processingInstruction') {
    return (
      right.kind === 'processingInstruction' &&
      left.target === right.target &&
      left.data === right.data
    );
  }
  return right.kind === left.kind && (right as { readonly value: string }).value === left.value;
};

let issued = 0;

const nextShadowId = (): number => {
  issued += 1;
  return issued;
};

export class ShadowStore {
  private readonly shadows = new WeakMap<XmlElement, Shadow>();
  private readonly issued = new WeakMap<XmlElement, number>();

  private compared: Set<XmlElement> | undefined;

  withoutEdits<T>(read: () => T): T {
    const outer = this.compared;
    this.compared = outer ?? new Set();
    try {
      return read();
    } finally {
      this.compared = outer;
    }
  }

  of(live: XmlElement): Shadow {
    const known = this.shadows.get(live);
    if (known !== undefined && this.compared?.has(live) === true) return known;
    this.compared?.add(live);
    if (known !== undefined && sameNode(known.node, live)) return known;
    const created: Shadow = { node: cloneNode(live) as XmlElement, id: nextShadowId() };
    this.shadows.set(live, created);
    this.issued.set(created.node, created.id);
    return created;
  }

  peek(live: XmlElement): Shadow | undefined {
    return this.shadows.get(live);
  }

  adopt(live: XmlElement, node: XmlElement): void {
    const id = this.issued.get(node) ?? nextShadowId();
    this.shadows.set(live, { node, id });
  }

  idOf(live: XmlElement | undefined): number {
    return live === undefined ? 0 : this.of(live).id;
  }
}
