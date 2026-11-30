import { INGEST_PATH, LIMITS } from '@clicklore/protocol';
import { type Click, type Ctx, listen, type Module } from '../context';
import { routeTemplate } from '../routes';
import { patch, safe } from '../safe';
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

  const observeFetch = safe(
    (request: Promise<Response>, input: RequestInfo | URL, init?: RequestInit) => {
      const source = input instanceof Request ? input : undefined;
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.href : source?.url;
      if (url && isOwnRequest(url)) return;
      ctx.activity.signal();
      const click = ctx.recentClick(FAILED_ACTION_WINDOW_MS);
      if (!click || !url) return;
      const method = init?.method ?? source?.method ?? 'GET';
      // Return this chain so an uncaught rejection is reported on the host's promise.
      return request.then(
        (res) => {
          safe(() => {
            const status = res.status;
            if (status >= 400) failed(click, method, url, status);
          })();
          return res;
        },
        (err: unknown) => {
          safe(() => {
            // Cancelled by the app (unmount, newer search): not a failure, even without AbortError.
            const signal = init?.signal ?? source?.signal;
            if (!signal?.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
              failed(click, method, url, 0);
            }
          })();
          throw err;
        },
      );
    },
  );
  const offFetch = patch(
    window,
    'fetch',
    (original) =>
      function (this: unknown, ...args) {
        let request: Promise<Response>;
        try {
          request = original.apply(this, args);
        } catch (err) {
          request = Promise.reject(err);
        }
        return observeFetch(request, ...args) ?? request;
      },
  );

  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string }>();
  const remember = safe((xhr: XMLHttpRequest, method: string, url: string | URL) => {
    meta.set(xhr, { method, url: String(url) });
  });
  const observeXhr = safe((xhr: XMLHttpRequest) => {
    const m = meta.get(xhr);
    if (m && !isOwnRequest(m.url)) {
      ctx.activity.signal();
      const click = ctx.recentClick(FAILED_ACTION_WINDOW_MS);
      if (click) {
        const report = () => {
          if (xhr.status === 0 || xhr.status >= 400) failed(click, m.method, m.url, xhr.status);
        };
        // Synchronous XHR may already be complete by the time send() returns.
        if (xhr.readyState === XMLHttpRequest.DONE) return report();
        let aborted = false;
        const offAbort = listen(
          xhr,
          'abort',
          () => {
            aborted = true;
          },
          { once: true },
        );
        // XHR objects get reused: listeners must not pile up or report a later request again.
        listen(
          xhr,
          'loadend',
          () => {
            offAbort();
            // Re-opened before this request ended: the listener belongs to the old request.
            if (!aborted && meta.get(xhr) === m) report();
          },
          { once: true },
        );
      }
    }
  });
  if (typeof XMLHttpRequest === 'undefined') return offFetch;
  const proto = XMLHttpRequest.prototype;
  const offOpen = patch(
    proto,
    'open',
    (original) =>
      function (
        this: XMLHttpRequest,
        ...args: [string, string | URL] | Parameters<typeof original>
      ) {
        const result = Reflect.apply(original, this, args) as ReturnType<typeof original>;
        remember(this, args[0], args[1]);
        return result;
      },
  );
  const offSend = patch(
    proto,
    'send',
    (original) =>
      function (this: XMLHttpRequest, ...args) {
        const result = original.apply(this, args);
        observeXhr(this);
        return result;
      },
  );

  return () => {
    offFetch();
    offOpen();
    offSend();
  };
};
