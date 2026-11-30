import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const consumer = mkdtempSync(join(tmpdir(), 'clicklore-annotate-types-'));
try {
  const dist = join(consumer, 'dist');
  cpSync(new URL('../dist', import.meta.url), dist, { recursive: true });

  // Install only the published declarations' direct type dependencies in the fixture.
  for (const name of ['magic-string', '@vue/compiler-sfc', '@types/node']) {
    const source = dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`)));
    const target = join(consumer, 'node_modules', name);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(source, target, 'junction');
  }

  const declarations = readdirSync(dist)
    .filter((file) => file.endsWith('.d.ts'))
    .map((file) => join(dist, file));
  execFileSync(
    process.execPath,
    [
      fileURLToPath(import.meta.resolve('typescript/bin/tsc')),
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      'false',
      '--target',
      'ES2022',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      '--types',
      'node',
      ...declarations,
    ],
    { cwd: consumer, stdio: 'inherit' },
  );
  console.log(`Checked ${declarations.length} declarations with skipLibCheck: false`);
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
