import { INGEST_PATH } from '@clicklore/protocol';
import type { FastifyInstance } from 'fastify';
import { PeriodicCounter } from '../lib/log-throttle';

/** Query parameters whose values never reach the log (`k` is the project's ingest key). */
const SECRET_PARAMS = new Set(['k']);

/** The URL with secret query parameter values replaced: `/v1/b?k=cl_x&z=1` -> `/v1/b?k=[redacted]&z=1`. */
export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q === -1) return url;
  const query = url
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const name = eq === -1 ? pair : pair.slice(0, eq);
      return eq !== -1 && SECRET_PARAMS.has(decodeName(name)) ? `${name}=[redacted]` : pair;
    })
    .join('&');
  return `${url.slice(0, q + 1)}${query}`;
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name.replace(/\+/g, ' '));
  } catch {
    return name;
  }
}

/**
 * One line per response: 5xx at warn, 4xx at info, the rest at debug.
 *
 * The public ingest endpoint is the exception. Anyone on the internet can call it, and during a
 * ClickHouse outage every SDK retries, so its refusals (4xx: bad key, wrong origin, rate limited;
 * 503: storage unavailable or overloaded) log at debug and are summarised every 30 s instead
 * (warn when the window had 5xx responses). The cause of a 503 is logged by the writer.
 */
export function registerRequestLog(app: FastifyInstance): void {
  const refused = new PeriodicCounter((byStatus, windowMs) => {
    const serverSide = Object.keys(byStatus).some((status) => status.startsWith('5'));
    app.log[serverSide ? 'warn' : 'info'](
      { byStatus, windowSeconds: windowMs / 1000 },
      'ingest requests refused',
    );
  });
  app.addHook('onClose', async () => refused.flush());

  app.addHook('onResponse', async (request, reply) => {
    const status = reply.statusCode;
    const ingest = request.url.split('?', 1)[0] === INGEST_PATH;
    let level: 'warn' | 'info' | 'debug' = 'debug';
    if (ingest && ((status >= 400 && status < 500) || status === 503)) {
      refused.count(String(status));
    } else if (status >= 500) {
      level = 'warn';
    } else if (status >= 400) {
      level = 'info';
    }
    request.log[level](
      {
        method: request.method,
        url: redactUrl(request.url),
        status,
        ms: Math.round(reply.elapsedTime),
      },
      'request',
    );
  });
}
