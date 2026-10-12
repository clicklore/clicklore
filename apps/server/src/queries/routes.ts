import { parseElementId } from '@clicklore/protocol';
import type { FastifyInstance } from 'fastify';
import type { ClickHouseClient } from '../clickhouse/client';
import { badRequest } from '../http/errors';
import { isUuid } from '../lib/uuid';
import { accessOf } from '../projects/access';
import { queryElementDetail } from './element-detail';
import { parseElementsParams, queryElements } from './elements';
import { queryFriction } from './friction';
import { queryOverview } from './overview';
import { queryPages } from './pages';
import { boundedInt, optionalBool, optionalText } from './params';
import { queryPeople } from './people';
import { parseRange } from './range';
import { queryPersonDetail, querySession } from './sessions';

export interface QueryDeps {
  ch: ClickHouseClient;
}

type Query = Record<string, unknown>;
type Params = Record<string, string>;

/** Read-only analytics endpoints; registered inside the project scope (member access). */
export async function queryRoutes(app: FastifyInstance, deps: QueryDeps): Promise<void> {
  const { ch } = deps;

  app.get('/api/projects/:id/overview', async (request) => {
    const { project } = accessOf(request);
    return queryOverview(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/elements', async (request) => {
    const { project } = accessOf(request);
    const query = request.query as Query;
    return queryElements(ch, project.id, parseRange(query), parseElementsParams(query));
  });

  app.get('/api/projects/:id/elements/:elementId', async (request) => {
    const { project } = accessOf(request);
    const elementId = parseElementId((request.params as Params).elementId ?? '');
    if (elementId === null || elementId === 0) throw badRequest('Invalid element id');
    return queryElementDetail(ch, project.id, parseRange(request.query as Query), elementId);
  });

  app.get('/api/projects/:id/friction', async (request) => {
    const { project } = accessOf(request);
    return queryFriction(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/pages', async (request) => {
    const { project } = accessOf(request);
    return queryPages(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/people', async (request) => {
    const { project } = accessOf(request);
    const query = request.query as Query;
    return queryPeople(ch, project.id, parseRange(query), {
      q: optionalText(query.q, 100),
      identified: optionalBool(query.identified),
      limit: boundedInt(query.limit, 50, 1, 200),
      offset: boundedInt(query.offset, 0, 0, 100_000),
    });
  });

  app.get('/api/projects/:id/people/:personId', async (request) => {
    const { project } = accessOf(request);
    const personId = (request.params as Params).personId ?? '';
    if (personId.length === 0 || personId.length > 128) throw badRequest('Invalid person id');
    return queryPersonDetail(ch, project.id, parseRange(request.query as Query), personId);
  });

  app.get('/api/projects/:id/sessions/:sessionId', async (request) => {
    const { project } = accessOf(request);
    const sessionId = (request.params as Params).sessionId ?? '';
    if (!isUuid(sessionId)) throw badRequest('Invalid session id');
    return querySession(ch, project.id, sessionId.toLowerCase());
  });
}
