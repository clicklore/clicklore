import { init, setRoute } from '@clicklore/browser';
import { cleanup, render } from '@testing-library/react';
import { useParams, usePathname } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clicklore, ClickloreNextRoutes } from './next';

vi.mock('@clicklore/browser', () => ({
  init: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  setRoute: vi.fn(),
  clicklore: {},
}));

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useParams: vi.fn(),
}));

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com' };

function navigate(pathname: string | null, params: Record<string, string | string[]> = {}) {
  vi.mocked(usePathname).mockReturnValue(pathname as string);
  vi.mocked(useParams).mockReturnValue(params);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('ClickloreNextRoutes', () => {
  it('reports the route template for the current path', () => {
    navigate('/projects/1/settings', { id: '1' });
    render(<ClickloreNextRoutes />);
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/[id]/settings');
  });

  it('reports again when the path changes but the template does not', () => {
    navigate('/projects/1', { id: '1' });
    const view = render(<ClickloreNextRoutes />);
    navigate('/projects/2', { id: '2' });
    view.rerender(<ClickloreNextRoutes />);
    expect(setRoute).toHaveBeenCalledTimes(2);
    expect(setRoute).toHaveBeenLastCalledWith('/projects/[id]');

    // Re-rendering the same path doesn't.
    navigate('/projects/2', { id: '2' });
    view.rerender(<ClickloreNextRoutes />);
    expect(setRoute).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a pathname', () => {
    navigate(null);
    render(<ClickloreNextRoutes />);
    expect(setRoute).not.toHaveBeenCalled();
  });
});

describe('Clicklore', () => {
  it('initializes the SDK, tracks routes, and renders children', () => {
    navigate('/docs/a/b', { slug: ['a', 'b'] });
    const view = render(
      <Clicklore {...config}>
        <p>page</p>
      </Clicklore>,
    );
    expect(view.getByText('page')).toBeTruthy();
    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/docs/[...slug]');
    // Route effects run before the provider's init; the SDK replays them.
    expect(vi.mocked(setRoute).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(init).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('can leave route templates to the SDK', () => {
    navigate('/projects/1', { id: '1' });
    render(<Clicklore {...config} trackRoutes={false} />);
    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(setRoute).not.toHaveBeenCalled();
  });
});
