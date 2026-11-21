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
}

export interface Config {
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
  /** Explicit path to the browser SDK IIFE bundle; resolved from the workspace when unset. */
  sdkBundlePath: string | undefined;
  /**
   * Run background jobs (AI element classification) in this process. With several instances,
   * leave it on for one of them only.
   */
  backgroundJobs: boolean;
  ai: AiConfig;
  retention: RetentionConfig;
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
  return {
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
    cookieSecure: bool(env, 'COOKIE_SECURE', false),
    trustProxy: trustProxy(env, 'TRUST_PROXY'),
    sdkBundlePath: env.SDK_BUNDLE_PATH || undefined,
    backgroundJobs: bool(env, 'BACKGROUND_JOBS', true),
    ai: {
      apiKey: fireworksKey(env),
      baseUrl: url(env, 'FIREWORKS_BASE_URL', 'https://api.fireworks.ai/inference/v1'),
      model: str(env, 'AI_MODEL', 'accounts/fireworks/models/deepseek-v4p1-flash'),
      dailyTokenLimit: int(env, 'AI_DAILY_TOKEN_LIMIT', 2_000_000, 1_000, 1_000_000_000),
    },
    retention: retention(env),
  };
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
