import 'server-only';
import type { ElementInsight, ElementInsightsResponse } from '@clicklore/protocol/api';
import { cache } from 'react';
import { apiFetchOptional } from './api';

export interface Insights {
  byId: Map<string, ElementInsight>;
  areas: ElementInsightsResponse['areas'];
}

const EMPTY_INSIGHTS: Insights = { byId: new Map(), areas: [] };

/** AI feature areas for a project's elements; empty when AI is off or not computed yet. */
export const getInsights = cache(async (projectId: number): Promise<Insights> => {
  const data = await apiFetchOptional<ElementInsightsResponse>(
    `/api/projects/${projectId}/ai/elements`,
  );
  if (!data) return EMPTY_INSIGHTS;
  return { byId: new Map(data.insights.map((i) => [i.elementId, i])), areas: data.areas };
});
