import { describe, expect, it } from 'vitest';
import { readSse, type SseEvent } from './sse';

function stream(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

async function read(chunks: (string | Uint8Array)[]): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  for await (const event of readSse(stream(chunks))) events.push(event);
  return events;
}

describe('readSse', () => {
  it('parses named events and defaults to "message"', async () => {
    expect(await read(['event: thread\ndata: {"a":1}\n\ndata: hi\n\n'])).toEqual([
      { event: 'thread', data: '{"a":1}' },
      { event: 'message', data: 'hi' },
    ]);
  });

  it('joins multi-line data and ignores comments and unknown fields', async () => {
    expect(await read([': ping\n\nretry: 3000\n\nid: 7\ndata: a\ndata:b\n\n'])).toEqual([
      { event: 'message', data: 'a\nb' },
    ]);
  });

  it('accepts CRLF and CR line endings', async () => {
    expect(await read(['event: x\r\ndata: 1\r\n\r\nevent: y\rdata: 2\r\r'])).toEqual([
      { event: 'x', data: '1' },
      { event: 'y', data: '2' },
    ]);
  });

  it('treats a CRLF split across chunks as one line break', async () => {
    expect(await read(['data: 1\r', '\n\r', '\ndata: 2\r', '\n', '\r\n'])).toEqual([
      { event: 'message', data: '1' },
      { event: 'message', data: '2' },
    ]);
  });

  it('handles fields and multi-byte characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('data: zażółć\n\n');
    expect(await read(['ev', 'ent: de', 'lta\n', bytes.slice(0, 9), bytes.slice(9)])).toEqual([
      { event: 'delta', data: 'zażółć' },
    ]);
  });

  it('dispatches buffered data when the stream ends', async () => {
    expect(await read(['data: last\n'])).toEqual([{ event: 'message', data: 'last' }]);
  });
});
