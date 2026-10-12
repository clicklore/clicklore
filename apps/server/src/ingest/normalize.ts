import {
  ELEMENT_KINDS,
  type ElementKind,
  EVENT_TYPE_BY_CODE,
  LIMITS,
  PROTOCOL_VERSION,
  parseElementId,
  type WireEventCode,
} from '@clicklore/protocol';
import { msToChTime } from '../clickhouse/client';
import type { ElementDefRow, EventRow, NormalizedBatch, PersonRow } from '../clickhouse/rows';
import { isUuid } from '../lib/uuid';

/**
 * Turns an untrusted wire `Batch` into ClickHouse rows.
 *
 * Malformed batches (wrong shape, bad ids, over limits) throw `BatchError` -> HTTP 400.
 * Individual events that fail validation are dropped and counted, so one bad event from an
 * old or buggy SDK never loses the rest of the batch.
 */

export interface IngestContext {
  projectId: number;
  browser: string;
  os: string;
  device: string;
  country: string;
  /** server clock, ms epoch */
  now: number;
  /** accept historical timestamps (seeding/imports); skips the clock drift check */
  backfill?: boolean;
}

export class BatchError extends Error {
  override name = 'BatchError';
}

/** `Batch.i`: random base36, kept by the SDK across retries of the same batch. */
const BATCH_ID = /^[0-9a-z]{8,32}$/;
const UTM_KEY = /^[a-z_]{1,20}$/;
/** Keeps session_start props (referrer + utm + screen/lang/tz) well under LIMITS.maxPropKeys. */
const MAX_UTM_KEYS = 10;
const PROP_KEY_MAX = 64;
const TAG_MAX = 32;
const DEF_FIELD_MAX = 300;
const SDK_MAX = 32;
const UINT16_MAX = 65_535;
const UINT32_MAX = 4_294_967_295;
const ELEMENT_KIND_SET: ReadonlySet<string> = new Set(ELEMENT_KINDS);

type Rec = Record<string, unknown>;
type Base = Omit<EventRow, 'ts' | 'type' | 'route'>;

export function normalizeBatch(input: unknown, ctx: IngestContext): NormalizedBatch {
  if (!isRecord(input)) throw new BatchError('batch must be a JSON object');
  if (input.v !== PROTOCOL_VERSION)
    throw new BatchError(`unsupported protocol version: ${String(input.v)}`);
  if (!isFiniteNumber(input.at)) throw new BatchError('`at` must be a number');

  const batchId = optionalBatchId(input.i);
  const anonId = uuid(input.a, 'a');
  const sessionId = uuid(input.s, 's');
  const userId = input.u === undefined || input.u === null ? '' : identifier(input.u, 'u');
  const rawEvents = boundedArray(input.e, 'e', LIMITS.maxEventsPerBatch, true);
  const rawDefs = boundedArray(input.el, 'el', LIMITS.maxElementDefsPerBatch, false);

  const base: Base = {
    project_id: ctx.projectId,
    session_id: sessionId,
    anon_id: anonId,
    user_id: userId,
    path: '',
    element_id: 0,
    label: '',
    elements: [],
    name: '',
    message: '',
    value: '',
    duration_ms: 0,
    count: 0,
    status: 0,
    scroll_depth: 0,
    props: {},
    groups: stringRecord(input.g, LIMITS.maxPropKeys),
    browser: ctx.browser,
    os: ctx.os,
    device: ctx.device,
    country: ctx.country,
    sdk: text(input.sdk, SDK_MAX) ?? '',
  };

  const offset = ctx.now - input.at;
  const events: EventRow[] = [];
  let dropped = 0;
  for (const raw of rawEvents) {
    const row = normalizeEvent(raw, base, offset, ctx);
    if (row) events.push(row);
    else dropped++;
  }

  const updatedAt = msToChTime(ctx.now);
  const elements: ElementDefRow[] = [];
  for (const raw of rawDefs) {
    const def = normalizeElementDef(raw, ctx.projectId, updatedAt);
    if (def) elements.push(def);
  }

  const persons: PersonRow[] = [];
  if (userId && isRecord(input.ut)) {
    persons.push({
      project_id: ctx.projectId,
      user_id: userId,
      traits: JSON.stringify(scalarRecord(input.ut)),
      updated_at: updatedAt,
    });
  }

  return { ...(batchId !== undefined && { batchId }), events, elements, persons, dropped };
}

/**
 * Rows a batch adds, for the per-project ingest budget: events, element definitions and person
 * traits all land in shared write queues, so all of them are charged (plus one for the request).
 */
export function batchCost(batch: NormalizedBatch): number {
  return 1 + batch.events.length + batch.elements.length + batch.persons.length;
}

