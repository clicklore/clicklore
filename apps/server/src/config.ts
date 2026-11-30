import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Secret } from './lib/secret';
import { REPO_ROOT } from './paths';

export interface AiConfig {
  /** Fireworks API key; AI features are disabled (not broken) when it is missing. */
  apiKey: Secret | undefined;
  baseUrl: string;
  model: string;
  /** Token budget per project per UTC day (input + output). */
  dailyTokenLimit: number;
  /** Token budget per workspace per UTC day, across all its projects. */
  workspaceDailyTokenLimit: number;
  /** Token budget for the whole instance per UTC day: the hard ceiling on provider spend. */
  instanceDailyTokenLimit: number;
}

/**
 * Who may create an account (each signup gets its own workspace):
 * - `first-user`: only while the instance has no users, so the first person becomes the owner;
 * - `open`: anyone who can reach the dashboard;
 * - `closed`: nobody (accounts come from another path, e.g. invites).
 */
export const SIGNUP_MODES = ['first-user', 'open', 'closed'] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

export interface Config {
  /** NODE_ENV=production: refuses built-in credentials and local origins (see `checkProduction`). */
  production: boolean;
  port: number;
  host: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  logPretty: boolean;
  clickhouse: { url: string; username: string; password: string; database: string };
  databaseUrl: string;
  /** Origin of the dashboard. Browser mutations from other origins are rejected. */
  webOrigin: string;
  cookieSecure: boolean;
  /**
   * Which `X-Forwarded-For` hops to trust for the client IP: false (none, use the socket
   * address), a hop count, or the IPs/CIDRs of your proxies. Never a blanket "true", which
   * would let any client spoof its IP and bypass per-IP rate limits.
   */
  trustProxy: false | number | string[];
  /**
   * Take the visitor's country from Cloudflare's `CF-IPCountry` header (`TRUST_CF_COUNTRY`), on
   * requests forwarded by a trusted proxy only. Off by default: the header is whatever the
   * client sent unless Cloudflare is the only way in.
   */
  trustCfCountry: boolean;
  /** Explicit path to the browser SDK IIFE bundle; resolved from the workspace when unset. */
  sdkBundlePath: string | undefined;
  /**
   * Run background jobs (AI element classification) in this process. With several instances,
   * leave it on for one of them only.
   */
  backgroundJobs: boolean;
  signupMode: SignupMode;
  /** Projects one workspace may hold; each project brings its own AI allowance. */
  maxProjectsPerWorkspace: number;
  ai: AiConfig;
  retention: RetentionConfig;
  /** Accepted but risky settings, logged at startup. */
  warnings: string[];
}

/** How long ClickHouse keeps data, in days; 0 keeps it forever. Applied on every start. */
export interface RetentionConfig {
  /** raw events, sessions and per-person daily rows (`RETENTION_DAYS`) */
  rawDays: number;
  /** aggregate rollups: element, page and project totals (`ROLLUP_RETENTION_DAYS`) */
  rollupDays: number;
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const config: Config = {
    production,
    port: int(env, 'PORT', 7001, 1, 65535),
    host: str(env, 'HOST', '127.0.0.1'),
    logLevel: oneOf(env, 'LOG_LEVEL', LOG_LEVELS, 'info'),
    logPretty: bool(env, 'LOG_PRETTY', false),
    clickhouse: {
      url: url(env, 'CLICKHOUSE_URL', 'http://localhost:7812'),
      username: str(env, 'CLICKHOUSE_USER', 'clicklore'),
      password: str(env, 'CLICKHOUSE_PASSWORD', 'clicklore'),
      database: str(env, 'CLICKHOUSE_DB', 'clicklore'),
    },
    databaseUrl: url(
      env,
      'DATABASE_URL',
      'postgresql://clicklore:clicklore@localhost:7543/clicklore',
    ),
    webOrigin: origin(env, 'WEB_ORIGIN', 'http://localhost:7002'),
    // Secure by default in production; plain-HTTP installs opt out explicitly (see below).
    cookieSecure: bool(env, 'COOKIE_SECURE', production),
    trustProxy: trustProxy(env, 'TRUST_PROXY'),
    trustCfCountry: bool(env, 'TRUST_CF_COUNTRY', false),
    sdkBundlePath: env.SDK_BUNDLE_PATH || undefined,
    backgroundJobs: bool(env, 'BACKGROUND_JOBS', true),
    // Development keeps open signup (tests and e2e create accounts freely).
    signupMode: oneOf(env, 'SIGNUP_MODE', SIGNUP_MODES, production ? 'first-user' : 'open'),
    maxProjectsPerWorkspace: int(env, 'MAX_PROJECTS_PER_WORKSPACE', 20, 1, 10_000),
    ai: {
      apiKey: fireworksKey(env),
      baseUrl: url(env, 'FIREWORKS_BASE_URL', 'https://api.fireworks.ai/inference/v1'),
      model: str(env, 'AI_MODEL', 'accounts/fireworks/models/deepseek-v4p1-flash'),
      dailyTokenLimit: int(env, 'AI_DAILY_TOKEN_LIMIT', 2_000_000, 1_000, 1_000_000_000),
      workspaceDailyTokenLimit: int(
        env,
        'AI_WORKSPACE_DAILY_TOKEN_LIMIT',
        5_000_000,
        1_000,
        1_000_000_000,
      ),
      instanceDailyTokenLimit: int(
        env,
        'AI_INSTANCE_DAILY_TOKEN_LIMIT',
        20_000_000,
        1_000,
        10_000_000_000,
      ),
    },
    retention: retention(env),
    warnings: [],
  };
  if (production) checkProduction(env, config);
  return config;
}

