import type { Scalar } from '@clicklore/protocol';
import { type ClickHouseClient, select } from '../clickhouse/client';

export type Traits = Record<string, Scalar>;

/** Latest traits of each identified user (`persons` is a ReplacingMergeTree: argMax, no FINAL). */
export async function loadTraits(
  ch: ClickHouseClient,
  projectId: number,
  userIds: Iterable<string>,
): Promise<Map<string, Traits>> {
  const ids = [...new Set(userIds)].filter((id) => id !== '');
  const out = new Map<string, Traits>();
  if (ids.length === 0) return out;
  const rows = await select<{ user_id: string; traits: string }>(
    ch,
    `SELECT user_id, argMax(traits, updated_at) AS traits
     FROM persons
     WHERE project_id = {project:UInt32} AND user_id IN {ids:Array(String)}
     GROUP BY user_id`,
    { project: projectId, ids },
  );
  for (const r of rows) out.set(r.user_id, parseTraits(r.traits));
  return out;
}

/** Stored traits JSON -> object; anything unparseable is treated as no traits. */
export function parseTraits(json: string): Traits {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Traits)
      : {};
  } catch {
    return {};
  }
}

/** Display name from traits: `name`, else `email`; null when neither is a non-empty string. */
export function displayName(traits: Traits): string | null {
  const { name, email } = traits;
  if (typeof name === 'string' && name.trim()) return name.trim();
  if (typeof email === 'string' && email.trim()) return email.trim();
  return null;
}
