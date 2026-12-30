import {
  backupAlert,
  branchCard,
  cloudComposeNow,
  composeBranches,
  composeOwnerView,
  currencyExponent,
  DomainError,
  mergeOwnerDays,
  notLiveState,
  type OwnerDayAnyVersion,
  type OwnerLastBackupAt,
  type OwnerNames,
  type OwnerSyncFacts,
} from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type pg from 'pg';
import { z } from 'zod';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { visibleOwnerDaysSql } from './visibility.js';

// 07 v0.9.3 §6.3: the cloud owner reads (owner JWT). assertBranchAllowed runs before any statement; every read embeds the
// visibility rule (§5.4, R3-M-7) in its own statement and composes with the same pure functions as the hub (R5).
//
// `days`  1. the newest 62 visible sessions (doc fields, earlier_hub)
// `home`  1. the session (or the newest), the previous visible closed session (G-8) and the pool both weekdays'
//            baselines are picked from, one statement   2. the branch's sync facts + hub_last_seen_at + currency
// `sales`, `leaks`  1. the range's visible docs + per weekday the newest dates ≤ to (baselines)   2. as home's
// `branches`  1. every allowed branch's visible docs on the date (default: the newest visible date) + its ≤ 4 earlier
//                same-weekday dates   2. every allowed branch's sync facts + currency, by name (the card order; no ranking)
//
// ⚠️ 17 v0.4 §3: the three reads of whole documents leave `forms` out in SQL (up to 512 KB a day); modules/forms reads them.
// Names: the docs' own (compose unions them, newest wins); the cloud adds no config names (no extra statement).
// `now` (N-4): last_hub_time + (cloud now − last_push_at), hub-clock time as on the hub.

export const OWNER_DAYS_LIMIT = 62; // §6.3, as the hub's owner-days

export interface OwnerReadDeps {
  pool: pg.Pool;
  clock: Clock;
  testHooks?: CloudTestHooks;
}

const BranchId = z.string().min(1);
const DaysQuery = z.object({ branch_id: BranchId });
const HomeQuery = z.object({ branch_id: BranchId, business_day_id: z.string().min(1).optional() });
/** v0.9.8 Q07-77: a real calendar date (2026-02-30 → 400 VALIDATION_FAILED, never a 500). */
const isCalendarDate = (v: string): boolean => {
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
};
const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, 'not a calendar date');
const RangeQuery = z.object({ branch_id: BranchId, from: DateKey, to: DateKey });
// v0.9.8 Q-18: business_date and previous together → 400 (previous names each branch's own previous date)
const BranchesQuery = z
  .object({ business_date: DateKey.optional(), previous: z.enum(['true', 'false']).optional() })
  .refine((q) => q.business_date === undefined || q.previous === undefined, { message: 'business_date or previous, not both', path: ['previous'] });
/** §6.3: a range read covers at most 31 dates. */
export const OWNER_RANGE_DATES_MAX = 31;
/** §3.6 OQ-4: compose picks ≤ 4 earlier same-weekday dates per date. */
const BASELINE_DATES = 4;
const NO_NAMES: OwnerNames = Object.freeze({ staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} });

function tenantOf(tenant: TenantContext | undefined): TenantContext {
  if (tenant === undefined) throw new DomainError('JWT_INVALID');
  return tenant;
}

/** `days` statement 1. Generations of different hubs have unrelated open_seq, so dates order first. */
export const OWNER_DAYS_SQL = `
SELECT v.business_day_id, v.business_date, (v.doc #>> '{meta,z_no}')::int AS z_no, (v.doc #>> '{meta,closed}')::boolean AS closed,
       (v.doc #>> '{sums,money,sales_minor}')::float8 AS sales_minor, (v.doc #>> '{sums,money,bills}')::int AS bills, v.earlier_hub
  FROM ${visibleOwnerDaysSql('$3')} v
 ORDER BY v.business_date DESC, v.open_seq DESC
 LIMIT ${OWNER_DAYS_LIMIT}`;

