import { describe, expect, it } from 'vitest';
import type { ClickHouseClient } from '../clickhouse/client';
import type { ElementDefRow, NormalizedBatch } from '../clickhouse/rows';
import { LiveDirectory } from './directory';

const PROJECT = 3;

/** ClickHouse stand-in answering element and person lookups, counting queries per table. */
function fakeClickHouse(stored: { elements?: number[]; traits?: Record<string, string> }) {
  const queries = { elements: 0, persons: 0 };
  const ch = {
    async query({ query, query_params }: { query: string; query_params: { ids: unknown[] } }) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (query.includes('FROM elements')) {
        queries.elements++;
        const rows = (query_params.ids as number[])
          .filter((id) => stored.elements?.includes(id))
          .map((id) => ({ element_id: id, kind: 'button', tag: 'button', label: `el ${id}` }));
        return { json: async () => rows };
      }
      queries.persons++;
      const rows = (query_params.ids as string[])
        .filter((id) => stored.traits?.[id] !== undefined)
        .map((id) => ({ user_id: id, traits: stored.traits?.[id] }));
      return { json: async () => rows };
    },
  };
  return { ch: ch as unknown as ClickHouseClient, queries };
}

describe('LiveDirectory', () => {
  it('shares lookups in flight between concurrent batches', async () => {
    const { ch, queries } = fakeClickHouse({ elements: [7], traits: { jane: '{"name":"Jane"}' } });
    const directory = new LiveDirectory(ch);
    const [a, b] = await Promise.all([
      directory.resolve(PROJECT, [7], ['jane']),
      directory.resolve(PROJECT, [7, 0], ['jane', '']),
    ]);
    expect(a.element(7)?.label).toBe('el 7');
    expect(b.element(7)?.label).toBe('el 7');
    expect(b.personName('jane')).toBe('Jane');
    expect(queries).toEqual({ elements: 1, persons: 1 });
  });

  it('does not look up unknown elements again for 30 s', async () => {
    let now = 0;
    const { ch, queries } = fakeClickHouse({});
    const directory = new LiveDirectory(ch, () => now);
    expect((await directory.resolve(PROJECT, [9], [])).element(9)).toBeNull();
    now = 29_000;
    await directory.resolve(PROJECT, [9], []);
    expect(queries.elements).toBe(1);
    now = 30_000;
    await directory.resolve(PROJECT, [9], []);
    expect(queries.elements).toBe(2);
  });

  it('picks up a definition from a later batch despite the negative cache', async () => {
    const { ch, queries } = fakeClickHouse({});
    const directory = new LiveDirectory(ch);
    await directory.resolve(PROJECT, [9], []);
    const def = {
      project_id: PROJECT,
      element_id: 9,
      kind: 'link',
      label: 'Docs',
    } as ElementDefRow;
    directory.learn({ events: [], elements: [def], persons: [], dropped: 0 } as NormalizedBatch);
    expect((await directory.resolve(PROJECT, [9], [])).element(9)?.label).toBe('Docs');
    expect(queries.elements).toBe(1);
  });
});
