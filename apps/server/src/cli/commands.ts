import { parseArgs } from 'node:util';
import type { Role } from '@clicklore/protocol/api';
import { emailInput, generatePassword, nameInput, newPasswordInput } from '../auth/accounts';
import type { AuthService } from '../auth/service';
import { HttpError } from '../http/errors';
import { isUuid } from '../lib/uuid';
import { type InviteService, inviteUrl } from '../workspaces/invites';
import { assertCanInvite, parseRole } from '../workspaces/rules';

/**
 * The operator CLI (`node dist/cli.js <command>`). Commands go through the same services as the
 * HTTP API (hashing, validation, invite rules), so the CLI cannot create anything the API would
 * refuse, except that it ignores `SIGNUP_MODE`: whoever can run it already controls the server.
 *
 * Passwords never come from argv (shell history, `ps`): they are generated and printed once, or
 * read from stdin with `--password-stdin`. Nothing else secret is ever printed.
 */

export interface CliContext {
  auth: AuthService;
  invites: InviteService;
  webOrigin: string;
  /** one line of output (stdout) */
  print: (line: string) => void;
  /** reads a password from stdin (hidden prompt on a terminal) */
  readSecret: (prompt: string) => Promise<string>;
}

export const USAGE = `Clicklore admin CLI

Usage: node dist/cli.js <command> [options]
  (development: pnpm --filter @clicklore/server cli <command> [options])

Commands:
  user:list
      Every account with its workspaces (ids) and roles.
  user:create --email <email> --name <name> [--workspace <id> [--role member|admin|owner]] [--password-stdin]
      Creates an account, with its own workspace and a first project, or in an existing workspace
      (default role: member). Prints a generated password unless --password-stdin is given.
  user:reset-password --email <email> [--password-stdin]
      Sets a new password (generated and printed, or read from stdin) and signs the user out
      everywhere.
  user:revoke-sessions --email <email>
      Signs the user out everywhere.
  invite:create --workspace <id> [--role member|admin] [--email <email>] [--days <1-30>]
      Prints a one-time invite link (default: member, 7 days, any email).

Passwords are never accepted as arguments. With --password-stdin the password is read from
standard input (a hidden prompt on a terminal, or piped: printf '%s' "$PASSWORD" | ...).`;

