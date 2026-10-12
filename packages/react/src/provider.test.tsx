import { clicklore, identify, init, reset, setRoute } from '@clicklore/browser';
import { cleanup, render } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entry from './index';
import { ClickloreProvider, type ClickloreUser, useClicklore } from './provider';

vi.mock('@clicklore/browser', () => {
  const api = {
    track: vi.fn(),
    identify: vi.fn(),
    group: vi.fn(),
    reset: vi.fn(),
    setRoute: vi.fn(),
    optIn: vi.fn(),
    optOut: vi.fn(),
    flush: vi.fn(),
    shutdown: vi.fn(),
    getAnonymousId: vi.fn(),
    getSessionId: vi.fn(),
  };
  return { ...api, init: vi.fn(), clicklore: api, SDK_VERSION: 'test' };
});

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com' };

function app(user?: ClickloreUser | null) {
  return <ClickloreProvider {...config} user={user} />;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('ClickloreProvider', () => {
  it('initializes once with the SDK config and ignores later config changes', () => {
    const view = render(
      <ClickloreProvider {...config} debug>
        <p>child</p>
      </ClickloreProvider>,
    );
    expect(view.getByText('child')).toBeTruthy();
    view.rerender(<ClickloreProvider {...config} projectKey="cl_other" />);
    expect(init).toHaveBeenCalledExactlyOnceWith({ ...config, debug: true });
  });

  it('identifies the user, re-identifies on trait changes, and resets on logout', () => {
    const view = render(app(null));
    expect(identify).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();

    view.rerender(app({ id: 'u1', traits: { plan: 'pro' } }));
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });

    // A new object with the same values is not a change.
    view.rerender(app({ id: 'u1', traits: { plan: 'pro' } }));
    expect(identify).toHaveBeenCalledOnce();

    view.rerender(app({ id: 'u1', traits: { plan: 'team' } }));
    expect(identify).toHaveBeenLastCalledWith('u1', { plan: 'team' });
    expect(identify).toHaveBeenCalledTimes(2);

    view.rerender(app(null));
    expect(reset).toHaveBeenCalledOnce();
    view.rerender(app(undefined));
    expect(reset).toHaveBeenCalledOnce();
  });

  it('resets before identifying a different user', () => {
    const view = render(app({ id: 'u1' }));
    view.rerender(app({ id: 'u2' }));
    expect(reset).toHaveBeenCalledOnce();
    expect(identify).toHaveBeenLastCalledWith('u2', undefined);
    expect(vi.mocked(reset).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(identify).mock.invocationCallOrder[1] ?? 0,
    );
  });

  it('identifies once under StrictMode double effects', () => {
    const view = render(<StrictMode>{app({ id: 'u1', traits: { plan: 'pro' } })}</StrictMode>);
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });
    expect(reset).not.toHaveBeenCalled();
    // The SDK ignores repeated init calls.
    expect(init).toHaveBeenCalled();
    view.rerender(<StrictMode>{app(null)}</StrictMode>);
    expect(reset).toHaveBeenCalledOnce();
  });

  it('survives traits JSON cannot encode and compares them by reference', () => {
    const circular: Record<string, unknown> = { big: 1n };
    circular.self = circular;
    const view = render(app({ id: 'u1', traits: circular }));
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', circular);
    view.rerender(app({ id: 'u1', traits: circular }));
    expect(identify).toHaveBeenCalledOnce();
    const next = { big: 2n };
    view.rerender(app({ id: 'u1', traits: next }));
    expect(identify).toHaveBeenLastCalledWith('u1', next);
  });

  it('lets children call the API before the SDK is initialized', () => {
    function Child() {
      useEffect(() => setRoute('/projects/:id'), []);
      return null;
    }
    render(
      <ClickloreProvider {...config}>
        <Child />
      </ClickloreProvider>,
    );
    // Child effects run first; the SDK queues calls made before init() and replays them.
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');
    expect(vi.mocked(setRoute).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(init).mock.invocationCallOrder[0] ?? 0,
    );
  });
});

describe('useClicklore', () => {
  it('returns the SDK API object', () => {
    let api: ReturnType<typeof useClicklore> | undefined;
    function Probe() {
      api = useClicklore();
      return null;
    }
    render(<Probe />);
    expect(api).toBe(clicklore);
  });
});

describe('@clicklore/react', () => {
  it('re-exports the whole SDK API', async () => {
    const sdk = await vi.importActual<Record<string, unknown>>('@clicklore/browser');
    const exported: Record<string, unknown> = entry;
    for (const name of Object.keys(sdk)) expect(exported, name).toHaveProperty(name);
  });
});
