import { randomUUID } from 'node:crypto';
import type {
  CreatedInvite,
  InvitePreview,
  InvitesResponse,
  MembersResponse,
  MeResponse,
  Project,
  ProjectsResponse,
  Role,
} from '@clicklore/protocol/api';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, closeServices, createServices, type Services } from '../app';
import { AuthService } from '../auth/service';
import { runCli } from '../cli/commands';
import { type Config, loadConfig, type SignupMode } from '../config';
import { invites as invitesTable } from '../db/schema';
import { TokenBuckets } from '../lib/token-bucket';
import { runMigrations } from '../migrations';
import { integrationInfra } from '../testing/infra';
import { createScratchDatabase, type ScratchDatabase } from '../testing/scratch-db';
import { InviteService } from './invites';

/**
 * Invites, member management, password changes and the admin CLI against real Postgres, each
 * signup mode on its own empty database. Skipped automatically when the infra is down.
 */

const base = { ...loadConfig(), logLevel: 'silent' as const };
const reachable = await integrationInfra(base);

type Response = LightMyRequestResponse;
type Api = (method: InjectOptions['method'], url: string, payload?: unknown) => Promise<Response>;

interface Account {
  userId: string;
  email: string;
  password: string;
  cookie: string;
  api: Api;
}

interface Instance {
  app: FastifyInstance;
  services: Services;
  scratch: ScratchDatabase;
  config: Config;
}

async function instance(signupMode: SignupMode): Promise<Instance> {
  const scratch = await createScratchDatabase(base.databaseUrl);
  const config: Config = { ...base, databaseUrl: scratch.url, signupMode };
  const services = createServices(config);
  await runMigrations(services.pg, services.ch);
  // generous invite limit: every request here comes from the same injected IP
  const app = await buildApp(config, services, { inviteThrottle: new TokenBuckets(10_000, 100) });
  return { app, services, scratch, config };
}

async function close(i: Instance | undefined): Promise<void> {
  if (!i) return;
  await i.app.close();
  await closeServices(i.services);
  await i.scratch.drop();
}

const randomIp = () =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

function apiFor(i: Instance, cookie: string): Api {
  return (method, url, payload) =>
    i.app.inject({
      method,
      url,
      remoteAddress: randomIp(),
      headers: {
        cookie,
        ...(payload !== undefined && {
          'content-type': 'application/json',
          origin: i.config.webOrigin,
        }),
      },
      ...(payload !== undefined && { payload: payload as Record<string, unknown> }),
    });
}

const post = (i: Instance, url: string, payload: Record<string, unknown>, cookie?: string) =>
  i.app.inject({
    method: 'POST',
    url,
    remoteAddress: randomIp(),
    headers: {
      'content-type': 'application/json',
      origin: i.config.webOrigin,
      ...(cookie && { cookie }),
    },
    payload,
  });

function account(i: Instance, res: Response, email: string, password: string): Account {
  const cookie = String(res.headers['set-cookie']).split(';')[0]!;
  return {
    userId: res.json<MeResponse>().user.id,
    email,
    password,
    cookie,
    api: apiFor(i, cookie),
  };
}

async function signup(i: Instance, invite?: string, email = newEmail()): Promise<Response> {
  return post(i, '/api/auth/signup', {
    name: 'Int Test',
    email,
    password: 'integration-pass',
    ...(invite !== undefined && { invite }),
  });
}

async function signupOk(i: Instance, invite?: string, email = newEmail()): Promise<Account> {
  const res = await signup(i, invite, email);
  expect(res.statusCode, res.body).toBe(201);
  return account(i, res, email, 'integration-pass');
}

async function login(i: Instance, email: string, password: string): Promise<Response> {
  return post(i, '/api/auth/login', { email, password });
}

const newEmail = () => `int-${randomUUID()}@example.com`;

async function workspaceOf(a: Account): Promise<string> {
  const me = (await a.api('GET', '/api/auth/me')).json<MeResponse>();
  return me.workspaces[0]!.id;
}

async function invite(
  a: Account,
  workspaceId: string,
  body: Record<string, unknown> = { role: 'member' },
): Promise<string> {
  const res = await a.api('POST', `/api/workspaces/${workspaceId}/invites`, body);
  expect(res.statusCode, res.body).toBe(201);
  const url = res.json<CreatedInvite>().url;
  expect(url.startsWith(`${base.webOrigin}/invite#`)).toBe(true);
  return url.slice(url.indexOf('#') + 1);
}

const accept = (a: Account, token: string) => a.api('POST', '/api/invites/accept', { token });

