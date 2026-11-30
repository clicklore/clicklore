/// <reference types="node" />

import process from 'node:process';
import { setImmediate } from 'node:timers/promises';
import { type Batch, type ElementDef, LIMITS, type WireEvent } from '@clicklore/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from './client';
import type { ClickloreConfig } from './config';
import type { Transport } from './transport';

/** IntersectionObserver whose visibility changes the test decides. */
class FakeIntersectionObserver {
  static all: FakeIntersectionObserver[] = [];
  readonly observed = new Set<Element>();
  private records: IntersectionObserverEntry[] = [];

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.all.push(this);
  }
  observe(el: Element) {
    this.observed.add(el);
  }
  unobserve(el: Element) {
    this.observed.delete(el);
  }
  disconnect() {
    this.observed.clear();
  }
  takeRecords() {
    return this.records.splice(0);
  }

  private static entry(target: Element) {
    return { target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry;
  }
  /** The element scrolls into view and the observer reports it. */
  static show(el: Element) {
    for (const io of FakeIntersectionObserver.all) {
      if (io.observed.has(el)) io.callback([FakeIntersectionObserver.entry(el)], io as never);
    }
  }
  /** The element scrolls into view, but the observer has not reported it yet. */
  static queue(el: Element) {
    for (const io of FakeIntersectionObserver.all) {
      if (io.observed.has(el)) io.records.push(FakeIntersectionObserver.entry(el));
    }
  }
}

const clients: Client[] = [];
const retryKey = 'cl_q_cl_test';

function setup(config: Partial<ClickloreConfig> = {}, beaconAccepted = true) {
  const sent: Batch[] = [];
  const beacons: Batch[] = [];
  const transport: Transport = {
    send: async (batch) => {
      sent.push(batch);
      return { result: 'ok', live: false };
    },
    beacon: (batch) => {
      beacons.push(batch);
      return beaconAccepted;
    },
  };
  const client = new Client(
    { projectKey: 'cl_test', host: 'https://ingest.test', ...config },
    transport,
  );
  clients.push(client);
  const batches = () => [...sent, ...beacons];
  const events = () => batches().flatMap((b) => b.e);
  return {
    client,
    sent,
    beacons,
    events,
    types: () => events().map((e) => e.t),
    of: <T extends WireEvent['t']>(t: T) =>
      events().filter((e): e is Extract<WireEvent, { t: T }> => e.t === t),
    /** element id by its label, from the definitions sent so far */
    id: (label: string) =>
      batches()
        .flatMap((b) => b.el ?? [])
        .find((d: ElementDef) => d.l === label)?.id,
  };
}

