/**
 * Dashboard API contract (server <-> web). All routes live under `/api` and use a session cookie.
 *
 * Conventions:
 * - Element ids are base36 strings (same as on the wire).
 * - Person ids are the identified user id when known, otherwise the anonymous id.
 * - `day` values are `YYYY-MM-DD` (UTC); timestamps are ISO-8601 strings.
 * - Analytics presets are rolling UTC windows. Explicit `from`/`to` dates (YYYY-MM-DD)
 *   include both UTC dates. Returned ranges use ISO timestamps with an exclusive end.
 * - Errors are returned as `{ error: { code, message } }` with a matching HTTP status.
 */

import type { EventType, FrictionType } from './events';
import type { ElementKind, Scalar } from './wire';

export type { ElementKind, EventType, FrictionType, Scalar };

export interface ApiError {
  error: { code: string; message: string };
}

export type Range = '24h' | '7d' | '30d' | '90d';

export interface RangeBounds {
  /** Inclusive start, ISO-8601 UTC. */
  from: string;
  /** Exclusive end, ISO-8601 UTC. */
  to: string;
}

export type BucketUnit = 'hour' | 'day';

export interface SeriesBucket {
  /** Start of the UTC hour or day, ISO-8601 UTC. */
  start: string;
  /** The selected interval includes only part of this bucket. */
  partial: boolean;
}

export interface RangeQuery {
  range?: Range;
  from?: string;
  to?: string;
}

// ---------------------------------------------------------------- auth

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface SignupRequest {
  name: string;
  email: string;
  password: string;
  /**
   * Invite token: the account joins the invite's workspace (instead of getting its own) and is
   * created whatever `SIGNUP_MODE` says.
   */
  invite?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface MeResponse {
  user: User;
  workspaces: Workspace[];
}

/** `POST /api/auth/password`: signs out every other session of the user. */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/**
 * Who may create an account without an invite (each such signup gets its own workspace):
 * - `first-user`: only while the instance has no users, so the first person becomes the owner;
 * - `open`: anyone who can reach the dashboard;
 * - `closed`: nobody.
 */
export type SignupMode = 'first-user' | 'open' | 'closed';

/** `GET /api/auth/signup`: whether `POST /api/auth/signup` accepts a visitor without an invite. */
export interface SignupState {
  /** configured `SIGNUP_MODE` */
  mode: SignupMode;
  /** a visitor (without an invite) may create an account now */
  open: boolean;
  /** no account exists yet: the next signup becomes the instance's first owner */
  bootstrap: boolean;
}

// ---------------------------------------------------------------- workspaces & projects

/**
 * Workspace roles. Every member of a workspace sees all of its projects (there are no
 * per-project permissions); owners and admins also change project settings, create projects,
 * invite people and manage members. Only owners can make or remove owners.
 */
export type Role = 'owner' | 'admin' | 'member';

export interface Workspace {
  id: string;
  name: string;
  /** the caller's role */
  role: Role;
}

export interface UpdateWorkspaceRequest {
  name: string;
}

export interface WorkspaceMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: string;
}

/** `GET /api/workspaces/:id/members` (any member). */
export interface MembersResponse {
  workspace: Workspace;
  members: WorkspaceMember[];
}

/** `PATCH /api/workspaces/:id/members/:userId` (owner/admin). */
export interface UpdateMemberRequest {
  role: Role;
}

/** Roles an invite can grant. */
export type InviteRole = 'admin' | 'member';

export interface Invite {
  id: string;
  role: InviteRole;
  /** only an account with this email can accept; null: anyone with the link */
  email: string | null;
  createdAt: string;
  expiresAt: string;
  /** name of the member who created it (null when created by the admin CLI or since removed) */
  createdBy: string | null;
}

/** `GET /api/workspaces/:id/invites` (owner/admin): open invites (not used, revoked or expired). */
export interface InvitesResponse {
  invites: Invite[];
}

/** `POST /api/workspaces/:id/invites` (owner/admin). */
export interface CreateInviteRequest {
  role: InviteRole;
  email?: string;
  /** 1-30, default 7 */
  expiresInDays?: number;
}

/** The one-time link is returned only here; the server keeps a hash of its token. */
export interface CreatedInvite {
  invite: Invite;
  url: string;
}

