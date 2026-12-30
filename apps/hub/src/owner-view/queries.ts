// 07 v0.9.3 §6.1 (A1, A4, G-8): the hub owner reads, 2 statements each, `requireViewReports` before any statement.
// They read `owner_days` (the worker's docs) and compose with the same pure functions as the cloud (R5), at the
// hub-clock `now` (`ctx.now`, N-4). Names = current config + `staff_names` (§3.6 `names` row).
//
// `owner-days`   1. the newest 62 hub-stream sessions ⟕ owner_days      2. staff_names
// `owner-home`   1. the session (or the newest), its doc, the previous closed session's doc, and the pool both
//                   weekdays' baselines are picked from (≤ 4 earlier same-weekday dates each), one statement   2. names
// `owner-sales`, `owner-leaks`   1. the range's docs + the pool of their weekdays' baselines   2. names
// `owner-sync-status`   1. owner_sync_state   2. COUNT(*) of set-aside docs
import { composeOwnerView, currencyExponent, DomainError, mergeOwnerDays as mergeDocs, type OwnerDayAnyVersion, type OwnerNames } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireViewReports } from '../billing/queries/reports.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../queries/registry.js';
import { namesOf } from './inputs.js';
import { ownerLastCheck } from './worker.js';

/** §6.1: the session list and the `building` count look at the newest 62 sessions (two per date on reopen days). */
export const OWNER_DAYS_LIMIT = 62;
/** §6.1: a range read covers at most 31 dates. */
export const OWNER_RANGE_DATES_MAX = 31;
/** §3.6 OQ-4: compose picks ≤ 4 earlier same-weekday dates per date. */
const BASELINE_DATES = 4;

const SESSIONS = `SELECT event_id, stream_id, seq, json_extract(payload, '$.business_date') AS business_date FROM events
   WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened'`;
const LEFT_COUNT = `(SELECT COUNT(*) FROM (${SESSIONS} ORDER BY seq DESC LIMIT ${OWNER_DAYS_LIMIT}) s
   WHERE NOT EXISTS (SELECT 1 FROM owner_days x WHERE x.business_day_id = s.event_id))`;

/** ⚠️ 17 v0.4 §3: the sales pages read up to 31 whole days; the forms in them stay in the database */
const DOC = `json_remove(o.doc_json, '$.forms') AS doc_json`;

/** `owner-days` statement 1, newest first. `closed` is the session's own (a BusinessDayClosed before the next open). */
export const OWNER_DAYS_SQL = `
WITH s AS MATERIALIZED (${SESSIONS} ORDER BY seq DESC LIMIT ${OWNER_DAYS_LIMIT}),
  w AS (SELECT s.*, LAG(s.seq) OVER (ORDER BY s.seq DESC) AS next_seq FROM s)
SELECT w.event_id AS business_day_id, w.business_date,
       EXISTS (SELECT 1 FROM events c WHERE c.stream_type = 'hub' AND c.stream_id = w.stream_id AND c.seq > w.seq AND c.seq < COALESCE(w.next_seq, 9223372036854775807)
                  AND c.event_type = 'BusinessDayClosed') AS closed,
       o.business_day_id IS NULL AS building,
       json_extract(o.doc_json, '$.meta.z_no') AS z_no,
       json_extract(o.doc_json, '$.sums.money.sales_minor') AS sales_minor,
       json_extract(o.doc_json, '$.sums.money.bills') AS bills,
       o.pushed_hash IS NOT NULL AND o.pushed_hash = o.doc_hash AS pushed,
       o.push_error
  FROM w LEFT JOIN owner_days o ON o.business_day_id = w.event_id
 ORDER BY w.seq DESC`;

/**
 * `owner-home` statement 1 (v0.9.4 Q07-5, Q07-50): role `target` = every session of the newest business date, or the
 * picked session alone (`doc_json` null while not built; `left_count` = sessions of the newest 62 without a doc;
 * `date_sessions` = how many sessions that date has); `prev` = every doc of the previous business date (Yesterday, G-8);
 * `pool` = every doc on the ≤ 5 newest dates before the shown date, per weekday of the two dates.
 */
