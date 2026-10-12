import type { ElementKind, EventType } from '@clicklore/protocol';

/** Row shapes for JSONEachRow inserts; keys match ClickHouse column names. */

export interface EventRow {
  project_id: number;
  /** `YYYY-MM-DD hh:mm:ss.SSS` UTC */
  ts: string;
  type: EventType;
  session_id: string;
  anon_id: string;
  user_id: string;
  route: string;
  path: string;
  element_id: number;
  label: string;
  elements: number[];
  name: string;
  message: string;
  /** captured field value (`field_value` events only) */
  value: string;
  duration_ms: number;
  count: number;
  status: number;
  scroll_depth: number;
  props: Record<string, string>;
  groups: Record<string, string>;
  browser: string;
  os: string;
  device: string;
  country: string;
  sdk: string;
}

export interface ElementDefRow {
  project_id: number;
  element_id: number;
  kind: ElementKind;
  tag: string;
  label: string;
  track: string;
  component: string;
  source: string;
  selector: string;
  href: string;
  updated_at: string;
}

export interface PersonRow {
  project_id: number;
  user_id: string;
  /** JSON object of scalar traits */
  traits: string;
  updated_at: string;
}

export interface NormalizedBatch {
  /** client batch id (`Batch.i`), used to answer retries of an already stored batch */
  batchId?: string;
  events: EventRow[];
  elements: ElementDefRow[];
  persons: PersonRow[];
  /** events dropped because they failed validation or were outside the allowed clock drift */
  dropped: number;
}
