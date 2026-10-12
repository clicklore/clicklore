import type { Secret } from '../lib/secret';
import type { TokenUsage } from './pricing';
import { sseData } from './sse';

/**
 * Small typed client for Fireworks' OpenAI-compatible chat completions API, tuned for
 * DeepSeek V4.1 Flash: reasoning off by default (fast tool selection and extraction),
 * `x-session-affinity` for prompt-cache hits, retries with backoff on 429/5xx/network errors.
 */

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: JsonSchema };
}

export type JsonSchema = Record<string, unknown>;

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  /** strict JSON-schema output (structured extraction) */
  schema?: { name: string; schema: JsonSchema };
  maxTokens: number;
  temperature?: number;
  /** routes repeated prefixes to the same replica so the prompt cache hits */
  affinity?: string;
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  usage: TokenUsage;
  ms: number;
}

export type StreamEvent = { type: 'delta'; text: string } | { type: 'done'; result: ChatResult };

export type AiErrorCode = 'upstream' | 'timeout' | 'aborted' | 'bad_response' | 'truncated';

/** Messages never contain the API key or request headers. */
export class AiError extends Error {
  override name = 'AiError';
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface FireworksOptions {
  apiKey: Secret;
  baseUrl: string;
  model: string;
  fetchImpl?: typeof fetch;
  /** whole-call timeout, ms (streams: until the last byte) */
  timeoutMs?: number;
  /** attempts after the first one */
  retries?: number;
  /** base backoff, ms */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RETRY_AFTER_MS = 10_000;

export class FireworksClient {
  readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly backoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: FireworksOptions) {
    this.model = options.model;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.retries = options.retries ?? 2;
    this.backoffMs = options.backoffMs ?? 500;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const started = performance.now();
    const signal = this.signal(request.signal);
    const res = await this.post(request, false, signal);
    const json = (await res.json().catch(() => {
      throw new AiError('bad_response', 'Model response was not JSON');
    })) as CompletionResponse;
    const choice = json.choices?.[0];
    if (!choice?.message) throw new AiError('bad_response', 'Model response had no choices');
    return {
      content: choice.message.content ?? '',
      toolCalls: (choice.message.tool_calls ?? []).map(normalizeToolCall),
      finishReason: choice.finish_reason ?? null,
      usage: toUsage(json.usage),
      ms: Math.round(performance.now() - started),
    };
  }

  /** Streams content deltas; tool calls and usage arrive with the final `done` event. */
  async *stream(request: ChatRequest): AsyncGenerator<StreamEvent> {
    const started = performance.now();
    const signal = this.signal(request.signal);
    const res = await this.post(request, true, signal);
    if (!res.body) throw new AiError('bad_response', 'Model stream had no body');
    let content = '';
    let finishReason: string | null = null;
    let usage: TokenUsage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
    const calls = new ToolCallAssembler();
    try {
      for await (const data of sseData(res.body)) {
        if (data === '[DONE]') break;
        const chunk = parseChunk(data);
        if (chunk.usage) usage = toUsage(chunk.usage);
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = choice.delta;
        if (delta?.tool_calls) calls.add(delta.tool_calls);
        if (delta?.content) {
          content += delta.content;
          yield { type: 'delta', text: delta.content };
        }
      }
    } catch (error) {
      throw toAiError(error, signal);
    }
    yield {
      type: 'done',
      result: {
        content,
        toolCalls: calls.result(),
        finishReason,
        usage,
        ms: Math.round(performance.now() - started),
      },
    };
  }

  private signal(caller: AbortSignal | undefined): AbortSignal {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    return caller ? AbortSignal.any([caller, timeout]) : timeout;
  }

  /** POST with retries; streams are only retried before any byte was consumed. */
  private async post(
    request: ChatRequest,
    stream: boolean,
    signal: AbortSignal,
  ): Promise<Response> {
    const body = JSON.stringify(this.body(request, stream));
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.options.apiKey.reveal()}`,
      'content-type': 'application/json',
      accept: stream ? 'text/event-stream' : 'application/json',
    };
    if (request.affinity) headers['x-session-affinity'] = request.affinity;

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body,
          signal,
        });
      } catch (error) {
        const failure = toAiError(error, signal);
        if (failure.code !== 'upstream' || attempt >= this.retries) throw failure;
        await this.sleep(this.backoff(attempt, null));
        continue;
      }
      if (res.ok) return res;
      const retryable = res.status === 429 || res.status >= 500;
      const detail = await res.text().catch(() => '');
      if (!retryable || attempt >= this.retries) {
        throw new AiError(
          'upstream',
          `Model API returned ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
          res.status,
        );
      }
      await this.sleep(this.backoff(attempt, res.headers.get('retry-after')));
    }
  }

  private backoff(attempt: number, retryAfter: string | null): number {
    const seconds = retryAfter === null ? Number.NaN : Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0)
      return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
    const base = this.backoffMs * 3 ** attempt;
    return base + Math.random() * base * 0.25;
  }

  private body(request: ChatRequest, stream: boolean): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: request.messages,
      max_tokens: request.maxTokens,
      temperature: request.temperature ?? 0.2,
      // Tool selection and extraction don't need a scratchpad: ~30% faster with equal accuracy.
      reasoning_effort: 'none',
      stream,
    };
    if (stream) body.stream_options = { include_usage: true };
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools;
      body.tool_choice = 'auto';
    }
    if (request.schema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: request.schema.name, schema: request.schema.schema, strict: true },
      };
    }
    return body;
  }
}