export interface OwnerDayRow {
  business_day_id: string;
  business_date: string;
  z_no: number | null;
  closed: boolean;
  sales_minor: number | null;
  bills: number | null;
  earlier_hub: boolean;
}

export async function ownerDays(deps: OwnerReadDeps, tenant: TenantContext, branchId: string): Promise<{ branch_id: string; sessions: OwnerDayRow[] }> {
  assertBranchAllowed(tenant, branchId); // C2, before any statement (T19)
  const sessions = await new TenantScopedRepository(tenant, deps.pool).query<OwnerDayRow>(OWNER_DAYS_SQL, [branchId]);
  return { branch_id: branchId, sessions };
}

// ---- shared: statement 2 of home / sales / leaks (one branch) and branches (every allowed branch) -----------------------

/** The sync facts (E15′, N-4), hub_last_seen_at and the tenant currency, one row per allowed branch, by name. */
export function OWNER_SYNC_SQL(oneBranch: boolean): string {
  return `
SELECT b.branch_id, b.hub_last_seen_at::float8 AS hub_last_seen_at, t.currency_code, s.last_push_at::float8 AS last_push_at,
       s.last_hub_time::float8 AS last_hub_time, s.open_business_day_id, s.open_as_of::float8 AS open_as_of,
       COALESCE(s.needs_reset, false) AS needs_reset, s.stale_hub_seen_at::float8 AS stale_hub_seen_at, s.utc_offset_ms,
       s.last_backup_at
  FROM branches b
  JOIN tenants t ON t.tenant_id = b.tenant_id
  LEFT JOIN branch_owner_sync s ON s.tenant_id = b.tenant_id AND s.branch_id = b.branch_id
 WHERE b.tenant_id = $1 AND b.branch_id = ANY($2)${oneBranch ? ' AND b.branch_id = $3' : ''}
 ORDER BY b.name, b.branch_id`;
}

export interface SyncRow {
  branch_id: string;
  hub_last_seen_at: number | null;
  currency_code: string;
  last_push_at: number | null;
  last_hub_time: number | null;
  open_business_day_id: string | null;
  open_as_of: number | null;
  needs_reset: boolean;
  stale_hub_seen_at: number | null;
  utc_offset_ms: number | null;
  /** v0.9.12 O-2: the latest heartbeat meta.last_backup_at; null when the hub never sent it. */
  last_backup_at: OwnerLastBackupAt | null;
}

/** v0.9.12 O-2: the card's backup alert, on the hub clock (N-4: last_hub_time + (cloud now − last_push_at)). */
export function cardBackupAlert(row: SyncRow, cloudNow: number): boolean {
  if (row.last_backup_at === null || row.last_hub_time === null || row.last_push_at === null) return false;
  return backupAlert(row.last_backup_at, cloudComposeNow(row.last_hub_time, row.last_push_at, cloudNow));
}

/** The compose inputs a sync row gives: N-4 `now`, E15′ facts, minor_per_unit (the branch currency's 10^exponent). */
export function composeContext(
  row: SyncRow | undefined,
  cloudNow: number,
  earlierOpen = false,
): { now: number; sync: OwnerSyncFacts | null; minor_per_unit: number; open_as_of: number | null } {
  let exponent = 2;
  try {
    if (row !== undefined) exponent = currencyExponent(row.currency_code);
  } catch {
    // an unknown code keeps the default, as the hub does
  }
  if (row === undefined) return { now: cloudNow, sync: null, minor_per_unit: 10 ** exponent, open_as_of: null };
  const sync: OwnerSyncFacts = {
    cloud_now: cloudNow,
    last_push_at: row.last_push_at,
    last_hub_time: row.last_hub_time,
    open_business_day_id: row.open_business_day_id,
    open_as_of: row.open_as_of,
    hub_last_seen_at: row.hub_last_seen_at,
    needs_reset: row.needs_reset,
    stale_hub_seen_at: row.stale_hub_seen_at,
  };
  // N-4; Q07-44 (v0.9.4): while the branch is not live (E15′, needs a Reset) compose's now stops at last_hub_time, so
  // figures and ages stop at the data's time. v0.9.7 Q07-69: so does a view showing an earlier-hub open session (never
  // live: its "up to" time must not run on with the cloud's clock).
  const notLive = earlierOpen || notLiveState(sync, row.open_business_day_id === null ? [] : [row.open_business_day_id]) !== null;
  const now =
    row.last_hub_time === null || row.last_push_at === null ? cloudNow : notLive ? row.last_hub_time : cloudComposeNow(row.last_hub_time, row.last_push_at, cloudNow);
  return { now, minor_per_unit: 10 ** exponent, sync, open_as_of: row.open_as_of };
}

