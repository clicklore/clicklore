import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance, type FastifyServerOptions, LogController } from 'fastify';
import { ElementClassifier } from './ai/classify';
import { createAiService } from './ai/create';
import { InsightStore } from './ai/insights';
import { aiRoutes } from './ai/routes';
import { assistantRoutes } from './assistant/routes';
import { AssistantStore } from './assistant/store';
import { Authenticator } from './auth/authenticator';
import { registerCsrfGuard } from './auth/csrf';
import type { LoginThrottle } from './auth/login-throttle';
import { authRoutes } from './auth/routes';
import { AuthService } from './auth/service';
import { type ClickHouseClient, createClickHouse } from './clickhouse/client';
import { Writer } from './clickhouse/writer';
import type { Config } from './config';
import { createPostgres, type Postgres } from './db/client';
import { registerErrorHandler } from './http/errors';
import { ProjectKeyCache, postgresKeyLoader } from './ingest/project-keys';
import { type IngestLimiters, ingestRoutes } from './ingest/routes';
import { IngestService } from './ingest/service';
import { inputRoutes } from './inputs/routes';
import { LiveDirectory } from './live/directory';
import { LiveHub } from './live/hub';
import { liveRoutes } from './live/routes';
import { clickHouseLiveSource } from './live/source';
import { projectAccessGuard } from './projects/access';
import { projectRoutes } from './projects/routes';
import { ProjectService } from './projects/service';
import { queryRoutes } from './queries/routes';
import { sdkRoutes } from './sdk/routes';

/** Long-lived resources shared by the app; created once and closed on shutdown. */
export interface Services {
  ch: ClickHouseClient;
  pg: Postgres;
  writer: Writer;
}

export function createServices(config: Config): Services {
  const ch = createClickHouse(config.clickhouse);
  return { ch, pg: createPostgres(config.databaseUrl), writer: new Writer(ch) };
}

export async function closeServices(services: Services): Promise<void> {
  await services.writer.flush();
  await Promise.allSettled([services.ch.close(), services.pg.close()]);
}

/** Test seams; production uses the defaults. */
export interface AppOptions {
  ingestLimiters?: Partial<IngestLimiters>;
  loginThrottle?: LoginThrottle;
  /** fetch used for model API calls (tests stub it) */
  aiFetch?: typeof fetch;
  /** start background jobs (AI element classification); the server entry point enables them */
  backgroundJobs?: boolean;
}

export async function buildApp(
  config: Config,
  services: Services,
  options: AppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(config),
    // Fastify's per-request lines are replaced by the single onResponse line below.
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: trustProxyOption(config.trustProxy),
    bodyLimit: 64 * 1024,
    // Upper bound for a whole request; ClickHouse inserts time out earlier (10s) so ingest can
    // still answer 503 instead of the socket being cut.
    requestTimeout: 15_000,
  });
  app.addHook('onResponse', async (request, reply) => {
    const level = reply.statusCode >= 500 ? 'warn' : reply.statusCode >= 400 ? 'info' : 'debug';
    request.log[level](
      {
        method: request.method,
        url: request.url,
        status: reply.statusCode,
        ms: Math.round(reply.elapsedTime),
      },
      'request',
    );
  });

  const { ch, pg, writer } = services;
  writer.setErrorHandler((table, error, rows, dropped) =>
    app.log[dropped ? 'error' : 'warn'](
      { err: error, table, rows, dropped },
      'clickhouse write failed',
    ),
  );
  const auth = new AuthService(pg.db, (error) =>
    app.log.error({ err: error }, 'session purge failed'),
  );
  const authenticator = new Authenticator(auth, config.cookieSecure);
  const projects = new ProjectService(pg.db);
  const keys = new ProjectKeyCache(postgresKeyLoader(pg.db));
  const requireProjectAccess = projectAccessGuard(authenticator, projects);
  const liveDirectory = new LiveDirectory(ch);
  const live = new LiveHub(clickHouseLiveSource(ch, liveDirectory), liveDirectory, {
    onError: (error) => app.log.warn({ err: error }, 'live stream fan-out failed'),
  });
  app.addHook('onClose', async () => live.close());
  const ai = createAiService(config.ai, pg.db, options.aiFetch);
  const insights = new InsightStore(pg.db);
  const classifier = new ElementClassifier({ ai, ch, insights, log: app.log });
  if (options.backgroundJobs) classifier.start();
  app.addHook('onClose', async () => classifier.stop());

  await app.register(cookie);
  registerErrorHandler(app);
  registerCsrfGuard(app, config.webOrigin);

  app.get('/healthz', async () => ({ ok: true }));
  app.get('/readyz', async (_request, reply) => {
    const [chOk, pgOk] = await Promise.all([
      ch.ping().then((r) => r.success),
      pg.sql`SELECT 1`.then(() => true).catch(() => false),
    ]);
    return reply.status(chOk && pgOk ? 200 : 503).send({ clickhouse: chOk, postgres: pgOk });
  });

  // Ingest replaces content-type parsers, so it lives in its own encapsulated context.
  await app.register(async (scope) =>
    ingestRoutes(scope, {
      keys,
      service: new IngestService(writer, (batch) => live.publish(batch)),
      limiters: options.ingestLimiters,
      isWatched: (projectId) => live.subscribers(projectId) > 0,
    }),
  );
  await app.register(async (scope) => sdkRoutes(scope, { bundlePath: config.sdkBundlePath }));
  await app.register(async (scope) =>
    authRoutes(scope, { auth, authenticator, throttle: options.loginThrottle }),
  );
  await app.register(async (scope) =>
    projectRoutes(scope, { ch, authenticator, projects, requireProjectAccess, keys }),
  );
  await app.register(async (scope) => queryRoutes(scope, { ch, requireProjectAccess }));
  await app.register(async (scope) =>
    liveRoutes(scope, { hub: live, authenticator, requireProjectAccess }),
  );
  await app.register(async (scope) =>
    aiRoutes(scope, { ai, insights, classifier, requireProjectAccess }),
  );
  await app.register(async (scope) =>
    assistantRoutes(scope, {
      ai,
      ch,
      store: new AssistantStore(pg.db),
      insights,
      authenticator,
      requireProjectAccess,
    }),
  );
  await app.register(async (scope) =>
    inputRoutes(scope, { ch, db: pg.db, ai, requireProjectAccess }),
  );

  return app;
}

/** A hop count trusts that many proxies closest to the server (same semantics as proxy-addr). */
function trustProxyOption(trust: Config['trustProxy']): FastifyServerOptions['trustProxy'] {
  if (typeof trust !== 'number') return trust;
  return (_address: string, hop: number) => hop < trust;
}

function loggerOptions(config: Config): FastifyServerOptions['logger'] {
  if (config.logLevel === 'silent') return false;
  return {
    level: config.logLevel,
    redact: ['req.headers.cookie', 'req.headers.authorization'],
    ...(config.logPretty && {
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      },
    }),
  };
}
