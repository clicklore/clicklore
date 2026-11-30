import { gzipSync } from 'node:zlib';
import { INGEST_PATH } from '@clicklore/protocol';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedBatch } from '../clickhouse/rows';
import { registerErrorHandler } from '../http/errors';
import { TokenBuckets } from '../lib/token-bucket';
import type { IngestContext } from './normalize';
import { ProjectKeyCache } from './project-keys';
import { type IngestLimiters, ingestRoutes } from './routes';
import type { IngestService } from './service';

const KEY = 'cl_dev_playground';
const URL = `${INGEST_PATH}?k=${KEY}`;
const PROXY = '10.0.0.5';

/** Records what reaches the service; every batch counts as `events` rows. */
class FakeService {
  prepared: IngestContext[] = [];
  stored = 0;
  events = 1;

  prepare(_batch: unknown, ctx: IngestContext): NormalizedBatch {
    this.prepared.push(ctx);
    return {
      events: Array.from({ length: this.events }) as NormalizedBatch['events'],
      elements: [],
      persons: [],
      dropped: 0,
    };
  }

  async store(): Promise<{ accepted: number; dropped: number }> {
    this.stored++;
    return { accepted: this.events, dropped: 0 };
  }
}

let app: FastifyInstance | undefined;

async function build(
  trustProxy: FastifyServerOptions['trustProxy'],
  limiters: Partial<IngestLimiters> = {},
  trustCfCountry?: boolean,
): Promise<{ app: FastifyInstance; service: FakeService }> {
  const service = new FakeService();
  const instance = Fastify({ trustProxy });
  registerErrorHandler(instance);
  await instance.register(async (scope) =>
    ingestRoutes(scope, {
      keys: new ProjectKeyCache(async () => ({ id: 7, allowedOrigins: [] })),
      service: service as unknown as IngestService,
      limiters,
      trustCfCountry,
    }),
  );
  app = instance;
  return { app: instance, service };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const send = (
  instance: FastifyInstance,
  options: { url?: string; payload?: Buffer | string; headers?: Record<string, string> } = {},
  remoteAddress = '203.0.113.9',
) =>
  instance.inject({
    method: 'POST',
    url: options.url ?? URL,
    remoteAddress,
    headers: { 'content-type': 'text/plain', ...options.headers },
    payload: options.payload ?? '{}',
  });

describe('ingest project quota', () => {
  it('refuses an exhausted project before decoding the body', async () => {
    // room for one batch of 1 request + 1 event, and no refill within the test
    const projectEvents = new TokenBuckets(2, 0.001);
    const { app, service } = await build(false, { projectEvents });
    expect((await send(app)).statusCode).toBe(204);
    expect(service.prepared).toHaveLength(1);

    // not gzip: decoding it would answer 400 invalid_batch
    const garbage = await send(app, { url: `${URL}&z=1`, payload: Buffer.from('not gzip') });
    expect(garbage.statusCode).toBe(429);
    expect(garbage.json()).toMatchObject({ error: { code: 'rate_limited' } });
    expect(garbage.headers['retry-after']).toBe('1');

    const valid = await send(app, { url: `${URL}&z=1`, payload: gzipSync('{}') });
    expect(valid.statusCode).toBe(429);
    expect(service.prepared).toHaveLength(1);
    expect(service.stored).toBe(1);
  });

  it('still decodes while tokens remain, and charges the real cost after parsing', async () => {
    const projectEvents = new TokenBuckets(10, 0.001);
    const { app, service } = await build(false, { projectEvents });
    const garbage = await send(app, { url: `${URL}&z=1`, payload: Buffer.from('not gzip') });
    expect(garbage.statusCode).toBe(400);
    expect(garbage.json()).toMatchObject({ error: { code: 'invalid_batch' } });

    // the pre-check lets a batch through that the bucket cannot pay for: parsed, not stored
    service.events = 50;
    expect((await send(app)).statusCode).toBe(429);
    expect(service.prepared).toHaveLength(1);
    expect(service.stored).toBe(0);
    // a refused batch takes nothing: one that fits (1 + 9) is still stored
    service.events = 9;
    expect((await send(app)).statusCode).toBe(204);
    expect(service.stored).toBe(1);
    expect(projectEvents.canTake('p:7')).toBe(false);
  });
});

describe('ingest country (cf-ipcountry)', () => {
  const spoof = { 'cf-ipcountry': 'PL', 'x-forwarded-for': '198.51.100.7' };
  /** the hop-count form used by the Docker stack (TRUST_PROXY=1) */
  const oneHop = (_address: string, hop: number) => hop < 1;

  async function country(
    trustProxy: FastifyServerOptions['trustProxy'],
    trustCfCountry: boolean | undefined,
    remoteAddress?: string,
  ): Promise<string | undefined> {
    const { app, service } = await build(trustProxy, {}, trustCfCountry);
    expect((await send(app, { headers: spoof }, remoteAddress)).statusCode).toBe(204);
    await app.close();
    return service.prepared[0]?.country;
  }

  describe('without TRUST_CF_COUNTRY (the default)', () => {
    it('leaves the country empty even on requests forwarded by a trusted proxy', async () => {
      expect(await country([PROXY], undefined, PROXY)).toBe('');
      expect(await country([PROXY], false, PROXY)).toBe('');
      expect(await country(oneHop, false, PROXY)).toBe('');
    });

    it('leaves the country empty from an untrusted peer and without a trusted proxy', async () => {
      expect(await country([PROXY], false)).toBe('');
      expect(await country(false, false)).toBe('');
    });
  });

  describe('with TRUST_CF_COUNTRY=true', () => {
    it('reads the header on requests forwarded by a trusted proxy', async () => {
      expect(await country([PROXY], true, PROXY)).toBe('PL');
      expect(await country(oneHop, true, PROXY)).toBe('PL');
    });

    it('ignores the header from a peer that is not a trusted proxy', async () => {
      expect(await country([PROXY], true)).toBe('');
    });

    it('ignores the header without a trusted proxy (TRUST_PROXY=false)', async () => {
      expect(await country(false, true)).toBe('');
      expect(await country(false, true, PROXY)).toBe('');
    });
  });
});
