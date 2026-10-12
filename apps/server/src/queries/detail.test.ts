import { describe, expect, it } from 'vitest';
import { type DetailFields, eventDetail, issueDetail } from './detail';

const base = { message: '', status: 0, duration_ms: 0, count: 0 };
const detail = (fields: Partial<DetailFields> & Pick<DetailFields, 'type'>) =>
  eventDetail({ ...base, ...fields });

describe('eventDetail', () => {
  it('describes what happened', () => {
    expect(detail({ type: 'failed_action', status: 500, message: 'POST /api/upgrade' })).toBe(
      'HTTP 500 · POST /api/upgrade',
    );
    expect(detail({ type: 'failed_action', status: 0 })).toBe('Network error');
    expect(detail({ type: 'field_value', value: 'relaunch' })).toBe('relaunch');
    expect(detail({ type: 'slow_interaction', duration_ms: 712 })).toBe('712 ms to respond');
    expect(detail({ type: 'custom', name: 'project_created' })).toBe('project_created');
    expect(detail({ type: 'rage_click', count: 4 })).toBe('4 rapid clicks');
    expect(detail({ type: 'page_leave', duration_ms: 12_400, scroll_depth: 70 })).toBe(
      '12s on page · 70% scrolled',
    );
    expect(detail({ type: 'form_abandon', count: 1 })).toBe('1 field filled, not submitted');
    expect(detail({ type: 'pageview', props: { title: 'Billing' } })).toBe('Billing');
    expect(detail({ type: 'session_start', props: { referrer: 'google.com' } })).toBe(
      'from google.com',
    );
    expect(detail({ type: 'click' })).toBeNull();
    expect(detail({ type: 'pageview', props: { title: '' } })).toBeNull();
  });
});

describe('issueDetail', () => {
  const issue = { lastMessage: '', lastStatus: 0, avgBurst: 0, p75DurationMs: 0 };
  it('summarises many events of one kind', () => {
    expect(issueDetail({ ...issue, type: 'rage_click', avgBurst: 4.6 })).toBe(
      '5 clicks per burst on average',
    );
    expect(issueDetail({ ...issue, type: 'slow_interaction', p75DurationMs: 900 })).toBe(
      'p75 response 900 ms',
    );
    expect(
      issueDetail({ ...issue, type: 'failed_action', lastStatus: 502, lastMessage: 'GET /x' }),
    ).toBe('HTTP 502 · GET /x');
    expect(issueDetail({ ...issue, type: 'dead_click' })).toBeNull();
  });
});
