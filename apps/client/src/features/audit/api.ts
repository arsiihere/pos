import { AUDIT_ACTIONS, type AuditEntry, type LineShare } from '@pos/domain';
import type { HubResult } from '../../api/hub-admin';

// 04 v1.0.4 §6.5 `GET /queries/audit-log` and §6.5b `GET /queries/audit-staff` (VU2): the shapes, the query string and
// the whole-body checks. The requests themselves are the staff api's `auditLog` / `auditStaff` (features/staff/api.ts,
// as `inbox()`), so they go through the shell's fetch and session handling; the screen reads them from `shell.api`.

/** §6.5 AuditEntryView: the stored row (`detail` as the `detail_json` text) plus the names joined at read. */
export type AuditEntryView = Omit<AuditEntry, 'detail'> & {
  detail_json: string;
  actor_name: string | null;
  approver_name: string | null;
  table_name: string | null;
  /** ⚠️ 05 v1.0.47 QA-12 (F17, additive): the device the act was recorded on, by name (absent on an older hub) */
  device_name?: string | null;
  /** ⚠️ 05 v1.0.47 QA-12 (F17, additive): a bill subject's identifier (DB-40 form), else null */
  bill_identifier?: string | null;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-29): a payment row's method (the mode's name); null elsewhere; absent = older hub */
  payment_mode_name?: string | null;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-21): a petty advance row's recipient (directory name); null elsewhere; absent = older hub */
  advance_staff_name?: string | null;
  /** ⚠️ 05 v1.0.81 QA21-31: a petty cash row's category name (its reason); null elsewhere */
  category_name?: string | null;
  /** ⚠️ 05 v1.0.61 QA8-3 (R8-3): an explained difference's typed note (hub audit-log, additive) */
  note_text?: string | null;
  /** ⚠️ 05 v1.0.68 QA11-4 (R11-4): a Not received mark made after its payment's shift closed (null elsewhere; absent = older hub) */
  after_close?: boolean | null;
  /** ⚠️ 05 v1.0.62 QA9-3 (R9-3): a sign-off row's difference — signed amount, reason code, note (null elsewhere; absent = older hub) */
  /** ⚠️ 05 v1.0.81 QA21-9: a void / removal / comp row's item (the order line's name); null elsewhere; absent = older hub */
  item_name?: string | null;
  /** ⚠️ 05 v1.0.94 D7G-1: a line row's sale unit and weight (g / ml; null for a piece line); null elsewhere; absent = older hub */
  item_qty?: { sale_unit: string | null; quantity: number | null } | null;
  /** ⚠️ 05 v1.0.94 D7G-2: an `item_removed` row is "Removed after check bill"; null elsewhere; absent = older hub */
  after_check?: boolean | null;
  /** ⚠️ 05 v1.0.84 QA22-13: a return row's items — name (null = line not found) and units; null elsewhere; absent = older hub */
  /** ⚠️ 05 v1.0.91 QA26-9: + share — the receipt's share of each line (equal / amount split); null / absent = whole */
  return_items?: ReadonlyArray<{ name: string | null; units: number; share?: LineShare; /** ⚠️ 05 v1.0.94 D7G-1 */ sale_unit?: string | null; quantity?: number | null }> | null;
  /** 24 v0.3 T-11: a take-back's dishes, when and to whom they were given out; null elsewhere; absent = older hub */
  taken_back?: ReadonlyArray<{ name: string; units: number; sale_unit: string | null; quantity: number | null; given_at: number; given_to: string | null }> | null;
  /** ⚠️ 12r v0.12 DP-12 (QA R-35): who carries a payment that was not received (a door payment's answer), whether that answer still stands, and what is owed back to the rider on a charge taken off; null elsewhere; absent = older hub */
  carried_by?: { charge: 'cashier' | 'rider' | 'restaurant'; name: string | null } | null;
  stands?: boolean | null;
  owed_back_minor?: number | null;
  difference?: { variance_minor: number | null; reason_code: string | null; note_text: string | null; /** ⚠️ 05 v1.0.65 QA10-18 */ counted_at?: number | null } | null;
};

/** §6.5b row. */
export interface AuditStaffRow {
  staff_id: string;
  display_name: string;
  in_directory: boolean;
}

/** The query: `[from, to)` Unix ms (whole hub days, ≤ 31 days), staff as actor or approver, actions ⊆ AUDIT_ACTIONS. */
export interface AuditQuery {
  from: number;
  to: number;
  staff_id: string | null;
  /** empty = every action (no `action` parameter) */
  actions: readonly string[];
}

