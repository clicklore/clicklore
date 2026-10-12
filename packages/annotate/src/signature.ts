import { cyrb53 } from '@clicklore/protocol';

/**
 * Attributes whose value says which element this is (where it goes, what it binds or submits).
 * Their source text joins the signature like a handler's does, so sibling links or fields with
 * different targets stay apart without falling back to their order.
 */
const KEY_ATTRIBUTES = new Set([
  'key',
  'id',
  'name',
  'type',
  'role',
  'value',
  'href',
  'to',
  'data-testid',
]);

export function isKeyAttribute(name: string): boolean {
  return KEY_ATTRIBUTES.has(name);
}

/** An attribute in a signature: its name, plus its source text for handlers and key attributes. */
export type SignatureAttribute = readonly [name: string, value: string | undefined];

/**
 * Structural description of an element: tag + sorted attribute names + the source text of handlers
 * and key attributes, whitespace removed so reformatting doesn't count. Line numbers, children and
 * text content are left out, so moving code keeps it and list items rendered from one node share it.
 */
export function elementShape(tag: string, attributes: readonly SignatureAttribute[]): string {
  const parts = attributes.map(([name, value]) =>
    value === undefined ? name : `${name}=${value.replace(/\s+/g, '')}`,
  );
  return [tag, ...parts.sort()].join(' ');
}

/**
 * Hands out signatures for one file in source order. Elements of the same component with the same
 * shape are told apart by an ordinal: the first keeps the plain hash and repeats hash `shape#1`,
 * `shape#2`…, so adding a duplicate below an element doesn't change the element's id.
 */
export class Signatures {
  private readonly seen = new Map<string, number>();

  next(component: string, shape: string): string {
    const key = `${component}\u0000${shape}`;
    const ordinal = this.seen.get(key) ?? 0;
    this.seen.set(key, ordinal + 1);
    return cyrb53(ordinal ? `${shape}#${ordinal}` : shape).toString(36);
  }
}
