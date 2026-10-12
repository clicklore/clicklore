import { describe, expect, it } from 'vitest';
import { isValidKeyFormat, type KeyLoader, ProjectKeyCache } from './project-keys';

/** Loader answering from a key -> id map, recording which keys reached "Postgres". */
function fakeLoader(keys: Record<string, number>, allowedOrigins: string[] = []) {
  const queried: string[] = [];
  const load: KeyLoader = async (key) => {
    queried.push(key);
    const id = keys[key];
    return id === undefined ? null : { id, allowedOrigins };
  };
  return { load, queried };
}

describe('isValidKeyFormat', () => {
  it('accepts generated and local dev keys only', () => {
    expect(isValidKeyFormat('cl_AbC123xyz789AbC123xyz789')).toBe(true);
    expect(isValidKeyFormat('cl_dev_playground')).toBe(true);
    expect(isValidKeyFormat('cl_dev_bugbash')).toBe(true);
    for (const bad of [
      '',
      'cl_',
      'cl_short',
      'pk_live_123456789',
      `cl_${'a'.repeat(65)}`,
      "cl_abc'--x",
      7,
    ]) {
      expect(isValidKeyFormat(bad)).toBe(false);
    }
  });
});

describe('ProjectKeyCache', () => {
  it('never queries Postgres for malformed keys', async () => {
    const { load, queried } = fakeLoader({});
    const cache = new ProjectKeyCache(load);
    expect(await cache.resolve('not-a-key')).toBeNull();
    expect(await cache.resolve("cl_x' OR 1=1")).toBeNull();
    expect(queried).toEqual([]);
  });

  it('caches hits and misses and shares concurrent lookups', async () => {
    const { load, queried } = fakeLoader({ cl_dev_playground: 1 });
    const cache = new ProjectKeyCache(load);
    const [a, b] = await Promise.all([
      cache.resolve('cl_dev_playground'),
      cache.resolve('cl_dev_playground'),
    ]);
    expect(a?.id).toBe(1);
    expect(b?.id).toBe(1);
    expect(await cache.resolve('cl_unknown_key_123')).toBeNull();
    expect(await cache.resolve('cl_unknown_key_123')).toBeNull();
    expect(queried).toEqual(['cl_dev_playground', 'cl_unknown_key_123']);
    expect(cache.isCached('cl_dev_playground')).toBe(true);
  });

  it('evicts least-recently-used keys instead of clearing everything', async () => {
    const { load, queried } = fakeLoader({ cl_valid_project_1: 1 });
    const cache = new ProjectKeyCache(load, 60_000, 3);
    await cache.resolve('cl_valid_project_1');
    for (let i = 0; i < 5; i++) {
      await cache.resolve('cl_valid_project_1'); // keep it hot
      await cache.resolve(`cl_random_guess_${i}`);
    }
    queried.length = 0;
    await cache.resolve('cl_valid_project_1');
    expect(queried).toEqual([]);
  });

  it('expires entries after the TTL and supports invalidation', async () => {
    let now = 0;
    const { load, queried } = fakeLoader({ cl_dev_playground: 1 });
    const cache = new ProjectKeyCache(load, 1000, 100, () => now);
    await cache.resolve('cl_dev_playground');
    now = 500;
    await cache.resolve('cl_dev_playground');
    now = 1500;
    await cache.resolve('cl_dev_playground');
    cache.invalidateProject(1);
    await cache.resolve('cl_dev_playground');
    expect(queried).toHaveLength(3);
  });

  it('does not cache a failed load: concurrent callers share the error, the next call retries', async () => {
    let calls = 0;
    const load: KeyLoader = async () => {
      calls++;
      if (calls === 1) throw new Error('postgres down');
      return { id: 1, allowedOrigins: [] };
    };
    const cache = new ProjectKeyCache(load);
    const results = await Promise.allSettled([
      cache.resolve('cl_dev_playground'),
      cache.resolve('cl_dev_playground'),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(calls).toBe(1);
    expect(cache.isCached('cl_dev_playground')).toBe(false);
    expect((await cache.resolve('cl_dev_playground'))?.id).toBe(1);
    expect(calls).toBe(2);
  });

  it('resolves projects whose stored origins include invalid entries', async () => {
    const { load } = fakeLoader({ cl_dev_playground: 1 }, [
      'http://localhost:99999',
      'https://1.2.3.999',
      'http://[1]',
      'https://app.example.com',
    ]);
    const project = await new ProjectKeyCache(load).resolve('cl_dev_playground');
    expect(project?.allowOrigin('https://app.example.com')).toBe(true);
    expect(project?.allowOrigin('http://localhost:9999')).toBe(false);
  });
});
