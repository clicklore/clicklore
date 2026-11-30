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
import { registerRequestLog } from './http/request-log';
import { endStreams } from './http/streams';
import { ProjectKeyCache, postgresKeyLoader } from './ingest/project-keys';
import { type IngestLimiters, ingestRoutes } from './ingest/routes';
import { IngestService } from './ingest/service';
import { inputRoutes } from './inputs/routes';
import { errorKind, RepeatThrottle } from './lib/log-throttle';
import type { TokenBuckets } from './lib/token-bucket';
import { LiveDirectory } from './live/directory';
import { LiveHub } from './live/hub';
import { liveRoutes } from './live/routes';
import { clickHouseLiveSource } from './live/source';
import { ProjectGate, requireProjectScope, useProjectGate } from './projects/access';
import { projectItemRoutes, projectRoutes } from './projects/routes';
import { ProjectService } from './projects/service';
import { queryRoutes } from './queries/routes';
import { sdkRoutes } from './sdk/routes';
import { newInviteThrottle } from './workspaces/invite-throttle';
import { InviteService } from './workspaces/invites';
import { workspaceRoutes } from './workspaces/routes';
import { WorkspaceService } from './workspaces/service';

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
  /** per-IP limit on invite lookups (preview, accept, signup through an invite) */
  inviteThrottle?: TokenBuckets;
  /** fetch used for model API calls (tests stub it) */
  aiFetch?: typeof fetch;
  /**
   * start background jobs (AI element classification); the server entry point enables them, and
   * `BACKGROUND_JOBS=false` keeps them off (e.g. on all but one instance)
   */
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
    // Node's requestTimeout bounds only *receiving* the request (headers + body), against slow
    // clients; it does not limit handlers. Those bound their own work: ClickHouse cancels inserts
    // after 10 s (writer) and reads after 25 s (`select`).
    requestTimeout: 15_000,
  });
  registerRequestLog(app);

  const { ch, pg, writer } = services;
  // An outage fails every insert the same way: the first failure of a kind is logged with its
  // stack, the repeats are counted into one line per 30 s.
  const writeErrors = new RepeatThrottle((key, repeats, windowMs) =>
    app.log.error(
      { failure: key, repeats, windowSeconds: windowMs / 1000 },
      `clickhouse write failed: ${repeats} more in the last ${windowMs / 1000}s`,
    ),
  );
  app.addHook('onClose', async () => writeErrors.close());
  writer.setErrorHandler((table, error, failure) => {
    if (!writeErrors.allow(`${table}: ${errorKind(error)}`)) return;
    app.log[failure.retrying < failure.rows ? 'error' : 'warn'](
      { err: error, table, ...failure },
      'clickhouse write failed',
    );
  });
  const auth = new AuthService(
    pg.db,
    (error) => app.log.error({ err: error }, 'session purge failed'),
    config.signupMode,
  );
  const authenticator = new Authenticator(auth, config.cookieSecure);
  const projects = new ProjectService(pg.db);
  const keys = new ProjectKeyCache(postgresKeyLoader(pg.db));
  const gate = new ProjectGate(authenticator, projects, auth);
  const liveDirectory = new LiveDirectory(ch);
  const live = new LiveHub(clickHouseLiveSource(ch, liveDirectory), liveDirectory, {
    onError: (error) => app.log.warn({ err: error }, 'live stream fan-out failed'),
  });
  app.addHook('onClose', async () => live.close());
  const ai = createAiService(config.ai, pg.db, options.aiFetch);
  const insights = new InsightStore(pg.db);
  const classifier = new ElementClassifier({ ai, ch, insights, log: app.log });
  if (options.backgroundJobs && config.backgroundJobs) classifier.start();
  app.addHook('onClose', async () => classifier.stop());
  // Open event streams would keep `close()` waiting forever (see http/streams.ts).
  app.addHook('preClose', async () => {
    endStreams(app);
  });
  requireProjectScope(app);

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
      trustCfCountry: config.trustCfCountry,
    }),
  );
  await app.register(async (scope) => sdkRoutes(scope, { bundlePath: config.sdkBundlePath }));
  const inviteThrottle = options.inviteThrottle ?? newInviteThrottle();
  await app.register(async (scope) =>
    authRoutes(scope, { auth, authenticator, throttle: options.loginThrottle, inviteThrottle }),
  );
  await app.register(async (scope) =>
    workspaceRoutes(scope, {
      authenticator,
      workspaces: new WorkspaceService(pg.db),
      invites: new InviteService(pg.db),
      webOrigin: config.webOrigin,
      inviteThrottle,
    }),
  );
  const projectDeps = {
    ch,
    authenticator,
    projects,
    keys,
    maxProjectsPerWorkspace: config.maxProjectsPerWorkspace,
  };
  await app.register(async (scope) => projectRoutes(scope, projectDeps));
  // Every `/api/projects/:id/...` route lives in this scope: the tenant gate runs before each
  // handler (`requireProjectScope` rejects such routes registered anywhere else).
  await app.register(async (scope) => {
    useProjectGate(scope, gate);
    await scope.register(async (s) => projectItemRoutes(s, projectDeps));
    await scope.register(async (s) => queryRoutes(s, { ch, insights }));
    await scope.register(async (s) => liveRoutes(s, { hub: live, gate }));
    await scope.register(async (s) => aiRoutes(s, { ai, insights, classifier }));
    await scope.register(async (s) =>
      assistantRoutes(s, { ai, ch, store: new AssistantStore(pg.db), insights }),
    );
    await scope.register(async (s) => inputRoutes(s, { ch, db: pg.db, ai }));
  });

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
