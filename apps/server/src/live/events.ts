import { cyrb53, type EventType } from '@clicklore/protocol';
import type { ElementSummary, LiveCategory, LiveEvent } from '@clicklore/protocol/api';
import { chTimeToIso } from '../clickhouse/client';
import type { EventRow } from '../clickhouse/rows';

/**
 * The columns the live stream needs, shared by freshly ingested rows and rows read back from
 * ClickHouse, so both produce byte-identical `LiveEvent`s (and ids).
 */
export interface LiveRow {
  /** `YYYY-MM-DD hh:mm:ss.SSS` UTC, as stored */
  ts: string;
  type: EventType;
  session_id: string;
  anon_id: string;
  user_id: string;
  route: string;
  path: string;
  element_id: number;
  label: string;
  name: string;
  message: string;
  value: string;
  duration_ms: number;
  count: number;
  status: number;
  scroll_depth: number;
  props: Record<string, string>;
}

const CATEGORY: Readonly<Record<EventType, LiveCategory | null>> = {
  pageview: 'navigation',
  page_leave: 'navigation',
  quick_back: 'navigation',
  click: 'interaction',
  copy: 'interaction',
  custom: 'interaction',
  field_input: 'input',
  field_value: 'input',
  form_submit: 'input',
  form_abandon: 'input',
  rage_click: 'friction',
  dead_click: 'friction',
  error_click: 'friction',
  failed_action: 'friction',
  slow_interaction: 'friction',
  field_error: 'friction',
  error: 'error',
  session_start: 'session',
  identify: 'session',
  // Visibility bookkeeping, not an action: never streamed.
  impressions: null,
};

/** Stream category for an event type; null for types that are not streamed. */
export function categoryOf(type: EventType): LiveCategory | null {
  return CATEGORY[type];
}

/** Picks the live columns from an ingested row. */
export function toLiveRow(row: EventRow): LiveRow {
  return {
    ts: row.ts,
    type: row.type,
    session_id: row.session_id,
    anon_id: row.anon_id,
    user_id: row.user_id,
    route: row.route,
    path: row.path,
    element_id: row.element_id,
    label: row.label,
    name: row.name,
    message: row.message,
    value: row.value,
    duration_ms: row.duration_ms,
    count: row.count,
    status: row.status,
    scroll_depth: row.scroll_depth,
    props: row.props,
  };
}

/** Stable id: the same event read back from ClickHouse gets the same id as when it was streamed. */
export function liveEventId(r: LiveRow): string {
  const parts = [
    r.session_id,
    r.ts,
    r.type,
    r.element_id,
    r.label,
    r.message,
    r.value,
    r.name,
    r.count,
    r.duration_ms,
    r.route,
  ];
  return cyrb53(parts.join('\u0000')).toString(36);
}

/** Human detail for the feed: error message, failing request, duration, captured value… */
export function liveDetail(r: LiveRow): string | null {
  switch (r.type) {
    case 'pageview':
      return r.props.title || null;
    case 'page_leave':
      return `${Math.round(r.duration_ms / 1000)}s on page · ${r.scroll_depth}% scrolled`;
    case 'quick_back':
      return `left after ${(r.duration_ms / 1000).toFixed(1)}s`;
    case 'rage_click':
      return `${r.count} rapid clicks`;
    case 'error':
    case 'error_click':
      return r.message || null;
    case 'failed_action':
      return `${r.status === 0 ? 'Network error' : `HTTP ${r.status}`}${r.message ? ` · ${r.message}` : ''}`;
    case 'slow_interaction':
      return `${r.duration_ms} ms to respond`;
    case 'form_abandon':
      return `${r.count} field${r.count === 1 ? '' : 's'} filled, not submitted`;
    case 'field_value':
      return r.value || null;
    case 'custom':
      return r.name || null;
    case 'session_start':
      return r.props.referrer ? `from ${r.props.referrer}` : null;
    default:
      return null;
  }
}

export function toLiveEvent(
  r: LiveRow,
  element: ElementSummary | null,
  personName: string | null,
): LiveEvent | null {
  const category = categoryOf(r.type);
  if (!category) return null;
  return {
    id: liveEventId(r),
    ts: chTimeToIso(r.ts),
    type: r.type,
    category,
    route: r.route,
    path: r.path || null,
    personId: r.user_id || r.anon_id,
    userId: r.user_id || null,
    personName,
    sessionId: r.session_id,
    element,
    label: r.label || null,
    detail: liveDetail(r),
  };
}

const VERBS: Readonly<Partial<Record<EventType, string>>> = {
  click: 'clicked',
  copy: 'copied from',
  rage_click: 'rage-clicked',
  dead_click: 'dead-clicked',
  error_click: 'hit an error on',
  failed_action: 'had a request fail on',
  slow_interaction: 'waited on',
  field_input: 'typed into',
  field_value: 'entered a value in',
  field_error: 'got an error on',
  form_submit: 'submitted',
  form_abandon: 'abandoned',
};

/** Best short name for an element (mirrors the dashboard's `elementName`). */
export function elementDisplayName(e: ElementSummary): string {
  return (
    e.label?.trim() ||
    e.track ||
    (e.component ? `<${e.component}>` : null) ||
    e.href ||
    e.selector ||
    e.kind
  );
}

/** Short description of an event for the "Active now" list, e.g. "clicked Export CSV". */
export function actionPhrase(
  e: Pick<LiveEvent, 'type' | 'route' | 'element' | 'label' | 'detail'>,
): string {
  const verb = VERBS[e.type];
  const target = e.label ?? (e.element ? elementDisplayName(e.element) : null);
  if (verb && target) return `${verb} ${target}`;
  switch (e.type) {
    case 'pageview':
      return `opened ${e.route}`;
    case 'page_leave':
      return `left ${e.route}`;
    case 'quick_back':
      return `bounced back from ${e.route}`;
    case 'error':
      return 'hit an error';
    case 'custom':
      return e.detail ? `tracked ${e.detail}` : 'tracked an event';
    case 'session_start':
      return 'started a session';
    case 'identify':
      return 'signed in';
    default:
      return e.type.replaceAll('_', ' ');
  }
}
