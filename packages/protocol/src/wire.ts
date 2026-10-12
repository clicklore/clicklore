/**
 * Wire protocol v1: browser SDK -> ingest server.
 *
 * Transport: `POST {host}/v1/b?k={projectKey}` with the JSON-encoded {@link Batch} as the body.
 * The request uses `Content-Type: text/plain` so it is a CORS "simple request" (no preflight).
 * When the query string contains `z=1` the body is gzip-compressed (CompressionStream).
 *
 * Keys are deliberately short: gzip removes most of the repetition, but short keys keep
 * uncompressed `sendBeacon` payloads (sent during page unload) small as well.
 */

export const PROTOCOL_VERSION = 1;
export const INGEST_PATH = '/v1/b';
/**
 * Ingest response header set to `1` while someone watches the project's Live panel; the SDK then
 * flushes every ~0.5s instead of every few seconds, so testers see their clicks immediately.
 */
export const LIVE_HEADER = 'x-cl-live';

/** Hard limits enforced by the server. The SDK stays well below them. */
export const LIMITS = {
  maxBodyBytes: 512 * 1024,
  maxEventsPerBatch: 500,
  maxElementDefsPerBatch: 500,
  maxImpressionsPerEvent: 300,
  maxLabelLength: 80,
  maxMessageLength: 300,
  maxNameLength: 100,
  maxPropKeys: 30,
  maxPropValueLength: 300,
  /** captured field values (opt-in) */
  maxValueLength: 300,
  maxRouteLength: 300,
  maxIdLength: 128,
  /** Events whose timestamp is further than this from server time (after skew correction) are dropped. */
  maxClockDriftMs: 24 * 60 * 60 * 1000,
} as const;

/** Scalar values accepted in custom props and user traits. */
export type Scalar = string | number | boolean | null;

/** Kinds of interactive element, derived from tag + role. */
export const ELEMENT_KINDS = [
  'button',
  'link',
  'input',
  'select',
  'textarea',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'option',
  'form',
  'other',
] as const;

export type ElementKind = (typeof ELEMENT_KINDS)[number];

/**
 * Description of an element, sent once per page load the first time an event references it.
 * `id` is a stable 53-bit hash (base36) of the element's identity, see `elementId()` in `identity.ts`.
 */
export interface ElementDef {
  id: string;
  /** kind */
  k: ElementKind;
  /** lowercase tag name */
  tag: string;
  /** accessible label (redacted, truncated); omitted when masked */
  l?: string;
  /** explicit name from the `data-track` attribute */
  tr?: string;
  /** component name from build-time annotation */
  c?: string;
  /** source location `path/to/file.tsx:42` from build-time annotation */
  s?: string;
  /** stable CSS-ish selector (fallback identity) */
  sel?: string;
  /** link target path (no origin, no query) */
  h?: string;
}

interface BaseEvent {
  /** client timestamp, ms since epoch */
  ts: number;
  /** route template of the current page, e.g. `/projects/:id` */
  p: string;
}

interface ElementEvent extends BaseEvent {
  /** element id (base36) */
  el: string;
  /** label variant: present only when the element's current label differs from its definition */
  lb?: string;
}

export interface SessionStartEvent extends BaseEvent {
  t: 'ss';
  /** external referrer origin + path */
  r?: string;
  /** utm_* parameters (key without the `utm_` prefix) */
  utm?: Record<string, string>;
  /** screen width / height (CSS px) */
  sw: number;
  sh: number;
  /** navigator.language */
  lang?: string;
  /** IANA timezone */
  tz?: string;
}

export interface PageviewEvent extends BaseEvent {
  t: 'pv';
  /** actual pathname (ids included) */
  pa: string;
  /** document.title (redacted, truncated) */
  ti?: string;
}

export interface PageLeaveEvent extends BaseEvent {
  t: 'pl';
  /** visible time on the page, ms */
  d: number;
  /** max scroll depth reached, 0-100 */
  sd: number;
}

