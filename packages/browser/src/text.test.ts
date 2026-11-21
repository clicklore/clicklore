import { describe, expect, it } from 'vitest';
import { clean, redact, redactPersonal, truncate } from './text';

describe('clean', () => {
  it('collapses whitespace and truncates', () => {
    expect(clean('  Save \n  changes ', 80)).toBe('Save changes');
    expect(clean('a'.repeat(100), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(clean(null, 10)).toBe('');
    expect(clean('   ', 10)).toBe('');
  });

  it('redacts personal and secret-looking values', () => {
    expect(redact('Invite jane.doe@acme.io now')).toBe('Invite [email] now');
    expect(redact('id 3f2b8c1e-2a4d-4c6b-9e1f-0a1b2c3d4e5f')).toBe('id [id]');
    expect(redact('token sk_live_51H8xY2eZvKYlo2C0aBcDeFgHiJ')).toBe('token [token]');
  });

  it.each([redact, redactPersonal])(
    'keeps dates and year ranges while redacting number formats',
    (redactor) => {
      expect(redactor('Q3 2024 - 2025 report')).toBe('Q3 2024 - 2025 report');
      expect(redactor('Released 2024-01-15')).toBe('Released 2024-01-15');
      expect(redactor('Order 4111 1111 1111 1111')).toBe('Order [number]');
      expect(redactor('Call +48 600 700 800')).toBe('Call [number]');
      expect(redactor('Call (212) 555-0100')).toBe('Call ([number]');
      expect(redactor('Customer 123456789')).toBe('Customer [number]');
      expect(redactor('Account 2024-01-15-1234')).toBe('Account [number]');
    },
  );

  it('keeps ordinary captions intact', () => {
    for (const s of [
      'Save changes',
      'Upgrade to Pro',
      'Page 2 of 10',
      'Q3 2026 report',
      'Export CSV',
    ]) {
      expect(redact(s)).toBe(s);
    }
  });
});

describe('redactPersonal', () => {
  it('redacts emails and long numbers but keeps ids (custom event props)', () => {
    expect(redactPersonal('jane.doe@acme.io paid with 4111 1111 1111 1111')).toBe(
      '[email] paid with [number]',
    );
    expect(redactPersonal('project 3f2b8c1e-2a4d-4c6b-9e1f-0a1b2c3d4e5f')).toBe(
      'project 3f2b8c1e-2a4d-4c6b-9e1f-0a1b2c3d4e5f',
    );
  });
});

describe('truncate', () => {
  it('never splits a surrogate pair or leaves a lone surrogate', () => {
    expect(truncate('ab😀cd', 3)).toBe('ab');
    expect(truncate('ab😀cd', 4)).toBe('ab😀');
    expect(truncate('x\ud83d y', 10)).toBe('x\ufffd y');
    expect(clean('😀'.repeat(50), 10)).toBe(`${'😀'.repeat(4)}…`);
  });
});
