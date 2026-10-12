import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

// production mode: no local key file lookup
const base = { NODE_ENV: 'production' };

describe('loadConfig', () => {
  it('runs background jobs unless BACKGROUND_JOBS turns them off', () => {
    expect(loadConfig(base).backgroundJobs).toBe(true);
    expect(loadConfig({ ...base, BACKGROUND_JOBS: 'false' }).backgroundJobs).toBe(false);
    expect(loadConfig({ ...base, BACKGROUND_JOBS: '1' }).backgroundJobs).toBe(true);
    expect(() => loadConfig({ ...base, BACKGROUND_JOBS: 'sometimes' })).toThrow(ConfigError);
  });
});
