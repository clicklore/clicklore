import type { EventType } from '@clicklore/protocol';
import { EVENT_TYPE_BY_CODE } from '@clicklore/protocol';
import { describe, expect, it } from 'vitest';
import { nameFromTraits } from './directory';
import { actionPhrase, categoryOf, type LiveRow, liveEventId, toLiveEvent } from './events';

function live(type: EventType, overrides: Partial<LiveRow> = {}): LiveRow {
  return {
    ts: '2026-10-10 12:00:00.123',
    type,
    session_id: 's1',
    anon_id: 'a1',
    user_id: '',
    route: '/billing',
    path: '/billing',
    element_id: 0,
    label: '',
    name: '',
    message: '',
    value: '',
    duration_ms: 0,
    count: 0,
    status: 0,
    scroll_depth: 0,
    props: {},
    ...overrides,
  };
}

const element = {
  id: '1a',
  kind: 'button' as const,
  tag: 'button',
  label: 'Upgrade to Pro',
  track: null,
  component: 'PlanCard',
  source: 'src/pages/Billing.tsx:34',
  selector: null,
  href: null,
};

describe('categoryOf', () => {
  it('assigns every event type, and streams everything except impressions', () => {
    const types = Object.values(EVENT_TYPE_BY_CODE);
    for (const type of types) {
      if (type === 'impressions') expect(categoryOf(type)).toBeNull();
      else expect(categoryOf(type)).not.toBeNull();
    }
    expect(categoryOf('field_value')).toBe('input');
    expect(categoryOf('slow_interaction')).toBe('friction');
    expect(categoryOf('quick_back')).toBe('navigation');
    expect(categoryOf('identify')).toBe('session');
  });
});

describe('toLiveEvent', () => {
  it('builds the contract shape with a stable id', () => {
    const r = live('click', { user_id: 'jane', element_id: 46, label: 'Upgrade now' });
    const e = toLiveEvent(r, element, 'Jane Cooper');
    expect(e).toMatchObject({
      ts: '2026-10-10T12:00:00.123Z',
      type: 'click',
      category: 'interaction',
      personId: 'jane',
      userId: 'jane',
      personName: 'Jane Cooper',
      element,
      label: 'Upgrade now',
    });
    expect(e?.id).toBe(liveEventId({ ...r }));
    expect(liveEventId(live('click', { label: 'other' }))).not.toBe(e?.id);
    expect(toLiveEvent(live('impressions'), null, null)).toBeNull();
    expect(toLiveEvent(live('pageview'), null, null)?.personId).toBe('a1');
  });
});

describe('actionPhrase', () => {
  it('reads like an activity line', () => {
    const base = { route: '/billing', label: null, detail: null };
    expect(actionPhrase({ ...base, type: 'click', element })).toBe('clicked Upgrade to Pro');
    expect(actionPhrase({ ...base, type: 'rage_click', element, label: 'Upgrade' })).toBe(
      'rage-clicked Upgrade',
    );
    expect(actionPhrase({ ...base, type: 'pageview', element: null })).toBe('opened /billing');
    expect(actionPhrase({ ...base, type: 'identify', element: null })).toBe('signed in');
  });
});

describe('nameFromTraits', () => {
  it('prefers name, then email', () => {
    expect(nameFromTraits('{"name":"Jane","email":"j@a.io"}')).toBe('Jane');
    expect(nameFromTraits('{"email":"j@a.io"}')).toBe('j@a.io');
    expect(nameFromTraits('{"plan":"pro"}')).toBeNull();
    expect(nameFromTraits('not json')).toBeNull();
  });
});
