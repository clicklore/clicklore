import type { ElementInsight, ElementInsightsResponse } from '@clicklore/protocol/api';
import { apiFetchOptional } from './api';

export interface Insights {
  byId: Map<string, ElementInsight>;
  areas: ElementInsightsResponse['areas'];
}

const EMPTY: Insights = { byId: new Map(), areas: [] };

/** AI feature areas for a project's elements; empty when AI is off or not computed yet. */
export async function getInsights(projectId: string | number): Promise<Insights> {
  const data = await apiFetchOptional<ElementInsightsResponse>(
    `/api/projects/${projectId}/ai/elements`,
  );
  if (!data) return EMPTY;
  return { byId: new Map(data.insights.map((i) => [i.elementId, i])), areas: data.areas };
}
