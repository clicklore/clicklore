import { INGEST_PATH, LIMITS } from '@clicklore/protocol';
import type { Click, Ctx, Module } from '../context';
import { routeTemplate } from '../routes';
import { truncate } from '../text';

/** Failed requests that start within this window after a click are attributed to it. */
const FAILED_ACTION_WINDOW_MS = 2000;
const MAX_FAILURES_PER_CLICK = 3;

function requestPath(url: string): string {
  try {
    const u = new URL(url, location.href);
    const path = routeTemplate(u.pathname);
    return u.origin === location.origin ? path : `${u.host}${path}`;
  } catch {
    return 'unknown';
  }
}

function isOwnRequest(url: string): boolean {
  return url.includes(`${INGEST_PATH}?k=`);
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * Wraps fetch and XMLHttpRequest. Requests signal activity (a click that starts a request is not
 * dead); failures shortly after a click become `failed_action` events on the clicked element.
 */
export const network: Module = (ctx: Ctx) => {
  /** `click` was taken when the request started: a click after that must not steal the failure. */
  function failed(click: Click, method: string, url: string, status: number) {
    if (click.failures >= MAX_FAILURES_PER_CLICK) return;
    click.failures++;
    const m = truncate(`${method.toUpperCase()} ${requestPath(url)}`, LIMITS.maxMessageLength);
    ctx.emit({ t: 'fa', ...click.ref, st: status, m });
  }

  const originalFetch = window.fetch;
  const patchedFetch: typeof fetch = function (this: unknown, input, init) {
    const url = urlOf(input);
    if (isOwnRequest(url)) return originalFetch.call(this, input, init);
    ctx.activity.signal();
    const request = originalFetch.call(this, input, init);
    const click = ctx.recentClick(FAILED_ACTION_WINDOW_MS);
    if (!click) return request;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    return request.then(
      (res) => {
        if (res.status >= 400) failed(click, method, url, res.status);
        return res;
      },
      (err: unknown) => {
        // Cancelled by the app (unmount, newer search): not a failure, whatever the error says.
        const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
        if (!signal?.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
          failed(click, method, url, 0);
        }
        throw err;
      },
    );
  };
  window.fetch = patchedFetch;

  const proto = XMLHttpRequest.prototype;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string }>();

  const patchedOpen = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    meta.set(this, { method, url: String(url) });
    return (originalOpen as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;

  const patchedSend = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    const m = meta.get(this);
    if (m && !isOwnRequest(m.url)) {
      ctx.activity.signal();
      const click = ctx.recentClick(FAILED_ACTION_WINDOW_MS);
      if (click) {
        let aborted = false;
        const onAbort = () => {
          aborted = true;
        };
        // XHR objects get reused: listeners must not pile up or report a later request again.
        this.addEventListener('abort', onAbort, { once: true });
        this.addEventListener(
          'loadend',
          () => {
            this.removeEventListener('abort', onAbort);
            // Re-opened before this request ended: the listener belongs to the old request.
            if (aborted || meta.get(this) !== m) return;
            if (this.status === 0 || this.status >= 400)
              failed(click, m.method, m.url, this.status);
          },
          { once: true },
        );
      }
    }
    return originalSend.call(this, body);
  };

  proto.open = patchedOpen;
  proto.send = patchedSend;

  return () => {
    // Only unpatch if nobody wrapped our patch afterwards; otherwise we'd drop their wrapper.
    if (window.fetch === patchedFetch) window.fetch = originalFetch;
    if (proto.open === patchedOpen) proto.open = originalOpen;
    if (proto.send === patchedSend) proto.send = originalSend;
  };
};
