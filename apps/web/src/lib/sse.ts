/** A parsed server-sent event. `event` defaults to "message" as in the EventSource spec. */
export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Splits a text/event-stream body into events (EventSource semantics: `event:` / `data:` fields,
 * multi-line data joined with "\n", comment lines ignored, blank line dispatches).
 * Works for POST responses, which EventSource can't make.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';
  let data: string[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.search(/\r\n|\r|\n/);
      // A trailing "\r" may be the first half of "\r\n" split across chunks: wait for more.
      while (newline !== -1 && !(newline === buffer.length - 1 && buffer[newline] === '\r')) {
        const line = buffer.slice(0, newline);
        const width = buffer.startsWith('\r\n', newline) ? 2 : 1;
        buffer = buffer.slice(newline + width);
        if (line === '') {
          if (data.length > 0) yield { event, data: data.join('\n') };
          event = 'message';
          data = [];
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':');
          const field = colon === -1 ? line : line.slice(0, colon);
          const raw = colon === -1 ? '' : line.slice(colon + 1);
          const val = raw.startsWith(' ') ? raw.slice(1) : raw;
          if (field === 'event') event = val || 'message';
          else if (field === 'data') data.push(val);
        }
        newline = buffer.search(/\r\n|\r|\n/);
      }
    }
    if (data.length > 0) yield { event, data: data.join('\n') };
  } finally {
    reader.releaseLock();
  }
}
