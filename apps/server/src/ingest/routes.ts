import { INGEST_PATH, LIMITS, LIVE_HEADER } from '@clicklore/protocol';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  BackpressureError,
  InsertRejectedError,
  StorageUnavailableError,
} from '../clickhouse/writer';
import { HttpError } from '../http/errors';
import { errorKind, RepeatThrottle } from '../lib/log-throttle';
import { TokenBuckets } from '../lib/token-bucket';
import { BatchError, batchCost } from './normalize';
import { type IngestProject, isValidKeyFormat, type ProjectKeyCache } from './project-keys';
import { RecentBatches } from './recent-batches';
import { decodeBody, type IngestService } from './service';
import { countryFromHeader, parseUserAgent } from './ua';

export interface IngestLimiters {
  /** rows per project (charged by `batchCost`: events + element definitions + persons, after parsing) */
  projectEvents: TokenBuckets;
  /** requests per client IP, across projects */
  ipRequests: TokenBuckets;
  /** unknown/malformed key lookups per client IP (protects Postgres from key guessing) */
  ipInvalidKeys: TokenBuckets;
}

export interface IngestDeps {
  keys: ProjectKeyCache;
  service: IngestService;
  limiters?: Partial<IngestLimiters>;
  /** Batch ids stored recently (retries are answered without writing again); one per app by default. */
  recentBatches?: RecentBatches;
  /** Whether anyone is watching the project live (tells the SDK to flush faster). */
  isWatched?: (projectId: number) => boolean;
  /**
   * Read the country from `cf-ipcountry` (`TRUST_CF_COUNTRY`), and then only on requests
   * forwarded by a trusted proxy. Off by default: the country stays empty.
   */
  trustCfCountry?: boolean;
}

interface IngestQuery {
  k?: unknown;
  z?: unknown;
}

export function defaultIngestLimiters(): IngestLimiters {
  return {
    projectEvents: new TokenBuckets(100_000, 20_000),
    ipRequests: new TokenBuckets(600, 60),
    ipInvalidKeys: new TokenBuckets(20, 0.2),
  };
}

/**
 * `POST /v1/b` — must be registered in its own encapsulated context: it replaces the content-type
 * parsers so any body (text/plain beacons, JSON, gzip bytes) arrives as a raw Buffer.
 */
export async function ingestRoutes(app: FastifyInstance, deps: IngestDeps): Promise<void> {
  const limits = { ...defaultIngestLimiters(), ...deps.limiters };
  const recentBatches = deps.recentBatches ?? new RecentBatches();
  const trustCfCountry = deps.trustCfCountry === true;
  // With Postgres down every uncached key fails: log the first failure, then a count per 30 s.
  const lookupErrors = new RepeatThrottle((_key, repeats, windowMs) =>
    app.log.error(
      { repeats, windowSeconds: windowMs / 1000 },
      `ingest key lookup failed: ${repeats} more in the last ${windowMs / 1000}s`,
    ),
  );
  app.addHook('onClose', async () => lookupErrors.close());

  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    '*',
    { parseAs: 'buffer', bodyLimit: LIMITS.maxBodyBytes },
    (_req, body, done) => done(null, body),
  );

  app.options(INGEST_PATH, (request, reply) => {
    cors(request, reply);
    reply
      .header('access-control-allow-methods', 'POST, OPTIONS')
      .header('access-control-allow-headers', 'content-type')
      .header('access-control-max-age', '86400')
      .status(204)
      .send();
  });

  app.post<{ Querystring: IngestQuery }>(
    INGEST_PATH,
    { bodyLimit: LIMITS.maxBodyBytes },
    async (request, reply) => {
      cors(request, reply);
      const ip = request.ip;
      if (!limits.ipRequests.take(ip))
        throw rateLimited(reply, 'Too many requests from this client');

      const key = request.query.k;
      if (!isValidKeyFormat(key)) {
        limits.ipInvalidKeys.take(ip);
        throw new HttpError(401, 'invalid_key', 'Missing or malformed project key');
      }
      if (!deps.keys.isCached(key) && !limits.ipInvalidKeys.canTake(ip)) {
        throw rateLimited(reply, 'Too many unknown project keys from this client', 30);
      }
      const project = await resolveProject(deps.keys, key, request, reply, lookupErrors);
      if (!project) {
        limits.ipInvalidKeys.take(ip);
        throw new HttpError(401, 'invalid_key', 'Unknown project key');
      }
      if (!project.allowOrigin(request.headers.origin)) {
        throw new HttpError(403, 'origin_not_allowed', 'Origin is not allowed for this project');
      }
      if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
        throw new HttpError(400, 'empty_body', 'Request body is empty');
      }
      // A project that is already out of tokens is refused before its body is gunzipped, parsed
      // and normalised; the real cost is still charged below, once the batch has been counted.
      const bucket = `p:${project.id}`;
      if (!limits.projectEvents.canTake(bucket)) throw projectRateLimited(reply);

      const ua = parseUserAgent(request.headers['user-agent']);
      try {
        const batch = deps.service.prepare(
          await decodeBody(request.body, request.query.z === '1'),
          {
            projectId: project.id,
            browser: ua.browser,
            os: ua.os,
            device: ua.device,
            country:
              trustCfCountry && viaTrustedProxy(request)
                ? countryFromHeader(request.headers['cf-ipcountry'])
                : '',
            now: Date.now(),
          },
        );
        const store = async () => {
          if (!limits.projectEvents.take(bucket, batchCost(batch))) {
            throw projectRateLimited(reply);
          }
          await deps.service.store(batch);
        };
        // A retried batch that was already stored is acknowledged without writing it again.
        if (batch.batchId === undefined) await store();
        else await recentBatches.run(project.id, batch.batchId, store);
      } catch (error) {
        throw toHttpError(error, reply);
      }
      if (deps.isWatched?.(project.id)) reply.header(LIVE_HEADER, '1');
      return reply.status(204).send();
    },
  );
}

