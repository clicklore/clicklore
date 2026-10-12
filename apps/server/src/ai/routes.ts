import type { FastifyInstance } from 'fastify';
import type { RequireProjectAccess } from '../projects/access';
import type { ElementClassifier } from './classify';
import type { InsightStore } from './insights';
import type { AiService } from './service';

export interface AiRouteDeps {
  ai: AiService;
  insights: InsightStore;
  classifier: ElementClassifier;
  requireProjectAccess: RequireProjectAccess;
}

export async function aiRoutes(app: FastifyInstance, deps: AiRouteDeps): Promise<void> {
  const { ai, insights, classifier, requireProjectAccess } = deps;

  app.get('/api/projects/:id/ai/status', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    return ai.status(project.id);
  });

  app.get('/api/projects/:id/ai/elements', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    // Classification runs in the background; asking for insights pulls this project forward.
    classifier.nudge(project.id);
    return insights.all(project.id);
  });
}
