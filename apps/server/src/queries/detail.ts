import type { EventType, FrictionType } from '@clicklore/protocol';

/** Event columns a detail line is built from; the optional ones only matter for some types. */
export interface DetailFields {
  type: EventType;
  message: string;
  status: number;
  duration_ms: number;
  count: number;
  scroll_depth?: number;
  value?: string;
  name?: string;
  props?: Record<string, string>;
}

/**
 * Human detail for one event: error message, failing request, duration, captured value...
 * Shared by the live feed, session trails and an element's recent friction.
 */
export function eventDetail(e: DetailFields): string | null {
  switch (e.type) {
    case 'pageview':
      return e.props?.title || null;
    case 'page_leave':
      return `${Math.round(e.duration_ms / 1000)}s on page · ${e.scroll_depth ?? 0}% scrolled`;
    case 'quick_back':
      return `left after ${(e.duration_ms / 1000).toFixed(1)}s`;
    case 'rage_click':
      return `${e.count} rapid clicks`;
    case 'error':
    case 'error_click':
      return e.message || null;
    case 'failed_action':
      return failedRequest(e.status, e.message);
    case 'slow_interaction':
      return `${e.duration_ms} ms to respond`;
    case 'form_abandon':
      return `${e.count} field${e.count === 1 ? '' : 's'} filled, not submitted`;
    case 'field_value':
      return e.value || null;
    case 'custom':
      return e.name || null;
    case 'session_start':
      return e.props?.referrer ? `from ${e.props.referrer}` : null;
    default:
      return null;
  }
}

export interface IssueFields {
  type: FrictionType;
  lastMessage: string;
  lastStatus: number;
  avgBurst: number;
  p75DurationMs: number;
}

/** Detail for a friction issue (many events of one type on one element): typical size, latest error. */
export function issueDetail(i: IssueFields): string | null {
  switch (i.type) {
    case 'rage_click':
      return `${Math.round(i.avgBurst)} clicks per burst on average`;
    case 'slow_interaction':
      return `p75 response ${i.p75DurationMs} ms`;
    default:
      return eventDetail({
        type: i.type,
        message: i.lastMessage,
        status: i.lastStatus,
        duration_ms: 0,
        count: 0,
      });
  }
}

function failedRequest(status: number, message: string): string {
  return `${status === 0 ? 'Network error' : `HTTP ${status}`}${message ? ` · ${message}` : ''}`;
}