/** A failing key lookup (Postgres down) is a retryable 503 for the SDK, not a 500. */
async function resolveProject(
  keys: ProjectKeyCache,
  key: string,
  request: FastifyRequest,
  reply: FastifyReply,
  errors: RepeatThrottle,
): Promise<IngestProject | null> {
  try {
    return await keys.resolve(key);
  } catch (error) {
    if (errors.allow(errorKind(error))) {
      request.log.error({ err: error }, 'ingest key lookup failed');
    }
    reply.header('retry-after', '5');
    throw new HttpError(503, 'storage_unavailable', 'Temporarily unable to verify the project key');
  }
}

/** Storage failures are logged by the writer (once per failed insert), not per request here. */
function toHttpError(error: unknown, reply: FastifyReply): unknown {
  if (error instanceof BatchError) return new HttpError(400, 'invalid_batch', error.message);
  if (error instanceof InsertRejectedError) {
    return new HttpError(400, 'rejected_batch', 'The batch contains data that cannot be stored');
  }
  if (error instanceof BackpressureError) {
    reply.header('retry-after', '5');
    return new HttpError(503, 'overloaded', 'Ingest is overloaded, retry shortly');
  }
  if (error instanceof StorageUnavailableError) {
    reply.header('retry-after', '5');
    return new HttpError(503, 'storage_unavailable', 'Temporarily unable to store events');
  }
  return error;
}

/**
 * Whether the request was forwarded by a proxy the server trusts (`TRUST_PROXY`). Only then do
 * proxy-set headers such as `cf-ipcountry` mean anything: with `TRUST_PROXY=false`, or from a
 * peer outside the trusted addresses, the client wrote them itself. `request.ips` is only set
 * with a trust setting, and holds more than the socket address only when a trusted peer
 * forwarded the request. Even then `cf-ipcountry` is read only with `TRUST_CF_COUNTRY=true`: the
 * shipped Caddyfile passes the header on as it arrived, so it is Cloudflare's only when nothing
 * but Cloudflare can reach the proxy.
 */
function viaTrustedProxy(request: FastifyRequest): boolean {
  return (request.ips?.length ?? 0) > 1;
}

function projectRateLimited(reply: FastifyReply): HttpError {
  return rateLimited(reply, 'Event rate limit exceeded for this project');
}

function rateLimited(reply: FastifyReply, message: string, retryAfterSeconds = 1): HttpError {
  reply.header('retry-after', String(retryAfterSeconds));
  return new HttpError(429, 'rate_limited', message);
}

/** Ingest responses carry no credentials, so reflecting the origin is safe. */
function cors(request: FastifyRequest, reply: FastifyReply): void {
  const origin = request.headers.origin;
  if (origin) {
    reply
      .header('access-control-allow-origin', origin)
      .header('access-control-expose-headers', LIVE_HEADER)
      .header('vary', 'Origin');
  }
}
