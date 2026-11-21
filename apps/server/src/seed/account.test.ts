import { describe, expect, it } from 'vitest';
import { ALLOW_PRODUCTION_FLAG, seedRefusal } from './account';

describe('seedRefusal', () => {
  it('lets development seed freely', () => {
    expect(seedRefusal({}, new Set())).toBeNull();
    expect(seedRefusal({ NODE_ENV: 'development' }, new Set(['--events']))).toBeNull();
  });

  it('refuses production unless the override flag is passed', () => {
    expect(seedRefusal({ NODE_ENV: 'production' }, new Set(['--events']))).toContain(
      ALLOW_PRODUCTION_FLAG,
    );
    expect(seedRefusal({ NODE_ENV: 'production' }, new Set([ALLOW_PRODUCTION_FLAG]))).toBeNull();
  });
});
