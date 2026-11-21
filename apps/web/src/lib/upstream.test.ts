import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { forwardedRequestHeaders } = await import('./upstream');

describe('forwardedRequestHeaders', () => {
  it('drops client-supplied IP and forwarding headers', () => {
    const out = forwardedRequestHeaders(
      new Headers({
        'x-forwarded-for': '1.2.3.4',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'https',
        forwarded: 'for=1.2.3.4',
        'x-real-ip': '1.2.3.4',
        'cf-connecting-ip': '1.2.3.4',
        cookie: 'cl_session=abc',
        origin: 'https://clicklore.example.com',
        'user-agent': 'test',
        'content-type': 'application/json',
        host: 'clicklore.example.com',
        connection: 'keep-alive',
        'x-middleware-subrequest': '1',
      }),
    );
    expect([...out.keys()].sort()).toEqual(['content-type', 'cookie', 'origin', 'user-agent']);
  });
});