async function members(a: Account, workspaceId: string): Promise<Record<string, Role>> {
  const res = await a.api('GET', `/api/workspaces/${workspaceId}/members`);
  expect(res.statusCode).toBe(200);
  const body = res.json<MembersResponse>();
  return Object.fromEntries(body.members.map((m) => [m.userId, m.role]));
}

const setRole = (a: Account, workspaceId: string, userId: string, role: Role) =>
  a.api('PATCH', `/api/workspaces/${workspaceId}/members/${userId}`, { role });
const remove = (a: Account, workspaceId: string, userId: string) =>
  a.api('DELETE', `/api/workspaces/${workspaceId}/members/${userId}`, {});

describe.skipIf(!reachable)('invites and members, SIGNUP_MODE=open (integration)', () => {
  let i: Instance;
  let owner: Account;
  let ws: string;
  beforeAll(async () => {
    i = await instance('open');
    owner = await signupOk(i);
    ws = await workspaceOf(owner);
  });
  afterAll(async () => close(i));

  it('lets an existing user join through an invite, single use', async () => {
    const token = await invite(owner, ws, { role: 'admin' });
    const stored = await i.services.pg.db.select().from(invitesTable);
    expect(stored.some((row) => row.tokenHash === token)).toBe(false); // only a hash is stored

    const joiner = await signupOk(i);
    const preview = await post(i, '/api/invites/preview', { token }, joiner.cookie);
    expect(preview.statusCode).toBe(200);
    expect(preview.json<InvitePreview>()).toMatchObject({
      workspace: { id: ws },
      role: 'admin',
      user: { id: joiner.userId },
      alreadyMember: false,
    });

    const res = await accept(joiner, token);
    expect(res.statusCode, res.body).toBe(200);
    expect((await members(owner, ws))[joiner.userId]).toBe('admin');
    // the joiner keeps their own workspace and now sees both
    const me = (await joiner.api('GET', '/api/auth/me')).json<MeResponse>();
    expect(me.workspaces.map((w) => w.role).sort()).toEqual(['admin', 'owner']);
    // project responses carry the caller's role
    const projects = (await joiner.api('GET', '/api/projects')).json<ProjectsResponse>().projects;
    expect(projects.find((p) => p.workspaceId === ws)?.role).toBe('admin');

    const again = await accept(await signupOk(i), token);
    expect(again.statusCode).toBe(410);
    expect(again.json()).toMatchObject({ error: { code: 'invite_invalid' } });
  });

  it('lets exactly one of several concurrent accepts win', async () => {
    const token = await invite(owner, ws);
    const racers = await Promise.all(Array.from({ length: 6 }, () => signupOk(i)));
    const codes = (await Promise.all(racers.map((r) => accept(r, token))))
      .map((r) => r.statusCode)
      .sort();
    expect(codes).toEqual([200, 410, 410, 410, 410, 410]);
    const roles = await members(owner, ws);
    expect(racers.filter((r) => roles[r.userId]).length).toBe(1);
  });

  it('lets exactly one of several concurrent signups through one invite win', async () => {
    const token = await invite(owner, ws);
    const results = await Promise.all(Array.from({ length: 5 }, () => signup(i, token)));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 410, 410, 410, 410]);
    // the losers' accounts were rolled back with the failed claim
    for (const r of results.filter((r) => r.statusCode !== 201)) {
      expect(r.headers['set-cookie']).toBeUndefined();
    }
  });

  it('binds an invite to an email when asked, and keeps it for its owner on refusal', async () => {
    const email = newEmail();
    const token = await invite(owner, ws, { role: 'member', email: email.toUpperCase() });
    const stranger = await signupOk(i);
    const refused = await accept(stranger, token);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: { code: 'invite_email_mismatch' } });
    expect((await signup(i, token)).statusCode).toBe(403);
    const invited = await signupOk(i, token, email);
    expect((await members(owner, ws))[invited.userId]).toBe('member');
  });

  it('refuses already-members without using the invite, expired and revoked invites', async () => {
    const token = await invite(owner, ws);
    const self = await accept(owner, token);
    expect(self.statusCode).toBe(409);
    expect(self.json()).toMatchObject({ error: { code: 'already_member' } });
    expect((await accept(await signupOk(i), token)).statusCode).toBe(200);

    const expiring = await invite(owner, ws);
    await i.services.pg.sql`UPDATE invites SET expires_at = now() - interval '1 second'
      WHERE accepted_at IS NULL AND revoked_at IS NULL`;
    const expired = await accept(await signupOk(i), expiring);
    expect(expired.statusCode).toBe(410);
    expect(expired.json<{ error: { message: string } }>().error.message).toMatch(/expired/);

    const revoking = await invite(owner, ws);
    const list = (await owner.api('GET', `/api/workspaces/${ws}/invites`)).json<InvitesResponse>()
      .invites;
    expect(list).toHaveLength(1);
    expect(
      (await owner.api('DELETE', `/api/workspaces/${ws}/invites/${list[0]!.id}`, {})).statusCode,
    ).toBe(204);
    expect((await accept(await signupOk(i), revoking)).statusCode).toBe(410);
    expect(
      (await owner.api('GET', `/api/workspaces/${ws}/invites`)).json<InvitesResponse>().invites,
    ).toHaveLength(0);

    expect((await post(i, '/api/invites/preview', { token: 'x'.repeat(43) })).statusCode).toBe(404);
  });

  it('enforces who manages whom, server-side', async () => {
    const team = await signupOk(i);
    const teamWs = await workspaceOf(team);
    const admin = await signupOk(i);
    const member = await signupOk(i);
    expect((await accept(admin, await invite(team, teamWs, { role: 'admin' }))).statusCode).toBe(
      200,
    );
    expect((await accept(member, await invite(team, teamWs))).statusCode).toBe(200);

    // members manage nothing and see no invites, but may list members
    expect((await member.api('GET', `/api/workspaces/${teamWs}/members`)).statusCode).toBe(200);
    expect((await member.api('GET', `/api/workspaces/${teamWs}/invites`)).statusCode).toBe(403);
    expect(
      (await member.api('POST', `/api/workspaces/${teamWs}/invites`, { role: 'member' }))
        .statusCode,
    ).toBe(403);
    expect((await setRole(member, teamWs, member.userId, 'admin')).statusCode).toBe(403);
    expect((await remove(member, teamWs, admin.userId)).statusCode).toBe(403);
    expect(
      (await member.api('PATCH', `/api/workspaces/${teamWs}`, { name: 'Mine' })).statusCode,
    ).toBe(403);

    // admins cannot touch owners or make owners, nor invite owners
    expect((await setRole(admin, teamWs, member.userId, 'owner')).statusCode).toBe(403);
    expect((await setRole(admin, teamWs, team.userId, 'member')).statusCode).toBe(403);
    expect((await remove(admin, teamWs, team.userId)).statusCode).toBe(403);
    expect(
      (await admin.api('POST', `/api/workspaces/${teamWs}/invites`, { role: 'owner' })).statusCode,
    ).toBe(400);

    // the last owner can be neither demoted nor removed, nor leave
    for (const res of [
      await setRole(team, teamWs, team.userId, 'admin'),
      await remove(team, teamWs, team.userId),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: { code: 'last_owner' } });
    }

    // outsiders get 404, as for projects
    const outsider = await signupOk(i);
    expect((await outsider.api('GET', `/api/workspaces/${teamWs}/members`)).statusCode).toBe(404);
    expect((await setRole(outsider, teamWs, member.userId, 'admin')).statusCode).toBe(404);

    // owners can make owners; then either may step down, but not both at once
    expect((await setRole(team, teamWs, admin.userId, 'owner')).statusCode).toBe(204);
    const [a, b] = await Promise.all([
      setRole(team, teamWs, team.userId, 'admin'),
      setRole(admin, teamWs, admin.userId, 'admin'),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([204, 409]);
    const roles = await members(member, teamWs);
    expect(Object.values(roles).filter((r) => r === 'owner')).toHaveLength(1);
  });

  it('ends access on removal, and revokes the removed admin’s invites', async () => {
    const team = await signupOk(i);
    const teamWs = await workspaceOf(team);
    const project = (await team.api('GET', '/api/projects')).json<ProjectsResponse>().projects[0]!;
    const admin = await signupOk(i);
    expect((await accept(admin, await invite(team, teamWs, { role: 'admin' }))).statusCode).toBe(
      200,
    );
    expect((await admin.api('GET', `/api/projects/${project.id}`)).json<Project>().role).toBe(
      'admin',
    );
    // an invite the admin could use to come back after being removed
    const backdoor = await invite(admin, teamWs);

    expect((await remove(team, teamWs, admin.userId)).statusCode).toBe(204);
    expect((await admin.api('GET', `/api/projects/${project.id}`)).statusCode).toBe(404);
    expect((await admin.api('GET', `/api/workspaces/${teamWs}/members`)).statusCode).toBe(404);
    expect((await accept(admin, backdoor)).statusCode).toBe(410);

    // demotion revokes the right to invite, and the invites already made
    const second = await signupOk(i);
    expect((await accept(second, await invite(team, teamWs, { role: 'admin' }))).statusCode).toBe(
      200,
    );
    const pending = await invite(second, teamWs);
    expect((await setRole(team, teamWs, second.userId, 'member')).statusCode).toBe(204);
    expect((await accept(await signupOk(i), pending)).statusCode).toBe(410);

    // a member may leave
    expect((await remove(second, teamWs, second.userId)).statusCode).toBe(204);
    expect((await second.api('GET', `/api/projects/${project.id}`)).statusCode).toBe(404);
  });

  it('re-checks the right to invite where the invite is inserted', async () => {
    const team = await signupOk(i);
    const teamWs = await workspaceOf(team);
    const service = new InviteService(i.services.pg.db);
    const create = (userId: string) =>
      service.create({ workspaceId: teamWs, role: 'member', createdBy: userId });
    const openInvites = async () =>
      (await team.api('GET', `/api/workspaces/${teamWs}/invites`)).json<InvitesResponse>().invites;

    // A request whose role was read before a demotion or removal reaches the service with a
    // stale "admin": the service must not take the caller's word for it.
    const admin = await signupOk(i);
    expect((await accept(admin, await invite(team, teamWs, { role: 'admin' }))).statusCode).toBe(
      200,
    );
    expect((await create(admin.userId)).token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect((await setRole(team, teamWs, admin.userId, 'member')).statusCode).toBe(204);
    await expect(create(admin.userId)).rejects.toMatchObject({ status: 403 });
    expect((await remove(team, teamWs, admin.userId)).statusCode).toBe(204);
    await expect(create(admin.userId)).rejects.toMatchObject({ status: 404 });
    expect(await openInvites()).toHaveLength(0);

    // Racing invites against the demotion: each either commits before it (and is revoked by
    // it) or is refused after it. None stays open.
    for (let round = 0; round < 5; round++) {
      const racer = await signupOk(i);
      expect((await accept(racer, await invite(team, teamWs, { role: 'admin' }))).statusCode).toBe(
        200,
      );
      const racing = Array.from({ length: 6 }, () =>
        racer.api('POST', `/api/workspaces/${teamWs}/invites`, { role: 'member' }),
      );
      const [demotion, ...created] = await Promise.all([
        round % 2 === 0
          ? setRole(team, teamWs, racer.userId, 'member')
          : remove(team, teamWs, racer.userId),
        ...racing,
      ]);
      expect(demotion.statusCode).toBe(204);
      for (const res of created) expect([201, 403, 404]).toContain(res.statusCode);
      expect(await openInvites()).toHaveLength(0);
      for (const res of created.filter((r) => r.statusCode === 201)) {
        const token = res.json<CreatedInvite>().url.split('#')[1]!;
        expect((await accept(await signupOk(i), token)).statusCode).toBe(410);
      }
    }

    // the operator (admin CLI) has no membership to check
    expect(
      (await service.create({ workspaceId: teamWs, role: 'admin', createdBy: null })).invite.role,
    ).toBe('admin');
    await expect(
      service.create({ workspaceId: randomUUID(), role: 'member', createdBy: null }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('changes a password with the current one and signs out other sessions', async () => {
    const user = await signupOk(i);
    const other = account(i, await login(i, user.email, user.password), user.email, user.password);
    const wrong = await user.api('POST', '/api/auth/password', {
      currentPassword: 'not-the-password',
      newPassword: 'brand-new-password',
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ error: { code: 'wrong_password' } });
    const short = await user.api('POST', '/api/auth/password', {
      currentPassword: user.password,
      newPassword: 'short',
    });
    expect(short.statusCode).toBe(400);

    const ok = await user.api('POST', '/api/auth/password', {
      currentPassword: user.password,
      newPassword: 'brand-new-password',
    });
    expect(ok.statusCode).toBe(204);
    expect((await user.api('GET', '/api/auth/me')).statusCode).toBe(200);
    expect((await other.api('GET', '/api/auth/me')).statusCode).toBe(401);
    expect((await login(i, user.email, user.password)).statusCode).toBe(401);
    expect((await login(i, user.email, 'brand-new-password')).statusCode).toBe(200);
  });
});

describe.skipIf(!reachable)(
  'signup through an invite, SIGNUP_MODE=first-user (integration)',
  () => {
    let i: Instance;
    beforeAll(async () => {
      i = await instance('first-user');
    });
    afterAll(async () => close(i));

    it('joins the inviting workspace after bootstrap closed signup', async () => {
      const owner = await signupOk(i);
      const ws = await workspaceOf(owner);
      expect((await signup(i)).statusCode).toBe(403);

      const token = await invite(owner, ws);
      const joiner = await signupOk(i, token);
      const me = (await joiner.api('GET', '/api/auth/me')).json<MeResponse>();
      // no workspace or project of their own: they joined the inviting one
      expect(me.workspaces).toEqual([expect.objectContaining({ id: ws, role: 'member' })]);
      const projects = (await joiner.api('GET', '/api/projects')).json<ProjectsResponse>().projects;
      expect(projects.every((p) => p.workspaceId === ws && p.role === 'member')).toBe(true);
      // the invite is used up, and signup without one stays closed
      expect((await signup(i, token)).statusCode).toBe(410);
      expect((await signup(i)).statusCode).toBe(403);
    });
  },
);

describe.skipIf(!reachable)('closed instance with the admin CLI (integration)', () => {
  let i: Instance;
  let auth: AuthService;
  const out: string[] = [];
  const cli = (args: string[], secret?: string) =>
    runCli(args, {
      auth,
      invites: new InviteService(i.services.pg.db),
      webOrigin: i.config.webOrigin,
      print: (line) => out.push(line),
      readSecret: async () => {
        if (secret === undefined) throw new Error('no stdin in this test');
        return secret;
      },
    });
  beforeAll(async () => {
    i = await instance('closed');
    auth = new AuthService(i.services.pg.db, () => {}, 'closed');
  });
  afterAll(async () => close(i));

  it('creates the owner, invites through the CLI and resets passwords', async () => {
    expect((await signup(i)).statusCode).toBe(403);

    // the operator creates the first account; the generated password is printed once
    const email = newEmail();
    expect(await cli(['user:create', '--email', email, '--name', 'Operator Owner'])).toBe(0);
    const generated = out.at(-1)!.match(/: (\S+)$/)![1]!;
    const owner = account(i, await login(i, email, generated), email, generated);
    expect(owner.userId).toBeTruthy();
    const ws = await workspaceOf(owner);

    // a CLI invite works in closed mode too
    out.length = 0;
    expect(await cli(['invite:create', '--workspace', ws, '--role', 'admin'])).toBe(0);
    const link = out.find((line) => line.includes('/invite#'))!;
    const token = link.slice(link.indexOf('#') + 1);
    const admin = await signupOk(i, token);
    expect((await members(owner, ws))[admin.userId]).toBe('admin');
    expect((await signup(i)).statusCode).toBe(403);

    // user:create into an existing workspace
    const memberEmail = newEmail();
    expect(
      await cli(
        [
          'user:create',
          '--email',
          memberEmail,
          '--name',
          'M',
          '--workspace',
          ws,
          '--password-stdin',
        ],
        'member-password',
      ),
    ).toBe(0);
    expect((await login(i, memberEmail, 'member-password')).statusCode).toBe(200);

    // reset with a password from stdin: old sessions end, the new password works
    expect(
      await cli(['user:reset-password', '--email', email, '--password-stdin'], 'from-stdin-1'),
    ).toBe(0);
    expect((await owner.api('GET', '/api/auth/me')).statusCode).toBe(401);
    expect((await login(i, email, generated)).statusCode).toBe(401);
    const fresh = await login(i, email, 'from-stdin-1');
    expect(fresh.statusCode).toBe(200);

    // reset with a generated password, shown once and nothing else secret printed
    out.length = 0;
    expect(await cli(['user:reset-password', '--email', email.toUpperCase()])).toBe(0);
    const second = out.at(-1)!.match(/: (\S+)$/)![1]!;
    expect(second).not.toBe('from-stdin-1');
    expect(out.join('\n')).not.toContain('from-stdin-1');
    expect((await login(i, email, second)).statusCode).toBe(200);

    // stdin passwords follow the signup rules; unknown emails fail cleanly
    await expect(
      cli(['user:reset-password', '--email', email, '--password-stdin'], 'short'),
    ).rejects.toThrow(/password/);
    await expect(cli(['user:reset-password', '--email', newEmail()])).rejects.toThrow(/No account/);

    // revoking sessions signs the user out everywhere
    const session = account(i, await login(i, email, second), email, second);
    out.length = 0;
    expect(await cli(['user:revoke-sessions', '--email', email])).toBe(0);
    expect((await session.api('GET', '/api/auth/me')).statusCode).toBe(401);

    out.length = 0;
    expect(await cli(['user:list'])).toBe(0);
    expect(out.join('\n')).toContain(email);
    expect(out.join('\n')).not.toMatch(/scrypt\$/);

    const [row] = await i.services.pg.db
      .select({ createdBy: invitesTable.createdBy })
      .from(invitesTable)
      .where(eq(invitesTable.workspaceId, ws));
    expect(row?.createdBy).toBeNull();
  });
});
