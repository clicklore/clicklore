import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// This module sits at the root of `src/` and is bundled into the root of `dist/`, so paths
// relative to it resolve the same way in development (tsx) and in the production build.
const here = dirname(fileURLToPath(import.meta.url));

export const PG_MIGRATIONS_DIR = join(here, 'db', 'migrations');
export const CH_MIGRATIONS_DIR = join(here, 'clickhouse', 'migrations');
/** Monorepo root (`apps/server/src` and `apps/server/dist` both sit three levels below it). */
export const REPO_ROOT = join(here, '..', '..', '..');
