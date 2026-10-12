import { parseElementId } from '@clicklore/protocol';
import type { FastifyInstance } from 'fastify';
import { AiError } from '../ai/model';
import { type AiService, aiHttpError } from '../ai/service';
import type { ClickHouseClient } from '../clickhouse/client';
import type { Db } from '../db/client';
import { badRequest } from '../http/errors';
import { accessOf } from '../projects/access';
import { boundedInt, optionalText } from '../queries/params';
import { parseRange } from '../queries/range';
import { queryInputs, queryInputValues } from './queries';
import { inputThemesFor } from './themes';

export interface InputDeps {
  ch: ClickHouseClient;
  db: Db;
  ai: AiService;
}

type Query = Record<string, unknown>;

function elementParam(params: unknown): number {
  const id = parseElementId((params as { elementId?: string }).elementId ?? '');
  if (id === null) throw badRequest('Invalid element id');
  return id;
}

/** Captured field values (opt-in capture) and their AI themes. */
export async function inputRoutes(app: FastifyInstance, deps: InputDeps): Promise<void> {
  const { ch } = deps;

  app.get('/api/projects/:id/inputs', async (request) => {
    const { project } = accessOf(request);
    return queryInputs(ch, project.id, parseRange(request.query as Query));
  });

  app.get('/api/projects/:id/inputs/:elementId', async (request) => {
    const { project } = accessOf(request);
    const query = request.query as Query;
    return queryInputValues(ch, project.id, parseRange(query), elementParam(request.params), {
      q: optionalText(query.q, 100),
      limit: boundedInt(query.limit, 50, 1, 200),
      offset: boundedInt(query.offset, 0, 0, 100_000),
    });
  });

  app.post('/api/projects/:id/inputs/:elementId/themes', async (request) => {
    const { project } = accessOf(request);
    try {
      return await inputThemesFor(
        deps,
        project.id,
        elementParam(request.params),
        parseRange(request.query as Query),
      );
    } catch (error) {
      // a model failure is a 502/504 the UI can show, not an internal error
      if (!(error instanceof AiError)) throw error;
      request.log.warn({ err: error }, 'input themes failed');
      throw aiHttpError(error);
    }
  });
}