function normalizeEvent(
  raw: unknown,
  base: Base,
  offset: number,
  ctx: IngestContext,
): EventRow | null {
  if (!isRecord(raw) || typeof raw.t !== 'string' || !Object.hasOwn(EVENT_TYPE_BY_CODE, raw.t)) {
    return null;
  }
  const code = raw.t as WireEventCode;
  if (!isFiniteNumber(raw.ts)) return null;
  const ts = Math.round(raw.ts + offset);
  if (!ctx.backfill && Math.abs(ts - ctx.now) > LIMITS.maxClockDriftMs) return null;
  const route = text(raw.p, LIMITS.maxRouteLength);
  if (route === undefined) return null;

  const row: EventRow = {
    ...base,
    ts: msToChTime(ts),
    type: EVENT_TYPE_BY_CODE[code],
    route: route || '/',
  };
  return applyFields(code, raw, row) ? row : null;
}

/** Copies type-specific fields onto `row`. Returns false when a required field is invalid. */
function applyFields(code: WireEventCode, raw: Rec, row: EventRow): boolean {
  switch (code) {
    case 'ss':
      row.props = sessionProps(raw);
      return true;
    case 'pv': {
      const path = text(raw.pa, LIMITS.maxRouteLength);
      if (path === undefined) return false;
      row.path = path;
      const title = text(raw.ti, LIMITS.maxPropValueLength);
      if (title) row.props = { title };
      return true;
    }
    case 'pl':
      row.duration_ms = uint(raw.d, UINT32_MAX);
      row.scroll_depth = uint(raw.sd, 100);
      return true;
    case 'qb':
      row.duration_ms = uint(raw.d, UINT32_MAX);
      return true;
    case 'im': {
      const ids = elementIds(raw.els);
      if (ids.length === 0) return false;
      row.elements = ids;
      return true;
    }
    case 'er': {
      const message = text(raw.m, LIMITS.maxMessageLength);
      if (!message) return false;
      row.message = message;
      const source = text(raw.src, LIMITS.maxPropValueLength);
      if (source) row.props = { source };
      return true;
    }
    case 'cu': {
      const name = text(raw.n, LIMITS.maxNameLength)?.trim();
      if (!name) return false;
      row.name = name;
      row.props = scalarProps(raw.pr);
      return true;
    }
    case 'id':
      return true;
    case 'ck':
    case 'dc':
    case 'fi':
    case 'fe':
    case 'fs':
    case 'cp':
      return applyElement(raw, row);
    case 'rc':
      row.count = Math.max(1, uint(raw.n, UINT16_MAX));
      return applyElement(raw, row);
    case 'ec': {
      row.message = text(raw.m, LIMITS.maxMessageLength) ?? '';
      return applyElement(raw, row);
    }
    case 'fa':
      row.status = uint(raw.st, 999);
      row.message = text(raw.m, LIMITS.maxMessageLength) ?? '';
      return applyElement(raw, row);
    case 'si':
      row.duration_ms = uint(raw.d, UINT32_MAX);
      return applyElement(raw, row);
    case 'fv': {
      const value = text(raw.v, LIMITS.maxValueLength);
      if (!value) return false;
      row.value = value;
      return applyElement(raw, row);
    }
    case 'fb': {
      row.count = uint(raw.n, UINT16_MAX);
      const lastField = elementId(raw.lf);
      if (lastField !== null) row.props = { last_field: lastField.toString(36) };
      return applyElement(raw, row);
    }
  }
}

function applyElement(raw: Rec, row: EventRow): boolean {
  const id = elementId(raw.el);
  if (id === null) return false;
  row.element_id = id;
  row.label = text(raw.lb, LIMITS.maxLabelLength) ?? '';
  return true;
}

function sessionProps(raw: Rec): Record<string, string> {
  const props: Record<string, string> = {};
  const referrer = text(raw.r, LIMITS.maxPropValueLength);
  if (referrer) props.referrer = referrer;
  if (isRecord(raw.utm)) {
    let n = 0;
    for (const [key, value] of Object.entries(raw.utm)) {
      if (n >= MAX_UTM_KEYS) break;
      const v = text(value, LIMITS.maxPropValueLength);
      if (!UTM_KEY.test(key) || !v) continue;
      props[`utm_${key}`] = v;
      n++;
    }
  }
  const sw = uint(raw.sw, UINT16_MAX);
  const sh = uint(raw.sh, UINT16_MAX);
  if (sw && sh) props.screen = `${sw}x${sh}`;
  const lang = text(raw.lang, 35);
  if (lang) props.lang = lang;
  const tz = text(raw.tz, 64);
  if (tz) props.tz = tz;
  return props;
}

