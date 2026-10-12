/**
 * Allowed-origin matching for ingest.
 *
 * Entries are origins (`https://app.example.com`) with two optional wildcards:
 * - `*` as the port: `http://localhost:*` matches any port on that host.
 * - `*.` as the leftmost label: `https://*.example.com` matches any subdomain (not the apex).
 * An empty list allows every origin.
 */

const ENTRY = /^(https?):\/\/(\*\.)?([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}|\*))?$/i;
const MAX_PORT = 65_535;

interface ParsedEntry {
  /** `https:` */
  protocol: string;
  /** host as `URL#hostname` reports it (lowercased, IPs normalised), without the `*.` label */
  host: string;
  anySubdomain: boolean;
  /** `*` for any port, `''` for the scheme's default port, else the port */
  port: string;
}

/**
 * Parses an entry the way the URL parser will see the browser's `Origin`: the entry must survive
 * `new URL` once its wildcards are replaced (this rejects ports above 65535, bad IPv4/IPv6
 * literals and wildcards on IP addresses), so a stored entry can never crash matching.
 */
function parseEntry(entry: string): ParsedEntry | null {
  const m = ENTRY.exec(entry);
  if (!m) return null;
  const [, scheme, wildcardSub, host, port] = m;
  const anyPort = port === '*';
  if (port !== undefined && !anyPort && Number(port) > MAX_PORT) return null;
  let url: URL;
  try {
    // A placeholder label stands in for `*.` so the rest of the host is still validated.
    url = new URL(
      `${scheme}://${wildcardSub ? 'x.' : ''}${host}${port !== undefined && !anyPort ? `:${port}` : ''}`,
    );
  } catch {
    return null;
  }
  return {
    protocol: url.protocol,
    host: wildcardSub ? url.hostname.slice(2) : url.hostname,
    anySubdomain: wildcardSub !== undefined,
    port: anyPort ? '*' : url.port,
  };
}

export function isValidOriginEntry(entry: string): boolean {
  return parseEntry(entry) !== null;
}

export type OriginMatcher = (origin: string | undefined) => boolean;

export function compileOrigins(entries: readonly string[]): OriginMatcher {
  if (entries.length === 0) return () => true;
  const exact = new Set<string>();
  const patterns: Array<(url: URL) => boolean> = [];
  for (const raw of entries) {
    // Entries are validated when saved, but rows written before a validation fix could still be
    // bad: skip those individually instead of failing every ingest request for the project.
    const entry = parseEntry(raw.trim());
    if (!entry) continue;
    const { protocol, host, anySubdomain, port } = entry;
    if (!anySubdomain && port !== '*') {
      exact.add(`${protocol}//${host}${port ? `:${port}` : ''}`);
      continue;
    }
    patterns.push((url) => {
      if (url.protocol !== protocol) return false;
      const hostOk = anySubdomain ? url.hostname.endsWith(`.${host}`) : url.hostname === host;
      return hostOk && (port === '*' || url.port === port);
    });
  }
  return (origin) => {
    if (!origin) return false;
    if (exact.has(origin)) return true;
    if (patterns.length === 0) return false;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return false;
    }
    return patterns.some((p) => p(url));
  };
}
