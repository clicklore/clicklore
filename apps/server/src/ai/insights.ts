import type {
  ElementInsight,
  ElementInsightsResponse,
  ElementIntent,
} from '@clicklore/protocol/api';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { elementInsights } from '../db/schema';

export interface NewInsight {
  elementId: number;
  area: string;
  name: string;
  intent: ElementIntent;
  /** hash of the element's label, kind, component and file when it was classified */
  described: string;
}

/** Postgres-backed AI feature areas per element. */
export class InsightStore {
  constructor(private readonly db: Db) {}

  async all(projectId: number): Promise<ElementInsightsResponse> {
    const rows = await this.db
      .select()
      .from(elementInsights)
      .where(eq(elementInsights.projectId, projectId));
    const insights: ElementInsight[] = rows.map((r) => ({
      elementId: r.elementId.toString(36),
      area: r.area,
      name: r.name,
      intent: r.intent,
    }));
    const counts = new Map<string, number>();
    for (const i of insights) counts.set(i.area, (counts.get(i.area) ?? 0) + 1);
    const areas = [...counts.entries()]
      .map(([area, elements]) => ({ area, elements }))
      .sort((a, b) => b.elements - a.elements || a.area.localeCompare(b.area));
    return { insights, areas };
  }

  /** Feature area per element id (only classified ones). */
  async areas(projectId: number, ids: number[]): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const unique = [...new Set(ids)].filter((id) => id > 0);
    if (unique.length === 0) return out;
    const rows = await this.db
      .select({ id: elementInsights.elementId, area: elementInsights.area })
      .from(elementInsights)
      .where(
        and(eq(elementInsights.projectId, projectId), inArray(elementInsights.elementId, unique)),
      );
    for (const r of rows) out.set(r.id, r.area);
    return out;
  }

  /** Distinct areas, most used first (fed back to the classifier for consistent naming). */
  async areaNames(projectId: number): Promise<string[]> {
    const rows = await this.db
      .select({ area: elementInsights.area, n: sql<number>`count(*)` })
      .from(elementInsights)
      .where(eq(elementInsights.projectId, projectId))
      .groupBy(elementInsights.area)
      .orderBy(sql`count(*) DESC`)
      .limit(40);
    return rows.map((r) => r.area);
  }

  /** Classified element ids with what they looked like at the time (`described`). */
  async classified(projectId: number): Promise<Map<number, string>> {
    const rows = await this.db
      .select({ id: elementInsights.elementId, described: elementInsights.described })
      .from(elementInsights)
      .where(eq(elementInsights.projectId, projectId));
    return new Map(rows.map((r) => [r.id, r.described]));
  }

  async upsert(projectId: number, model: string, insights: NewInsight[]): Promise<void> {
    if (insights.length === 0) return;
    await this.db
      .insert(elementInsights)
      .values(insights.map((i) => ({ projectId, model, ...i })))
      .onConflictDoUpdate({
        target: [elementInsights.projectId, elementInsights.elementId],
        set: {
          area: sql`excluded.area`,
          name: sql`excluded.name`,
          intent: sql`excluded.intent`,
          model: sql`excluded.model`,
          described: sql`excluded.described`,
          updatedAt: sql`now()`,
        },
      });
  }
}
