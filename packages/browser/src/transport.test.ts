import type { Batch } from '@clicklore/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTransport } from './transport';

const endpoint = 'https://ingest.test/v1/b?k=cl_test';
const batch: Batch = {
  v: 1,
  i: 'b1',
  sdk: 'web/test',
  at: 0,
  a: '6f1c2c0e-2d0a-4c55-9d43-0b1a2c3d4e5f',
  s: '0190a3c4-5b6d-7e8f-9a0b-1c2d3e4f5a6b',
  e: [],
};

function setSendBeacon(value: unknown) {
  Object.defineProperty(navigator, 'sendBeacon', { value, configurable: true, writable: true });
}

describe('beacon', () => {
  afterEach(() => {
    // Back to the prototype's implementation.
    delete (navigator as { sendBeacon?: unknown }).sendBeacon;
  });

  it('reports a refused beacon, so the batch is kept for a retry', () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const sendBeacon = vi.fn(() => false);
    setSendBeacon(sendBeacon);
    expect(createTransport(endpoint, fetchImpl).beacon(batch)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sendBeacon).toHaveBeenCalledWith(endpoint, expect.any(Blob));
  });

  it('sends the batch id and a fresh clock with the beacon', async () => {
    let body: Blob | undefined;
    setSendBeacon((_url: string, data: Blob) => {
      body = data;
      return true;
    });
    expect(createTransport(endpoint, vi.fn<typeof fetch>()).beacon(batch)).toBe(true);
    const sent = JSON.parse(await body!.text()) as Batch;
    expect(sent.i).toBe('b1');
    expect(sent.at).toBeGreaterThan(0);
  });

  it('falls back to a keepalive fetch only where sendBeacon does not exist', () => {
    setSendBeacon(undefined);
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null)));
    expect(createTransport(endpoint, fetchImpl).beacon(batch)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(endpoint, expect.objectContaining({ keepalive: true }));
  });
});
