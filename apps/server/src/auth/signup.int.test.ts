import { randomUUID } from 'node:crypto';
import type { MeResponse } from '@clicklore/protocol/api';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, closeServices, createServices, type Services } from '../app';
import { type Config, loadConfig, type SignupMode } from '../config';
import { runMigrations } from '../migrations';
import { integrationInfra } from '../testing/infra';
import { createScratchDatabase, type ScratchDatabase } from '../testing/scratch-db';
import type { SignupState } from './signup';

/**
 * Signup modes and the per-workspace project limit, each against its own empty Postgres
 * database (so "no users yet" is true). Skipped automatically when the infra is down.
 */

const base = { ...loadConfig(), logLevel: 'silent' as const };
const reachable = await integrationInfra(base);

interface Instance {
  app: FastifyInstance;
  services: Services;
  scratch: ScratchDatabase;
  config: Config;
}

async function instance(signupMode: SignupMode, maxProjectsPerWorkspace = 20): Promise<Instance> {
  const scratch = await createScratchDatabase(base.databaseUrl);
  const config: Config = {
    ...base,
    databaseUrl: scratch.url,
    signupMode,
    maxProjectsPerWorkspace,
  };
  const services = createServices(config);
  await runMigrations(services.pg, services.ch);
  const app = await buildApp(config, services);
  return { app, services, scratch, config };
}

async function close(i: Instance | undefined): Promise<void> {
  if (!i) return;
  await i.app.close();
  await closeServices(i.services);
  await i.scratch.drop();
}

const signup = (i: Instance, email = `int-${randomUUID()}@example.com`) =>
  i.app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    headers: { 'content-type': 'application/json', origin: i.config.webOrigin },
    // distinct client IPs so the login throttle stays out of the way
    remoteAddress: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    payload: { name: 'Int Test', email, password: 'integration-pass' },
  });

const state = async (i: Instance) =>
  (await i.app.inject({ method: 'GET', url: '/api/auth/signup' })).json<SignupState>();

describe.skipIf(!reachable)('SIGNUP_MODE=first-user (integration)', () => {
  let i: Instance;
  beforeAll(async () => {
    i = await instance('first-user');
  });
  afterAll(async () => close(i));

  it('lets exactly one of several racing visitors become the first owner', async () => {
    expect(await state(i)).toEqual({ mode: 'first-user', open: true, bootstrap: true });

    const results = await Promise.all(Array.from({ length: 6 }, () => signup(i)));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 403, 403, 403, 403, 403]);
    for (const r of results.filter((r) => r.statusCode === 403)) {
      expect(r.json()).toMatchObject({ error: { code: 'signup_closed' } });
    }
    const [users] = await i.services.pg.sql<{ count: string }[]>`SELECT count(*) FROM users`;
    expect(Number(users?.count)).toBe(1);

    expect(await state(i)).toEqual({ mode: 'first-user', open: false, bootstrap: false });
    expect((await signup(i)).statusCode).toBe(403);
  });
});

describe.skipIf(!reachable)('SIGNUP_MODE=closed (integration)', () => {
  let i: Instance;
  beforeAll(async () => {
    i = await instance('closed');
  });
  afterAll(async () => close(i));

  it('refuses every signup, even on an empty instance', async () => {
    expect(await state(i)).toEqual({ mode: 'closed', open: false, bootstrap: true });
    const res = await signup(i);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: 'signup_closed' } });
  });
});

describe.skipIf(!reachable)('SIGNUP_MODE=open with a project limit (integration)', () => {
  let i: Instance;
  beforeAll(async () => {
    i = await instance('open', 3);
  });
  afterAll(async () => close(i));

  it('keeps signup open after the first user', async () => {
    expect((await signup(i)).statusCode).toBe(201);
    expect((await signup(i)).statusCode).toBe(201);
    expect(await state(i)).toMatchObject({ mode: 'open', open: true, bootstrap: false });
  });

  it('caps projects per workspace, also under concurrent creates', async () => {
    const res = await signup(i);
    expect(res.statusCode).toBe(201);
    const me = res.json<MeResponse>();
    const cookie = String(res.headers['set-cookie']).split(';')[0]!;
    const create = (n: number) =>
      i.app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { cookie, 'content-type': 'application/json', origin: i.config.webOrigin },
        payload: { name: `Project ${n}`, workspaceId: me.workspaces[0]!.id },
      });
    // signup created the first project; two more fit
    const codes = (await Promise.all([1, 2, 3, 4, 5].map(create))).map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 201, 409, 409, 409]);
    const refused = await create(6);
    expect(refused.json()).toMatchObject({ error: { code: 'project_limit_reached' } });
  });
});