interface DocRow {
  role: 'target' | 'prev' | 'pool';
  business_day_id: string;
  doc: OwnerDayAnyVersion;
  earlier_hub: boolean;
}

const earlierOf = (rows: ReadonlyArray<{ business_day_id: string; earlier_hub: boolean }>): string[] => [...new Set(rows.filter((r) => r.earlier_hub).map((r) => r.business_day_id))];
/** v0.9.7 Q07-19: the branch's last push (cloud clock) and the zone it came with; nulls when it never pushed. */
const noDayYet = (sync: SyncRow | undefined): { last_push_at: number | null; utc_offset_ms: number | null } => ({
  last_push_at: sync?.last_push_at ?? null,
  utc_offset_ms: sync?.utc_offset_ms ?? null,
});
/** Q07-69: the shown docs include an earlier-hub session that never closed. */
const earlierOpen = (rows: ReadonlyArray<{ earlier_hub: boolean; doc: OwnerDayAnyVersion }>): boolean => rows.some((r) => r.earlier_hub && !r.doc.meta.closed);

// ---- home -----------------------------------------------------------------------------------------------------------------

/**
 * `home` statement 1 (v0.9.4 Q07-5, Q07-50): `target` = every visible session of the newest business date, or the
 * picked session alone (`date_sessions` = how many sessions its date has); `prev` = every visible doc of the previous
 * business date (Yesterday, G-8); `pool` = visible docs on the ≤ 5 newest dates before the shown date, per weekday of
 * the two dates, as the hub's owner-home.
 */
export const OWNER_HOME_SQL = `
WITH v AS MATERIALIZED ${visibleOwnerDaysSql('$3')},
  t0 AS (SELECT business_date FROM v WHERE ($4::text IS NULL OR business_day_id = $4) ORDER BY business_date DESC, open_seq DESC LIMIT 1),
  t AS (SELECT v.* FROM v, t0 WHERE v.business_date = t0.business_date AND ($4::text IS NULL OR v.business_day_id = $4)),
  pd AS (SELECT MAX(v.business_date) AS business_date FROM v, t0 WHERE v.business_date < t0.business_date),
  d AS (SELECT business_date FROM t0 UNION SELECT business_date FROM pd WHERE business_date IS NOT NULL),
  ranked AS (SELECT v.business_day_id,
                    DENSE_RANK() OVER (PARTITION BY extract(dow FROM v.business_date::date) ORDER BY v.business_date DESC) AS r
               FROM v
              WHERE v.business_date < (SELECT MAX(business_date) FROM d)
                AND extract(dow FROM v.business_date::date) IN (SELECT extract(dow FROM business_date::date) FROM d))
SELECT 'target' AS role, t.business_day_id, t.doc - 'forms' AS doc, t.earlier_hub,
       (SELECT COUNT(*)::int FROM v, t0 WHERE v.business_date = t0.business_date) AS date_sessions
  FROM t
UNION ALL
SELECT 'prev', v.business_day_id, v.doc - 'forms', v.earlier_hub, NULL FROM v, pd WHERE v.business_date = pd.business_date
UNION ALL
SELECT 'pool', v.business_day_id, v.doc - 'forms', v.earlier_hub, NULL FROM ranked r JOIN v ON v.business_day_id = r.business_day_id
 WHERE r.r <= ${BASELINE_DATES + 1}`;

