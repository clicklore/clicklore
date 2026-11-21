-- Groundwork for retention; the TTLs themselves come from the configuration (RETENTION_DAYS,
-- ROLLUP_RETENTION_DAYS) and are applied on every start by src/clickhouse/retention.ts.
--
-- ttl_only_drop_parts: expired data goes as whole parts (cheap, no rewrite). With monthly
-- partitions a part is dropped once the newest row of its month has expired.
-- materialize_ttl_recalculate_only: changing a TTL recalculates it for existing parts by reading
-- the TTL column only, instead of rewriting every part.

ALTER TABLE events MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

ALTER TABLE person_daily MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

ALTER TABLE element_daily MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

ALTER TABLE page_daily MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

ALTER TABLE project_daily MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

ALTER TABLE project_hourly MODIFY SETTING ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

-- `sessions` had no partitioning, so a TTL could only delete rows by rewriting the whole table.
-- PARTITION BY cannot be altered: copy into a partitioned table and swap. Partitioning by the
-- month of `start_ts` (the minimum over the rows inserted together) can leave a session that
-- crosses a month boundary in two partitions; every query merges a session's rows with GROUP BY
-- session_id, so that is harmless.
--
-- Each step is safe to re-run after a failure at any point: `sessions` always holds the complete
-- data (the original before the EXCHANGE, the full copy after it), and `sessions_v2` is dropped
-- and rebuilt from it. Events ingested while the view is gone are not counted in `sessions` (the
-- server migrates before it listens; only another running instance could ingest meanwhile).

DROP VIEW IF EXISTS sessions_mv;

DROP TABLE IF EXISTS sessions_v2 SYNC;

CREATE TABLE sessions_v2
(
    project_id   UInt32,
    session_id   UUID,
    anon_id      SimpleAggregateFunction(any, UUID),
    user_id      SimpleAggregateFunction(max, String),
    start_ts     SimpleAggregateFunction(min, DateTime64(3, 'UTC')),
    end_ts       SimpleAggregateFunction(max, DateTime64(3, 'UTC')),
    events       SimpleAggregateFunction(sum, UInt64),
    pageviews    SimpleAggregateFunction(sum, UInt64),
    clicks       SimpleAggregateFunction(sum, UInt64),
    friction     SimpleAggregateFunction(sum, UInt64),
    entry_route  AggregateFunction(argMin, String, DateTime64(3, 'UTC')),
    browser      SimpleAggregateFunction(any, String),
    os           SimpleAggregateFunction(any, String),
    device       SimpleAggregateFunction(any, String),
    country      SimpleAggregateFunction(any, String),
    INDEX idx_user user_id TYPE bloom_filter(0.01) GRANULARITY 2,
    INDEX idx_anon anon_id TYPE bloom_filter(0.01) GRANULARITY 2
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(start_ts)
ORDER BY (project_id, session_id)
SETTINGS ttl_only_drop_parts = 1, materialize_ttl_recalculate_only = 1;

INSERT INTO sessions_v2 SELECT * FROM sessions;

EXCHANGE TABLES sessions AND sessions_v2;

CREATE MATERIALIZED VIEW IF NOT EXISTS sessions_mv TO sessions AS
SELECT
    project_id,
    session_id,
    any(anon_id) AS anon_id,
    max(user_id) AS user_id,
    min(ts) AS start_ts,
    max(ts) AS end_ts,
    count() AS events,
    countIf(type = 'pageview') AS pageviews,
    countIf(type = 'click') AS clicks,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction,
    argMinStateIf(toString(route), ts, type = 'pageview') AS entry_route,
    any(toString(browser)) AS browser,
    any(toString(os)) AS os,
    any(toString(device)) AS device,
    any(toString(country)) AS country
FROM events
GROUP BY project_id, session_id;

DROP TABLE sessions_v2 SYNC;
