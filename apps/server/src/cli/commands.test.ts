import { describe, expect, it } from 'vitest';
import type { AuthService } from '../auth/service';
import type { InviteService } from '../workspaces/invites';
import { type CliContext, runCli } from './commands';
import { stripNewline } from './secret';

/** A context whose services must not be reached: these cases fail before any database call. */
function offline(): { ctx: CliContext; out: string[] } {
  const out: string[] = [];
  const unreachable = new Proxy(
    {},
    {
      get: (_t, key) => () => {
        throw new Error(`unexpected service call: ${String(key)}`);
      },
    },
  );
  return {
    out,
    ctx: {
      auth: unreachable as AuthService,
      invites: unreachable as InviteService,
      webOrigin: 'https://clicklore.example.com',
      print: (line) => out.push(line),
      readSecret: async () => {
        throw new Error('unexpected stdin read');
      },
    },
  };
}

describe('admin CLI arguments', () => {
  it('never takes a password from argv', async () => {
    const { ctx } = offline();
    for (const args of [
      ['user:reset-password', '--email', 'a@example.com', '--password', 'hunter22'],
      ['user:create', '--email', 'a@example.com', '--name', 'A', '--password=hunter22'],
    ]) {
      await expect(runCli(args, ctx)).rejects.toThrow(/not accepted as arguments/);
    }
  });

  it('prints usage for help and refuses unknown commands and options', async () => {
    const { ctx, out } = offline();
    expect(await runCli(['--help'], ctx)).toBe(0);
    expect(out.join('\n')).toMatch(/user:reset-password/);
    await expect(runCli(['user:delete'], ctx)).rejects.toThrow(/Unknown command/);
    await expect(runCli(['user:list', '--force'], ctx)).rejects.toThrow(/Unknown option/);
  });

  it('validates input like the API before touching the database', async () => {
    const { ctx } = offline();
    await expect(runCli(['user:create', '--email', 'nope', '--name', 'A'], ctx)).rejects.toThrow(
      /email address/,
    );
    await expect(
      runCli(['user:create', '--email', 'a@example.com', '--name', 'A', '--role', 'admin'], ctx),
    ).rejects.toThrow(/--role needs --workspace/);
    await expect(runCli(['invite:create', '--workspace', 'not-a-uuid'], ctx)).rejects.toThrow(
      /workspace id/,
    );
    await expect(
      runCli(
        ['invite:create', '--workspace', '00000000-0000-4000-8000-000000000000', '--role', 'owner'],
        ctx,
      ),
    ).rejects.toThrow(/admin or member/);
  });
});

describe('stdin secrets', () => {
  it('drops exactly one trailing newline', () => {
    expect(stripNewline('secret\n')).toBe('secret');
    expect(stripNewline('secret\r\n')).toBe('secret');
    expect(stripNewline('secret')).toBe('secret');
    expect(stripNewline(' secret \n\n')).toBe(' secret \n');
  });
});
