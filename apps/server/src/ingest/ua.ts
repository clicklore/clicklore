import { Lru } from '../lib/lru';

/**
 * Minimal User-Agent classification: enough for dashboard breakdowns, no dependency, no version
 * parsing. Order matters — Chromium-based browsers all claim "Chrome" and "Safari".
 *
 * Inputs are attacker-controlled: they are truncated, every pattern is a literal search or a
 * linear regex (no backtracking-prone `.*` between tokens), and results are memoised.
 *
 * Known limitation: iPadOS 13+ in its default "desktop" mode sends a macOS Safari UA. Without
 * client-side touch hints the server cannot tell them apart, so those iPads count as macOS desktop.
 */

export interface UserAgentInfo {
  browser: string;
  os: string;
  device: 'desktop' | 'mobile' | 'tablet' | 'bot';
}

const MAX_UA_LENGTH = 512;

/**
 * Crawlers name themselves `SomethingBot/1.0`, `bot-name`, `compatible; bot;` etc. The `bot`
 * token must be followed by a separator so phone brands like "Cubot" are not flagged.
 */
const BOT =
  /bot[/-]|\bbot\b|crawler|spider|slurp|headless|lighthouse|facebookexternalhit|curl\/|wget\/|python-requests|go-http-client/i;

const BROWSERS: ReadonlyArray<[(ua: string) => boolean, string]> = [
  [(ua) => /Edg(?:e|A|iOS)?\//.test(ua), 'Edge'],
  [(ua) => ua.includes('OPR/') || ua.includes('Opera'), 'Opera'],
  [(ua) => ua.includes('SamsungBrowser/'), 'Samsung Internet'],
  [(ua) => ua.includes('Firefox/') || ua.includes('FxiOS/'), 'Firefox'],
  [(ua) => ua.includes('Chrome/') || ua.includes('CriOS/') || ua.includes('Chromium/'), 'Chrome'],
  [(ua) => ua.includes('Safari/') && ua.includes('Version/'), 'Safari'],
];

const SYSTEMS: ReadonlyArray<[(ua: string) => boolean, string]> = [
  [(ua) => ua.includes('Windows'), 'Windows'],
  [(ua) => ua.includes('iPhone') || ua.includes('iPad') || ua.includes('iPod'), 'iOS'],
  [(ua) => ua.includes('Android'), 'Android'],
  [(ua) => ua.includes('CrOS'), 'ChromeOS'],
  [(ua) => ua.includes('Mac OS X') || ua.includes('Macintosh'), 'macOS'],
  [(ua) => ua.includes('Linux') || ua.includes('X11'), 'Linux'],
];

const cache = new Lru<string, UserAgentInfo>(2000);

export function parseUserAgent(header: string | undefined): UserAgentInfo {
  if (!header) return { browser: 'Other', os: 'Other', device: 'desktop' };
  const ua = header.length > MAX_UA_LENGTH ? header.slice(0, MAX_UA_LENGTH) : header;
  const hit = cache.get(ua);
  if (hit) return hit;
  const info: UserAgentInfo = {
    browser: match(ua, BROWSERS),
    os: match(ua, SYSTEMS),
    device: deviceOf(ua),
  };
  cache.set(ua, info);
  return info;
}

function match(ua: string, table: ReadonlyArray<[(ua: string) => boolean, string]>): string {
  for (const [test, name] of table) if (test(ua)) return name;
  return 'Other';
}

function deviceOf(ua: string): UserAgentInfo['device'] {
  if (BOT.test(ua)) return 'bot';
  const android = ua.includes('Android');
  if (
    ua.includes('iPad') ||
    ua.includes('Tablet') ||
    ua.includes('PlayBook') ||
    ua.includes('Silk') ||
    (android && !ua.includes('Mobile'))
  ) {
    return 'tablet';
  }
  if (ua.includes('Mobi') || ua.includes('iPhone') || ua.includes('iPod') || android)
    return 'mobile';
  return 'desktop';
}

/** Two-letter country from Cloudflare's `cf-ipcountry`; unknown/Tor markers become ''. */
export function countryFromHeader(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !/^[A-Za-z]{2}$/.test(v)) return '';
  const upper = v.toUpperCase();
  return upper === 'XX' || upper === 'T1' ? '' : upper;
}