/**
 * Body of `POST /api/invites/preview` and `POST /api/invites/accept`. The token travels in the
 * body (never in a URL), so it does not end up in access logs.
 */
export interface InviteTokenRequest {
  token: string;
}

/** `POST /api/invites/preview` (public): what accepting the invite would do. */
export interface InvitePreview {
  workspace: { id: string; name: string };
  role: InviteRole;
  email: string | null;
  expiresAt: string;
  invitedBy: string | null;
  /** the signed-in user, if any */
  user: User | null;
  /** the signed-in user already belongs to the workspace */
  alreadyMember: boolean;
}

/** `POST /api/invites/accept` (signed in). */
export interface AcceptInviteResponse {
  workspace: Workspace;
}

export interface Project {
  id: number;
  workspaceId: string;
  /** the caller's role in the project's workspace */
  role: Role;
  name: string;
  /** public ingest key, safe to embed in browser code */
  key: string;
  /** allowed page origins for ingest; empty means any origin */
  allowedOrigins: string[];
  createdAt: string;
}

export interface ProjectWithStatus extends Project {
  /** first event ever received (null until the SDK is installed) */
  firstEventAt: string | null;
  lastEventAt: string | null;
  eventsLast24h: number;
}

export interface CreateProjectRequest {
  name: string;
  workspaceId?: string;
}

export interface UpdateProjectRequest {
  name?: string;
  allowedOrigins?: string[];
}

export interface ProjectsResponse {
  projects: ProjectWithStatus[];
}

// ---------------------------------------------------------------- shared shapes

export interface ElementSummary {
  id: string;
  kind: ElementKind;
  tag: string;
  label: string | null;
  track: string | null;
  component: string | null;
  source: string | null;
  selector: string | null;
  href: string | null;
}

export interface FrictionCounts {
  rage_click: number;
  dead_click: number;
  error_click: number;
  failed_action: number;
  slow_interaction: number;
  field_error: number;
}

// ---------------------------------------------------------------- overview

export interface Kpi {
  value: number;
  /** value for the previous period of the same length (for deltas) */
  previous: number;
}

export interface OverviewResponse {
  range: RangeBounds;
  bucket: BucketUnit;
  kpis: {
    people: Kpi;
    sessions: Kpi;
    clicks: Kpi;
    friction: Kpi;
  };
  series: Array<
    SeriesBucket & {
      people: number;
      sessions: number;
      clicks: number;
      friction: number;
    }
  >;
  topElements: ElementRow[];
  topFriction: FrictionIssue[];
  topPages: PageRow[];
  /** Start of the equally long period immediately before `range.from`. */
  previousFrom: string;
  featureAreas: Array<{ area: string; clicks: number; elements: number; unused: number }>;
}

// ---------------------------------------------------------------- elements (features)

/** Unused elements have a nonempty audience and usage below 5%. */
export type ElementFilter = 'all' | 'unused' | 'friction';
export type ElementSort = 'clicks' | 'people' | 'usage' | 'friction' | 'impressions';

