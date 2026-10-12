import type { ElementKind } from '@clicklore/protocol';
import type { ElementSummary } from '@clicklore/protocol/api';
import { type ClickHouseClient, select } from '../clickhouse/client';

interface DescriptorRow {
  element_id: number;
  kind: string;
  tag: string;
  label: string;
  track: string;
  component: string;
  source: string;
  selector: string;
  href: string;
}

export type ElementDescriptors = Map<number, ElementSummary>;

/** Latest descriptor for each id (argMax by `updated_at`, no FINAL needed). */
export async function loadDescriptors(
  ch: ClickHouseClient,
  projectId: number,
  ids: Iterable<number>,
): Promise<ElementDescriptors> {
  const unique = [...new Set(ids)].filter((id) => id !== 0);
  const map: ElementDescriptors = new Map();
  if (unique.length === 0) return map;
  const rows = await select<DescriptorRow>(
    ch,
    `SELECT element_id,
            argMax(kind, updated_at) AS kind,
            argMax(tag, updated_at) AS tag,
            argMax(label, updated_at) AS label,
            argMax(track, updated_at) AS track,
            argMax(component, updated_at) AS component,
            argMax(source, updated_at) AS source,
            argMax(selector, updated_at) AS selector,
            argMax(href, updated_at) AS href
     FROM elements
     WHERE project_id = {project:UInt32} AND element_id IN {ids:Array(UInt64)}
     GROUP BY element_id`,
    { project: projectId, ids: unique },
  );
  for (const r of rows) map.set(r.element_id, toSummary(r));
  return map;
}

/** Descriptor for `id`, or a placeholder when the definition never arrived. */
export function describe(map: ElementDescriptors, id: number): ElementSummary {
  return (
    map.get(id) ?? {
      id: id.toString(36),
      kind: 'other',
      tag: '',
      label: null,
      track: null,
      component: null,
      source: null,
      selector: null,
      href: null,
    }
  );
}

function toSummary(r: DescriptorRow): ElementSummary {
  return {
    id: r.element_id.toString(36),
    kind: r.kind as ElementKind,
    tag: r.tag,
    label: r.label || null,
    track: r.track || null,
    component: r.component || null,
    source: r.source || null,
    selector: r.selector || null,
    href: r.href || null,
  };
}