export interface AuditPage {
  entries: AuditEntryView[];
  next_cursor: string | null;
}

/** What the audit screen and its export need from the staff api (`StaffApi` has both). */
export interface AuditApi {
  auditLog(q: AuditQuery, cursor: string | null, limit?: number): Promise<HubResult<AuditPage>>;
  auditStaff(): Promise<HubResult<AuditStaffRow[]>>;
  /** ⚠️ 05 v1.0.81 QA21-19: `GET /queries/business-day` — the default date is the business day (absent = an older shell) */
  businessDay?(): Promise<HubResult<{ day: BusinessDayWindow | null }>>;
}

/** ⚠️ 05 v1.0.81 QA21-19: the open business day, else the last closed one (05 `business-day`) */
export interface BusinessDayWindow {
  business_date: string;
  opened_at: number;
  closed_at: number | null;
  /** ⚠️ 05 v1.0.83 QA21-F2b: the previous business day's close, opening and date (absent / null = none or an older hub) */
  prev_closed_at?: number | null;
  prev_opened_at?: number | null;
  prev_business_date?: string | null;
  /** ⚠️ 05 v1.0.84 QA22-9: the previous business day's close (its BusinessDayClosed) — Previous business day ends here */
  prev_day_closed_at?: number | null;
  /** ⚠️ 05 v1.0.84 QA22-8: this day's report number once closed, and the previous day's (absent = an older hub) */
  z_no?: number | null;
  prev_z_no?: number | null;
}

/** The query string of §6.5 (the hub's Zod: digits only, a de-duplicated comma list). */
export function auditLogPath(q: AuditQuery, cursor: string | null, limit?: number): string {
  const params = new URLSearchParams({ from: String(q.from), to: String(q.to) });
  if (q.staff_id !== null) params.set('staff_id', q.staff_id);
  const known: readonly string[] = AUDIT_ACTIONS;
  const actions = [...new Set(q.actions)].filter((a) => known.includes(a));
  if (actions.length > 0) params.set('action', actions.join(','));
  if (cursor !== null) params.set('cursor', cursor);
  if (limit !== undefined) params.set('limit', String(limit));
  return `/queries/audit-log?${params.toString()}`;
}

type Check<T> = { safeParse(v: unknown): { success: true; data: T } | { success: false } };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrOrNull = (v: unknown) => v === null || typeof v === 'string';
const isNumOrNull = (v: unknown) => v === null || typeof v === 'number';

function isEntry(v: unknown): v is AuditEntryView {
  return (
    isObj(v) &&
    typeof v['seq'] === 'number' &&
    typeof v['recorded_at'] === 'number' &&
    typeof v['action'] === 'string' &&
    typeof v['detail_json'] === 'string' &&
    ['actor_staff_id', 'approver_staff_id', 'actor_name', 'approver_name', 'table_code', 'table_name', 'reason', 'outcome', 'method'].every((k) => isStrOrNull(v[k])) &&
    isNumOrNull(v['amount_minor'])
  );
}

/** §6.5 reply, the whole body: `{ data: { entries }, meta: { next_cursor } }`. */
export const AuditLogResponse: Check<{ data: { entries: AuditEntryView[] }; meta: { next_cursor: string | null } }> = {
  safeParse(v) {
    const data = isObj(v) ? v['data'] : null;
    const meta = isObj(v) ? v['meta'] : null;
    const entries = isObj(data) ? data['entries'] : null;
    const next = isObj(meta) ? meta['next_cursor'] : undefined;
    if (!Array.isArray(entries) || !entries.every(isEntry) || !isStrOrNull(next)) return { success: false };
    return { success: true, data: { data: { entries }, meta: { next_cursor: next as string | null } } };
  },
};

/** §6.5b reply, the whole body: `{ data: { staff } }`. */
export const AuditStaffResponse: Check<{ data: { staff: AuditStaffRow[] } }> = {
  safeParse(v) {
    const data = isObj(v) ? v['data'] : null;
    const staff = isObj(data) ? data['staff'] : null;
    const ok =
      Array.isArray(staff) && staff.every((s) => isObj(s) && typeof s['staff_id'] === 'string' && typeof s['display_name'] === 'string' && typeof s['in_directory'] === 'boolean');
    return ok ? { success: true, data: { data: { staff: staff as AuditStaffRow[] } } } : { success: false };
  },
};
