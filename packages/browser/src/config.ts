import { TRACK_ATTR } from '@clicklore/protocol';

export interface CaptureOptions {
  /** page views, page leave (time on page, scroll depth), quick backs */
  pages: boolean;
  /** clicks, rage clicks, dead clicks, error clicks */
  clicks: boolean;
  /** which interactive elements were actually seen */
  impressions: boolean;
  /** field interaction, validation errors, submits, abandonment (values: see `captureInputValues`) */
  forms: boolean;
  /** uncaught errors and unhandled rejections */
  errors: boolean;
  /** failed fetch/XHR requests that follow a click */
  network: boolean;
  /** interactions slower than `slowInteractionMs` (Event Timing API) */
  slowInteractions: boolean;
  /** copy events */
  copy: boolean;
}

export interface ClickloreConfig {
  /** Public project key (`cl_…`). Named `projectKey` because `key` is reserved for React props. */
  projectKey: string;
  /** Ingest host, e.g. `https://ingest.example.com`. Defaults to the script's origin for the script-tag build. */
  host?: string;
  /** Turn individual capture features on or off. Everything is on by default. */
  capture?: Partial<CaptureOptions>;
  /** Attribute used for explicit element names. Default `data-track`. */
  trackAttribute?: string;
  /** Never capture element text (labels become empty). Use for apps that render sensitive content. */
  maskAllText?: boolean;
  /**
   * Record what users enter into fields (on commit: change/blur, Enter in search boxes). Off by
   * default; fields can also opt in with `data-cl-capture`. Passwords, payment and one-time-code
   * fields are never captured, and values are redacted (emails, long numbers, tokens).
   */
  captureInputValues?: boolean;
  /** Capture nothing until `optIn()` is called. */
  requireConsent?: boolean;
  /** Capture nothing when the browser sends Do Not Track or Global Privacy Control. */
  respectDoNotTrack?: boolean;
  /** Custom route template resolver; return undefined to fall back to the built-in heuristic. */
  route?: (pathname: string) => string | undefined;
  /** Minimum duration for a slow interaction, ms. Default 500 (INP "poor"). */
  slowInteractionMs?: number;
  /** Flush interval, ms. Default 5000. */
  flushIntervalMs?: number;
  /** Queue size that triggers an immediate flush. Default 50. */
  flushAt?: number;
  /** Inactivity that starts a new session, ms. Default 30 minutes. */
  sessionTimeoutMs?: number;
  /** Prefix for localStorage keys. Default `cl`. */
  storagePrefix?: string;
  /** Log captured events to the console. */
  debug?: boolean;
}

export interface ResolvedConfig {
  projectKey: string;
  endpoint: string;
  capture: CaptureOptions;
  trackAttribute: string;
  maskAllText: boolean;
  captureInputValues: boolean;
  requireConsent: boolean;
  respectDoNotTrack: boolean;
  route: ((pathname: string) => string | undefined) | undefined;
  slowInteractionMs: number;
  flushIntervalMs: number;
  flushAt: number;
  sessionTimeoutMs: number;
  storagePrefix: string;
  debug: boolean;
}

export const SDK_VERSION: string =
  typeof __SDK_VERSION__ === 'string' ? __SDK_VERSION__ : '0.0.0-dev';

declare const __SDK_VERSION__: string | undefined;

export function resolveConfig(config: ClickloreConfig): ResolvedConfig {
  if (!config || typeof config.projectKey !== 'string' || !config.projectKey) {
    throw new Error('[clicklore] init() requires a projectKey');
  }
  if (!config.host) throw new Error('[clicklore] init() requires `host`');
  const host = config.host.replace(/\/+$/, '');
  return {
    projectKey: config.projectKey,
    endpoint: `${host}/v1/b?k=${encodeURIComponent(config.projectKey)}`,
    capture: {
      pages: true,
      clicks: true,
      impressions: true,
      forms: true,
      errors: true,
      network: true,
      slowInteractions: true,
      copy: true,
      ...config.capture,
    },
    trackAttribute: config.trackAttribute ?? TRACK_ATTR,
    maskAllText: config.maskAllText ?? false,
    captureInputValues: config.captureInputValues ?? false,
    requireConsent: config.requireConsent ?? false,
    respectDoNotTrack: config.respectDoNotTrack ?? false,
    route: config.route,
    slowInteractionMs: config.slowInteractionMs ?? 500,
    flushIntervalMs: config.flushIntervalMs ?? 5000,
    flushAt: config.flushAt ?? 50,
    sessionTimeoutMs: config.sessionTimeoutMs ?? 30 * 60 * 1000,
    storagePrefix: config.storagePrefix ?? 'cl',
    debug: config.debug ?? false,
  };
}
