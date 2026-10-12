import { select } from '../../clickhouse/client';
import { describe, loadDescriptors } from '../../queries/element-lookup';
import type { ToolContext } from './types';

/** Element as shown to the model: enough to name it and point at the code. */
export interface CompactElement {
  id: string;
  label: string | null;
  kind: string;
  component?: string;
  source?: string;
  area?: string;
}

export async function compactElements(
  ctx: ToolContext,
  ids: number[],
): Promise<Map<number, CompactElement>> {
  const [descriptors, areas] = await Promise.all([
    loadDescriptors(ctx.ch, ctx.projectId, ids),
    ctx.areas(ids),
  ]);
  const out = new Map<number, CompactElement>();
  for (const id of ids) {
    const d = describe(descriptors, id);
    const element: CompactElement = { id: d.id, label: d.label ?? d.track ?? null, kind: d.kind };
    if (d.component) element.component = d.component;
    if (d.source) element.source = d.source;
    const area = areas.get(id);
    if (area) element.area = area;
    out.set(id, element);
  }
  return out;
}

export interface PersonName {
  name: string | null;
  email: string | null;
}

/** Display names from the latest identify traits (`name`, `email`) of identified users. */
export async function personNames(
  ctx: ToolContext,
  userIds: string[],
): Promise<Map<string, PersonName>> {
  const out = new Map<string, PersonName>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return out;
  const rows = await select<{ user_id: string; name: string; email: string }>(
    ctx.ch,
    `SELECT user_id,
            JSONExtractString(argMax(traits, updated_at), 'name') AS name,
            JSONExtractString(argMax(traits, updated_at), 'email') AS email
     FROM persons
     WHERE project_id = {project:UInt32} AND user_id IN {ids:Array(String)}
     GROUP BY user_id`,
    { project: ctx.projectId, ids },
    ctx.query,
  );
  for (const r of rows) out.set(r.user_id, { name: r.name || null, email: r.email || null });
  return out;
}

/** Keeps tool results small: long strings are cut, so a hostile label can't flood the context. */
export function cut(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
