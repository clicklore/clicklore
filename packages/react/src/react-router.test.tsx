import { setRoute } from '@clicklore/browser';
import { act, cleanup, render } from '@testing-library/react';
import {
  createMemoryRouter,
  HashRouter,
  Link,
  MemoryRouter,
  Outlet,
  Route,
  type RouteObject,
  RouterProvider,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClickloreRoutes, routeTemplate, useClickloreRoutes } from './react-router';

vi.mock('@clicklore/browser', () => ({ setRoute: vi.fn() }));

const page = <p>page</p>;

function AppRoutes() {
  return (
    <ClickloreRoutes>
      <Route path="/" element={page} />
      <Route path="/projects" element={<Outlet />}>
        <Route index element={<Link to="/projects/42">open</Link>} />
        <Route path=":id" element={<Link to="/projects/43">next</Link>} />
        <Route path="/projects/:id/settings" element={page} />
      </Route>
      <Route path="/docs/*" element={page} />
    </ClickloreRoutes>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ClickloreRoutes', () => {
  it.each([
    ['/', '/'],
    ['/projects', '/projects'],
    ['/projects/42', '/projects/:id'],
    ['/projects/42/settings', '/projects/:id/settings'],
    ['/docs/a/b', '/docs/*'],
  ])('reports %s as %s', (path, template) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(setRoute).toHaveBeenCalledExactlyOnceWith(template);
  });

  it('reports every navigation, including ones that keep the template', () => {
    const view = render(
      <MemoryRouter initialEntries={['/projects']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    act(() => view.getByText('open').click());
    act(() => view.getByText('next').click());
    expect(vi.mocked(setRoute).mock.calls).toEqual([
      ['/projects'],
      ['/projects/:id'],
      ['/projects/:id'],
    ]);
  });

  it('leaves unmatched paths to the SDK', () => {
    render(
      <MemoryRouter initialEntries={['/nowhere']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('prefixes the router basename', () => {
    render(
      <MemoryRouter basename="/app" initialEntries={['/app/projects/42']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/app/projects/:id');
  });

  it('does not report hash routes and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.location.hash = '#/projects/42';
    for (let i = 0; i < 2; i++) {
      render(
        <HashRouter>
          <AppRoutes />
        </HashRouter>,
      );
    }
    expect(setRoute).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    window.location.hash = '';
  });
});

describe('useClickloreRoutes', () => {
  it('reports templates from a data router config', async () => {
    const routes: RouteObject[] = [
      {
        path: '/',
        Component() {
          useClickloreRoutes(routes);
          return <Outlet />;
        },
        children: [
          { index: true, element: page },
          { path: 'projects/:id', element: page },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/projects/7'] });
    render(<RouterProvider router={router} />);
    expect(setRoute).toHaveBeenLastCalledWith('/projects/:id');
    await act(() => router.navigate('/'));
    expect(setRoute).toHaveBeenLastCalledWith('/');
  });
});

describe('routeTemplate', () => {
  it('joins relative paths, restarts at absolute ones, and skips pathless routes', () => {
    const match = (path?: string) => ({ route: { path } });
    expect(routeTemplate([match('/'), match('projects'), match(), match(':id')])).toBe(
      '/projects/:id',
    );
    expect(routeTemplate([match('/'), match('/a/b'), match('c/')])).toBe('/a/b/c');
    expect(routeTemplate([match(), match()])).toBe('/');
    expect(routeTemplate([])).toBe('/');
  });
});
