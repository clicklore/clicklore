import type { TokenUsage } from './pricing';

/**
 * Provider-neutral chat-model types (OpenAI-compatible shapes). Everything outside the provider
 * client depends on these, so swapping the provider or model only touches `create.ts`.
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

/** A chat-completions model: what `AiService` needs from a provider client. */
export interface ChatModel {
  readonly model: string;
  chat(request: ChatRequest): Promise<ChatResult>;
  /** Streams content deltas; tool calls and usage arrive with the final `done` event. */
  stream(request: ChatRequest): AsyncGenerator<StreamEvent>;
}
