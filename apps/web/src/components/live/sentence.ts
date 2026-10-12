import type { LiveEvent } from '@clicklore/protocol/api';
import { elementName } from '@/components/element-meta';

/** One feed line: "<actor> <verb> <target><suffix>", with an optional quoted value and detail. */
export interface Sentence {
  actor: string;
  verb: string;
  target: string | null;
  /** route targets render in mono */
  targetIsRoute: boolean;
  /** e.g. "(5×)" */
  suffix: string | null;
  /** captured value, rendered in quotes */
  quote: string | null;
  /** secondary line: error message, failing request, duration… */
  detail: string | null;
}

export function actorName(e: Pick<LiveEvent, 'personName' | 'userId' | 'personId'>): string {
  return e.personName ?? e.userId ?? `Anonymous ${e.personId.slice(0, 6)}`;
}

function target(e: LiveEvent): string | null {
  if (e.label) return e.label;
  return e.element ? elementName(e.element) : null;
}

const RAGE = /^(\d+) rapid clicks$/;

export function sentenceFor(e: LiveEvent): Sentence {
  const s: Sentence = {
    actor: actorName(e),
    verb: e.type.replaceAll('_', ' '),
    target: target(e),
    targetIsRoute: false,
    suffix: null,
    quote: null,
    detail: e.detail,
  };
  const route = () => {
    s.target = e.route;
    s.targetIsRoute = true;
  };
  switch (e.type) {
    case 'pageview':
      s.verb = 'opened';
      route();
      return s;
    case 'page_leave':
      s.verb = 'left';
      route();
      return s;
    case 'quick_back':
      s.verb = 'bounced back from';
      route();
      return s;
    case 'click':
      s.verb = 'clicked';
      return s;
    case 'copy':
      s.verb = 'copied from';
      return s;
    case 'custom':
      s.verb = 'tracked';
      s.target = e.detail;
      s.detail = null;
      return s;
    case 'field_input':
      s.verb = 'typed into';
      return s;
    case 'field_value':
      s.verb = 'entered a value in';
      s.quote = e.detail;
      s.detail = null;
      return s;
    case 'form_submit':
      s.verb = 'submitted';
      return s;
    case 'form_abandon':
      s.verb = 'abandoned';
      return s;
    case 'rage_click': {
      s.verb = 'rage-clicked';
      const count = e.detail?.match(RAGE)?.[1];
      if (count) {
        s.suffix = `(${count}×)`;
        s.detail = null;
      }
      return s;
    }
    case 'dead_click':
      s.verb = 'clicked';
      s.suffix = 'and nothing happened';
      return s;
    case 'error_click':
      s.verb = 'hit an error clicking';
      return s;
    case 'failed_action':
      s.verb = 'had a request fail on';
      return s;
    case 'slow_interaction':
      s.verb = 'waited on';
      return s;
    case 'field_error':
      s.verb = 'got a validation error on';
      return s;
    case 'error':
      s.verb = 'hit an error';
      s.target = null;
      return s;
    case 'session_start':
      s.verb = 'started a session';
      s.target = null;
      return s;
    case 'identify':
      s.verb = 'signed in';
      s.target = null;
      return s;
    default:
      return s;
  }
}

/** Lowercased text a search box can match: person, element, route, value, detail. */
export function searchText(e: LiveEvent): string {
  const el = e.element;
  return [
    actorName(e),
    e.userId,
    e.personId,
    e.route,
    e.path,
    e.label,
    e.detail,
    el?.label,
    el?.track,
    el?.component,
    el?.source,
    el?.selector,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
