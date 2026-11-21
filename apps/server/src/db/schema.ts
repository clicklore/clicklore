import type {
  AssistantMessage,
  AssistantToolStep,
  ElementIntent,
  InputThemesResponse,
} from '@clicklore/protocol/api';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** stored lowercased */
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_key').on(t.email)],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    /** SHA-256 (hex) of the session token; the token itself is never stored */
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId)],
);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const roleEnum = pgEnum('role', ['owner', 'admin', 'member']);

export const memberships = pgTable(
  'memberships',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roleEnum('role').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('memberships_user_idx').on(t.userId),
  ],
);

/**
 * A link that lets its holder join a workspace (signing up first if needed, whatever
 * `SIGNUP_MODE` says). Single use: `accepted_at` is set by a conditional update, so of two
 * concurrent accepts exactly one wins. See `workspaces/invites.ts`.
 */
export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** SHA-256 (hex) of the invite token; the token itself is never stored */
    tokenHash: text('token_hash').notNull(),
    /** `admin` or `member` (an invite never makes an owner) */
    role: roleEnum('role').notNull(),
    /** when set (lowercased), only an account with this email can accept */
    email: text('email'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('invites_token_hash_key').on(t.tokenHash),
    index('invites_workspace_idx').on(t.workspaceId),
  ],
);

export const projects = pgTable(
  'projects',
  {
    /** doubles as the ClickHouse `project_id` (UInt32) */
    id: serial('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** public ingest key, embedded in browser code */
    key: text('key').notNull(),
    allowedOrigins: text('allowed_origins').array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('projects_key_key').on(t.key),
    index('projects_workspace_idx').on(t.workspaceId),
  ],
);

// ------------------------------------------------------------------ AI

const projectRef = () =>
  integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' });

/**
 * One row per model call: usage accounting and the daily budgets (project, workspace, instance).
 * A row is written as a reservation (`pending`, estimated tokens) before the call and settled to
 * the real usage afterwards; see `ai/usage.ts`.
 */
export const aiCalls = pgTable(
  'ai_calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: projectRef(),
    /** assistant | classify | themes */
    purpose: text('purpose').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    cachedTokens: integer('cached_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    costUsd: doublePrecision('cost_usd').notNull(),
    ms: integer('ms').notNull(),
    ok: boolean('ok').notNull(),
    /** reserved before the call, not settled yet (tokens are the estimate) */
    pending: boolean('pending').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_calls_project_created_idx').on(t.projectId, t.createdAt),
    // the workspace and instance budgets sum all of today's calls
    index('ai_calls_created_idx').on(t.createdAt),
  ],
);

export const assistantThreads = pgTable(
  'assistant_threads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: projectRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('assistant_threads_owner_idx').on(t.projectId, t.userId, t.updatedAt)],
);

export const assistantMessages = pgTable(
  'assistant_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => assistantThreads.id, { onDelete: 'cascade' }),
    role: text('role').$type<AssistantMessage['role']>().notNull(),
    /** markdown */
    content: text('content').notNull(),
    steps: jsonb('steps').$type<AssistantToolStep[]>().notNull().default([]),
    usage: jsonb('usage').$type<AssistantMessage['usage']>(),
    /** full tool calls and results, for debugging answers; never sent to the browser */
    trace: jsonb('trace').$type<unknown[]>(),
    createdAt: createdAt(),
  },
  (t) => [index('assistant_messages_thread_idx').on(t.threadId, t.createdAt)],
);

/** AI feature area / name / intent per element, filled by the background classifier. */
export const elementInsights = pgTable(
  'element_insights',
  {
    projectId: projectRef(),
    /** 53-bit element id (same number as ClickHouse `element_id`) */
    elementId: bigint('element_id', { mode: 'number' }).notNull(),
    area: text('area').notNull(),
    name: text('name').notNull(),
    intent: text('intent').$type<ElementIntent>().notNull(),
    model: text('model').notNull(),
    /** hash of what the element looked like when classified; a change re-classifies it */
    described: text('described').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.elementId] })],
);

/** Cached AI clustering of captured input values, per field and date range. */
export const inputThemes = pgTable(
  'input_themes',
  {
    projectId: projectRef(),
    elementId: bigint('element_id', { mode: 'number' }).notNull(),
    /** the range the themes were computed for, e.g. `2026-09-11..2026-10-10` */
    rangeKey: text('range_key').notNull(),
    /** summary of the values the themes were built from (count, total, latest) */
    fingerprint: text('fingerprint').notNull().default(''),
    payload: jsonb('payload').$type<InputThemesResponse>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.elementId, t.rangeKey] })],
);

export type ProjectRow = typeof projects.$inferSelect;
