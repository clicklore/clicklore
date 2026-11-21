import type { AiConfig } from '../config';
import type { Db } from '../db/client';
import { FireworksClient } from './fireworks';
import { AiService } from './service';
import { AiUsage } from './usage';

/** AI is optional: without an API key the service exists but reports itself as disabled. */
export function createAiService(config: AiConfig, db: Db, fetchImpl?: typeof fetch): AiService {
  const client = config.apiKey
    ? new FireworksClient({
        apiKey: config.apiKey,
        baseUrl: config.baseUrl,
        model: config.model,
        fetchImpl,
      })
    : null;
  const limits = {
    project: config.dailyTokenLimit,
    workspace: config.workspaceDailyTokenLimit,
    instance: config.instanceDailyTokenLimit,
  };
  return new AiService(client, new AiUsage(db, limits));
}
