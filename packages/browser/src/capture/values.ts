import { CAPTURE_ATTR, LIMITS, MASK_ATTR } from '@clicklore/protocol';
import { type Ctx, listen, type Module } from '../context';
import { isIgnored, labelledBy, labelOf } from '../elements';
import { clean } from '../text';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Input types whose value is never useful or never safe to record. */
const NEVER_TYPES = new Set(['password', 'hidden', 'file']);
/** autocomplete tokens for secrets and payment data. */
const NEVER_AUTOCOMPLETE = /\b(cc-[a-z-]+|one-time-code|current-password|new-password)\b/i;
/** Names/labels that suggest a secret even when the markup doesn't say so. */
const SENSITIVE_NAME =
  /pass(word|code)?|pwd|card|cvv|cvc|ccnum|security.?code|ssn|iban|\bpin\b|otp|secret|token|api.?key/i;
const SEARCH_HINT = /search|query|filter|find/i;

function isField(el: Element): el is Field {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

/**
 * Fields whose values must never leave the browser, whatever the configuration says. Visible
 * labels count too: a "show password" toggle turns a password field into a plain text field.
 */
export function isSensitive(field: Field): boolean {
  if (field instanceof HTMLInputElement && NEVER_TYPES.has(field.type)) return true;
  if (NEVER_AUTOCOMPLETE.test(field.getAttribute('autocomplete') ?? '')) return true;
  const hints = [
    field.name,
    field.id,
    field.getAttribute('aria-label'),
    field.getAttribute('placeholder'),
    labelledBy(field),
    ...Array.from(field.labels ?? [], (label) => label.textContent),
  ].join(' ');
  return SENSITIVE_NAME.test(hints);
}

function isSearch(field: Field): boolean {
  if (field instanceof HTMLInputElement && field.type === 'search') return true;
  if (field.getAttribute('role') === 'searchbox') return true;
  return SEARCH_HINT.test(
    `${field.name} ${field.getAttribute('aria-label') ?? ''} ${field.getAttribute('placeholder') ?? ''}`,
  );
}

/** What the user chose or typed, as a person would describe it. */
export function fieldValue(field: Field, maskAllText: boolean): string {
  if (field instanceof HTMLSelectElement) {
    return [...field.selectedOptions].map((o) => o.label || o.text || o.value).join(', ');
  }
  if (field instanceof HTMLInputElement) {
    if (field.type === 'checkbox') return field.checked ? 'checked' : 'unchecked';
    if (field.type === 'radio') {
      return field.checked ? labelOf(field, 'radio', maskAllText) || field.value : '';
    }
  }
  return field.value;
}

/**
 * Captured field values (opt-in): what people search for, which options they pick, what they
 * name things. Recorded when a value is committed (change/blur, Enter in search boxes), never on
 * every keystroke, and deduplicated per field and page view.
 */
export const fieldValues: Module = (ctx: Ctx) => {
  let last = new Map<string, string>();
  ctx.onPage({
    start() {
      last = new Map();
    },
  });

  function capture(target: EventTarget | null) {
    if (!(target instanceof Element) || !isField(target)) return;
    const optedIn = target.closest(`[${CAPTURE_ATTR}]`) !== null;
    if (!ctx.config.captureInputValues && !optedIn) return;
    if (isIgnored(target) || target.closest(`[${MASK_ATTR}]`) || isSensitive(target)) return;
    const v = clean(fieldValue(target, ctx.config.maskAllText), LIMITS.maxValueLength);
    if (!v) return;
    const ref = ctx.ref(target);
    if (last.get(ref.el) === v) return;
    last.set(ref.el, v);
    ctx.emit({ t: 'fv', ...ref, v });
  }

  const offs = [
    listen(document, 'change', (e) => {
      if (e.isTrusted) capture(e.target);
    }),
    // Search boxes are often submitted with Enter and never blurred.
    listen(document, 'keydown', (e) => {
      if (!e.isTrusted || e.key !== 'Enter' || !(e.target instanceof Element)) return;
      if (isField(e.target) && isSearch(e.target)) capture(e.target);
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
};
