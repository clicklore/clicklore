-- Clicklore ClickHouse schema v1.
-- Raw events land in `events`; materialized views keep small daily rollups that the dashboard reads.
-- Statements are separated by a semicolon at the end of a line (the migrator splits on that).

CREATE TABLE IF NOT EXISTS events
(
    project_id    UInt32,
    ts            DateTime64(3, 'UTC') CODEC(DoubleDelta, ZSTD(1)),
    type          Enum8(
                      'session_start' = 1, 'pageview' = 2, 'page_leave' = 3, 'click' = 4,
                      'rage_click' = 5, 'dead_click' = 6, 'error_click' = 7, 'failed_action' = 8,
                      'slow_interaction' = 9, 'impressions' = 10, 'field_input' = 11, 'field_error' = 12,
                      'form_submit' = 13, 'form_abandon' = 14, 'error' = 15, 'quick_back' = 16,
                      'copy' = 17, 'custom' = 18, 'identify' = 19),
    session_id    UUID,
    anon_id       UUID,
    user_id       String CODEC(ZSTD(1)),
    route         LowCardinality(String),
    path          String CODEC(ZSTD(1)),
    element_id    UInt64,
    label         String CODEC(ZSTD(1)),
    elements      Array(UInt64) CODEC(ZSTD(1)),
    name          LowCardinality(String),
    message       String CODEC(ZSTD(1)),
    duration_ms   UInt32 CODEC(T64, ZSTD(1)),
    count         UInt16,
    status        UInt16,
    scroll_depth  UInt8,
    props         Map(LowCardinality(String), String) CODEC(ZSTD(1)),
    groups        Map(LowCardinality(String), String) CODEC(ZSTD(1)),
    browser       LowCardinality(String),
    os            LowCardinality(String),
    device        LowCardinality(String),
    country       LowCardinality(String),
    sdk           LowCardinality(String),
    person        String ALIAS if(user_id = '', toString(anon_id), user_id),
    person_hash   UInt64 ALIAS cityHash64(if(user_id = '', toString(anon_id), user_id)),
    INDEX idx_session session_id TYPE bloom_filter(0.01) GRANULARITY 2,
    INDEX idx_user user_id TYPE bloom_filter(0.01) GRANULARITY 2,
    INDEX idx_anon anon_id TYPE bloom_filter(0.01) GRANULARITY 2
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (project_id, toDate(ts), type, element_id, ts);

CREATE TABLE IF NOT EXISTS elements
(
    project_id  UInt32,
    element_id  UInt64,
    kind        LowCardinality(String),
    tag         LowCardinality(String),
    label       String,
    track       String,
    component   String,
    source      String,
    selector    String,
    href        String,
    updated_at  DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, element_id);

CREATE TABLE IF NOT EXISTS persons
(
    project_id  UInt32,
    user_id     String,
    traits      String,
    updated_at  DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, user_id);

-- ------------------------------------------------------------------ element_daily

CREATE TABLE IF NOT EXISTS element_daily
(
    project_id       UInt32,
    day              Date,
    element_id       UInt64,
    route            LowCardinality(String),
    clicks           SimpleAggregateFunction(sum, UInt64),
    clickers         AggregateFunction(uniq, UInt64),
    impressions      SimpleAggregateFunction(sum, UInt64),
    viewers          AggregateFunction(uniq, UInt64),
    rage_click       SimpleAggregateFunction(sum, UInt64),
    dead_click       SimpleAggregateFunction(sum, UInt64),
    error_click      SimpleAggregateFunction(sum, UInt64),
    failed_action    SimpleAggregateFunction(sum, UInt64),
    slow_interaction SimpleAggregateFunction(sum, UInt64),
    field_error      SimpleAggregateFunction(sum, UInt64),
    copies           SimpleAggregateFunction(sum, UInt64),
    friction_people  AggregateFunction(uniq, UInt64),
    first_ts         SimpleAggregateFunction(min, DateTime64(3, 'UTC')),
    last_ts          SimpleAggregateFunction(max, DateTime64(3, 'UTC'))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (project_id, day, element_id, route);

CREATE MATERIALIZED VIEW IF NOT EXISTS element_daily_events_mv TO element_daily AS
SELECT
    project_id,
    toDate(ts) AS day,
    element_id,
    route,
    countIf(type = 'click') AS clicks,
    uniqStateIf(person_hash, type = 'click') AS clickers,
    countIf(type = 'rage_click') AS rage_click,
    countIf(type = 'dead_click') AS dead_click,
    countIf(type = 'error_click') AS error_click,
    countIf(type = 'failed_action') AS failed_action,
    countIf(type = 'slow_interaction') AS slow_interaction,
    countIf(type = 'field_error') AS field_error,
    countIf(type = 'copy') AS copies,
    uniqStateIf(person_hash, type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction_people,
    min(ts) AS first_ts,
    max(ts) AS last_ts
FROM events
WHERE element_id != 0 AND type != 'impressions'
GROUP BY project_id, day, element_id, route;

CREATE MATERIALIZED VIEW IF NOT EXISTS element_daily_impressions_mv TO element_daily AS
SELECT
    project_id,
    toDate(ts) AS day,
    arrayJoin(elements) AS element_id,
    route,
    count() AS impressions,
    uniqState(person_hash) AS viewers,
    min(ts) AS first_ts,
    max(ts) AS last_ts
FROM events
WHERE type = 'impressions'
GROUP BY project_id, day, element_id, route;

-- ------------------------------------------------------------------ page_daily

CREATE TABLE IF NOT EXISTS page_daily
(
    project_id   UInt32,
    day          Date,
    route        LowCardinality(String),
    views        SimpleAggregateFunction(sum, UInt64),
    visitors     AggregateFunction(uniq, UInt64),
    leaves       SimpleAggregateFunction(sum, UInt64),
    duration_ms  SimpleAggregateFunction(sum, UInt64),
    scroll_sum   SimpleAggregateFunction(sum, UInt64),
    quick_backs  SimpleAggregateFunction(sum, UInt64),
    errors       SimpleAggregateFunction(sum, UInt64),
    friction     SimpleAggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (project_id, day, route);

CREATE MATERIALIZED VIEW IF NOT EXISTS page_daily_mv TO page_daily AS
SELECT
    project_id,
    toDate(ts) AS day,
    route,
    countIf(type = 'pageview') AS views,
    uniqStateIf(person_hash, type = 'pageview') AS visitors,
    countIf(type = 'page_leave') AS leaves,
    sumIf(toUInt64(duration_ms), type = 'page_leave') AS duration_ms,
    sumIf(toUInt64(scroll_depth), type = 'page_leave') AS scroll_sum,
    countIf(type = 'quick_back') AS quick_backs,
    countIf(type = 'error') AS errors,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction
FROM events
WHERE type != 'impressions'
GROUP BY project_id, day, route;

-- ------------------------------------------------------------------ project_daily

CREATE TABLE IF NOT EXISTS project_daily
(
    project_id  UInt32,
    day         Date,
    people      AggregateFunction(uniq, UInt64),
    sessions    AggregateFunction(uniq, UUID),
    events      SimpleAggregateFunction(sum, UInt64),
    clicks      SimpleAggregateFunction(sum, UInt64),
    friction    SimpleAggregateFunction(sum, UInt64),
    first_ts    SimpleAggregateFunction(min, DateTime64(3, 'UTC')),
    last_ts     SimpleAggregateFunction(max, DateTime64(3, 'UTC'))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (project_id, day);

CREATE MATERIALIZED VIEW IF NOT EXISTS project_daily_mv TO project_daily AS
SELECT
    project_id,
    toDate(ts) AS day,
    uniqState(person_hash) AS people,
    uniqState(session_id) AS sessions,
    count() AS events,
    countIf(type = 'click') AS clicks,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction,
    min(ts) AS first_ts,
    max(ts) AS last_ts
FROM events
GROUP BY project_id, day;

-- ------------------------------------------------------------------ person_daily

CREATE TABLE IF NOT EXISTS person_daily
(
    project_id  UInt32,
    day         Date,
    person      String,
    user_id     SimpleAggregateFunction(max, String),
    events      SimpleAggregateFunction(sum, UInt64),
    clicks      SimpleAggregateFunction(sum, UInt64),
    friction    SimpleAggregateFunction(sum, UInt64),
    sessions    AggregateFunction(uniq, UUID),
    first_ts    SimpleAggregateFunction(min, DateTime64(3, 'UTC')),
    last_ts     SimpleAggregateFunction(max, DateTime64(3, 'UTC'))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (project_id, day, person);

CREATE MATERIALIZED VIEW IF NOT EXISTS person_daily_mv TO person_daily AS
SELECT
    project_id,
    toDate(ts) AS day,
    person,
    max(user_id) AS user_id,
    count() AS events,
    countIf(type = 'click') AS clicks,
    countIf(type IN ('rage_click', 'dead_click', 'error_click', 'failed_action', 'slow_interaction', 'field_error')) AS friction,
    uniqState(session_id) AS sessions,
    min(ts) AS first_ts,
    max(ts) AS last_ts
FROM events
GROUP BY project_id, day, person;

-- ------------------------------------------------------------------ sessions

CREATE TABLE IF NOT EXISTS sessions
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
    country      SimpleAggregateFunction(any, String)
)
ENGINE = AggregatingMergeTree
ORDER BY (project_id, session_id);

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
