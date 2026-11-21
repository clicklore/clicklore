import { type Batch, LIVE_HEADER } from '@clicklore/protocol';
import { safe } from './safe';

export type SendResult = 'ok' | 'retry' | 'drop';

export interface SendOutcome {
  result: SendResult;
  /** someone is watching this project live: flush faster for a while */
  live: boolean;
}

export interface Transport {
  /** Normal flush: gzip when supported, fetch with keepalive. */
  send(batch: Batch): Promise<SendOutcome>;
  /** Unload flush: must run synchronously, so no compression. Returns false if it could not be queued. */
  beacon(batch: Batch): boolean;
}

/** Browsers cap keepalive/beacon bodies at 64 KiB in total. */
const KEEPALIVE_LIMIT = 60_000;
const GZIP_THRESHOLD = 1024;

async function gzip(text: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return await new Response(stream).blob();
  } catch {
    return null;
  }
}

function classify(status: number): SendResult {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 408 || status === 429 || status >= 500) return 'retry';
  return 'drop';
}

/** `fetchImpl` must be the page's original fetch, captured before network instrumentation. */
export function createTransport(
  endpoint: string,
  fetchImpl: typeof fetch,
  debug = false,
): Transport {
  return {
    async send(batch) {
      const json = JSON.stringify({ ...batch, at: Date.now() });
      const compressed = json.length > GZIP_THRESHOLD ? await gzip(json) : null;
      const body = compressed ?? json;
      const size = compressed ? compressed.size : json.length;
      try {
        const res = await fetchImpl(compressed ? `${endpoint}&z=1` : endpoint, {
          method: 'POST',
          body,
          // text/plain keeps this a CORS "simple request": no preflight round trip.
          headers: { 'content-type': 'text/plain;charset=UTF-8' },
          credentials: 'omit',
          keepalive: size < KEEPALIVE_LIMIT,
        });
        const result = classify(res.status);
        if (debug && result === 'drop' && res.status >= 400 && res.status < 500) {
          safe(() => console.warn('[clicklore] dropped batch, HTTP', res.status))();
        }
        return { result, live: res.headers.get(LIVE_HEADER) === '1' };
      } catch {
        return { result: 'retry', live: false };
      }
    },
    beacon(batch) {
      const json = JSON.stringify({ ...batch, at: Date.now() });
      if (json.length >= KEEPALIVE_LIMIT) return false;
      const blob = new Blob([json], { type: 'text/plain;charset=UTF-8' });
      try {
        // `false` means the browser refused to queue it (quota): report that, so the batch is
        // kept for a retry instead of being handed to a keepalive fetch that would fail the same way.
        if (typeof navigator.sendBeacon === 'function') return navigator.sendBeacon(endpoint, blob);
        void fetchImpl(endpoint, {
          method: 'POST',
          body: blob,
          credentials: 'omit',
          keepalive: true,
        }).catch(() => undefined);
        return true;
      } catch {
        return false;
      }
    },
  };
}
