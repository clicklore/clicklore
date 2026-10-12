import { LIMITS } from '@clicklore/protocol';
import { type Ctx, listen, type Module } from '../context';
import { clean } from '../text';

/** Errors within this window after a click are attributed to the clicked element. */
const ERROR_CLICK_WINDOW_MS = 1000;
const MAX_ERRORS_PER_PAGE = 10;
/** Browser noise that says nothing about the app. */
const IGNORED = [
  /^Script error\.?$/,
  /ResizeObserver loop/,
  /^Non-Error promise rejection captured/,
];

function sourceOf(filename: string | undefined, line: number | undefined): string | undefined {
  if (!filename) return undefined;
  try {
    const url = new URL(filename, location.href);
    const where = url.origin === location.origin ? url.pathname : `${url.host}${url.pathname}`;
    return line ? `${where}:${line}` : where;
  } catch {
    return undefined;
  }
}

function reasonMessage(reason: unknown): string {
  if (reason instanceof Error) return `${reason.name}: ${reason.message}`;
  if (typeof reason === 'string') return reason;
  return 'Unhandled promise rejection';
}

export const errors: Module = (ctx: Ctx) => {
  let seen = new Set<string>();
  ctx.onPage({
    start() {
      seen = new Set();
    },
  });

  function report(raw: string, src?: string) {
    const m = clean(raw, LIMITS.maxMessageLength);
    if (!m || IGNORED.some((re) => re.test(m))) return;
    if (!seen.has(m) && seen.size < MAX_ERRORS_PER_PAGE) {
      seen.add(m);
      ctx.emit(src ? { t: 'er', m, src } : { t: 'er', m });
    }
    // Not deduplicated per page like the error itself: every click that breaks counts.
    const click = ctx.recentClick(ERROR_CLICK_WINDOW_MS);
    if (click && !click.errored) {
      click.errored = true;
      ctx.emit({ t: 'ec', ...click.ref, m });
    }
  }

  const offError = listen(window, 'error', (e) => {
    // Resource load failures arrive as plain Events (no message); only script errors are ErrorEvents.
    if (!(e instanceof ErrorEvent) || !e.message) return;
    const message = e.error instanceof Error ? `${e.error.name}: ${e.error.message}` : e.message;
    report(message, sourceOf(e.filename, e.lineno));
  });
  const offRejection = listen(window, 'unhandledrejection', (e) => report(reasonMessage(e.reason)));

  return () => {
    offError();
    offRejection();
  };
};
