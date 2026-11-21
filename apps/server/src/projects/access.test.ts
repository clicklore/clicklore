import type { Role } from '@clicklore/protocol/api';
import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { forbidden, notFound, registerErrorHandler } from '../http/errors';
import {
  accessOf,
  type ProjectGate,
  type RequestProjectAccess,
  requireProjectScope,
  useProjectGate,
} from './access';
import { hasRole } from './service';

/** Gate stand-in: user `u1` is a `member` of project 1 and nothing else. */
function fakeGate() {
  let checks = 0;
  const gate: Pick<ProjectGate, 'check'> = {
    async check(request, _reply, minimum: Role = 'member') {
      checks++;
      const id = Number((request.params as { id: string }).id);
      if (id !== 1) throw notFound('Project not found');
      if (!hasRole('member', minimum)) throw forbidden(`Requires the ${minimum} role`);
      return {
        project: {
          id: 1,
          workspaceId: 'w',
          role: 'member',
          name: 'P',
          key: 'k',
          allowedOrigins: [],
          createdAt: '',
        },
        role: 'member',
        user: { id: 'u1', email: 'u1@example.com', name: 'U' },
      } satisfies RequestProjectAccess;
    },
  };
  return { gate, checks: () => checks };
}

async function appWith(register: (app: FastifyInstance) => Promise<void>) {
  const app = Fastify();
  registerErrorHandler(app);
  requireProjectScope(app);
  await register(app);
  await app.ready();
  return app;
}

describe('project scope', () => {
  it('runs the gate before handlers and honours route minRole', async () => {
    const { gate, checks } = fakeGate();
    const app = await appWith(async (app) => {
      await app.register(async (scope) => {
        useProjectGate(scope, gate);
        await scope.register(async (s) => {
          s.get('/api/projects/:id/thing', async (request) => accessOf(request).project.id);
          s.post('/api/projects/:id/admin', { config: { minRole: 'admin' } }, async () => 'ok');
        });
      });
    });
    expect((await app.inject('/api/projects/1/thing')).body).toBe('1');
    expect((await app.inject('/api/projects/2/thing')).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/projects/1/admin' })).statusCode).toBe(
      403,
    );
    expect(checks()).toBe(3);
  });

  it('refuses to start with a project route outside the scope', async () => {
    await expect(
      appWith(async (app) => {
        await app.register(async (scope) => {
          scope.get('/api/projects/:id/ungated', async () => 'oops');
        });
      }),
    ).rejects.toThrow(/project scope/);
    await expect(
      appWith(async (app) => {
        app.get('/api/projects/:id', async () => 'oops');
      }),
    ).rejects.toThrow(/project scope/);
    // routes that are not about one project may live anywhere
    await expect(
      appWith(async (app) => {
        app.get('/api/projects', async () => []);
        app.get('/api/projectsx/:id', async () => []);
      }),
    ).resolves.toBeDefined();
  });
});