export async function ownerHome(deps: OwnerReadDeps, tenant: TenantContext, branchId: string, id: string | undefined): Promise<unknown> {
  assertBranchAllowed(tenant, branchId); // C2, before any statement (T19)
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const rows = await repo.query<DocRow & { date_sessions: number | null }>(OWNER_HOME_SQL, [branchId, id ?? null]);
  const targets = rows.filter((r) => r.role === 'target');
  if (targets.length === 0 && id !== undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: id });
  const [sync] = await repo.query<SyncRow>(OWNER_SYNC_SQL(true), [branchId]);
  // v0.9.7 Q07-19: no day yet → the branch's last push and zone ("No days yet · hub connected, last heard h:mm")
  if (targets.length === 0) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: null, ...noDayYet(sync) });
  const ctx = composeContext(sync, deps.clock.branchNow(), earlierOpen(targets));
  const docsOf = (role: DocRow['role']) => rows.filter((r) => r.role === role).map((r) => r.doc);
  // v0.9.4: no id → the whole date merged; an id → that session alone
  return composeOwnerView(mergeOwnerDays(docsOf('target')), docsOf('pool'), NO_NAMES, ctx.now, {
    earlier_hub: earlierOf(rows),
    minor_per_unit: ctx.minor_per_unit,
    sync: ctx.sync,
    previous_date: docsOf('prev'),
    open_as_of: ctx.open_as_of,
    ...(id === undefined ? {} : { session_only: { date_sessions: targets[0]!.date_sessions ?? 1 } }),
  }).home;
}

// ---- sales / leaks ----------------------------------------------------------------------------------------------------

/** Statement 1: the docs of [from, to] (`in_range`) and, per weekday, the newest `$6` dates ≤ to, as the hub's owner range. */
export const OWNER_RANGE_SQL = `
WITH v AS MATERIALIZED ${visibleOwnerDaysSql('$3')},
  ranked AS (SELECT v.*, DENSE_RANK() OVER (PARTITION BY extract(dow FROM v.business_date::date) ORDER BY v.business_date DESC) AS r
               FROM v WHERE v.business_date <= $5)
SELECT CASE WHEN business_date >= $4 THEN 'target' ELSE 'pool' END AS role, business_day_id, doc - 'forms' AS doc, earlier_hub
  FROM ranked WHERE business_date >= $4 OR r <= $6`;

function rangeDays(from: string, to: string): number {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  if (!(days >= 1 && days <= OWNER_RANGE_DATES_MAX)) {
    throw new DomainError('VALIDATION_FAILED', { field: 'to', issues: [{ path: 'to', message: `from ≤ to, at most ${OWNER_RANGE_DATES_MAX} dates` }] });
  }
  return days;
}

export async function ownerRange(
  deps: OwnerReadDeps,
  tenant: TenantContext,
  q: z.infer<typeof RangeQuery>,
  part: 'sales' | 'leaks',
): Promise<unknown> {
  assertBranchAllowed(tenant, q.branch_id); // C2, before any statement (T19)
  const days = rangeDays(q.from, q.to); // before any statement too
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const rows = await repo.query<DocRow>(OWNER_RANGE_SQL, [q.branch_id, q.from, q.to, Math.ceil(days / 7) + BASELINE_DATES]);
  const range = rows.filter((r) => r.role === 'target').map((r) => r.doc);
  const [sync] = await repo.query<SyncRow>(OWNER_SYNC_SQL(true), [q.branch_id]);
  if (range.length === 0) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: null, from: q.from, to: q.to, ...noDayYet(sync) });
  const ctx = composeContext(sync, deps.clock.branchNow(), earlierOpen(rows.filter((r) => r.role === 'target')));
  // Q07-7: every doc read is history for the range's later dates (compose takes only earlier same-weekday dates)
  const pool = rows.map((r) => r.doc);
  return composeOwnerView(mergeOwnerDays(range), pool, NO_NAMES, ctx.now, {
    earlier_hub: earlierOf(rows),
    minor_per_unit: ctx.minor_per_unit,
    sync: ctx.sync,
    open_as_of: ctx.open_as_of,
  })[part];
}

