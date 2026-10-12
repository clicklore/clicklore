import { parseElementId } from '@clicklore/protocol';
import type { FastifyInstance } from 'fastify';
import type { ClickHouseClient } from '../clickhouse/client';
import { badRequest } from '../http/errors';
import type { RequireProjectAccess } from '../projects/access';
import { queryElementDetail } from './element-detail';
import { parseElementsParams, queryElements } from './elements';
import { queryFriction } from './friction';
import { queryLive } from './live';
import { queryOverview } from './overview';
import { queryPages } from './pages';
import { boundedInt, optionalBool, optionalText } from './params';
import { queryPeople } from './people';
import { parseRange } from './range';
import { queryPersonDetail, querySession } from './sessions';

export interface QueryDeps {
  ch: ClickHouseClient;
  requireProjectAccess: RequireProjectAccess;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Query = Record<string, unknown>;
type Params = Record<string, string>;

/** Read-only analytics endpoints; every route is gated by `requireProjectAccess`. */
export async function queryRoutes(app: FastifyInstance, deps: QueryDeps): Promise<void> {
  const { ch, requireProjectAccess } = deps;

  app.get('/api/projects/:id/overview', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    return queryOverview(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/elements', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const query = request.query as Query;
    return queryElements(ch, project.id, parseRange(query), parseElementsParams(query));
  });

  app.get('/api/projects/:id/elements/:elementId', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const elementId = parseElementId((request.params as Params).elementId ?? '');
    if (elementId === null) throw badRequest('Invalid element id');
    return queryElementDetail(ch, project.id, parseRange(request.query as Query), elementId);
  });

  app.get('/api/projects/:id/friction', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    return queryFriction(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/pages', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    return queryPages(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/people', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const query = request.query as Query;
    return queryPeople(ch, project.id, parseRange(query), {
      q: optionalText(query.q, 100),
      identified: optionalBool(query.identified),
      limit: boundedInt(query.limit, 50, 1, 200),
      offset: boundedInt(query.offset, 0, 0, 100_000),
    });
  });

  app.get('/api/projects/:id/people/:personId', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const personId = (request.params as Params).personId ?? '';
    if (personId.length === 0 || personId.length > 128) throw badRequest('Invalid person id');
    return queryPersonDetail(ch, project.id, parseRange(request.query as Query), personId);
  });

  app.get('/api/projects/:id/sessions/:sessionId', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const sessionId = (request.params as Params).sessionId ?? '';
    if (!UUID.test(sessionId)) throw badRequest('Invalid session id');
    return querySession(ch, project.id, sessionId.toLowerCase());
  });

  app.get('/api/projects/:id/live', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    const since = (request.query as Query).since;
    const sinceMs = since === undefined || since === '' ? undefined : Date.parse(String(since));
    if (sinceMs !== undefined && Number.isNaN(sinceMs))
      throw badRequest('`since` must be an ISO timestamp');
    return queryLive(ch, project.id, sinceMs);
  });
}
