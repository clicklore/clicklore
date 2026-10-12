import { describe, expect, it, vi } from 'vitest';
import { Secret } from '../lib/secret';
import { FireworksClient, ToolCallAssembler } from './fireworks';
import { AiError } from './model';
import { costUsd } from './pricing';

const MODEL = 'accounts/fireworks/models/deepseek-v4p1-flash';

function client(fetchImpl: typeof fetch) {
  return new FireworksClient({
    apiKey: new Secret('fw-secret-key'),
    baseUrl: 'https://api.test/v1',
    model: MODEL,
    fetchImpl,
    sleep: async () => undefined,
  });
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function sse(chunks: unknown[]): Response {
  const text = chunks
    .map((c) => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`)
    .join('');
  return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const completion = {
  choices: [
    {
      message: {
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'query_events', arguments: '{"metric":"events"}' },
          },
        ],
      },
      finish_reason: 'tool_calls',
    },
  ],
  usage: {
    prompt_tokens: 400,
    completion_tokens: 50,
    prompt_tokens_details: { cached_tokens: 300 },
  },
};

describe('FireworksClient', () => {
  it('sends the expected request and parses tool calls and usage', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json(completion));
    const result = await client(fetchImpl).chat({
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
      affinity: 'thread-1',
      tools: [
        { type: 'function', function: { name: 'query_events', description: 'd', parameters: {} } },
      ],
    });
    expect(result.toolCalls[0]?.function.name).toBe('query_events');
    expect(result.usage).toEqual({ inputTokens: 400, cachedTokens: 300, outputTokens: 50 });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.test/v1/chat/completions');
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer fw-secret-key');
    expect(headers['x-session-affinity']).toBe('thread-1');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: MODEL,
      reasoning_effort: 'none',
      tool_choice: 'auto',
      stream: false,
    });
  });

  it('retries 429/5xx (honouring retry-after) but not other 4xx', async () => {
    const sleep = vi.fn(async () => undefined);
    const responses = [json({}, 429, { 'retry-after': '2' }), json({}, 503), json(completion)];
    const fetchImpl = vi.fn<typeof fetch>(async () => responses.shift()!);
    const c = new FireworksClient({
      apiKey: new Secret('k'),
      baseUrl: 'https://x',
      model: MODEL,
      fetchImpl,
      sleep,
    });
    await c.chat({ messages: [], maxTokens: 10 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 2000, expect.any(AbortSignal));

    const bad = client(async () => json({ error: 'bad' }, 400));
    await expect(bad.chat({ messages: [], maxTokens: 10 })).rejects.toMatchObject({
      code: 'upstream',
      status: 400,
    });
  });

  it('stops waiting between retries when the call is cancelled', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(async () => json({}, 503, { 'retry-after': '10' }));
    const c = new FireworksClient({
      apiKey: new Secret('k'),
      baseUrl: 'https://x',
      model: MODEL,
      fetchImpl,
    });
    const started = performance.now();
    const call = c.chat({ messages: [], maxTokens: 10, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(call).rejects.toMatchObject({ code: 'aborted' });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('never puts the API key in errors', async () => {
    const failing = client(async () => {
      throw new TypeError('fetch failed');
    });
    const error = await failing.chat({ messages: [], maxTokens: 10 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect(JSON.stringify(error) + String(error)).not.toContain('fw-secret-key');
  });

  it('streams content deltas and assembles fragmented tool calls', async () => {
    const stream = client(async () =>
      sse([
        { choices: [{ delta: { content: 'Hel' } }] },
        { choices: [{ delta: { content: 'lo' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'a', function: { name: 'query_', arguments: '{"me' } },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, function: { name: 'events', arguments: 'tric":1}' } }],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 1, id: 'b', function: { name: 'list_routes', arguments: '{}' } },
                ],
              },
            },
          ],
        },
        {
          choices: [{ delta: {}, finish_reason: 'tool_calls' }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        },
        '[DONE]',
      ]),
    );
    const deltas: string[] = [];
    let done: unknown;
    for await (const event of stream.stream({ messages: [], maxTokens: 10 })) {
      if (event.type === 'delta') deltas.push(event.text);
      else done = event.result;
    }
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(done).toMatchObject({
      content: 'Hello',
      finishReason: 'tool_calls',
      usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0 },
      toolCalls: [
        { id: 'a', function: { name: 'query_events', arguments: '{"metric":1}' } },
        { id: 'b', function: { name: 'list_routes', arguments: '{}' } },
      ],
    });
  });

  it('assembles calls without ids or indexes', () => {
    const a = new ToolCallAssembler();
    a.add([{ function: { name: 'x', arguments: '{}' } }]);
    expect(a.result()).toEqual([
      { id: 'call_0', type: 'function', function: { name: 'x', arguments: '{}' } },
    ]);
  });
});

describe('costUsd', () => {
  it('prices fresh, cached and output tokens', () => {
    expect(
      costUsd(MODEL, { inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 0 }),
    ).toBeCloseTo(0.22);
    expect(
      costUsd(MODEL, { inputTokens: 1_000_000, cachedTokens: 1_000_000, outputTokens: 1_000_000 }),
    ).toBeCloseTo(0.667);
  });
});
