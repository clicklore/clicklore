export type RouteParams = Record<string, string | string[] | undefined>;

const REMOVED = '\u0000';

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function size(value: string | string[]): number {
  return Array.isArray(value) ? value.length : 1;
}

/**
 * Rebuilds a Next.js-style route template from a pathname and its dynamic params:
 * `/projects/42/settings` + `{ id: '42' }` -> `/projects/[id]/settings`;
 * catch-all params (`string[]`) become `[...name]`.
 */
export function templateFromParams(pathname: string, params: RouteParams | null): string {
  if (!params) return pathname;
  const segments = pathname.split('/');
  const out = [...segments];
  const claimed = new Set<number>();
  const entries = Object.entries(params).filter(
    (e): e is [string, string | string[]] => e[1] !== undefined && size(e[1]) > 0 && e[1] !== '',
  );
  // Longer (catch-all) params first, so they claim their run before single params do.
  entries.sort((a, b) => size(b[1]) - size(a[1]));

  for (const [name, value] of entries) {
    const parts = Array.isArray(value) ? value : [value];
    for (let i = 1; i + parts.length <= segments.length; i++) {
      const matches = parts.every((part, j) => {
        const seg = segments[i + j]!;
        return !claimed.has(i + j) && (seg === part || safeDecode(seg) === part);
      });
      if (!matches) continue;
      out[i] = Array.isArray(value) ? `[...${name}]` : `[${name}]`;
      for (let j = 0; j < parts.length; j++) {
        claimed.add(i + j);
        if (j > 0) out[i + j] = REMOVED;
      }
      break;
    }
  }
  return out.filter((s) => s !== REMOVED).join('/') || '/';
}
