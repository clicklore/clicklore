import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnonymousId, init, shutdown } from './index';

const SLOT = Symbol.for('clicklore');
const slots = globalThis as Record<symbol, unknown>;
const config = { projectKey: 'cl_test', host: 'https://ingest.test' };
const originalFetch = window.fetch;

describe('init', () => {
  beforeEach(() => {
    localStorage.clear();
    window.fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    shutdown();
    delete slots[SLOT];
    window.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('stays inactive, warning once, when another copy of the SDK already runs on the page', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    slots[SLOT] = {};
    init(config);
    init(config);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getAnonymousId()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('claims the page for this copy until shutdown', () => {
    init(config);
    expect(slots[SLOT]).toBeDefined();
    expect(getAnonymousId()).not.toBeNull();
    shutdown();
    expect(slots[SLOT]).toBeUndefined();
    expect(getAnonymousId()).toBeNull();
  });
});
