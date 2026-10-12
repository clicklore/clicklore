import { describe, expect, it } from 'vitest';
import {
  cyrb53,
  elementId,
  formatAnnotation,
  identityKey,
  parseAnnotation,
  parseElementId,
} from './identity';

describe('annotation format', () => {
  it('round-trips', () => {
    const a = { interactive: true, component: 'FindingCard', source: 'src/review/Card.tsx:42' };
    expect(formatAnnotation(a)).toBe('*FindingCard src/review/Card.tsx:42');
    expect(parseAnnotation(formatAnnotation(a))).toEqual(a);
    expect(parseAnnotation('Nav src/nav.tsx:3')).toEqual({
      interactive: false,
      component: 'Nav',
      source: 'src/nav.tsx:3',
    });
  });

  it('rejects malformed values', () => {
    expect(parseAnnotation('')).toBeNull();
    expect(parseAnnotation(null)).toBeNull();
    expect(parseAnnotation('NoSource')).toBeNull();
    expect(parseAnnotation('Trailing ')).toBeNull();
    expect(parseAnnotation(' leading')).toBeNull();
  });
});

describe('identity', () => {
  const base = {
    kind: 'button' as const,
    route: '/settings',
    label: 'Save',
    selector: 'form>button',
  };

  it('prefers track over source over fallback', () => {
    expect(identityKey({ ...base, track: 'save', source: 'a.tsx:1' })).toBe('t|save');
    expect(identityKey({ ...base, source: 'a.tsx:1' })).toBe('s|a.tsx:1|button');
    expect(identityKey(base)).toBe('f|/settings|button|Save|form>button');
  });

  it('ignores label and route for annotated elements', () => {
    const a = elementId({ ...base, source: 'a.tsx:1' });
    const b = elementId({ ...base, source: 'a.tsx:1', label: 'Other', route: '/x' });
    expect(a).toBe(b);
  });

  it('produces parseable base36 ids within the safe integer range', () => {
    for (const s of ['', 'a', 'button', 'x'.repeat(5000)]) {
      const n = cyrb53(s);
      expect(Number.isSafeInteger(n)).toBe(true);
      expect(parseElementId(n.toString(36))).toBe(n);
    }
  });

  it('rejects invalid ids', () => {
    expect(parseElementId('')).toBeNull();
    expect(parseElementId('ABC')).toBeNull();
    expect(parseElementId('zzzzzzzzzzzz')).toBeNull();
    expect(parseElementId('1;drop')).toBeNull();
  });
});
