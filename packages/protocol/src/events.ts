import type { WireEventCode } from './wire';

/** Event type names as stored (ClickHouse `Enum8`) and shown in the dashboard. */
export type EventType =
  | 'pageview'
  | 'page_leave'
  | 'click'
  | 'rage_click'
  | 'dead_click'
  | 'error_click'
  | 'failed_action'
  | 'slow_interaction'
  | 'impressions'
  | 'field_input'
  | 'field_error'
  | 'field_value'
  | 'form_submit'
  | 'form_abandon'
  | 'error'
  | 'quick_back'
  | 'copy'
  | 'custom'
  | 'identify'
  | 'session_start';

export const EVENT_TYPE_BY_CODE: Readonly<Record<WireEventCode, EventType>> = {
  ss: 'session_start',
  pv: 'pageview',
  pl: 'page_leave',
  ck: 'click',
  rc: 'rage_click',
  dc: 'dead_click',
  ec: 'error_click',
  fa: 'failed_action',
  si: 'slow_interaction',
  im: 'impressions',
  fi: 'field_input',
  fe: 'field_error',
  fv: 'field_value',
  fs: 'form_submit',
  fb: 'form_abandon',
  er: 'error',
  qb: 'quick_back',
  cp: 'copy',
  cu: 'custom',
  id: 'identify',
};

/** Element-level signals that indicate a user struggled. */
export const FRICTION_TYPES = [
  'rage_click',
  'dead_click',
  'error_click',
  'failed_action',
  'slow_interaction',
  'field_error',
] as const satisfies readonly EventType[];

export type FrictionType = (typeof FRICTION_TYPES)[number];

export const FRICTION_LABELS: Readonly<Record<FrictionType, string>> = {
  rage_click: 'Rage clicks',
  dead_click: 'Dead clicks',
  error_click: 'Error after click',
  failed_action: 'Failed request',
  slow_interaction: 'Slow response',
  field_error: 'Field errors',
};
