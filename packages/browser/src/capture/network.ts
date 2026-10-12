import { INGEST_PATH, LIMITS } from '@clicklore/protocol';
import type { Ctx, Module } from '../context';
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
  function failed(method: string, url: string, status: number, startedAt: number) {
    const click = ctx.lastClick;
    if (!click || click.failures >= MAX_FAILURES_PER_CLICK) return;
    const delay = startedAt - click.time;
    if (delay < 0 || delay > FAILED_ACTION_WINDOW_MS) return;
    click.failures++;
    const m = truncate(`${method.toUpperCase()} ${requestPath(url)}`, LIMITS.maxMessageLength);
    ctx.emit({ t: 'fa', ...click.ref, st: status, m });
  }

  const originalFetch = window.fetch;
  const patchedFetch: typeof fetch = function (this: unknown, input, init) {
    const url = urlOf(input);
    if (isOwnRequest(url)) return originalFetch.call(this, input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const startedAt = Date.now();
    ctx.activity.signal();
    return originalFetch.call(this, input, init).then(
      (res) => {
        if (res.status >= 400) failed(method, url, res.status, startedAt);
        return res;
      },
      (err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          failed(method, url, 0, startedAt);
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
      const startedAt = Date.now();
      let aborted = false;
      ctx.activity.signal();
      this.addEventListener('abort', () => {
        aborted = true;
      });
      this.addEventListener('loadend', () => {
        if (!aborted && (this.status === 0 || this.status >= 400)) {
          failed(m.method, m.url, this.status, startedAt);
        }
      });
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
