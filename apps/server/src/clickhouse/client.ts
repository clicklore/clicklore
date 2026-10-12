import {
  type ClickHouseClient,
  ClickHouseLogLevel,
  type ClickHouseSettings,
  createClient,
} from '@clickhouse/client';
import type { Config } from '../config';

export type { ClickHouseClient };

export function createClickHouse(config: Config['clickhouse']): ClickHouseClient {
  return createClient({
    url: config.url,
    username: config.username,
    password: config.password,
    database: config.database,
    request_timeout: 30_000,
    // Failures surface as errors that we log with request context; skip the client's own logs.
    log: { level: ClickHouseLogLevel.OFF },
    clickhouse_settings: {
      // 64-bit integers as JSON numbers: our ids are 53-bit and counts never reach 2^53.
      output_format_json_quote_64bit_integers: 0,
      // Dashboard days and `today()` are UTC whatever the server's timezone is.
      session_timezone: 'UTC',
    },
  });
}

export interface SelectOptions {
  /** cancels the query in ClickHouse too (e.g. when the requester disconnects) */
  signal?: AbortSignal;
  /** overrides the read defaults below */
  settings?: ClickHouseSettings;
}

/** Reads give up server-side before the HTTP client's 30 s timeout, and stop when it hangs up. */
const READ_SETTINGS: ClickHouseSettings = {
  max_execution_time: 25,
  cancel_http_readonly_queries_on_client_close: 1,
};

/**
 * Runs a parameterised query and returns rows. Values must always go through `params`;
 * undefined entries are dropped so optional filters can be passed unconditionally.
 */
export async function select<T>(
  ch: ClickHouseClient,
  query: string,
  params: Record<string, unknown>,
  options: SelectOptions = {},
): Promise<T[]> {
  const defined: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) if (value !== undefined) defined[key] = value;
  const result = await ch.query({
    query,
    query_params: defined,
    format: 'JSONEachRow',
    clickhouse_settings: { ...READ_SETTINGS, ...options.settings },
    ...(options.signal && { abort_signal: options.signal }),
  });
  return result.json<T>();
}

/** `2026-10-10 07:18:04.123` (ClickHouse DateTime64 in UTC) -> ISO-8601. */
export function chTimeToIso(value: string): string {
  return `${value.replace(' ', 'T')}${value.includes('.') ? '' : '.000'}Z`;
}

/** ms epoch -> `YYYY-MM-DD hh:mm:ss.SSS` (UTC), the unambiguous DateTime64(3) input format. */
export function msToChTime(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 23);
}
