import { DomainError, type OwnerDayFormsPart } from '@pos/domain';
import type { FormDayData, FormDaysData } from '@pos/events';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import { OWNER_SYNC_SQL, type OwnerReadDeps, type SyncRow } from '../owner-view/reads.js';
import { visibleOwnerDaysSql } from '../owner-view/visibility.js';
import { assertBranchAllowed } from '../restaurant/service.js';

// 17 v0.4 §6, C-30 to C-35: what the staff filled. The list reads counts only; one day is read whole when it is opened.

/** C-32 */
const DATES = 14;

/** Every visible day of the branch with its place; the document itself is opened only by the outer SELECT. */
const PLACED_SQL = `
  SELECT v.business_day_id, v.business_date, v.open_seq, v.earlier_hub, v.as_of, v.doc,
         DENSE_RANK() OVER (ORDER BY v.business_date DESC)::int AS date_rank,
         ROW_NUMBER() OVER (ORDER BY v.business_date DESC, v.open_seq DESC) = 1 AS newest,
         ROW_NUMBER() OVER (PARTITION BY v.business_date ORDER BY v.open_seq)::int AS session_no,
         COUNT(*) OVER (PARTITION BY v.business_date)::int AS sessions
    FROM ${visibleOwnerDaysSql('$3')} v`;
const HEAD_SQL = `d.business_day_id, d.business_date, d.earlier_hub, d.newest, d.session_no, d.sessions, d.as_of::float8 AS as_of,
       (d.doc #>> '{meta,closed}')::boolean AS closed, d.doc ? 'forms' AS known`;

/** `known`: the hub of that day knows the key; its value null = no form was used. */
const DAYS_SQL = `
SELECT ${HEAD_SQL}, d.doc #> '{forms,counts}' AS counts, COALESCE((d.doc #>> '{forms,left_out}')::int, 0) AS left_out,
       COALESCE(jsonb_path_exists(d.doc -> 'forms', '$.forms[*] ? (@.when != "any")'), false) AS shared
  FROM (${PLACED_SQL}) d
 WHERE d.date_rank <= ${DATES}
 ORDER BY d.business_date DESC, d.open_seq DESC`;

const DAY_SQL = `
SELECT ${HEAD_SQL}, d.doc -> 'forms' AS forms, d.doc #> '{meta,names,staff}' AS names
  FROM (${PLACED_SQL}) d
 WHERE d.business_day_id = $4`;

interface Head {
  business_day_id: string;
  business_date: string;
  earlier_hub: boolean;
  newest: boolean;
  session_no: number;
  sessions: number;
  /** when the hub built the document */
  as_of: number;
  closed: boolean;
  known: boolean;
}
const headOf = (d: Head) => ({
  business_day_id: d.business_day_id,
  business_date: d.business_date,
  session_no: d.sessions > 1 ? d.session_no : null,
  state: d.closed ? ('closed' as const) : ('open' as const),
});

/** §6, t-34: the time of the answers of this day, never the last push of anything. The open day's is what the cloud holds of it (07 Q07-51). */
async function timeOf(repo: TenantScopedRepository, branchId: string, d: Head | undefined): Promise<{ as_of: number | null; utc_offset_ms: number | null }> {
  const [row] = await repo.query<SyncRow>(OWNER_SYNC_SQL(true), [branchId]);
  const open = d !== undefined && row?.open_business_day_id === d.business_day_id ? row.open_as_of : null;
  return { as_of: open ?? d?.as_of ?? null, utc_offset_ms: row?.utc_offset_ms ?? null };
}

/** 2 statements, whatever the number of days and forms. */
export async function readFormDays(deps: OwnerReadDeps, tenant: TenantContext, branchId: string): Promise<FormDaysData> {
  assertBranchAllowed(tenant, branchId); // C2, before any statement
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const rows = await repo.query<Head & { counts: OwnerDayFormsPart['counts'] | null; left_out: number; shared: boolean }>(DAYS_SQL, [branchId]);
  return {
    ...(await timeOf(repo, branchId, rows[0])),
    days: rows.map((d) => ({ ...headOf(d), forms: !d.known ? 'unknown' : d.counts === null ? 'none' : 'known', counts: d.counts, shared: d.shared, left_out: d.left_out })),
  };
}

/** 2 statements. Only a visible day of this branch, else 404. */
export async function readFormDay(deps: OwnerReadDeps, tenant: TenantContext, branchId: string, id: string): Promise<FormDayData> {
  assertBranchAllowed(tenant, branchId);
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const [d] = await repo.query<Head & { forms: OwnerDayFormsPart | null; names: Record<string, string> }>(DAY_SQL, [branchId, id]);
  if (d === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: id });
  // C-13, C-33: closing until the next day is started; a day of a hub that was replaced can no longer be filled
  const last = d.newest && !d.earlier_hub;
  return {
    ...headOf(d),
    ...(await timeOf(repo, branchId, d)),
    can_fill: { opening: last && !d.closed, closing: last },
    ...(d.known ? { forms: d.forms } : {}),
    names: d.names,
  };
}
