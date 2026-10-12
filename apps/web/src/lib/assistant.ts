import type {
  AskRequest,
  AssistantMessage,
  AssistantThread,
  AssistantToolStep,
} from '@clicklore/protocol/api';
import { readSse } from './sse';

export interface AskHandlers {
  onThread(thread: AssistantThread): void;
  onStep(step: AssistantToolStep): void;
  onDelta(text: string): void;
  onDone(message: AssistantMessage): void;
}

export class AskError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AskError';
  }
}

/**
 * Streams an assistant answer. The request goes through the `/stream` passthrough (rewrites can
 * buffer server-sent events). Resolves when the stream ends; throws AskError on failure.
 */
export async function askAssistant(
  projectId: number,
  request: AskRequest,
  handlers: AskHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/stream/projects/${projectId}/assistant/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(request),
    credentials: 'same-origin',
    signal,
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
    const payload = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new AskError(
      payload?.error?.code ?? `http_${res.status}`,
      payload?.error?.message ??
        (res.status >= 500
          ? 'The assistant is not reachable right now.'
          : `Request failed (${res.status})`),
    );
  }

  let finished = false;
  for await (const { event, data } of readSse(res.body)) {
    const payload = JSON.parse(data) as Record<string, unknown>;
    switch (event) {
      case 'thread':
        handlers.onThread(payload.thread as AssistantThread);
        break;
      case 'step':
        handlers.onStep(payload.step as AssistantToolStep);
        break;
      case 'delta':
        handlers.onDelta(String(payload.text ?? ''));
        break;
      case 'done':
        finished = true;
        handlers.onDone(payload.message as AssistantMessage);
        break;
      case 'error':
        throw new AskError(String(payload.code ?? 'error'), String(payload.message ?? 'Error'));
    }
  }
  if (!finished) throw new AskError('interrupted', 'The answer was interrupted. Try again.');
}
