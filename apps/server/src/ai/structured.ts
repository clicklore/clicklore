import { AiError, type ChatMessage, type JsonSchema } from './model';
import type { AiService, CallMeta } from './service';

export interface JsonRequest {
  system: string;
  user: string;
  schema: { name: string; schema: JsonSchema };
  maxTokens: number;
  temperature: number;
  affinity: string;
  signal?: AbortSignal;
}

/**
 * One strict-schema extraction call: checks the budget, and fails loudly (`truncated`,
 * `bad_response`) instead of returning an empty result that would look like a real answer.
 */
export async function completeJson(
  ai: AiService,
  meta: CallMeta,
  request: JsonRequest,
): Promise<unknown> {
  await ai.assertWithinBudget(meta.projectId);
  const messages: ChatMessage[] = [
    { role: 'system', content: request.system },
    { role: 'user', content: request.user },
  ];
  const { value } = await ai.complete(meta, {
    messages,
    schema: request.schema,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
    affinity: request.affinity,
    ...(request.signal && { signal: request.signal }),
  });
  if (value.finishReason === 'length') {
    throw new AiError('truncated', 'Model output hit the token limit');
  }
  try {
    return JSON.parse(value.content) as unknown;
  } catch {
    throw new AiError('bad_response', 'Model output was not valid JSON');
  }
}
