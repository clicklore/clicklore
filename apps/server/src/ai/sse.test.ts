import { describe, expect, it } from 'vitest';
import { sseData } from './sse';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(chunks: string[]): Promise<string[]> {
  const out: string[] = [];
  for await (const data of sseData(streamOf(chunks))) out.push(data);
  return out;
}

describe('sseData', () => {
  it('reassembles events split across chunks', async () => {
    expect(await collect(['data: {"a"', ':1}\n', '\ndata: [DON', 'E]\n\n'])).toEqual([
      '{"a":1}',
      '[DONE]',
    ]);
  });

  it('joins multi-line data, ignores comments and other fields, handles CRLF', async () => {
    expect(await collect([': ping\r\n\r\nevent: x\r\ndata: one\r\ndata: two\r\n\r\n'])).toEqual([
      'one\ntwo',
    ]);
  });

  it('yields a final event without a trailing blank line', async () => {
    expect(await collect(['data: tail'])).toEqual(['tail']);
  });

  it('keeps multibyte characters split across chunks intact', async () => {
    const bytes = new TextEncoder().encode('data: zażółć 😀\n\n');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 10));
        controller.enqueue(bytes.slice(10));
        controller.close();
      },
    });
    const out: string[] = [];
    for await (const data of sseData(stream)) out.push(data);
    expect(out).toEqual(['zażółć 😀']);
  });
});