function normalizeElementDef(
  raw: unknown,
  projectId: number,
  updatedAt: string,
): ElementDefRow | null {
  if (!isRecord(raw)) return null;
  const id = elementId(raw.id);
  if (id === null) return null;
  const kind: ElementKind =
    typeof raw.k === 'string' && ELEMENT_KIND_SET.has(raw.k) ? (raw.k as ElementKind) : 'other';
  return {
    project_id: projectId,
    element_id: id,
    kind,
    tag: (text(raw.tag, TAG_MAX) ?? '').toLowerCase(),
    label: text(raw.l, LIMITS.maxLabelLength) ?? '',
    track: text(raw.tr, LIMITS.maxNameLength) ?? '',
    component: text(raw.c, DEF_FIELD_MAX) ?? '',
    source: text(raw.s, DEF_FIELD_MAX) ?? '',
    selector: text(raw.sel, DEF_FIELD_MAX) ?? '',
    href: text(raw.h, DEF_FIELD_MAX) ?? '',
    updated_at: updatedAt,
  };
}

// ---------------------------------------------------------------- field helpers

function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Every string that reaches ClickHouse goes through here: lone UTF-16 surrogates (which make
 * ClickHouse reject the whole JSON insert) become U+FFFD, and truncation never splits a pair.
 */
function text(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  return truncate(v.toWellFormed(), max);
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const lastKept = s.charCodeAt(max - 1);
  const splitsPair = lastKept >= 0xd800 && lastKept <= 0xdbff;
  return s.slice(0, splitsPair ? max - 1 : max);
}

/** Cleaned map key, or undefined when it is empty, too long or `__proto__`. */
function mapKey(key: string): string | undefined {
  if (key.length === 0 || key.length > PROP_KEY_MAX || key === '__proto__') return undefined;
  return key.toWellFormed();
}

function uint(v: unknown, max: number): number {
  if (!isFiniteNumber(v) || v <= 0) return 0;
  return Math.min(Math.round(v), max);
}

function uuid(v: unknown, field: string): string {
  if (!isUuid(v)) throw new BatchError(`\`${field}\` must be a UUID`);
  return v.toLowerCase();
}

function optionalBatchId(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !BATCH_ID.test(v)) {
    throw new BatchError('`i` must be 8-32 lowercase base36 characters');
  }
  return v;
}

/**
 * A wire element id as a number, or null when it is missing or invalid. Id 0 is rejected: it is
 * the "no element" value of the `element_id` column (pageviews, errors, ...).
 */
function elementId(v: unknown): number | null {
  const id = typeof v === 'string' ? parseElementId(v) : null;
  return id === 0 ? null : id;
}

function identifier(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > LIMITS.maxIdLength) {
    throw new BatchError(
      `\`${field}\` must be a non-empty string of at most ${LIMITS.maxIdLength} chars`,
    );
  }
  return v.toWellFormed();
}

function boundedArray(v: unknown, field: string, max: number, required: boolean): unknown[] {
  if (v === undefined && !required) return [];
  if (!Array.isArray(v)) throw new BatchError(`\`${field}\` must be an array`);
  if (v.length > max) throw new BatchError(`\`${field}\` has more than ${max} items`);
  return v;
}

function elementIds(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const ids = new Set<number>();
  for (const item of v) {
    if (ids.size >= LIMITS.maxImpressionsPerEvent) break;
    const id = elementId(item);
    if (id !== null) ids.add(id);
  }
  return [...ids];
}

function stringRecord(v: unknown, maxKeys: number): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(v)) return out;
  let n = 0;
  for (const [rawKey, value] of Object.entries(v)) {
    if (n >= maxKeys) break;
    const key = mapKey(rawKey);
    const s = text(value, LIMITS.maxPropValueLength);
    if (key === undefined || s === undefined) continue;
    out[key] = s;
    n++;
  }
  return out;
}

type Scalar = string | number | boolean | null;

function scalarRecord(v: Rec): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  let n = 0;
  for (const [rawKey, value] of Object.entries(v)) {
    if (n >= LIMITS.maxPropKeys) break;
    const key = mapKey(rawKey);
    if (key === undefined) continue;
    if (typeof value === 'string') out[key] = text(value, LIMITS.maxPropValueLength) ?? '';
    else if (typeof value === 'boolean' || value === null) out[key] = value;
    else if (isFiniteNumber(value)) out[key] = value;
    else continue;
    n++;
  }
  return out;
}

/** Custom event props are stored as strings (ClickHouse `Map(String, String)`). */
function scalarProps(v: unknown): Record<string, string> {
  if (!isRecord(v)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(scalarRecord(v))) {
    out[key] = text(value === null ? 'null' : String(value), LIMITS.maxPropValueLength) ?? '';
  }
  return out;
}
