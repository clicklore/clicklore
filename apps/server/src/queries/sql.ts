import { FRICTION_TYPES, type FrictionType } from '@clicklore/protocol';
import type { FrictionCounts } from '@clicklore/protocol/api';

/**
 * Static SQL fragments shared by queries. These are built only from compile-time constants;
 * every user-supplied value goes through `{name:Type}` query parameters.
 */

/** `'rage_click', 'dead_click', ...` for `type IN (...)` */
export const FRICTION_IN = FRICTION_TYPES.map((t) => `'${t}'`).join(', ');

/** Common predicate for rollup tables keyed by `(project_id, day, ...)`. */
export const ROLLUP_RANGE =
  'project_id = {project:UInt32} AND day BETWEEN {from:Date} AND {to:Date}';

/** Same for the raw `events` table. */
export const EVENTS_RANGE =
  'project_id = {project:UInt32} AND toDate(ts) BETWEEN {from:Date} AND {to:Date}';

/** `sum(rage_click) AS f_rage_click, ...` over element_daily */
export const FRICTION_SUMS = FRICTION_TYPES.map((t) => `sum(${t}) AS f_${t}`).join(',\n  ');

/** `f_rage_click + f_dead_click + ...`: all friction, over the `FRICTION_SUMS` aliases */
export const FRICTION_TOTAL = FRICTION_TYPES.map((t) => `f_${t}`).join(' + ');

/** `sum(rage_click) + sum(dead_click) + ...`: all friction over element_daily, without aliases */
export const FRICTION_SUM_TOTAL = FRICTION_TYPES.map((t) => `sum(${t})`).join(' + ');

export type FrictionSumRow = { [K in FrictionType as `f_${K}`]: number };

export function frictionCounts(row: FrictionSumRow): FrictionCounts {
  return {
    rage_click: row.f_rage_click,
    dead_click: row.f_dead_click,
    error_click: row.f_error_click,
    failed_action: row.f_failed_action,
    slow_interaction: row.f_slow_interaction,
    field_error: row.f_field_error,
  };
}

export function emptyFriction(): FrictionCounts {
  return {
    rage_click: 0,
    dead_click: 0,
    error_click: 0,
    failed_action: 0,
    slow_interaction: 0,
    field_error: 0,
  };
}
