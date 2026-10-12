import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    // Angular's packages are partially compiled; outside the Angular CLI they need the JIT compiler.
    setupFiles: ['./vitest.setup.ts'],
  },
});
