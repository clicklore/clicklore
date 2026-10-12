import { describe, expect, it } from 'vitest';
import { humanize, VoiceFilter } from './voice';

describe('humanize', () => {
  it('turns em dashes in prose into commas', () => {
    expect(humanize('Jane was the most active — 139 of 301 events.')).toBe(
      'Jane was the most active, 139 of 301 events.',
    );
    expect(humanize('Export CSV—the broken one—gets dead clicks.')).toBe(
      'Export CSV, the broken one, gets dead clicks.',
    );
    expect(humanize('Signups are up – mostly from /pricing.')).toBe(
      'Signups are up, mostly from /pricing.',
    );
  });

  it('keeps ranges, hyphens and table placeholders sensible', () => {
    expect(humanize('9 visitors with 10–12 events each, sign-up flow')).toBe(
      '9 visitors with 10–12 events each, sign-up flow',
    );
    expect(humanize('| Jane | — | 3 |\n| Omar |—| — |')).toBe('| Jane | - | 3 |\n| Omar |-| - |');
  });

  it('never leaves a dangling comma', () => {
    expect(humanize('Nothing else stood out —.')).toBe('Nothing else stood out.');
    expect(humanize('Only Jane hit friction —\nnobody else did.')).toBe(
      'Only Jane hit friction\nnobody else did.',
    );
    expect(humanize('— and that is all')).toBe('and that is all');
  });
});

describe('VoiceFilter', () => {
  const samples = [
    'Jane was the most active — 139 of 301 events — and the only one with friction.',
    '| Person | Friction |\n|---|---|\n| Jane | 27 |\n| Omar | — |\n',
    'Ranges like 10–12 stay. Dashes—like this—go.',
  ];

  it('produces exactly humanize(full text) however the stream is chunked', () => {
    for (const text of samples) {
      for (const size of [1, 2, 3, 7]) {
        const filter = new VoiceFilter();
        let out = '';
        for (let i = 0; i < text.length; i += size) out += filter.push(text.slice(i, i + size));
        out += filter.flush();
        expect(out, `chunk ${size}`).toBe(humanize(text));
      }
    }
  });

  it('holds back only a trailing dash or space', () => {
    const filter = new VoiceFilter();
    expect(filter.push('Jane was busy ')).toBe('Jane was busy');
    expect(filter.push('— ')).toBe('');
    expect(filter.push('139 events')).toBe(', 139 events');
  });
});
