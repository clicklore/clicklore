/**
 * Element resolution and description: which element did the user interact with, what kind of
 * element is it, what is it called, and what is its stable identity?
 */

import {
  ANNOTATION_ATTR,
  type ElementDef,
  type ElementKind,
  elementId,
  IGNORE_ATTR,
  LIMITS,
  MASK_ATTR,
  parseAnnotation,
} from '@clicklore/protocol';
import { routeTemplate } from './routes';
import { clean, truncate } from './text';

const INTERACTIVE_ROLES =
  'button,link,tab,menuitem,menuitemcheckbox,menuitemradio,checkbox,radio,switch,option,combobox,treeitem'.split(
    ',',
  );

export function interactiveSelector(trackAttr: string): string {
  return [
    'a[href]',
    'button',
    'input:not([type=hidden])',
    'select',
    'textarea',
    'summary',
    '[contenteditable=""]',
    '[contenteditable=true]',
    `[${trackAttr}]`,
    `[${ANNOTATION_ATTR}^="*"]`,
    ...INTERACTIVE_ROLES.map((r) => `[role=${r}]`),
  ].join(',');
}

const ROLE_KIND: Readonly<Record<string, ElementKind>> = {
  button: 'button',
  link: 'link',
  tab: 'tab',
  menuitem: 'menuitem',
  menuitemcheckbox: 'menuitem',
  menuitemradio: 'menuitem',
  checkbox: 'checkbox',
  radio: 'radio',
  switch: 'switch',
  option: 'option',
  combobox: 'select',
};

const INPUT_KIND: Readonly<Record<string, ElementKind>> = {
  checkbox: 'checkbox',
  radio: 'radio',
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
};

/**
 * Elements that only look clickable (`cursor: pointer`, e.g. a styled span or a `div` with a React
 * onClick and no annotation). They act as buttons, so they are named and classified like buttons.
 */
const pointerTargets = new WeakSet<Element>();

export function kindOf(el: Element): ElementKind {
  const role = el.getAttribute('role');
  if (role && ROLE_KIND[role]) return ROLE_KIND[role];
  if (pointerTargets.has(el)) return 'button';
  switch (el.localName) {
    case 'a':
      return 'link';
    case 'button':
    case 'summary':
      return 'button';
    case 'select':
      return 'select';
    case 'textarea':
      return 'textarea';
    case 'form':
      return 'form';
    case 'input':
      return INPUT_KIND[(el as HTMLInputElement).type] ?? 'input';
    default:
      return 'other';
  }
}

/** Kinds whose visible text names the control (as opposed to fields, whose text is user data). */
const TEXT_LABELLED: ReadonlySet<ElementKind> = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'option',
  'checkbox',
  'radio',
  'switch',
]);

const MAX_CAPTION_SOURCE = 200;
const MAX_SHORT_CAPTION = 32;

function textOf(el: Element | null | undefined): string {
  return el?.textContent ?? '';
}

export function labelledBy(el: Element): string {
  const ids = el.getAttribute('aria-labelledby');
  if (!ids) return '';
  const doc = el.ownerDocument;
  return ids
    .split(/\s+/)
    .map((id) => textOf(doc.getElementById(id)))
    .join(' ');
}

function fieldLabel(el: Element): string {
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) return textOf(labels[0]);
  return el.getAttribute('placeholder') || el.getAttribute('name') || '';
}

function iconLabel(el: Element): string {
  const img = el.querySelector('img[alt],svg[aria-label],svg title,[aria-label]');
  if (!img) return '';
  return img.getAttribute('alt') || img.getAttribute('aria-label') || textOf(img);
}

/** Approximates the accessible name without layout-dependent APIs (no innerText). */
export function rawLabel(el: Element, kind: ElementKind): string {
  const aria = el.getAttribute('aria-label') || labelledBy(el);
  if (aria) return aria;
  // Rich-text editors are fields: their text is what the user typed.
  if ((el as HTMLElement).isContentEditable || el.getAttribute('role') === 'textbox') {
    return el.getAttribute('aria-placeholder') || '';
  }
  if (kind === 'input' || kind === 'textarea' || kind === 'select') return fieldLabel(el);
  if (el.localName === 'input') {
    const input = el as HTMLInputElement;
    // Button-like inputs show their value as caption; other inputs' values are user data.
    if (kind === 'button') return input.value || input.alt || '';
    return fieldLabel(el);
  }
  if (kind === 'form') return el.getAttribute('name') || el.id || '';
  if (TEXT_LABELLED.has(kind) && !pointerTargets.has(el)) {
    const text = textOf(el);
    if (text.trim() && text.length <= MAX_CAPTION_SOURCE) return text;
    return iconLabel(el) || el.getAttribute('title') || '';
  }
  const title = el.getAttribute('title');
  if (title) return title;
  // A short text-only element can be a caption. Do not concatenate a card or row's contents.
  if (!el.childElementCount && (pointerTargets.has(el) || el.hasAttribute(ANNOTATION_ATTR))) {
    const caption = textOf(el).trim();
    if (caption.length <= MAX_SHORT_CAPTION) return caption;
  }
  return '';
}

const UNSTABLE_ID =
  /\d{3,}|^:|:r[0-9a-z]+:|^radix-|^headlessui-|^react-aria|^mui-|^ember\d|^[a-f0-9-]{16,}$/i;
