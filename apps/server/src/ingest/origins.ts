/**
 * Allowed-origin matching for ingest.
 *
 * Entries are origins (`https://app.example.com`) with two optional wildcards:
 * - `*` as the port: `http://localhost:*` matches any port on that host.
 * - `*.` as the leftmost label: `https://*.example.com` matches any subdomain (not the apex).
 * An empty list allows every origin.
 */

const ENTRY = /^(https?):\/\/(\*\.)?([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}|\*))?$/i;

export function isValidOriginEntry(entry: string): boolean {
  return ENTRY.test(entry);
}

export type OriginMatcher = (origin: string | undefined) => boolean;

export function compileOrigins(entries: readonly string[]): OriginMatcher {
  if (entries.length === 0) return () => true;
  const exact = new Set<string>();
  const patterns: Array<(url: URL) => boolean> = [];
  for (const entry of entries) {
    const m = ENTRY.exec(entry.trim());
    if (!m) continue;
    const [, scheme, wildcardSub, host, port] = m;
    if (!wildcardSub && port !== '*') {
      exact.add(new URL(entry.trim()).origin);
      continue;
    }
    const protocol = `${scheme!.toLowerCase()}:`;
    const hostLower = host!.toLowerCase();
    patterns.push((url) => {
      if (url.protocol !== protocol) return false;
      const hostOk = wildcardSub
        ? url.hostname.endsWith(`.${hostLower}`)
        : url.hostname === hostLower;
      if (!hostOk) return false;
      if (port === '*') return true;
      return url.port === (port && port !== defaultPort(protocol) ? port : '');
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

function defaultPort(protocol: string): string {
  return protocol === 'https:' ? '443' : '80';
}
