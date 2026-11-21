import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { errorBody } from '../http/errors';

/**
 * Serves the browser SDK IIFE bundle (`packages/browser/dist/clicklore.js`). The file is cached in
 * memory and re-read when its mtime changes, so `tsdown --watch` rebuilds show up immediately.
 */
export async function sdkRoutes(
  app: FastifyInstance,
  opts: { bundlePath?: string },
): Promise<void> {
  const bundlePath = opts.bundlePath ?? resolveBundlePath();
  let cache: { mtimeMs: number; body: Buffer } | null = null;
  // Said once at startup rather than discovered when a pasted snippet silently does nothing.
  await stat(bundlePath).catch(() =>
    app.log.warn(
      { bundlePath },
      'SDK bundle not found: /sdk/clicklore.js answers 503 until it exists (set SDK_BUNDLE_PATH)',
    ),
  );

  app.get('/sdk/clicklore.js', async (_request, reply) => {
    reply.header('access-control-allow-origin', '*');
    let mtimeMs: number;
    try {
      mtimeMs = (await stat(bundlePath)).mtimeMs;
    } catch {
      return reply
        .status(503)
        .header('cache-control', 'no-store')
        .send(
          errorBody(
            'sdk_not_built',
            'SDK bundle not built yet: run `pnpm --filter @clicklore/browser build`',
          ),
        );
    }
    if (!cache || cache.mtimeMs !== mtimeMs) cache = { mtimeMs, body: await readFile(bundlePath) };
    return reply
      .header('content-type', 'application/javascript; charset=utf-8')
      .header('cache-control', 'public, max-age=300')
      .send(cache.body);
  });
}

function resolveBundlePath(): string {
  // `@clicklore/browser` resolves to `src/index.ts` in the workspace and `dist/index.js` when
  // published; either way the package root is one level up. Production deployments without the
  // workspace set SDK_BUNDLE_PATH (the Docker image does).
  try {
    const entry = createRequire(import.meta.url).resolve('@clicklore/browser');
    return join(resolve(dirname(entry), '..'), 'dist', 'clicklore.js');
  } catch {
    return join(process.cwd(), 'clicklore.js');
  }
}