function click(el: Element) {
  const event = new MouseEvent('click', { bubbles: true, composed: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  el.dispatchEvent(event);
}

function input(el: Element) {
  const event = new Event('input', { bubbles: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  el.dispatchEvent(event);
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

function q(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

function storedKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
  return keys.sort();
}

const originalFetch = window.fetch;

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
  FakeIntersectionObserver.all = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame'] });
});

afterEach(() => {
  for (const c of clients.splice(0)) c.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.fetch = originalFetch;
  delete (document as { visibilityState?: unknown }).visibilityState;
  delete (document as { prerendering?: unknown }).prerendering;
});

describe('consent and opt-out', () => {
  it('sends and stores nothing before consent, then everything once opted in', () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    const h = setup({ requireConsent: true });
    h.client.start();
    h.client.identify('u1', { plan: 'pro' });
    h.client.group('org', 'acme');
    h.client.track('too-early');
    h.client.flush('normal');
    vi.advanceTimersByTime(10_000);
    expect(h.sent).toEqual([]);
    expect(storedKeys()).toEqual([]);
    expect(writes).not.toHaveBeenCalled();
    expect(h.client.currentSessionId).toBeNull();

    h.client.optIn();
    h.client.flush('normal');
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ u: 'u1', ut: { plan: 'pro' }, g: { org: 'acme' } });
    expect(h.types()).toEqual(['ss', 'pv']);
    expect(storedKeys()).toEqual(['cl_a', 'cl_c', 'cl_g', 'cl_s', 'cl_u']);
    expect(h.client.currentSessionId).toBe(h.sent[0]!.s);
  });

  it('drops everything on opt-out: no page end, no final flush, no ids or retries left', () => {
    document.body.innerHTML = '<button id="b">Save</button>';
    const h = setup();
    h.client.identify('u1', { plan: 'pro' });
    h.client.group('org', 'acme');
    h.client.start();
    click(q('#b'));
    localStorage.setItem('cl_q', JSON.stringify([{ batch: { e: [] }, attempts: 1 }]));
    localStorage.setItem(retryKey, JSON.stringify([{ batch: { e: [] }, attempts: 1 }]));
    h.client.optOut();
    vi.runAllTimers();
    expect(h.sent).toEqual([]);
    expect(h.beacons).toEqual([]);
    expect(storedKeys()).toEqual(['cl_c']);

    h.client.track('after');
    h.client.identify('u2', { plan: 'team' });
    h.client.flush('normal');
    window.dispatchEvent(new Event('pagehide'));
    expect(h.sent).toEqual([]);
    expect(h.beacons).toEqual([]);
    expect(storedKeys()).toEqual(['cl_c']);
  });

  it('stays opted out on the next page load', () => {
    setup().client.optOut();
    const h = setup();
    h.client.start();
    h.client.flush('normal');
    expect(h.sent).toEqual([]);
  });

  it('opts out on the matching localStorage event and removes the listener on stop', () => {
    document.body.innerHTML = '<button>Save</button>';
    const h = setup({ storagePrefix: 'custom' });
    h.client.start();
    const fetch = window.fetch;
    const storageEvent = (key: string, storageArea = localStorage) =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'out', storageArea }));

    storageEvent('cl_c');
    storageEvent('custom_c', sessionStorage);
    expect(window.fetch).toBe(fetch);
    click(q('button'));
    localStorage.setItem('custom_c', 'out');
    storageEvent('custom_c');
    expect(window.fetch).toBe(originalFetch);
    expect(h.client.currentSessionId).toBeNull();
    click(q('button'));
    h.client.track('after opt-out');
    h.client.flush('normal');
    window.dispatchEvent(new Event('pagehide'));
    vi.runAllTimers();
    expect(h.events()).toEqual([]);
    expect(storedKeys()).toEqual(['custom_c']);

    h.client.optIn();
    h.client.stop();
    const id = h.client.anonymousId;
    storageEvent('custom_c');
    expect(h.client.anonymousId).toBe(id);
  });

  it('ignores corrupt storage instead of failing to start', () => {
    localStorage.setItem('cl_g', '{broken');
    localStorage.setItem(retryKey, '{"e":1}');
    localStorage.setItem('cl_a', 'not-a-uuid');
    const h = setup();
    expect(() => h.client.start()).not.toThrow();
    h.client.flush('normal');
    expect(h.sent[0]!.g).toBeUndefined();
    expect(h.sent[0]!.a).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('URL and custom event privacy', () => {
  it('redacts opaque page paths while keeping separate visits to different raw paths', () => {
    history.replaceState(null, '', '/reset-password/V1StGXR8_Z5jdHi6B-myT');
    const h = setup();
    h.client.start();
    history.pushState(null, '', '/reset-password/P4ZkkUwaWf3Y1haQ-yPa');
    history.pushState(null, '', '/invite/jane%40example.com');
    h.client.flush('normal');
    expect(h.of('pv').map(({ pa, p }) => [pa, p])).toEqual([
      ['/reset-password/:id', '/reset-password/:id'],
      ['/reset-password/:id', '/reset-password/:id'],
      ['/invite/:id', '/invite/:id'],
    ]);
  });

  it('accepts custom sanitized paths and falls back to redaction if the sanitizer throws', () => {
    history.replaceState(null, '', '/customers/jane-smith');
    const sanitizeUrl = vi.fn((path: string) => {
      if (path.startsWith('/customers/')) return '/customers/:customer';
      throw new Error('sanitizer unavailable');
    });
    const h = setup({ sanitizeUrl });
    h.client.start();
    h.client.setRoute('/customers/[slug]');
    history.pushState(
      null,
      '',
      '/auth/callback/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl',
    );
    h.client.flush('normal');
    expect(h.of('pv')).toEqual([
      expect.objectContaining({ pa: '/customers/:customer', p: '/customers/[slug]' }),
      expect.objectContaining({ pa: '/auth/callback/:id', p: '/auth/callback/:id' }),
    ]);
    expect(sanitizeUrl).toHaveBeenCalledTimes(2);
  });

  it('only trims and truncates event names while continuing to redact properties', () => {
    const h = setup();
    h.client.start();
    h.client.track('  onboarding_step_2_completed ', { email: 'jane@example.com' });
    h.client.track('checkout_completed_with_coupon_v2');
    h.client.track('  two  spaces  ');
    h.client.track(` ${'a'.repeat(LIMITS.maxNameLength)}😀 `);
    h.client.track(' ');
    h.client.flush('normal');
    expect(h.of('cu')).toEqual([
      expect.objectContaining({ n: 'onboarding_step_2_completed', pr: { email: '[email]' } }),
      expect.objectContaining({ n: 'checkout_completed_with_coupon_v2' }),
      expect.objectContaining({ n: 'two  spaces' }),
      expect.objectContaining({ n: 'a'.repeat(LIMITS.maxNameLength) }),
    ]);
  });
});

describe('element identity', () => {
  it('re-describes a reused DOM node when its annotation, track name or label changes', () => {
    document.body.innerHTML = '<button id="b" data-cl="*Form src/Form.tsx:10">Save</button>';
    const h = setup();
    h.client.start();
    const b = q('#b');
    click(b);
    // `cond ? <button data-cl="… :10">Save</button> : <button data-cl="… :14">Edit</button>`
    b.setAttribute('data-cl', '*Form src/Form.tsx:14');
    b.textContent = 'Edit';
    click(b);
    b.removeAttribute('data-cl');
    b.setAttribute('data-track', 'export');
    click(b);
    // fallback identities include the label
    b.removeAttribute('data-track');
    click(b);
    b.textContent = 'Saved';
    click(b);
    h.client.flush('normal');
    const ids = h.of('ck').map((e) => e.el);
    expect(new Set(ids).size).toBe(5);
    expect(h.sent.flatMap((s) => s.el ?? []).map((d) => d.id)).toEqual(ids);
  });

  it('never labels a contenteditable field by what was typed into it', () => {
    document.body.innerHTML =
      '<div id="ed" contenteditable="true" data-cl="*Editor src/Editor.tsx:3">Dear Jane</div>';
    const h = setup();
    h.client.start();
    input(q('#ed'));
    h.client.flush('normal');
    expect(h.of('fi')).toHaveLength(1);
    expect(h.of('fi')[0]!.lb).toBeUndefined();
    expect(h.sent[0]!.el).toEqual([expect.not.objectContaining({ l: expect.anything() })]);
  });

  it('ignores shadow components and masks their internal control labels', () => {
    document.body.innerHTML =
      '<div data-cl-ignore><div id="ignored"></div></div><div id="masked" data-cl-mask></div>';
    const h = setup();
    h.client.start();
    for (const id of ['#ignored', '#masked']) {
      const root = q(id).attachShadow({ mode: 'open' });
      const button = document.createElement('button');
      button.textContent = 'Private name';
      root.append(button);
      click(button);
    }
    h.client.flush('normal');
    expect(h.of('ck')).toHaveLength(1);
    const definitions = h.sent.flatMap((batch) => batch.el ?? []);
    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatchObject({ k: 'button' });
    expect(definitions[0]).not.toHaveProperty('l');
  });

  it('gives elements seen before a late route template the same id as later clicks', () => {
    history.replaceState(null, '', '/projects/123');
    document.body.innerHTML = '<main><button id="b">Archive</button></main>';
    const h = setup();
    h.client.start();
    FakeIntersectionObserver.show(q('#b'));
    h.client.setRoute('/projects/[id]');
    click(q('#b'));
    window.dispatchEvent(new Event('pagehide'));
    const [click1] = h.of('ck');
    expect(h.of('im').flatMap((e) => e.els)).toEqual([click1!.el]);
    expect(h.of('pv')[0]!.p).toBe('/projects/[id]');
  });
});

describe('page end and hidden tabs', () => {
  it('reports impressions and flushes when the tab is hidden, each element once per page view', () => {
    document.body.innerHTML = '<button id="a">Alpha</button><button id="b">Beta</button>';
    const h = setup();
    h.client.start();
    FakeIntersectionObserver.show(q('#a'));
    // seen but not yet delivered by the observer when the tab goes away
    FakeIntersectionObserver.queue(q('#b'));
    setVisibility('hidden');
    expect(h.beacons).toHaveLength(1);
    expect(h.beacons[0]!.e.map((e) => e.t)).toEqual(['ss', 'pv', 'im']);
    setVisibility('visible');
    FakeIntersectionObserver.show(q('#a'));
    window.dispatchEvent(new Event('pagehide'));
    const ims = h.of('im').map((e) => e.els);
    expect(ims).toEqual([[h.id('Alpha'), h.id('Beta')]]);
    expect(h.types()).toContain('pl');
  });

  it('keeps a batch for a retry when the browser refuses the beacon', async () => {
    const first = setup({}, false);
    first.client.start();
    setVisibility('hidden');
    const refused = first.beacons[0]!;
    expect(JSON.parse(localStorage.getItem(retryKey)!)).toEqual([{ batch: refused, attempts: 0 }]);
    first.client.stop();

    // next page load
    const next = setup();
    next.client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(next.sent.map((b) => b.i)).toContain(refused.i);
    expect(localStorage.getItem(retryKey)).toBeNull();
  });

  it('only replays batches for this project and discards the legacy shared queue', async () => {
    const first = setup({}, false);
    first.client.start();
    setVisibility('hidden');
    const refused = first.beacons[0]!;
    first.client.stop();
    localStorage.setItem(
      'cl_q',
      JSON.stringify([{ batch: { ...refused, i: 'legacy' }, attempts: 0 }]),
    );

    const other = setup({ projectKey: 'cl_other' });
    other.client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(other.sent).toEqual([]);
    expect(localStorage.getItem('cl_q')).toBeNull();
    expect(localStorage.getItem(retryKey)).not.toBeNull();
    other.client.stop();

    const next = setup();
    next.client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(next.sent.map((batch) => batch.i)).toEqual([refused.i]);
  });

  it('starts prerendered pages only when they are shown', () => {
    Object.defineProperty(document, 'prerendering', { configurable: true, value: true });
    const h = setup();
    h.client.start();
    h.client.flush('normal');
    expect(h.sent).toEqual([]);
    Object.defineProperty(document, 'prerendering', { configurable: true, value: false });
    document.dispatchEvent(new Event('prerenderingchange'));
    h.client.flush('normal');
    expect(h.types()).toEqual(['ss', 'pv']);
  });
});

describe('host isolation', () => {
  it('keeps navigation working when a route resolver or page hook throws', () => {
    const boom = () => {
      throw new Error('hook failed');
    };
    const h = setup({ route: boom });
    h.client.onPage({ start: boom, end: boom, hidden: boom, route: boom });
    const end = vi.fn();
    const route = vi.fn();
    h.client.onPage({ end, route });
    h.client.start();
    expect(() => history.pushState({}, '', '/projects/123')).not.toThrow();
    expect(() => history.replaceState({}, '', '/projects/456')).not.toThrow();
    expect(location.pathname).toBe('/projects/456');
    h.client.setRoute('/projects/[id]');
    h.client.flush('normal');
    expect(h.of('pv').map((e) => e.p)).toEqual(['/', '/projects/:id', '/projects/[id]']);
    expect(end).toHaveBeenCalledTimes(2);
    expect(route).toHaveBeenCalledOnce();
  });

  it('can start a new session after a hidden hook throws', () => {
    const h = setup({ sessionTimeoutMs: 1000 });
    h.client.onPage({
      hidden() {
        throw new Error('observer unavailable');
      },
    });
    h.client.start();
    const first = h.client.currentSessionId;
    setVisibility('hidden');
    expect(h.beacons).toHaveLength(1);
    vi.advanceTimersByTime(1001);
    h.client.track('after timeout');
    h.client.flush('normal');
    expect(h.client.currentSessionId).not.toBe(first);
    expect(h.of('ss')).toHaveLength(2);
  });

  it('contains a throwing observer callback and continues recording impressions', () => {
    document.body.innerHTML = '<button id="bad">First</button><button id="good">Second</button>';
    const h = setup();
    h.client.start();
    vi.spyOn(h.client, 'ref').mockImplementationOnce(() => {
      throw new Error('SDK failed');
    });
    expect(() => FakeIntersectionObserver.show(q('#bad'))).not.toThrow();
    FakeIntersectionObserver.show(q('#good'));
    setVisibility('hidden');
    expect(h.of('im')).toEqual([expect.objectContaining({ els: [h.id('Second')] })]);
  });

  it('preserves the original fetch result even when tracking an HTTP or network error throws', async () => {
    const response = new Response(null, { status: 500 });
    const resolved = Promise.resolve(response);
    const error = new TypeError('network error');
    const fetch = vi
      .fn<typeof window.fetch>()
      .mockReturnValueOnce(resolved)
      .mockRejectedValueOnce(error)
      .mockImplementationOnce(() => {
        throw error;
      });
    window.fetch = fetch;
    document.body.innerHTML = '<button>Save</button>';
    const h = setup();
    h.client.start();
    click(q('button'));
    const emit = vi.spyOn(h.client, 'emit').mockImplementation(() => {
      throw new Error('SDK failed');
    });

    await expect(window.fetch('/save')).resolves.toBe(response);
    await expect(window.fetch('/save')).rejects.toBe(error);
    await expect(window.fetch('/save')).rejects.toBe(error);
    expect(emit).toHaveBeenCalledTimes(3);
    emit.mockRestore();
  });

  it('reports a rejected fetch and leaves unhandled rejection reporting to the host', async () => {
    const error = new TypeError('network error');
    window.fetch = vi.fn().mockRejectedValue(error);
    document.body.innerHTML = '<button>Save</button>';
    const h = setup();
    h.client.start();
    click(q('button'));
    // Node supplies the promise rejection notification in this happy-dom environment.
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const ignored = window.fetch('/save');
      await expect(window.fetch('/caught')).rejects.toBe(error);
      await setImmediate();
      expect(unhandled).toHaveBeenCalledExactlyOnceWith(error, ignored);
      h.client.flush('normal');
      expect(h.of('fa')).toEqual([
        expect.objectContaining({ st: 0, m: 'GET /save' }),
        expect.objectContaining({ st: 0, m: 'GET /caught' }),
      ]);
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('passes URL-coercible fetch arguments through to the original implementation', async () => {
    const input = { toString: vi.fn(() => '/api/items') };
    const fetch = vi.fn<typeof window.fetch>((request) => {
      expect(String(request)).toBe('/api/items');
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    window.fetch = fetch;
    setup().client.start();
    await expect(window.fetch(input as unknown as Request)).resolves.toMatchObject({ status: 204 });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(input);
    expect(input.toString).toHaveBeenCalledOnce();
  });

  it('observes a completed synchronous XHR after the original send without changing its result', () => {
    const xhr = new XMLHttpRequest();
    const response = {};
    vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(() => undefined);
    vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {
      Object.defineProperty(xhr, 'readyState', { value: XMLHttpRequest.DONE });
      Object.defineProperty(xhr, 'status', { value: 500 });
      return response;
    });
    document.body.innerHTML = '<button>Save</button>';
    const h = setup();
    h.client.start();
    click(q('button'));
    xhr.open('POST', '/api/items/42', false);
    expect(xhr.send()).toBe(response);
    h.client.flush('normal');
    expect(h.of('fa')).toEqual([expect.objectContaining({ st: 500, m: 'POST /api/items/:id' })]);
  });
});

describe('click attribution', () => {
  it('attributes a failed request to the click that started it, even after another click', async () => {
    let respond!: (res: Response) => void;
    window.fetch = vi.fn(() => new Promise<Response>((resolve) => (respond = resolve)));
    document.body.innerHTML = '<button id="save">Save</button><button id="other">Other</button>';
    const h = setup();
    h.client.start();
    click(q('#save'));
    const request = window.fetch('/api/items/42', { method: 'POST' });
    vi.advanceTimersByTime(300);
    click(q('#other'));
    respond(new Response(null, { status: 500 }));
    await request;
    h.client.flush('normal');
    expect(h.of('fa')).toEqual([
      expect.objectContaining({ el: h.id('Save'), st: 500, m: 'POST /api/items/:id' }),
    ]);
  });

  it('does not count requests the app aborted, whatever error they reject with', async () => {
    window.fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    document.body.innerHTML = '<button id="b">Search</button>';
    const h = setup();
    h.client.start();
    click(q('#b'));
    const controller = new AbortController();
    controller.abort();
    await expect(window.fetch('/api/search', { signal: controller.signal })).rejects.toThrow();
    await expect(window.fetch('/api/search')).rejects.toThrow();
    h.client.flush('normal');
    expect(h.of('fa')).toEqual([expect.objectContaining({ st: 0, m: 'GET /api/search' })]);
  });

  it('counts an error_click for every click that breaks, the error itself once per page', () => {
    document.body.innerHTML = '<button id="b">Pay</button>';
    const h = setup();
    h.client.start();
    const boom = () =>
      window.dispatchEvent(new ErrorEvent('error', { message: 'boom', error: new Error('boom') }));
    click(q('#b'));
    boom();
    boom();
    vi.advanceTimersByTime(2000);
    click(q('#b'));
    boom();
    h.client.flush('normal');
    expect(h.of('er')).toHaveLength(1);
    expect(h.of('ec')).toEqual([
      expect.objectContaining({ el: h.id('Pay'), m: 'Error: boom' }),
      expect.objectContaining({ el: h.id('Pay'), m: 'Error: boom' }),
    ]);
  });
});

describe('batches and sessions', () => {
  it('never sends more element definitions in one batch than the server accepts', () => {
    const n = LIMITS.maxElementDefsPerBatch + 100;
    document.body.innerHTML = Array.from(
      { length: n },
      (_, i) => `<button data-track="b${i}">B</button>`,
    ).join('');
    const h = setup();
    h.client.start();
    for (const b of document.querySelectorAll('button')) click(b);
    h.client.flush('normal');
    const sizes = h.sent.map((b) => b.el?.length ?? 0);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(LIMITS.maxElementDefsPerBatch);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
  });

  it('opens a session that starts mid-page with the page it starts on', () => {
    document.body.innerHTML = '<button id="b">Save</button>';
    const h = setup({ sessionTimeoutMs: 60_000 });
    h.client.start();
    h.client.flush('normal');
    vi.advanceTimersByTime(61_000);
    click(q('#b'));
    h.client.flush('normal');
    const [first, second] = h.sent;
    expect(second!.s).not.toBe(first!.s);
    expect(second!.e.map((e) => e.t)).toEqual(['ss', 'pv', 'ck']);
    expect(second!.e[1]).toMatchObject({ t: 'pv', pa: '/' });
  });

  it('keeps the end of a page left idle in its own session (closing it is not a new visit)', () => {
    const h = setup({ sessionTimeoutMs: 60_000 });
    h.client.start();
    vi.advanceTimersByTime(61_000);
    window.dispatchEvent(new Event('pagehide'));
    expect(new Set(h.sent.concat(h.beacons).map((b) => b.s)).size).toBe(1);
    expect(h.types()).toEqual(['ss', 'pv', 'pl']);
  });

  it('starts a new visitor and session, on the current page, after reset()', () => {
    const h = setup();
    h.client.identify('u1');
    h.client.start();
    h.client.reset();
    h.client.flush('normal');
    const [before, after] = h.sent;
    expect(before).toMatchObject({ u: 'u1' });
    expect(after!.u).toBeUndefined();
    expect(after!.a).not.toBe(before!.a);
    expect(after!.s).not.toBe(before!.s);
    expect(after!.e.map((e) => e.t)).toEqual(['ss', 'pv']);
    expect(localStorage.getItem('cl_a')).toBe(after!.a);
    expect(localStorage.getItem('cl_u')).toBeNull();
  });
});
