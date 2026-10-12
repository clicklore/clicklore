import type {
  AskRequest,
  AskStreamMessage,
  AssistantMessage,
  AssistantThread,
  AssistantToolStep,
} from '@clicklore/protocol/api';
import { readApiError } from './api-error';
import { redirectToLogin } from './client-api';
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
 * Streams an assistant answer. The request goes through the `/stream` passthrough (anything that
 * buffers would hold server-sent events back). Resolves when the stream ends; throws AskError on
 * failure.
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
    if (res.status === 401) redirectToLogin();
    const error = await readApiError(
      res,
      res.status >= 500 ? 'The assistant is not reachable right now.' : undefined,
    );
    throw new AskError(error.code, error.message);
  }

  let finished = false;
  for await (const { event, data } of readSse(res.body)) {
    // The server only sends the events in AskStreamMessage; anything else is ignored.
    const message = { event, data: JSON.parse(data) } as AskStreamMessage;
    switch (message.event) {
      case 'thread':
        handlers.onThread(message.data.thread);
        break;
      case 'step':
        handlers.onStep(message.data.step);
        break;
      case 'delta':
        handlers.onDelta(message.data.text);
        break;
      case 'done':
        finished = true;
        handlers.onDone(message.data.message);
        break;
      case 'error':
        throw new AskError(message.data.code, message.data.message);
    }
  }
  if (!finished) throw new AskError('interrupted', 'The answer was interrupted. Try again.');
}