// ------------------------------------------------------------------ wire shapes

interface WireUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

interface WireToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface CompletionResponse {
  choices?: Array<{
    message?: { content?: string | null; tool_calls?: WireToolCall[] };
    finish_reason?: string;
  }>;
  usage?: WireUsage;
}

interface StreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<WireToolCall & { index?: number }>;
    };
    finish_reason?: string | null;
  }>;
  usage?: WireUsage;
}

function parseChunk(data: string): StreamChunk {
  try {
    return JSON.parse(data) as StreamChunk;
  } catch {
    throw new AiError('bad_response', 'Model stream contained invalid JSON');
  }
}

function toUsage(usage: WireUsage | undefined): TokenUsage {
  return {
    inputTokens: usage?.prompt_tokens ?? 0,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
  };
}

function normalizeToolCall(call: WireToolCall, index: number): ToolCall {
  return {
    id: call.id || `call_${index}`,
    type: 'function',
    function: { name: call.function?.name ?? '', arguments: call.function?.arguments ?? '' },
  };
}

/** Streamed tool calls arrive as fragments keyed by `index`; names and arguments are appended. */
export class ToolCallAssembler {
  private readonly calls = new Map<number, { id: string; name: string; args: string }>();

  add(deltas: Array<WireToolCall & { index?: number }>): void {
    for (const delta of deltas) {
      const index = delta.index ?? 0;
      const call = this.calls.get(index) ?? { id: '', name: '', args: '' };
      if (delta.id) call.id = delta.id;
      if (delta.function?.name) call.name += delta.function.name;
      if (delta.function?.arguments) call.args += delta.function.arguments;
      this.calls.set(index, call);
    }
  }

  result(): ToolCall[] {
    return [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, c]) => ({
        id: c.id || `call_${index}`,
        type: 'function',
        function: { name: c.name, arguments: c.args },
      }));
  }
}

function toAiError(error: unknown, signal: AbortSignal): AiError {
  if (error instanceof AiError) return error;
  if (signal.aborted) {
    const reason: unknown = signal.reason;
    return reason instanceof DOMException && reason.name === 'TimeoutError'
      ? new AiError('timeout', 'Model call timed out')
      : new AiError('aborted', 'Model call was cancelled');
  }
  return new AiError('upstream', 'Could not reach the model API');
}