// ---- branches (D22) ----------------------------------------------------------------------------------------------------

/** Statement 1: the date row (always one), then per allowed branch its docs on the date and its ≤ 4 earlier same-weekday dates. */
/** v0.9.7 Q07-65: each allowed branch on its own date: `business_date` when asked; else its current business date (its
 *  open session's date, else its newest date) or, with `previous`, its date before that. One statement. */
export const OWNER_BRANCHES_SQL = `
WITH v AS MATERIALIZED ${visibleOwnerDaysSql()},
  cur AS (SELECT b.branch_id,
                 COALESCE(MAX(v.business_date) FILTER (WHERE NOT v.earlier_hub AND (v.doc->'meta'->>'closed') = 'false'),
                          MAX(v.business_date)) AS cur
            FROM branches b LEFT JOIN v ON v.branch_id = b.branch_id
           WHERE b.tenant_id = $1 AND b.branch_id = ANY($2)
           GROUP BY b.branch_id),
  d AS (SELECT c.branch_id,
               CASE WHEN $3::text IS NOT NULL THEN $3::text
                    WHEN $4::boolean THEN (SELECT MAX(p.business_date) FROM v p WHERE p.branch_id = c.branch_id AND p.business_date < c.cur)
                    ELSE c.cur END AS date
          FROM cur c),
  ranked AS (SELECT v.branch_id, v.business_day_id,
                    DENSE_RANK() OVER (PARTITION BY v.branch_id ORDER BY v.business_date DESC) AS r
               FROM v JOIN d ON d.branch_id = v.branch_id
              WHERE v.business_date < d.date AND extract(dow FROM v.business_date::date) = extract(dow FROM d.date::date))
SELECT 'date' AS role, d.date, d.branch_id, NULL::text AS business_day_id, NULL::jsonb AS doc, NULL::boolean AS earlier_hub FROM d
UNION ALL
SELECT 'target', d.date, v.branch_id, v.business_day_id, v.doc - 'forms', v.earlier_hub FROM v JOIN d ON d.branch_id = v.branch_id AND v.business_date = d.date
UNION ALL
SELECT 'pool', NULL, v.branch_id, v.business_day_id, v.doc - 'forms', v.earlier_hub
  FROM ranked r JOIN v ON v.branch_id = r.branch_id AND v.business_day_id = r.business_day_id
 WHERE r.r <= ${BASELINE_DATES}`;

