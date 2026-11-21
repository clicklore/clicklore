/**
 * Text hygiene for anything captured from the page: collapse whitespace, redact values that look
 * personal or secret, truncate. Applied to labels, titles, error messages and captured values.
 * Custom event props get the personal part only (emails, long numbers): ids and tokens there are
 * usually what the developer meant to send. User traits are sent as given.
 */

import { UUID_PATTERN } from './ids';

const WHITESPACE = /\s+/g;
const EMAIL = /[^\s@<>()[\]"']+@[^\s@<>()[\]"']+\.[a-z]{2,}/gi;
const UUID = new RegExp(`\\b${UUID_PATTERN}\\b`, 'gi');
const TOKEN = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g;
const LONG_NUMBER = /\+?\d(?:[\d\s().-]{6,}\d)/g;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YEAR_RANGE = /^(?:19|20)\d\d\s+-\s+(?:19|20)\d\d$/;

function redactNumber(value: string, offset: number, text: string): string {
  // Only preserve whole date/range matches, so an ISO-like prefix cannot expose a longer number.
  const years = text[offset - 1] === 'Q' && /^[1-4] /.test(value) ? value.slice(2) : value;
  return ISO_DATE.test(value) || YEAR_RANGE.test(years) ? value : '[number]';
}

export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(TOKEN, '[token]')
    .replace(LONG_NUMBER, redactNumber);
}

/** Emails and long digit runs (phone, card and account numbers), for custom event props. */
export function redactPersonal(text: string): string {
  return text.replace(EMAIL, '[email]').replace(LONG_NUMBER, redactNumber);
}

/**
 * Cuts a string to at most `max` UTF-16 units without splitting a surrogate pair, and replaces
 * any lone surrogate: half an emoji is invalid JSON for ClickHouse and would fail the whole insert.
 */
export function truncate(text: string, max: number): string {
  let out = text.length > max ? text.slice(0, max) : text;
  const last = out.charCodeAt(out.length - 1);
  if (out.length < text.length && last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return typeof out.toWellFormed === 'function' ? out.toWellFormed() : out;
}

export function clean(text: string | null | undefined, max: number): string {
  if (!text) return '';
  const collapsed = text.replace(WHITESPACE, ' ').trim();
  if (!collapsed) return '';
  // Redact before truncating so a value cut in half cannot slip past the patterns.
  const safe = redact(truncate(collapsed, max * 4));
  return safe.length > max ? `${truncate(safe, max - 1)}…` : safe;
}
