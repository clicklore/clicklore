import type { TrailEvent } from '@clicklore/protocol/api';
import { HttpError } from '../../http/errors';
import { parseRange } from '../../queries/range';
import { queryPersonDetail, querySession } from '../../queries/sessions';
import { cut } from './resolve';
import { compactTraits } from './search';
import { defineTool, ToolInputError } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const getPerson = defineTool<{ personId: string }>({
  name: 'get_person',
  description:
    'Profile of one person over the last 90 days: traits, activity totals, most clicked elements ' +
    'and recent sessions. Needs an exact personId (use search_people to find it from a name or email).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['personId'],
    properties: { personId: { type: 'string', minLength: 1, maxLength: 128 } },
  },
  async execute(ctx, args) {
    let detail: Awaited<ReturnType<typeof queryPersonDetail>>;
    try {
      detail = await queryPersonDetail(
        ctx.ch,
        ctx.projectId,
        parseRange({ range: '90d' }, new Date(ctx.now)),
        args.personId,
      );
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        throw new ToolInputError(
          `No person "${cut(args.personId, 60)}" with activity in the last 90 days. Use search_people first.`,
        );
      }
      throw error;
    }
    const { person } = detail;
    const name = person.traits.name ?? person.traits.email ?? person.userId ?? 'anonymous visitor';
    return {
      label: `Profile of ${cut(String(name), 40)}`,
      rows: null,
      data: {
        personId: person.personId,
        userId: person.userId,
        traits: compactTraits(person.traits),
        firstSeen: person.firstSeen,
        lastSeen: person.lastSeen,
        sessions: person.sessions,
        events: person.events,
        clicks: person.clicks,
        friction: person.friction,
        topElements: detail.topElements.slice(0, 8).map((t) => ({
          label: t.element.label,
          component: t.element.component,
          clicks: t.clicks,
        })),
        recentSessions: detail.sessions.slice(0, 5).map((s) => ({
          sessionId: s.id,
          start: s.start,
          minutes: Math.round(s.durationMs / 60_000),
          pages: s.pages,
          clicks: s.clicks,
          friction: s.friction,
          entryRoute: s.entryRoute,
        })),
      },
    };
  },
});

interface TrailArgs {
  sessionId: string;
  limit?: number;
}

export const getSessionTrail = defineTool<TrailArgs>({
  name: 'get_session_trail',
  description:
    'Step-by-step trail of one session (pages, clicks, friction, errors) as compact text lines, ' +
    'to explain what a person did or where they got stuck.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['sessionId'],
    properties: {
      sessionId: { type: 'string', pattern: UUID.source, description: 'Session id (uuid)' },
      limit: { type: 'integer', minimum: 5, maximum: 200, description: 'Max lines, default 80' },
    },
  },
  async execute(ctx, args) {
    let session: Awaited<ReturnType<typeof querySession>>;
    try {
      session = await querySession(ctx.ch, ctx.projectId, args.sessionId.toLowerCase());
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        throw new ToolInputError('Session not found');
      }
      throw error;
    }
    const lines = session.events.slice(0, args.limit ?? 80).map(trailLine);
    return {
      label: `Session trail (${lines.length} steps)`,
      rows: lines.length,
      data: {
        personId: session.session.personId,
        start: session.session.start,
        device: `${session.session.browser} · ${session.session.os} · ${session.session.device}`,
        trail: lines,
        truncated: session.events.length > lines.length,
      },
    };
  },
});

function trailLine(e: TrailEvent): string {
  const time = e.ts.slice(11, 19);
  const target = e.element ? ` "${cut(e.label ?? e.element.label ?? e.element.kind, 60)}"` : '';
  const detail = e.detail ? ` (${cut(e.detail, 100)})` : '';
  return `${time} ${e.type}${target} on ${e.route}${detail}`;
}
