import { Writable } from 'node:stream';
import Fastify, { LogController } from 'fastify';
import { describe, expect, it } from 'vitest';
import { redactUrl, registerRequestLog } from './request-log';

describe('redactUrl', () => {
  it('hides the ingest key and keeps everything else', () => {
    expect(redactUrl('/v1/b?k=cl_live_abc123')).toBe('/v1/b?k=[redacted]');
    expect(redactUrl('/v1/b?z=1&k=cl_live_abc123&x=2')).toBe('/v1/b?z=1&k=[redacted]&x=2');
    expect(redactUrl('/v1/b?%6B=cl_live_abc123')).toBe('/v1/b?%6B=[redacted]');
    expect(redactUrl('/v1/b?k=a&k=b')).toBe('/v1/b?k=[redacted]&k=[redacted]');
  });

  it('leaves URLs without a key alone', () => {
    expect(redactUrl('/api/projects/1/overview')).toBe('/api/projects/1/overview');
    expect(redactUrl('/api/x?kind=button&k')).toBe('/api/x?kind=button&k');
    expect(redactUrl('/api/x?key=1')).toBe('/api/x?key=1');
  });
});

interface Line {
  level: number;
  msg: string;
  url?: string;
  status?: number;
  byStatus?: Record<string, number>;
}

async function appWithLog() {
  const lines: Line[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      done();
    },
  });
  const app = Fastify({
    logger: { level: 'info', stream },
    logController: new LogController({ disableRequestLogging: true }),
  });
  registerRequestLog(app);
  app.post('/v1/b', async (request, reply) => {
    const status = Number((request.query as { s?: string }).s ?? 204);
    return reply.status(status).send();
  });
  app.get('/api/thing', async (_request, reply) => reply.status(404).send());
  app.get('/api/boom', async (_request, reply) => reply.status(500).send());
  await app.ready();
  return { app, lines };
}

const INFO = 30;
const WARN = 40;

describe('request log', () => {
  it('summarises ingest refusals instead of logging each one, with the key redacted', async () => {
    const { app, lines } = await appWithLog();
    for (let i = 0; i < 25; i++) {
      await app.inject({ method: 'POST', url: `/v1/b?k=cl_guess_${i}&s=401` });
    }
    await app.inject({ method: 'POST', url: '/v1/b?k=cl_x&s=429' });
    await app.inject({ method: 'POST', url: '/v1/b?k=cl_x&s=204' });
    expect(lines).toEqual([]);

    await app.close();
    expect(lines).toEqual([
      expect.objectContaining({
        level: INFO,
        msg: 'ingest requests refused',
        byStatus: { '401': 25, '429': 1 },
      }),
    ]);
  });

  it('counts ingest 503s too, and summarises them at warn', async () => {
    const { app, lines } = await appWithLog();
    await app.inject({ method: 'POST', url: '/v1/b?k=cl_x&s=503' });
    await app.inject({ method: 'POST', url: '/v1/b?k=cl_x&s=503' });
    await app.close();
    expect(lines).toEqual([expect.objectContaining({ level: WARN, byStatus: { '503': 2 } })]);
  });

  it('keeps one line per 4xx/5xx elsewhere, and never logs the key', async () => {
    const { app, lines } = await appWithLog();
    await app.inject({ method: 'GET', url: '/api/thing' });
    await app.inject({ method: 'GET', url: '/api/boom' });
    await app.inject({ method: 'POST', url: '/v1/b?k=cl_secret&s=500' });
    expect(lines.map((l) => [l.level, l.status, l.url])).toEqual([
      [INFO, 404, '/api/thing'],
      [WARN, 500, '/api/boom'],
      [WARN, 500, '/v1/b?k=[redacted]&s=500'],
    ]);
    expect(JSON.stringify(lines)).not.toContain('cl_secret');
    await app.close();
  });
});