const OPTIONS = {
  email: { type: 'string' },
  name: { type: 'string' },
  workspace: { type: 'string' },
  role: { type: 'string' },
  days: { type: 'string' },
  'password-stdin': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** Thrown for bad usage; the message is printed without a stack. */
export class CliError extends Error {
  override name = 'CliError';
}

/** Runs one command; returns the process exit code. */
export async function runCli(argv: string[], ctx: CliContext): Promise<number> {
  if (argv.some((a) => a === '--password' || a.startsWith('--password='))) {
    throw new CliError(
      'Passwords are not accepted as arguments (they would end up in shell history and process lists). Use --password-stdin, or omit it to generate one.',
    );
  }
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  const [command, ...extra] = positionals;
  if (!command || values.help || command === 'help') {
    ctx.print(USAGE);
    return command || values.help ? 0 : 1;
  }
  if (extra.length > 0) throw new CliError(`Unexpected arguments: ${extra.join(' ')}`);

  try {
    switch (command) {
      case 'user:list':
        return await userList(ctx);
      case 'user:create':
        return await userCreate(ctx, values);
      case 'user:reset-password':
        return await resetPassword(ctx, values);
      case 'user:revoke-sessions':
        return await revokeSessions(ctx, values);
      case 'invite:create':
        return await inviteCreate(ctx, values);
      default:
        throw new CliError(`Unknown command "${command}". Run with --help for the list.`);
    }
  } catch (error) {
    // validation and not-found errors from the services carry a message meant for people
    if (error instanceof HttpError) throw new CliError(error.message);
    throw error;
  }
}

type Values = Partial<Record<keyof typeof OPTIONS, string | boolean>>;

function str(values: Values, key: keyof typeof OPTIONS): string | undefined {
  const v = values[key];
  return typeof v === 'string' ? v : undefined;
}

function required(values: Values, key: keyof typeof OPTIONS): string {
  const v = str(values, key);
  if (v === undefined) throw new CliError(`--${key} is required`);
  return v;
}

function workspaceId(values: Values): string | undefined {
  const id = str(values, 'workspace');
  if (id !== undefined && !isUuid(id)) {
    throw new CliError('--workspace must be a workspace id (see user:list)');
  }
  return id;
}

/** The password from stdin (validated like a signup), or a generated one to print. */
async function password(
  ctx: CliContext,
  values: Values,
): Promise<{ value: string; show: boolean }> {
  if (values['password-stdin'] !== true) return { value: generatePassword(), show: true };
  const value = newPasswordInput({ password: await ctx.readSecret('New password: ') });
  return { value, show: false };
}

async function userList(ctx: CliContext): Promise<number> {
  const users = await ctx.auth.listUsers();
  if (users.length === 0) {
    ctx.print('No accounts yet.');
    return 0;
  }
  for (const u of users) {
    ctx.print(`${u.email}  ${u.name}  (id ${u.id}, created ${u.createdAt.toISOString()})`);
    if (u.workspaces.length === 0) ctx.print('    no workspace');
    for (const w of u.workspaces) ctx.print(`    ${w.role.padEnd(6)}  ${w.name}  (${w.id})`);
  }
  return 0;
}

async function userCreate(ctx: CliContext, values: Values): Promise<number> {
  const email = emailInput({ email: required(values, 'email') });
  const name = nameInput({ name: required(values, 'name') });
  const workspace = workspaceId(values);
  const roleArg = str(values, 'role');
  if (roleArg !== undefined && workspace === undefined) {
    throw new CliError('--role needs --workspace (a new account owns its own workspace)');
  }
  const role: Role = roleArg === undefined ? 'member' : parseRole(roleArg);
  const pw = await password(ctx, values);
  const user = await ctx.auth.createUser({
    email,
    name,
    password: pw.value,
    workspace: workspace ? { id: workspace, role } : undefined,
  });
  ctx.print(
    workspace
      ? `Created ${user.email} (${role} of workspace ${workspace}).`
      : `Created ${user.email} with their own workspace and a first project.`,
  );
  if (pw.show) ctx.print(`Password (shown only now): ${pw.value}`);
  return 0;
}

async function resetPassword(ctx: CliContext, values: Values): Promise<number> {
  const email = emailInput({ email: required(values, 'email') });
  // look the account up first, so a typo fails before the operator types a password
  await ctx.auth.userByEmail(email);
  const pw = await password(ctx, values);
  const user = await ctx.auth.resetPassword(email, pw.value);
  ctx.print(`Password of ${user.email} changed; all their sessions were signed out.`);
  if (pw.show) ctx.print(`New password (shown only now): ${pw.value}`);
  return 0;
}

async function revokeSessions(ctx: CliContext, values: Values): Promise<number> {
  const user = await ctx.auth.userByEmail(emailInput({ email: required(values, 'email') }));
  const n = await ctx.auth.revokeSessions(user.id);
  ctx.print(`Signed ${user.email} out of ${n} session${n === 1 ? '' : 's'}.`);
  return 0;
}

async function inviteCreate(ctx: CliContext, values: Values): Promise<number> {
  const workspace = workspaceId(values);
  if (!workspace) throw new CliError('--workspace is required (see user:list)');
  const role = str(values, 'role') ?? 'member';
  // the operator acts with owner rights; the rule still limits invites to admin or member
  assertCanInvite('owner', role);
  const emailArg = str(values, 'email');
  const email = emailArg === undefined ? undefined : emailInput({ email: emailArg });
  const daysArg = str(values, 'days');
  const days = daysArg === undefined ? undefined : Number(daysArg);
  const created = await ctx.invites.create({
    workspaceId: workspace,
    role,
    email,
    days,
    createdBy: null,
  });
  ctx.print(
    `Invite to join as ${created.invite.role}${email ? ` (only for ${email})` : ''}, valid until ${created.invite.expiresAt}:`,
  );
  ctx.print(inviteUrl(ctx.webOrigin, created.token));
  return 0;
}
