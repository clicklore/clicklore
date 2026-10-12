import type {
  AskRequest,
  AssistantThreadResponse,
  AssistantThreadsResponse,
} from '@clicklore/protocol/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { InsightStore } from '../ai/insights';
import type { ChatMessage } from '../ai/model';
import { type AiService, aiHttpError } from '../ai/service';
import { TOOL_QUERY_SETTINGS, type ToolContext } from '../ai/tools';
import type { ClickHouseClient } from '../clickhouse/client';
import { badRequest, notFound, tooManyRequests } from '../http/errors';
import { asBody, requiredString } from '../http/validate';
import { isUuid } from '../lib/uuid';
import { accessOf } from '../projects/access';
import { runAgent } from './agent';
import { RouteDirectory, systemPrompt } from './prompt';
import { DeltaBuffer, openSse } from './sse';
import type { AssistantStore } from './store';

export interface AssistantDeps {
  ai: AiService;
  ch: ClickHouseClient;
  store: AssistantStore;
  insights: InsightStore;
}

const MAX_QUESTION = 2000;
/** Earlier turns sent back to the model (newest kept), by characters (~4 per token). */
const HISTORY_CHARS = 12_000;
/** Questions one user can have running at once (each one can spend several model rounds). */
const MAX_IN_FLIGHT = 2;

export async function assistantRoutes(app: FastifyInstance, deps: AssistantDeps): Promise<void> {
  const { ai, ch, store, insights } = deps;
  const routes = new RouteDirectory(ch);
  const inFlight = new Map<string, number>();

  app.get('/api/projects/:id/assistant/threads', async (request) => {
    const { project, user } = accessOf(request);
    const response: AssistantThreadsResponse = {
      threads: await store.threads(project.id, user.id),
    };
    return response;
  });

  app.get('/api/projects/:id/assistant/threads/:threadId', async (request) => {
    const { project, user } = accessOf(request);
    const thread = await store.thread(project.id, user.id, threadIdParam(request.params));
    if (!thread) throw notFound('Thread not found');
    const response: AssistantThreadResponse = { thread, messages: await store.messages(thread.id) };
    return response;
  });

  app.delete('/api/projects/:id/assistant/threads/:threadId', async (request, reply) => {
    const { project, user } = accessOf(request);
    if (!(await store.deleteThread(project.id, user.id, threadIdParam(request.params)))) {
      throw notFound('Thread not found');
    }
    return reply.status(204).send();
  });

  /** Streams one answer (SSE) and stores it with its question. */
  const answer = async (
    request: FastifyRequest,
    reply: FastifyReply,
    project: { id: number; name: string },
    userId: string,
    ask: AskRequest,
  ) => {
    const existing = ask.threadId ? await store.thread(project.id, userId, ask.threadId) : null;
    if (ask.threadId && !existing) throw notFound('Thread not found');
    const history = existing ? await store.messages(existing.id) : [];
    const thread = existing ?? (await store.createThread(project.id, userId, ask.message));
    const [routeList, areaNames] = await Promise.all([
      routes.routes(project.id),
      insights.areaNames(project.id),
    ]);

    const sse = openSse(reply);
    const deltas = new DeltaBuffer((text) => sse.send('delta', { text }));
    sse.send('thread', { thread });
    try {
      const now = Date.now();
      const tools: ToolContext = {
        ch,
        query: { signal: sse.signal, settings: TOOL_QUERY_SETTINGS },
        log: request.log,
        projectId: project.id,
        now,
        areas: (ids) => insights.areas(project.id, ids),
      };
      const messages: ChatMessage[] = [
        {
          role: 'system',
          content: systemPrompt(
            { projectName: project.name, routes: routeList, areas: areaNames },
            new Date(now),
          ),
        },
        ...historyMessages(history),
        { role: 'user', content: ask.message },
      ];
      const result = await runAgent({
        ai,
        tools,
        messages,
        affinity: `assistant-${thread.id}`,
        signal: sse.signal,
        onStep: (step) => {
          deltas.flush();
          sse.send('step', { step });
        },
        onDelta: (text) => deltas.push(text),
      });
      deltas.flush();
      // The question is stored together with its answer, so a stopped or failed ask leaves no
      // orphan question behind (a retry would otherwise store it twice).
      const message = await store.addExchange(thread.id, ask.message, {
        content: result.content,
        steps: result.steps,
        usage: result.usage,
        trace: result.trace,
      });
      sse.send('done', { message });
    } catch (error) {
      deltas.flush();
      // A brand-new thread whose first ask never completed has no messages: don't keep it.
      if (!existing) {
        await store.deleteThread(project.id, userId, thread.id).catch(() => undefined);
      }
      if (!sse.signal.aborted) {
        const failure = aiHttpError(error);
        if (failure.status >= 500 && failure.code === 'internal') {
          request.log.error({ err: error }, 'assistant failed');
        } else {
          request.log.warn({ err: error, code: failure.code }, 'assistant failed');
        }
        sse.send('error', { code: failure.code, message: failure.message });
      }
    } finally {
      sse.close();
    }
  };

  app.post('/api/projects/:id/assistant/ask', async (request, reply) => {
    const { project, user } = accessOf(request);
    const ask = parseAsk(request.body);
    // Fail with a normal JSON error (not a stream) when the request can't be served at all.
    await ai.assertWithinBudget(project.id);
    const running = inFlight.get(user.id) ?? 0;
    if (running >= MAX_IN_FLIGHT) {
      throw tooManyRequests('Wait for your other questions to finish first.');
    }
    inFlight.set(user.id, running + 1);
    try {
      await answer(request, reply, project, user.id, ask);
    } finally {
      const left = (inFlight.get(user.id) ?? 1) - 1;
      if (left > 0) inFlight.set(user.id, left);
      else inFlight.delete(user.id);
    }
  });
}

function parseAsk(body: unknown): AskRequest {
  const parsed = asBody(body);
  const message = requiredString(parsed, 'message', 1, MAX_QUESTION);
  const threadId = parsed.threadId;
  if (threadId !== undefined && (typeof threadId !== 'string' || !isUuid(threadId))) {
    throw badRequest('`threadId` must be a thread id');
  }
  return threadId === undefined ? { message } : { message, threadId: threadId.toLowerCase() };
}

function threadIdParam(params: unknown): string {
  const id = (params as { threadId?: string }).threadId ?? '';
  if (!isUuid(id)) throw badRequest('Invalid thread id');
  return id.toLowerCase();
}

/** Previous turns as plain user/assistant messages (no tool traces), newest within budget. */
function historyMessages(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
): ChatMessage[] {
  const out: ChatMessage[] = [];
  let budget = HISTORY_CHARS;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]!;
    if (m.content.length > budget) break;
    budget -= m.content.length;
    out.unshift({ role: m.role, content: m.content });
  }
  // A history must start with a user turn.
  while (out[0]?.role === 'assistant') out.shift();
  return out;
}