interface BranchDocRow {
  role: 'date' | 'target' | 'pool';
  date: string | null;
  branch_id: string;
  business_day_id: string;
  doc: OwnerDayAnyVersion;
  earlier_hub: boolean;
}

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export async function ownerBranches(deps: OwnerReadDeps, tenant: TenantContext, businessDate: string | undefined, previous = false): Promise<unknown> {
  // Only the token's allowed branches are read ($2): there is no branch parameter to check (C2 holds by construction).
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const rows = await repo.query<BranchDocRow>(OWNER_BRANCHES_SQL, [businessDate ?? null, previous]);
  const syncs = await repo.query<SyncRow>(OWNER_SYNC_SQL(false), []);
  const cloudNow = deps.clock.branchNow();
  const dateOf = new Map(rows.filter((r) => r.role === 'date' && r.date !== null).map((r) => [r.branch_id, r.date!]));
  // v0.9.8 Q07-19: a branch with no date of its own (no day, or no earlier one for previous=true) gets none, never an
  // invented one; an asked business_date names every card
  const cards = syncs.map((sync) => {
    const date = businessDate ?? dateOf.get(sync.branch_id) ?? null;
    const mine = rows.filter((r) => r.role !== 'date' && r.branch_id === sync.branch_id);
    const day = mine.filter((r) => r.role === 'target').map((r) => r.doc);
    const backup_alert = cardBackupAlert(sync, cloudNow); // v0.9.12 O-2
    if (day.length === 0) return { ...branchCard(sync.branch_id, date, null, date === null ? null : weekdayOf(date), sync.last_push_at !== null), utc_offset_ms: sync.utc_offset_ms, last_push_at: sync.last_push_at, backup_alert };
    if (date === null) throw new Error('owner branches: a card with docs has a date'); // a target row carries d.date
    const ctx = composeContext(sync, cloudNow, earlierOpen(mine.filter((r) => r.role === 'target')));
    const home = composeOwnerView(
      mergeOwnerDays(day),
      mine.filter((r) => r.role === 'pool').map((r) => r.doc),
      NO_NAMES,
      ctx.now,
      { earlier_hub: earlierOf(mine), minor_per_unit: ctx.minor_per_unit, sync: ctx.sync, open_as_of: ctx.open_as_of },
    ).home;
    return { ...branchCard(sync.branch_id, date, home, weekdayOf(date), sync.last_push_at !== null), last_push_at: sync.last_push_at, backup_alert };
  });
  // Q07-65: one date only when every card with a date is on it; else null and each card names its own (v0.9.8 Q07-19:
  // a card with no date does not count)
  const dates = new Set(cards.map((c) => c.business_date).filter((d): d is string => d !== null));
  return composeBranches(dates.size === 1 ? [...dates][0]! : null, cards);
}

// ---- ⚠️ 07 v0.9.13 FB-O1 (05 FB-9): "For the year" — Sent to {AUTHORITY} / System only per branch, one grouped read ----

const FiscalYearQuery = z.object({ year: z.string().regex(/^\d{4}$/) }).strict();

/** One statement: the visible days of the year (business dates 1 Jan … 31 Dec) per allowed branch. `days_without` =
 * days whose doc has no split (no authority, or an older hub): the panel shows "—" for a branch with any (never a guess). */
export const OWNER_FISCAL_YEAR_SQL = `
SELECT v.branch_id, COUNT(*)::int AS days, COUNT(*) FILTER (WHERE v.sent_gross_minor IS NULL)::int AS days_without,
       MAX(v.doc #>> '{sums,money,fiscal,authority}') AS authority,
       COALESCE(SUM(v.sent_gross_minor), 0)::float8 AS sent_gross_minor, COALESCE(SUM(v.sent_tax_minor), 0)::float8 AS sent_tax_minor,
       COALESCE(SUM(v.system_only_gross_minor), 0)::float8 AS system_only_gross_minor, COALESCE(SUM(v.system_only_tax_minor), 0)::float8 AS system_only_tax_minor,
       COALESCE(SUM(v.sent_later_gross_minor), 0)::float8 AS sent_later_gross_minor, COALESCE(SUM(v.sent_later_tax_minor), 0)::float8 AS sent_later_tax_minor
  FROM ${visibleOwnerDaysSql()} v
 WHERE v.business_date >= $3 AND v.business_date <= $4
 GROUP BY v.branch_id
 ORDER BY v.branch_id`;

export interface OwnerFiscalYearRow {
  branch_id: string;
  days: number;
  days_without: number;
  authority: string | null;
  sent_gross_minor: number;
  sent_tax_minor: number;
  system_only_gross_minor: number;
  system_only_tax_minor: number;
  sent_later_gross_minor: number;
  sent_later_tax_minor: number;
}

export interface OwnerFiscalYearLine {
  /** null when any day of the year has no split ("—"). Sent includes earlier days' bills sent later; System only is
   * what is still system only (a bill sent later leaves it). */
  sent: { gross_minor: number; tax_minor: number } | null;
  system_only: { gross_minor: number; tax_minor: number } | null;
}