export interface ElementsQuery extends RangeQuery {
  filter?: ElementFilter;
  sort?: ElementSort;
  route?: string;
  /** Exact classified feature area. */
  area?: string;
  kind?: ElementKind;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface ElementRow extends ElementSummary {
  routes: string[];
  clicks: number;
  /** distinct people who clicked */
  people: number;
  impressions: number;
  /** Estimated distinct people with a recorded impression. */
  viewers: number;
  /** Estimated distinct people with an impression or a click in the interval. */
  audience: number;
  /** Clickers / audience (0–1), or null for an empty audience. */
  usageRate: number | null;
  friction: FrictionCounts;
  frictionTotal: number;
  /** distinct people affected by friction on this element */
  frictionPeople: number;
  /** Clicks per bucket in the response’s bucket order, including partial buckets. */
  spark: number[];
  firstSeen: string;
  lastSeen: string;
}

/** Rows and count of an element listing. */
export interface ElementsResponse {
  rows: ElementRow[];
  total: number;
}

/** GET /api/projects/:id/elements */
export interface RangedElementsResponse extends ElementsResponse {
  range: RangeBounds;
  bucket: BucketUnit;
  buckets: SeriesBucket[];
}

export interface ElementDetailResponse {
  range: RangeBounds;
  bucket: BucketUnit;
  element: ElementRow;
  series: Array<
    SeriesBucket & {
      clicks: number;
      people: number;
      impressions: number;
      friction: number;
    }
  >;
  byRoute: Array<{ route: string; clicks: number; people: number; impressions: number }>;
  labels: Array<{ label: string; clicks: number }>;
  topPeople: Array<{ personId: string; userId: string | null; clicks: number; lastSeen: string }>;
  recentFriction: Array<{
    type: FrictionType;
    ts: string;
    personId: string;
    sessionId: string;
    detail: string | null;
  }>;
}

// ---------------------------------------------------------------- friction

export interface FrictionIssue {
  element: ElementSummary;
  type: FrictionType;
  route: string;
  count: number;
  people: number;
  lastSeen: string;
  /** a session that contains this issue, for drill-down */
  sampleSessionId: string | null;
  /** extra detail, e.g. error message or failing request */
  detail: string | null;
}

export interface FrictionResponse {
  range: RangeBounds;
  bucket: BucketUnit;
  issues: FrictionIssue[];
  totals: FrictionCounts;
  series: Array<SeriesBucket & FrictionCounts>;
}

// ---------------------------------------------------------------- pages

export interface PageRow {
  route: string;
  views: number;
  visitors: number;
  avgDurationMs: number;
  avgScrollDepth: number;
  quickBacks: number;
  errors: number;
  friction: number;
}

export interface PagesResponse {
  range: RangeBounds;
  rows: PageRow[];
}

// ---------------------------------------------------------------- people & sessions

export interface PeopleQuery extends RangeQuery {
  q?: string;
  identified?: boolean;
  limit?: number;
  offset?: number;
}

export interface PersonRow {
  personId: string;
  userId: string | null;
  traits: Record<string, Scalar>;
  firstSeen: string;
  lastSeen: string;
  sessions: number;
  events: number;
  clicks: number;
  friction: number;
}

export interface PeopleResponse {
  range: RangeBounds;
  rows: PersonRow[];
  total: number;
}

export interface SessionRow {
  id: string;
  start: string;
  end: string;
  durationMs: number;
  pages: number;
  clicks: number;
  friction: number;
  entryRoute: string;
  browser: string;
  os: string;
  device: string;
  country: string;
}

export interface PersonDetailResponse {
  range: RangeBounds;
  person: PersonRow;
  topElements: Array<{ element: ElementSummary; clicks: number }>;
  sessions: SessionRow[];
}

export interface TrailEvent {
  ts: string;
  type: EventType;
  route: string;
  path: string | null;
  element: ElementSummary | null;
  label: string | null;
  /** human-friendly detail: error message, request, duration, custom event name... */
  detail: string | null;
  durationMs: number | null;
}

export interface SessionDetailResponse {
  session: SessionRow & { personId: string; userId: string | null };
  events: TrailEvent[];
}

// ---------------------------------------------------------------- live

// ---------------------------------------------------------------- live stream (SSE)

export type LiveCategory =
  | 'navigation'
  | 'interaction'
  | 'input'
  | 'friction'
  | 'error'
  | 'session';

export interface LiveEvent {
  /** unique within the stream, stable for React keys */
  id: string;
  ts: string;
  type: EventType;
  category: LiveCategory;
  route: string;
  path: string | null;
  personId: string;
  userId: string | null;
  /** display name from traits (name, else email), null for anonymous visitors */
  personName: string | null;
  sessionId: string;
  element: ElementSummary | null;
  /** label variant when it differs from the element's label */
  label: string | null;
  /** error message, failing request, duration, custom event name, captured value… */
  detail: string | null;
}

export interface LivePresence {
  sessionId: string;
  personId: string;
  userId: string | null;
  personName: string | null;
  route: string;
  lastTs: string;
  /** short description of the latest action, e.g. "clicked Export CSV" */
  lastAction: string | null;
  events: number;
}

export interface LiveSnapshot {
  events: LiveEvent[];
  /** the most recently active sessions (at most 200) */
  presence: LivePresence[];
  /** all active sessions, which can be more than `presence` holds */
  presenceTotal: number;
}

/** GET /api/projects/:id/live/presence: a cheap poll for "N active now" badges */
export interface LivePresenceResponse {
  /** the most recently active sessions (at most 200), newest first */
  presence: LivePresence[];
  /** all sessions active in the last 5 minutes (capped at 500 while the project is watched live) */
  total: number;
}

/**
 * Server-sent events of `GET /api/projects/:id/live/stream` (text/event-stream), as
 * `event: <event>` + `data: <JSON of data>`. A `: ping` comment keeps the connection alive every 15s.
 */
export type LiveStreamMessage =
  /** once, right after connecting */
  | { event: 'snapshot'; data: LiveSnapshot }
  /** new events, newest last, coalesced ~250ms */
  | { event: 'events'; data: { events: LiveEvent[] } }
  /** sessions active in the last 5 minutes, at most once a second */
  | { event: 'presence'; data: LivePresenceResponse };

// ---------------------------------------------------------------- captured inputs (opt-in)

export interface InputFieldRow {
  element: ElementSummary;
  routes: string[];
  /** number of captured values */
  values: number;
  distinctValues: number;
  people: number;
  topValues: Array<{ value: string; count: number }>;
  lastSeen: string;
}

/** GET /api/projects/:id/inputs?range= */
export interface InputsResponse {
  rows: InputFieldRow[];
}

/** GET /api/projects/:id/inputs/:elementId?range=&limit=&offset=&q= */
export interface InputValuesResponse {
  element: ElementSummary;
  values: Array<{ value: string; count: number; people: number; lastSeen: string }>;
  total: number;
}

/** POST /api/projects/:id/inputs/:elementId/themes?range=  (AI, cached) */
export interface InputThemesResponse {
  themes: Array<{ name: string; description: string; count: number; examples: string[] }>;
  generatedAt: string;
  model: string;
}

// ---------------------------------------------------------------- AI

/** GET /api/projects/:id/ai/status */
export interface AiStatusResponse {
  enabled: boolean;
  model: string | null;
  usageToday: { tokens: number; costUsd: number; limitTokens: number };
}

export type ElementIntent =
  | 'navigate'
  | 'create'
  | 'edit'
  | 'delete'
  | 'search'
  | 'export'
  | 'configure'
  | 'purchase'
  | 'auth'
  | 'help'
  | 'other';

export interface ElementInsight {
  elementId: string;
  /** feature area, e.g. "Billing", "Data export" */
  area: string;
  /** short human feature name */
  name: string;
  intent: ElementIntent;
}

/** GET /api/projects/:id/ai/elements — AI feature areas for elements (filled in the background) */
export interface ElementInsightsResponse {
  insights: ElementInsight[];
  areas: Array<{ area: string; elements: number }>;
}

// Assistant
//
// POST   /api/projects/:id/assistant/ask               -> AskStreamMessage (text/event-stream)
// GET    /api/projects/:id/assistant/threads           -> AssistantThreadsResponse
// GET    /api/projects/:id/assistant/threads/:threadId -> AssistantThreadResponse
// DELETE /api/projects/:id/assistant/threads/:threadId -> 204

export interface AskRequest {
  message: string;
  threadId?: string;
}

export interface AssistantThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantToolStep {
  name: string;
  /** human description, e.g. "Most active people on /projects/:id · last 6 hours" */
  label: string;
  ok: boolean;
  rows: number | null;
  ms: number;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  /** markdown */
  content: string;
  steps: AssistantToolStep[];
  createdAt: string;
  usage: { inputTokens: number; outputTokens: number; costUsd: number; ms: number } | null;
}

/**
 * Server-sent events answering `POST /api/projects/:id/assistant/ask` (body: AskRequest), as
 * `event: <event>` + `data: <JSON of data>`. When the first question of a new thread fails or is
 * stopped, the server deletes that thread again.
 */
export type AskStreamMessage =
  /** first, so the client knows the thread id */
  | { event: 'thread'; data: { thread: AssistantThread } }
  /** each tool call as it completes */
  | { event: 'step'; data: { step: AssistantToolStep } }
  /** answer tokens (markdown) */
  | { event: 'delta'; data: { text: string } }
  /** the stored assistant message; the stream ends after it */
  | { event: 'done'; data: { message: AssistantMessage } }
  | { event: 'error'; data: ApiError['error'] };

export interface AssistantThreadsResponse {
  threads: AssistantThread[];
}

export interface AssistantThreadResponse {
  thread: AssistantThread;
  messages: AssistantMessage[];
}
