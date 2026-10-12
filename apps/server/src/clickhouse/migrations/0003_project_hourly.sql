-- Hourly project totals. The Overview KPIs merge whole hours from here plus the raw events of at
-- most three partial hours, instead of scanning raw events over twice the range; the project list
-- reads its 24h volume from here too. Plus skip indexes for the person detail's session lookup.

CREATE TABLE IF NOT EXISTS project_hourly
(
    project_id  UInt32,
    hour        DateTime('UTC'),
    people      AggregateFunction(uniq, UInt64),
    sessions    AggregateFunction(uniq, UUID),
    events      SimpleAggregateFunction(sum, UInt64),
    clicks      SimpleAggregateFunction(sum, UInt64),
    friction    SimpleAggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(hour)
ORDER BY (project_id, hour);

-- People and sessions count actions, not impressions (as the KPIs always have); `events` counts all.
CREATE MATERIALIZED VIEW IF NOT EXISTS project_hourly_mv TO project_hourly AS
SELECT
    project_id,
    toStartOfHour(ts) AS hour,
    uniqStateIf(person_hash, type != 'impressions') AS people,
    uniqStateIf(session_id, type != 'impressions') AS sessions,
    count() AS events,
    countIf(type = 'click') AS clicks,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction
FROM events
GROUP BY project_id, hour;

-- Backfill. The view exists first, so nothing inserted during the migration is missed (the server
-- migrates before it listens; if another instance ingests meanwhile, rows landing between the
-- TRUNCATE and the INSERT's snapshot count twice in the sums). TRUNCATE makes a retry start over.
TRUNCATE TABLE IF EXISTS project_hourly;

INSERT INTO project_hourly
SELECT
    project_id,
    toStartOfHour(ts) AS hour,
    uniqStateIf(person_hash, type != 'impressions') AS people,
    uniqStateIf(session_id, type != 'impressions') AS sessions,
    count() AS events,
    countIf(type = 'click') AS clicks,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction
FROM events
GROUP BY project_id, hour;

-- `sessions` is ordered by session id; the person detail looks sessions up by user / anonymous id.
ALTER TABLE sessions ADD INDEX IF NOT EXISTS idx_user user_id TYPE bloom_filter(0.01) GRANULARITY 2;

ALTER TABLE sessions ADD INDEX IF NOT EXISTS idx_anon anon_id TYPE bloom_filter(0.01) GRANULARITY 2;

-- Index the existing parts too (a background mutation; new parts are indexed on insert).
ALTER TABLE sessions MATERIALIZE INDEX idx_user;

ALTER TABLE sessions MATERIALIZE INDEX idx_anon;