export function fiscalYearLine(r: Pick<OwnerFiscalYearRow, 'days_without' | 'sent_gross_minor' | 'sent_tax_minor' | 'system_only_gross_minor' | 'system_only_tax_minor' | 'sent_later_gross_minor' | 'sent_later_tax_minor'>): OwnerFiscalYearLine {
  if (r.days_without > 0) return { sent: null, system_only: null };
  return {
    sent: { gross_minor: r.sent_gross_minor + r.sent_later_gross_minor, tax_minor: r.sent_tax_minor + r.sent_later_tax_minor },
    system_only: { gross_minor: r.system_only_gross_minor - r.sent_later_gross_minor, tax_minor: r.system_only_tax_minor - r.sent_later_tax_minor },
  };
}

export async function ownerFiscalYear(deps: OwnerReadDeps, tenant: TenantContext, year: string): Promise<unknown> {
  // Only the token's allowed branches are read ($2), as ownerBranches.
  const rows = await new TenantScopedRepository(tenant, deps.pool).query<OwnerFiscalYearRow>(OWNER_FISCAL_YEAR_SQL, [`${year}-01-01`, `${year}-12-31`]);
  const branches = rows.map((r) => ({ branch_id: r.branch_id, authority: r.authority, days: r.days, ...fiscalYearLine(r) }));
  const all = rows.length === 0 ? { sent: null, system_only: null } : fiscalYearLine(rows.reduce((a, r) => ({
    days_without: a.days_without + r.days_without,
    sent_gross_minor: a.sent_gross_minor + r.sent_gross_minor, sent_tax_minor: a.sent_tax_minor + r.sent_tax_minor,
    system_only_gross_minor: a.system_only_gross_minor + r.system_only_gross_minor, system_only_tax_minor: a.system_only_tax_minor + r.system_only_tax_minor,
    sent_later_gross_minor: a.sent_later_gross_minor + r.sent_later_gross_minor, sent_later_tax_minor: a.sent_later_tax_minor + r.sent_later_tax_minor,
  }), { days_without: 0, sent_gross_minor: 0, sent_tax_minor: 0, system_only_gross_minor: 0, system_only_tax_minor: 0, sent_later_gross_minor: 0, sent_later_tax_minor: 0 }));
  return { year, branches, all };
}

export function registerOwnerViewReads(app: FastifyInstance, deps: OwnerReadDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  routes.get('/v1/admin/owner-view/days', { config: { tenantScope: 'jwt' }, schema: { querystring: DaysQuery } }, async (request) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/owner-view/days');
    return { data: await ownerDays(deps, tenantOf(request.tenant), request.query.branch_id) };
  });
  routes.get('/v1/admin/owner-view/home', { config: { tenantScope: 'jwt' }, schema: { querystring: HomeQuery } }, async (request) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/owner-view/home');
    return { data: await ownerHome(deps, tenantOf(request.tenant), request.query.branch_id, request.query.business_day_id) };
  });
  routes.get('/v1/admin/owner-view/branches', { config: { tenantScope: 'jwt' }, schema: { querystring: BranchesQuery } }, async (request) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/owner-view/branches');
    return { data: await ownerBranches(deps, tenantOf(request.tenant), request.query.business_date, request.query.previous === 'true') };
  });
  // ⚠️ 07 v0.9.13 FB-O1: the year panel
  routes.get('/v1/admin/owner-view/fiscal-year', { config: { tenantScope: 'jwt' }, schema: { querystring: FiscalYearQuery } }, async (request) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/owner-view/fiscal-year');
    return { data: await ownerFiscalYear(deps, tenantOf(request.tenant), request.query.year) };
  });
  for (const part of ['sales', 'leaks'] as const) {
    routes.get(`/v1/admin/owner-view/${part}`, { config: { tenantScope: 'jwt' }, schema: { querystring: RangeQuery } }, async (request) => {
      deps.testHooks?.handlerStart?.(`GET /v1/admin/owner-view/${part}`);
      return { data: await ownerRange(deps, tenantOf(request.tenant), request.query, part) };
    });
  }
}