const TEST_ATTRS = ['data-testid', 'data-test', 'data-cy', 'data-qa'];
const MAX_SELECTOR_VALUE = 40;

/** A test id or name worth putting in a selector: not generated, cut to a bounded length. */
function stableValue(value: string | null): string | null {
  return value && !UNSTABLE_ID.test(value) ? truncate(value, MAX_SELECTOR_VALUE) : null;
}

/** Short selector built only from attributes that survive restyling and re-renders. */
export function stableSelector(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  for (let depth = 0; cur && depth < 4 && cur.localName !== 'body'; depth++) {
    let part = cur.localName;
    if (cur.id && cur.id.length < MAX_SELECTOR_VALUE && !UNSTABLE_ID.test(cur.id)) {
      parts.unshift(`${part}#${cur.id}`);
      break;
    }
    const testAttr = TEST_ATTRS.find((a) => stableValue(cur!.getAttribute(a)));
    if (testAttr) {
      parts.unshift(`${part}[${testAttr}="${stableValue(cur.getAttribute(testAttr))}"]`);
      break;
    }
    const name = stableValue(cur.getAttribute('name'));
    if (name) part += `[name="${name}"]`;
    else if (cur.localName === 'input') part += `[type=${(cur as HTMLInputElement).type}]`;
    parts.unshift(part);
    cur = cur.parentElement;
  }
  return parts.join('>');
}

function hrefPath(el: Element): string | undefined {
  const href = el.getAttribute('href');
  if (!href || href.startsWith('#') || href.startsWith('javascript:')) return undefined;
  try {
    const url = new URL(href, el.ownerDocument.baseURI);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol;
    const path = routeTemplate(url.pathname);
    return url.origin === el.ownerDocument.location?.origin ? path : `${url.host}${path}`;
  } catch {
    return undefined;
  }
}

/**
 * App chrome (navigation, header, sidebar, footer) renders the same controls on every route, so
 * their fallback identity must not include the route, or one menu button becomes N elements.
 */
const CHROME =
  'nav,header,aside,footer,[role=navigation],[role=banner],[role=complementary],[role=contentinfo]';
/** Route placeholder used in fallback identities of chrome elements. */
export const ANY_ROUTE = '*';

export interface DescribeOptions {
  route: string;
  trackAttr: string;
  maskAllText: boolean;
}

/** The element's current caption, cleaned and redacted; empty when masked. */
export function labelOf(el: Element, kind: ElementKind, maskAllText: boolean): string {
  if (maskAllText || isMasked(el)) return '';
  return clean(rawLabel(el, kind), LIMITS.maxLabelLength);
}

/** Builds the element definition (and its stable id) for any element. */
export function describe(el: Element, opts: DescribeOptions): ElementDef {
  const kind = kindOf(el);
  const annotation = parseAnnotation(el.getAttribute(ANNOTATION_ATTR));
  const track = el.getAttribute(opts.trackAttr) || undefined;
  const label = labelOf(el, kind, opts.maskAllText);
  const selector = annotation || track ? undefined : stableSelector(el);
  const route = selector && el.closest(CHROME) ? ANY_ROUTE : opts.route;
  const def: ElementDef = {
    id: elementId({
      kind,
      track,
      source: annotation?.source,
      component: annotation?.component,
      signature: annotation?.signature,
      route,
      label,
      selector,
    }),
    k: kind,
    tag: el.localName,
  };
  if (label) def.l = label;
  if (track) def.tr = truncate(track, LIMITS.maxNameLength);
  if (annotation) {
    def.c = annotation.component;
    def.s = annotation.source;
  }
  if (selector) def.sel = selector;
  const h = kind === 'link' ? hrefPath(el) : undefined;
  if (h) def.h = h;
  return def;
}

function hasAncestor(el: Element, selector: string): boolean {
  for (let cur: Element | undefined = el; cur; cur = (cur.getRootNode() as ShadowRoot).host) {
    if (cur.closest(selector)) return true;
  }
  return false;
}

export const isIgnored = (el: Element): boolean => hasAncestor(el, `[${IGNORE_ATTR}]`);
export const isMasked = (el: Element): boolean => hasAncestor(el, `[${MASK_ATTR}]`);

/**
 * Finds the element a user meant to interact with: the nearest interactive element on the event
 * path, falling back to a `cursor: pointer` ancestor (catches `div onClick` without annotations).
 * Null for clicks on a label with a control: the browser follows them with a click on the
 * control, and that one is the interaction.
 */
export function resolveTarget(path: readonly EventTarget[], interactive: string): Element | null {
  let firstElement: Element | null = null;
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    if (node.localName === 'body' || node.localName === 'html') break;
    if (!firstElement && isIgnored(node)) return null;
    if (node.localName === 'label' && (node as HTMLLabelElement).control) return null;
    firstElement ??= node;
    if (node.matches(interactive)) return node;
  }
  if (!firstElement) return null;
  let cur: Element | null = firstElement;
  for (let depth = 0; cur && depth < 4 && cur.localName !== 'body'; depth++) {
    if (getComputedStyle(cur).cursor === 'pointer') {
      pointerTargets.add(cur);
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

/** Nearest element worth naming for passive interactions (copy): annotated, tracked or any. */
export function contextElement(node: Node | null, trackAttr: string): Element | null {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  if (!el || isIgnored(el)) return null;
  return el.closest(`[${ANNOTATION_ATTR}],[${trackAttr}]`) ?? el;
}
