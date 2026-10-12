/** Next.js 16 route props (params/searchParams are promises). */
export type SearchParams = Record<string, string | string[] | undefined>;

export interface ProjectPageProps<P extends Record<string, string> = Record<string, never>> {
  params: Promise<{ projectId: string } & P>;
  searchParams: Promise<SearchParams>;
}

export function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function intParam(value: string | string[] | undefined, fallback: number): number {
  const n = Number.parseInt(first(value) ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Builds an href preserving the given search params, overriding/removing keys. */
export function hrefWith(
  pathname: string,
  current: SearchParams,
  overrides: Record<string, string | number | null | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(current)) {
    const v = first(value);
    if (v !== undefined && v !== '') params.set(key, v);
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null || value === undefined || value === '') params.delete(key);
    else params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
