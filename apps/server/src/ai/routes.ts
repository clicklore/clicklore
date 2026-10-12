import type { FastifyInstance } from 'fastify';
import { accessOf } from '../projects/access';
import type { ElementClassifier } from './classify';
import type { InsightStore } from './insights';
import type { AiService } from './service';

export interface AiRouteDeps {
  ai: AiService;
  insights: InsightStore;
  classifier: ElementClassifier;
}

export async function aiRoutes(app: FastifyInstance, deps: AiRouteDeps): Promise<void> {
  const { ai, insights, classifier } = deps;

  app.get('/api/projects/:id/ai/status', async (request) => {
    const { project } = accessOf(request);
    return ai.status(project.id);
  });

  app.get('/api/projects/:id/ai/elements', async (request) => {
    const { project } = accessOf(request);
    // Classification runs in the background; asking for insights pulls this project forward.
    classifier.nudge(project.id);
    return insights.all(project.id);
  });
}
