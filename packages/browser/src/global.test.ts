import { afterEach, expect, it, vi } from 'vitest';
import { type ClickloreApi, clicklore, init } from './index';

vi.mock('./index', () => ({ clicklore: { track: vi.fn() }, init: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.resetModules();
});

it('drains the script-tag stub in order after auto-init', async () => {
  const script = document.createElement('script');
  script.src = 'https://analytics.example.test/sdk/clicklore.js';
  script.dataset.key = 'cl_test';
  script.dataset.requireConsent = '';
  vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script);

  const queue: Array<(api: ClickloreApi) => void> = [
    (api) => {
      expect(init).toHaveBeenCalledTimes(1);
      api.track('first');
    },
    () => {
      throw new Error('a faulty callback');
    },
    (api) => api.track('second'),
  ];
  vi.stubGlobal('clicklore', { q: queue });

  await import('./global');

  expect(init).toHaveBeenCalledWith(
    expect.objectContaining({
      projectKey: 'cl_test',
      host: 'https://analytics.example.test',
      requireConsent: true,
    }),
  );
  expect(vi.mocked(clicklore.track).mock.calls).toEqual([['first'], ['second']]);
  expect(queue).toHaveLength(0);
});

it('can load without an inline stub or auto-init settings', async () => {
  await import('./global');

  expect(init).not.toHaveBeenCalled();
});
