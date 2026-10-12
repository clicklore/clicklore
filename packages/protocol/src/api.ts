/**
 * Dashboard API contract (server <-> web). All routes live under `/api` and use a session cookie.
 *
 * Conventions:
 * - Element ids are base36 strings (same as on the wire).
 * - Person ids are the identified user id when known, otherwise the anonymous id.
 * - `day` values are `YYYY-MM-DD` (UTC); timestamps are ISO-8601 strings.
 * - Time-ranged endpoints accept `?range=24h|7d|30d|90d` (default 30d) or explicit `from`/`to`
 *   (YYYY-MM-DD).
 * - Errors are returned as `{ error: { code, message } }` with a matching HTTP status.
 */

import type { EventType, FrictionType } from './events';
import type { ElementKind, Scalar } from './wire';

export type { ElementKind, EventType, FrictionType, Scalar };

export interface ApiError {
  error: { code: string; message: string };
}

export type Range = '24h' | '7d' | '30d' | '90d';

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
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface MeResponse {
  user: User;
  workspaces: Workspace[];
}

// ---------------------------------------------------------------- workspaces & projects

export type Role = 'owner' | 'admin' | 'member';

export interface Workspace {
  id: string;
  name: string;
  role: Role;
}

export interface Project {
  id: number;
  workspaceId: string;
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
  range: { from: string; to: string };
  kpis: {
    people: Kpi;
    sessions: Kpi;
    clicks: Kpi;
    friction: Kpi;
  };
  series: Array<{
    day: string;
    people: number;
    sessions: number;
    clicks: number;
    friction: number;
  }>;
  topElements: ElementRow[];
  topFriction: FrictionIssue[];
  topPages: PageRow[];
  /** the exact spans behind the numbers (with `24h` the KPIs cover 24 hours, the lists two days) */
  windows: OverviewWindows;
}

export interface OverviewWindows {
  /** KPIs: current [start, end) vs previous [previousStart, start), ISO timestamps */
  kpis: { previousStart: string; start: string; end: string };
  /** series and top lists: whole UTC days, inclusive (the same days as `range`) */
  lists: { from: string; to: string };
}

// ---------------------------------------------------------------- elements (features)

export type ElementFilter = 'all' | 'unused' | 'friction';
export type ElementSort = 'clicks' | 'people' | 'usage' | 'friction' | 'impressions';

export interface ElementsQuery extends RangeQuery {
  filter?: ElementFilter;
  sort?: ElementSort;
  route?: string;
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
  /** distinct people who saw the element */
  viewers: number;
  /** people / viewers, 0-1, null when the element was never seen */
  usageRate: number | null;
  friction: FrictionCounts;
  frictionTotal: number;
  /** distinct people affected by friction on this element */
  frictionPeople: number;
  /** clicks per day across the range */
  spark: number[];
  firstSeen: string;
  lastSeen: string;
}

export interface ElementsResponse {
  rows: ElementRow[];
  total: number;
}

export interface ElementDetailResponse {
  element: ElementRow;
  series: Array<{
    day: string;
    clicks: number;
    people: number;
    impressions: number;
    friction: number;
  }>;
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
  issues: FrictionIssue[];
  totals: FrictionCounts;
  series: Array<{ day: string } & FrictionCounts>;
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