export interface ClickEvent extends ElementEvent {
  t: 'ck';
}

export interface RageClickEvent extends ElementEvent {
  t: 'rc';
  /** number of clicks in the burst */
  n: number;
}

export interface DeadClickEvent extends ElementEvent {
  t: 'dc';
}

export interface ErrorClickEvent extends ElementEvent {
  t: 'ec';
  /** error message (redacted, truncated) */
  m: string;
}

export interface FailedActionEvent extends ElementEvent {
  t: 'fa';
  /** HTTP status, 0 for network failure */
  st: number;
  /** request method + path template, e.g. `POST /api/items/:id` */
  m: string;
}

export interface SlowInteractionEvent extends ElementEvent {
  t: 'si';
  /** interaction duration (Event Timing API), ms */
  d: number;
}

export interface ImpressionsEvent extends BaseEvent {
  t: 'im';
  /** ids of interactive elements that became visible during the page view */
  els: string[];
}

export interface FieldInputEvent extends ElementEvent {
  t: 'fi';
}

export interface FieldErrorEvent extends ElementEvent {
  t: 'fe';
}

/**
 * What a user entered into a field, sent when the value is committed (change/blur, Enter in a
 * search box). Opt-in only; never sent for passwords, payment or one-time-code fields.
 */
export interface FieldValueEvent extends ElementEvent {
  t: 'fv';
  /** the value (redacted, truncated); for selects and radios the chosen option's label */
  v: string;
}

export interface FormSubmitEvent extends ElementEvent {
  t: 'fs';
}

export interface FormAbandonEvent extends ElementEvent {
  t: 'fb';
  /** number of fields the user typed into */
  n: number;
  /** last field the user typed into */
  lf?: string;
}

/** Uncaught error or unhandled rejection (named so it does not shadow the DOM `ErrorEvent`). */
export interface ErrorWireEvent extends BaseEvent {
  t: 'er';
  /** message (redacted, truncated) */
  m: string;
  /** `file:line` of the error origin (no origin/query) */
  src?: string;
}

export interface QuickBackEvent extends BaseEvent {
  t: 'qb';
  /** time spent on the page before navigating back, ms */
  d: number;
}

export interface CopyEvent extends ElementEvent {
  t: 'cp';
}

/** `track()` call (named so it does not shadow the DOM `CustomEvent`). */
export interface CustomWireEvent extends BaseEvent {
  t: 'cu';
  /** event name */
  n: string;
  pr?: Record<string, Scalar>;
}

export interface IdentifyEvent extends BaseEvent {
  t: 'id';
}

export type WireEvent =
  | SessionStartEvent
  | PageviewEvent
  | PageLeaveEvent
  | ClickEvent
  | RageClickEvent
  | DeadClickEvent
  | ErrorClickEvent
  | FailedActionEvent
  | SlowInteractionEvent
  | ImpressionsEvent
  | FieldInputEvent
  | FieldErrorEvent
  | FieldValueEvent
  | FormSubmitEvent
  | FormAbandonEvent
  | ErrorWireEvent
  | QuickBackEvent
  | CopyEvent
  | CustomWireEvent
  | IdentifyEvent;

export type WireEventCode = WireEvent['t'];

export interface Batch {
  /** protocol version */
  v: typeof PROTOCOL_VERSION;
  /** batch id (random, base36), kept across retries so the server can drop repeats */
  i?: string;
  /** sdk name/version, e.g. `web/0.1.0` */
  sdk: string;
  /** client clock when the batch was serialised (ms epoch); used for skew correction */
  at: number;
  /** anonymous id (uuid) */
  a: string;
  /** session id (uuid v7) */
  s: string;
  /** identified user id */
  u?: string;
  /** user traits (sent with identify) */
  ut?: Record<string, Scalar>;
  /** group memberships, e.g. `{ org: "acme" }` */
  g?: Record<string, string>;
  /** element definitions referenced by events in this batch (first reference per page load) */
  el?: ElementDef[];
  e: WireEvent[];
}
