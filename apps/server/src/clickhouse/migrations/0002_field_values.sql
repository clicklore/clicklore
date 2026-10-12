-- Opt-in captured field values (`field_value` events, wire code `fv`).
-- Adding an Enum8 value is a metadata-only change; existing parts are untouched.

ALTER TABLE events MODIFY COLUMN type Enum8(
    'session_start' = 1, 'pageview' = 2, 'page_leave' = 3, 'click' = 4,
    'rage_click' = 5, 'dead_click' = 6, 'error_click' = 7, 'failed_action' = 8,
    'slow_interaction' = 9, 'impressions' = 10, 'field_input' = 11, 'field_error' = 12,
    'form_submit' = 13, 'form_abandon' = 14, 'error' = 15, 'quick_back' = 16,
    'copy' = 17, 'custom' = 18, 'identify' = 19, 'field_value' = 20);

ALTER TABLE events ADD COLUMN IF NOT EXISTS value String CODEC(ZSTD(1)) AFTER message;
