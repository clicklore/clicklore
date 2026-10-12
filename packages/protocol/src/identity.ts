/**
 * Element identity: how an element in the DOM maps to a stable id.
 *
 * Priority (first match wins):
 *  1. explicit `data-track="name"`             -> `t|name`
 *  2. build-time annotation with a signature   -> `a|file|component|signature|kind`
 *     (annotations from builds before signatures: `s|file:line|kind`)
 *  3. fallback                                 -> `f|route|kind|label|selector`
 *
 * Annotated identities intentionally ignore the label: a button rendered from a list keeps
 * one identity no matter which item it belongs to. Label variants are tracked per event instead.
 * They also ignore the line number, so editing code above an element keeps its history; the
 * signature (computed by `@clicklore/annotate` from the element's tag and handlers) tells
 * elements of one component apart instead.
 */

import type { ElementKind } from './wire';

/** Attribute written by `@clicklore/annotate` at build time. */
export const ANNOTATION_ATTR = 'data-cl';
/** Explicit, developer-chosen element name. */
export const TRACK_ATTR = 'data-track';
/** Put on an element (or ancestor) to stop its text from being captured. */
export const MASK_ATTR = 'data-cl-mask';
/** Put on an element (or ancestor) to stop all capture inside it. */
export const IGNORE_ATTR = 'data-cl-ignore';
/** Put on a field (or ancestor) to capture its value even when `captureInputValues` is off. */
export const CAPTURE_ATTR = 'data-cl-capture';

export interface Annotation {
  /** the element (or the component usage) has an interaction handler such as onClick */
  interactive: boolean;
  component: string;
  /** `path/to/file.tsx:42`; the line is for display and is not part of the identity */
  source: string;
  /** structural signature within the component (base36); absent in older annotations */
  signature?: string | undefined;
}

/**
 * Annotation format: `[*]Component path/to/file.tsx:42 #signature`.
 * The leading `*` marks elements with interaction handlers (invisible in the DOM for React/Vue).
 */
export function formatAnnotation(a: Annotation): string {
  const signature = a.signature ? ` #${a.signature}` : '';
  return `${a.interactive ? '*' : ''}${a.component} ${a.source}${signature}`;
}

const SIGNATURE = /^[0-9a-z]{1,16}$/;

export function parseAnnotation(value: string | null | undefined): Annotation | null {
  if (!value) return null;
  const interactive = value.charCodeAt(0) === 42; /* '*' */
  let body = interactive ? value.slice(1) : value;
  let signature: string | undefined;
  const hash = body.lastIndexOf(' #');
  if (hash > 0 && SIGNATURE.test(body.slice(hash + 2))) {
    signature = body.slice(hash + 2);
    body = body.slice(0, hash);
  }
  const space = body.indexOf(' ');
  if (space <= 0 || space === body.length - 1) return null;
  return { interactive, component: body.slice(0, space), source: body.slice(space + 1), signature };
}

export interface IdentityInput {
  kind: ElementKind;
  track?: string | undefined;
  /** annotation source, `path/to/file.tsx:42` */
  source?: string | undefined;
  component?: string | undefined;
  signature?: string | undefined;
  route: string;
  label?: string | undefined;
  selector?: string | undefined;
}

export function identityKey(input: IdentityInput): string {
  if (input.track) return `t|${input.track}`;
  if (input.source && input.signature) {
    const file = input.source.replace(/:\d+$/, '');
    return `a|${file}|${input.component ?? ''}|${input.signature}|${input.kind}`;
  }
  if (input.source) return `s|${input.source}|${input.kind}`;
  return `f|${input.route}|${input.kind}|${input.label ?? ''}|${input.selector ?? ''}`;
}

export function elementId(input: IdentityInput): string {
  return cyrb53(identityKey(input)).toString(36);
}

/**
 * cyrb53: fast, well-distributed 53-bit string hash (public domain, bryc).
 * 53 bits keep ids exact as JS numbers; collision odds stay negligible at per-project scale.
 */
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const BASE36_ID = /^[0-9a-z]{1,11}$/;

/** Parses a wire element id; returns null for anything that is not a valid 53-bit base36 id. */
export function parseElementId(id: string): number | null {
  if (!BASE36_ID.test(id)) return null;
  const n = Number.parseInt(id, 36);
  return Number.isSafeInteger(n) ? n : null;
}