export const OWNER_HOME_SQL = `
WITH a AS MATERIALIZED (${SESSIONS}),
  t0 AS (SELECT * FROM a WHERE (@id IS NULL OR event_id = @id) ORDER BY seq DESC LIMIT 1),
  t AS (SELECT a.event_id, a.seq FROM a, t0 WHERE a.business_date = t0.business_date AND (@id IS NULL OR a.event_id = @id)),
  pd AS (SELECT MAX(o.business_date) AS business_date FROM owner_days o, t0 WHERE o.business_date < t0.business_date),
  d AS (SELECT business_date FROM t0 UNION SELECT business_date FROM pd WHERE business_date IS NOT NULL),
  ranked AS (SELECT o.business_day_id, DENSE_RANK() OVER (PARTITION BY strftime('%w', o.business_date) ORDER BY o.business_date DESC) AS r
               FROM owner_days o
              WHERE o.business_date < (SELECT MAX(business_date) FROM d)
                AND strftime('%w', o.business_date) IN (SELECT strftime('%w', business_date) FROM d))
SELECT 'target' AS role, t.event_id AS business_day_id, ${DOC}, o.built_at, ${LEFT_COUNT} AS left_count,
       (SELECT COUNT(*) FROM a, t0 WHERE a.business_date = t0.business_date) AS date_sessions
  FROM t LEFT JOIN owner_days o ON o.business_day_id = t.event_id
UNION ALL
SELECT 'prev', o.business_day_id, ${DOC}, o.built_at, NULL, NULL FROM owner_days o, pd WHERE o.business_date = pd.business_date
UNION ALL
SELECT 'pool', o.business_day_id, ${DOC}, o.built_at, NULL, NULL FROM ranked r JOIN owner_days o ON o.business_day_id = r.business_day_id
 WHERE r.r <= ${BASELINE_DATES + 1}`;

/**
 * `owner-sales` / `owner-leaks` statement 1: the docs of [from, to] (`in_range` 1) and, per weekday, the newest
 * `@n` dates ≤ to (the range's own dates of that weekday, then ≤ 4 earlier ones for the baselines).
 */
export const OWNER_RANGE_SQL = `
WITH ranked AS (SELECT business_day_id, business_date, doc_json, built_at,
                       DENSE_RANK() OVER (PARTITION BY strftime('%w', business_date) ORDER BY business_date DESC) AS r
                  FROM owner_days WHERE business_date <= @to)
SELECT business_day_id, json_remove(doc_json, '$.forms') AS doc_json, built_at, business_date >= @from AS in_range, NULL AS left_count
  FROM ranked WHERE business_date >= @from OR r <= @n
UNION ALL
SELECT NULL, NULL, NULL, NULL, ${LEFT_COUNT}`;

export const OWNER_SYNC_STATE_SQL = 'SELECT generation, status, status_at, last_ok_at FROM owner_sync_state WHERE k = 1';
/** G-8 (owner 2026-12-12): the set-aside count and, in the same statement, the docs set aside as STALE (§7.2). */
export const OWNER_SET_ASIDE_SQL = `SELECT COUNT(*) AS set_aside, COALESCE(SUM(CASE WHEN push_error = 'STALE' THEN 1 ELSE 0 END), 0) AS stale_count
  FROM owner_days WHERE push_error IS NOT NULL`;

const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const RangeQuery = z.object({ from: DateKey, to: DateKey });

function namesRead(db: Database.Database, config: BranchConfig | null): OwnerNames {
  return namesOf(config, db.prepare('SELECT staff_id, display_name FROM staff_names').all() as Array<{ staff_id: string; display_name: string }>);
}

/** Q07-44, v0.9.6 Q-3: the open session's data time on the hub is the worker's last check of it (built, or found
 *  current: the cloud's open_as_of means the same), else its doc's build time (before the first tick after a restart). */
function openAsOf(rows: ReadonlyArray<{ doc: OwnerDayAnyVersion; built_at: number }>, check: { business_day_id: string; at: number } | null): number | null {
  const open = rows.find((r) => !r.doc.meta.closed);
  if (open === undefined) return null;
  return check !== null && check.business_day_id === open.doc.meta.business_day_id ? Math.max(check.at, open.built_at) : open.built_at;
}

function composeOpts(config: BranchConfig | null, open_as_of: number | null) {
  let exponent = 2;
  try {
    if (config !== null) exponent = currencyExponent(config.currency_code);
  } catch {
    // an unknown code keeps the default (the thresholds stay in whole units of a 2-decimal currency)
  }
  return { earlier_hub: [], minor_per_unit: 10 ** exponent, open_as_of };
}

const parseDoc = (json: string): OwnerDayAnyVersion => JSON.parse(json) as OwnerDayAnyVersion;

function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

function rangeOf(q: z.infer<typeof RangeQuery>): number {
  const days = dayCount(q.from, q.to);
  if (!(days >= 1 && days <= OWNER_RANGE_DATES_MAX)) throw new DomainError('VALIDATION_FAILED', { field: 'to', issues: [{ path: 'to', message: `from ≤ to, at most ${OWNER_RANGE_DATES_MAX} dates` }] });
  return days;
}

type RangeRow = { business_day_id: string | null; doc_json: string | null; built_at: number | null; in_range: 0 | 1 | null; left_count: number | null };

/** `owner-sales` / `owner-leaks`: 2 statements. No doc in the range yet → `{ building: true, left }`. */
type Check = { business_day_id: string; at: number } | null;

