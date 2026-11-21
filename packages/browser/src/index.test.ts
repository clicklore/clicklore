import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ClickloreConfig, getAnonymousId, init, shutdown, track } from './index';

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

  it.each([
    {},
    { projectKey: 'cl_test' },
    { host: config.host },
    { ...config, host: 'ftp://ingest.test' },
  ])('logs invalid configuration and leaves the SDK inert (%j)', (options) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetch = window.fetch;
    expect(() => init(options as ClickloreConfig)).not.toThrow();
    track('ignored');
    expect(error).toHaveBeenCalledOnce();
    expect(slots[SLOT]).toBeUndefined();
    expect(getAnonymousId()).toBeNull();
    expect(window.fetch).toBe(fetch);
    expect(localStorage.length).toBe(0);
  });

  it('unpatches after a startup exception and allows a later valid init', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(document, 'title', 'get').mockImplementationOnce(() => {
      throw new Error('title unavailable');
    });
    const fetch = window.fetch;
    const pushState = history.pushState;
    expect(() => init(config)).not.toThrow();
    expect(error).toHaveBeenCalledOnce();
    expect(window.fetch).toBe(fetch);
    expect(history.pushState).toBe(pushState);
    expect(slots[SLOT]).toBeUndefined();
    init(config);
    expect(getAnonymousId()).not.toBeNull();
  });
});
