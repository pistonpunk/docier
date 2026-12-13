export type Child = Node | string | undefined | false;

type Handler = (event: never) => void;

export interface Props {
  readonly class?: string | undefined;
  readonly text?: string | undefined;
  readonly style?: Readonly<Record<string, string>> | undefined;
  readonly on?: Readonly<Record<string, Handler>> | undefined;
  readonly [attribute: string]: unknown;
}

const RESERVED: ReadonlySet<string> = new Set(['class', 'text', 'style', 'on']);

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.style ?? {})) node.style.setProperty(name, value);
  for (const [name, value] of Object.entries(props)) {
    if (RESERVED.has(name) || value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const [type, handler] of Object.entries(props.on ?? {})) {
    node.addEventListener(type, handler as unknown as EventListener);
  }
  for (const child of children) if (child !== undefined && child !== false) node.append(child);
  return node;
};

export const setText = (node: Node, text: string): void => {
  if (node.textContent !== text) node.textContent = text;
};

export const toggleAttribute = (node: Element, name: string, on: boolean): void => {
  if (node.hasAttribute(name) !== on) node.toggleAttribute(name, on);
};

export const setPressed = (node: Element, on: boolean): void => {
  const value = String(on);
  if (node.getAttribute('aria-pressed') !== value) node.setAttribute('aria-pressed', value);
};

const FOCUSABLE =
  'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export const focusable = (root: Element): readonly HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);

export const raise = (host: HTMLElement, element: HTMLElement): void => {
  element.setAttribute('popover', 'manual');
  host.append(element);
  (element as Partial<HTMLElement>).showPopover?.call(element);
};

export const watchSize = (node: Element, changed: () => void): (() => void) => {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(changed);
  observer.observe(node);
  return () => observer.disconnect();
};