function rangeView(ctx: QueryCtx, q: z.infer<typeof RangeQuery>, part: 'sales' | 'leaks', check: Check): unknown {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const days = rangeOf(q);
  const rows = ctx.db.prepare(OWNER_RANGE_SQL).all({ from: q.from, to: q.to, n: Math.ceil(days / 7) + BASELINE_DATES }) as RangeRow[];
  const names = namesRead(ctx.db, ctx.branchConfig);
  const read = rows.filter((r) => r.in_range !== null).map((r) => ({ in_range: r.in_range === 1, doc: parseDoc(r.doc_json!), built_at: r.built_at! }));
  const inRange = read.filter((r) => r.in_range);
  const range = inRange.map((r) => r.doc);
  if (range.length === 0) return { building: true, left: rows.find((r) => r.in_range === null)?.left_count ?? 0 };
  // Q07-7: every doc read is history for the range's later dates (compose takes only earlier same-weekday dates)
  const pool = read.map((r) => r.doc);
  return composeOwnerView(mergeDocs(range), pool, names, ctx.now, composeOpts(ctx.branchConfig, openAsOf(inRange, check)))[part];
}



type HomeRow = {
  role: 'target' | 'prev' | 'pool';
  business_day_id: string;
  doc_json: string | null;
  built_at: number | null;
  left_count: number | null;
  date_sessions: number | null;
};

/** v0.9.4: no id → the newest business date, its sessions merged; an id → that session alone. */
function homeView(ctx: QueryCtx, id: string | undefined, check: Check): unknown {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const rows = ctx.db.prepare(OWNER_HOME_SQL).all({ id: id ?? null }) as HomeRow[];
  const names = namesRead(ctx.db, ctx.branchConfig);
  const targets = rows.filter((r) => r.role === 'target');
  if (targets.length === 0) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: id ?? null });
  if (targets.some((r) => r.doc_json === null)) return { building: true, left: targets[0]!.left_count ?? 0 };
  const docs = targets.map((r) => ({ doc: parseDoc(r.doc_json!), built_at: r.built_at! }));
  const docsOf = (role: HomeRow['role']) => rows.filter((r) => r.role === role).map((r) => parseDoc(r.doc_json!));
  const view = composeOwnerView(mergeDocs(docs.map((d) => d.doc)), docsOf('pool'), names, ctx.now, {
    ...composeOpts(ctx.branchConfig, openAsOf(docs, check)),
    previous_date: docsOf('prev'),
    ...(id === undefined ? {} : { session_only: { date_sessions: targets[0]!.date_sessions ?? 1 } }),
  });
  return view.home;
}

type DayRow = { business_day_id: string; business_date: string; closed: 0 | 1; building: 0 | 1; z_no: number | null; sales_minor: number | null; bills: number | null; pushed: 0 | 1 | null; push_error: string | null };

function daysView(ctx: QueryCtx): unknown {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const rows = ctx.db.prepare(OWNER_DAYS_SQL).all() as DayRow[];
  const names = namesRead(ctx.db, ctx.branchConfig);
  return {
    sessions: rows.map((r) => ({
      business_day_id: r.business_day_id,
      business_date: r.business_date,
      closed: r.closed === 1,
      building: r.building === 1,
      z_no: r.z_no,
      sales_minor: r.sales_minor,
      bills: r.bills,
      push: r.building === 1 ? null : r.push_error !== null ? { state: 'set_aside', error: r.push_error } : { state: r.pushed === 1 ? 'pushed' : 'pending' },
    })),
    names,
  };
}

type SyncRow = { generation: number; status: string; status_at: number; last_ok_at: number | null };

/** A1: the admin-home tile (`MODULE_PAGES.ownerView.query`). No row yet → `{ status: 'starting' }`. */
function syncStatus(ctx: QueryCtx): unknown {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const row = ctx.db.prepare(OWNER_SYNC_STATE_SQL).get() as SyncRow | undefined;
  const { set_aside, stale_count } = ctx.db.prepare(OWNER_SET_ASIDE_SQL).get() as { set_aside: number; stale_count: number };
  if (row === undefined) return { status: 'starting' };
  return { status: row.status, status_at: row.status_at, last_ok_at: row.last_ok_at, set_aside, stale_count, generation: row.generation };
}

export function registerOwnerViewQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  const admin = { sessionKind: 'admin', session: 'none', countsAsActivity: false } as const;
  registry.register(defineQuery({ ...admin, resource: 'owner-days', querySchema: z.object({}), handle: (ctx) => ({ data: daysView(ctx) }) }));
  registry.register(
    defineQuery({ ...admin, resource: 'owner-home', querySchema: z.object({ business_day_id: z.string().min(1).optional() }), handle: (ctx, q) => ({ data: homeView(ctx, q.business_day_id, ownerLastCheck(app)) }) }),
  );
  registry.register(defineQuery({ ...admin, resource: 'owner-sales', querySchema: RangeQuery, handle: (ctx, q) => ({ data: rangeView(ctx, q, 'sales', ownerLastCheck(app)) }) }));
  registry.register(defineQuery({ ...admin, resource: 'owner-leaks', querySchema: RangeQuery, handle: (ctx, q) => ({ data: rangeView(ctx, q, 'leaks', ownerLastCheck(app)) }) }));
  registry.register(defineQuery({ ...admin, resource: 'owner-sync-status', querySchema: z.object({}), handle: (ctx) => ({ data: syncStatus(ctx) }) }));
}