/** Credentials that ship in the repo (dev infra, .env.example) or look like an unedited template. */
const BUILT_IN_PASSWORDS = new Set(['clicklore', 'password', 'postgres', 'default', '']);
const PLACEHOLDER = /change[-_]?me|replace[-_]?me|^<.*>$/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/** The decoded password of a URL, or null when its percent-encoding is malformed (`%zz`, a bare `%`). */
function urlPassword(value: string): string | null {
  try {
    return decodeURIComponent(new URL(value).password);
  } catch {
    return null;
  }
}

function unsafePassword(value: string): boolean {
  return BUILT_IN_PASSWORDS.has(value.toLowerCase()) || PLACEHOLDER.test(value);
}

/**
 * Production refuses to start on development defaults: a server reachable from the internet with
 * the documented database passwords, or a dashboard origin that browsers never use, is a
 * misconfiguration, not a choice. Every message names the variable to set.
 */
function checkProduction(env: Env, config: Config): void {
  const problems: string[] = [];

  if (!env.CLICKHOUSE_PASSWORD) {
    problems.push('CLICKHOUSE_PASSWORD is not set (generate one: openssl rand -hex 32)');
  } else if (unsafePassword(config.clickhouse.password)) {
    problems.push('CLICKHOUSE_PASSWORD is a built-in default or placeholder; set a real password');
  }

  if (!env.DATABASE_URL) {
    problems.push(
      'DATABASE_URL is not set (postgresql://USER:PASSWORD@HOST:5432/DB, with a generated password)',
    );
  } else {
    const password = urlPassword(config.databaseUrl);
    if (password === null) {
      problems.push(
        'DATABASE_URL has a password with malformed percent-encoding: encode special characters ' +
          '(% as %25, @ as %40), or use letters and digits only (openssl rand -hex 32)',
      );
    } else if (unsafePassword(password)) {
      problems.push(
        'DATABASE_URL uses a built-in default or placeholder password; set a real Postgres password',
      );
    }
  }

  if (!env.WEB_ORIGIN) {
    problems.push(
      'WEB_ORIGIN is not set (the public dashboard origin, e.g. https://clicklore.example.com)',
    );
  } else {
    const web = new URL(config.webOrigin);
    if (LOCAL_HOSTS.has(web.hostname)) {
      problems.push(
        `WEB_ORIGIN is ${config.webOrigin}; set it to the origin browsers use for the dashboard`,
      );
    } else if (web.protocol === 'http:' && config.cookieSecure) {
      problems.push(
        `WEB_ORIGIN is plain http (${config.webOrigin}), where browsers drop Secure cookies: serve ` +
          'the dashboard over https, or set COOKIE_SECURE=false for a plain-HTTP LAN install',
      );
    }
  }

  if (problems.length > 0) {
    throw new ConfigError(
      `Refusing to start in production (NODE_ENV=production):\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }

  if (!config.cookieSecure) {
    config.warnings.push(
      'COOKIE_SECURE=false in production: session cookies travel over plain HTTP and can be ' +
        'stolen on the network. Use this only on a trusted LAN; put the dashboard behind HTTPS otherwise.',
    );
  }
}

/** 13 months: a full year back from any day, plus the month in progress. */
const DEFAULT_RETENTION_DAYS = 395;
const MAX_RETENTION_DAYS = 36_500;

function retention(env: Env): RetentionConfig {
  const rawDays = int(env, 'RETENTION_DAYS', DEFAULT_RETENTION_DAYS, 0, MAX_RETENTION_DAYS);
  const rollupDays = int(env, 'ROLLUP_RETENTION_DAYS', 0, 0, MAX_RETENTION_DAYS);
  // Rollups are what the dashboard reads; dropping them before the raw rows makes no sense.
  if (rollupDays !== 0 && (rawDays === 0 || rollupDays < rawDays)) {
    throw new ConfigError(
      'ROLLUP_RETENTION_DAYS must be 0 (forever) or at least RETENTION_DAYS (and RETENTION_DAYS must not be 0)',
    );
  }
  return { rawDays, rollupDays };
}

/** Local dev convenience: a gitignored key file at the repo root, used only outside production. */
const DEV_KEY_FILE = join(REPO_ROOT, 'ds-fw-key.txt');

function fireworksKey(env: Env): Secret | undefined {
  if (env.FIREWORKS_API_KEY) return new Secret(env.FIREWORKS_API_KEY.trim());
  const file =
    env.FIREWORKS_API_KEY_FILE ||
    (env.NODE_ENV !== 'production' && existsSync(DEV_KEY_FILE) ? DEV_KEY_FILE : undefined);
  if (!file) return undefined;
  let key: string;
  try {
    key = readFileSync(file, 'utf8').trim();
  } catch {
    throw new ConfigError('FIREWORKS_API_KEY_FILE could not be read');
  }
  return key ? new Secret(key) : undefined;
}

/** Loads `.env` from the working directory when present (Node >= 21.7). */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    // no .env file: rely on the environment and defaults
  }
}

function str(env: Env, key: string, fallback: string): string {
  const v = env[key];
  if (v === undefined || v === '') return fallback;
  return v;
}

function int(env: Env, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ConfigError(`${key} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return n;
}

function bool(env: Env, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new ConfigError(`${key} must be true/false, got "${raw}"`);
}

const IP_OR_CIDR = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)(?:\/\d{1,3})?$/i;

function trustProxy(env: Env, key: string): Config['trustProxy'] {
  const raw = env[key]?.trim();
  if (!raw || raw === 'false' || raw === '0') return false;
  if (/^\d+$/.test(raw)) return int(env, key, 0, 1, 10);
  const entries = raw.split(',').map((e) => e.trim());
  if (entries.every((e) => IP_OR_CIDR.test(e))) return entries;
  throw new ConfigError(
    `${key} must be false, a hop count (1-10) or a comma-separated list of proxy IPs/CIDRs, got "${raw}"`,
  );
}

function oneOf<T extends string>(env: Env, key: string, values: readonly T[], fallback: T): T {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  if ((values as readonly string[]).includes(raw)) return raw as T;
  throw new ConfigError(`${key} must be one of ${values.join(', ')}, got "${raw}"`);
}

function url(env: Env, key: string, fallback: string): string {
  const raw = str(env, key, fallback);
  try {
    new URL(raw);
  } catch {
    throw new ConfigError(`${key} must be a valid URL`);
  }
  return raw;
}

function origin(env: Env, key: string, fallback: string): string {
  const raw = url(env, key, fallback);
  const parsed = new URL(raw);
  if (parsed.origin !== raw.replace(/\/$/, '')) {
    throw new ConfigError(`${key} must be an origin (scheme://host[:port]) without a path`);
  }
  return parsed.origin;
}
