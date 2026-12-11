import type { ReportDocInput } from '../billing/docs.js';
import { OWNER_DAY_SCHEMA_VERSION, OWNER_LEAK_KINDS, type OwnerDay, type OwnerLeak, type OwnerLeakKind } from './types.js';

// 07 v0.9.2 §3.1–§3.5: the pure fold of one day session's reads into its OwnerDay. Report-first (R4): every figure
// the 05 report holds comes from the report (the Z when closed, the X when open); the other reads add only what the
// report lacks. Browser-safe, no I/O; the hub's `readOwnerInputs` (apps/hub/src/owner-view/inputs.ts) gathers the input.

/** §3.1: the session's bounds (read 1). */
export interface OwnerSessionBounds {
  business_day_id: string;
  business_date: string;
  open_seq: number;
  /** Exclusive; null while it is the newest session. */
  end_seq: number | null;
  opened_at: number;
  closed: boolean;
  closed_at: number | null;
  z_no: number | null;
}

export interface OwnerInputs {
  branch_id: string;
  /** A3: `hubTime(clock).utc_offset_ms` at build. */
  utc_offset_ms: number;
  session: OwnerSessionBounds;
  /** R2 / R4: the session's report: the stored Z (read 2) or the live X (2′). */
  report: ReportDocInput;
  /** Configured names (current config) + `staff_names` (read 13). */
  names: OwnerDay['meta']['names'];
}

const emptyLeak = (): OwnerLeak => ({ value_minor: 0, count: 0, by_requester: {}, by_approver: {}, by_reason: {}, unattributed_minor: 0 });
const perKind = <T>(f: () => T) => Object.fromEntries(OWNER_LEAK_KINDS.map((k) => [k, f()])) as Record<OwnerLeakKind, T>;
const sb = () => ({ sales_minor: 0, bills: 0 });

/** The weekday (0 = Sunday) of a YYYY-MM-DD business date. */
export function weekdayOf(business_date: string): number {
  return new Date(`${business_date}T00:00:00Z`).getUTCDay();
}

/** §3.2: tax by class from the report's tax rows (one row per tax code and label, summed over profiles and classes). */
function taxesOf(report: ReportDocInput): OwnerDay['sums']['money']['taxes'] {
  const by = new Map<string, { class: string; label: string; tax_minor: number }>();
  for (const t of report.sales.taxes) {
    const k = `${t.tax_code}\u0000${t.label}`;
    const row = by.get(k) ?? { class: t.tax_code, label: t.label, tax_minor: 0 };
    row.tax_minor += t.tax_minor;
    by.set(k, row);
  }
  return [...by.values()];
}

export function foldOwnerDay(i: OwnerInputs): OwnerDay {
  const { session: s, report: r } = i;
  return {
    schema_version: OWNER_DAY_SCHEMA_VERSION as 1,
    meta: {
      branch_id: i.branch_id,
      business_day_id: s.business_day_id,
      business_date: s.business_date,
      weekday: weekdayOf(s.business_date),
      utc_offset_ms: i.utc_offset_ms,
      open_seq: s.open_seq,
      opened_at: s.opened_at,
      closed_at: s.closed_at,
      closed: s.closed,
      z_no: s.z_no,
      names: i.names,
    },
    sums: {
      money: {
        sales_minor: r.net_after_credits_minor, // R2
        sale_tax_minor: r.sales.taxes.reduce((n, t) => n + t.tax_minor, 0),
        sale_service_charge_minor: r.sales.service_charge_minor,
        credits_minor: r.credits.value_minor,
        unrefunded_credits_minor: 0,
        bills: r.bills.count,
        bills_average_minor: r.bills.average_minor,
        taxes: taxesOf(r),
        hours: [],
        h_over: sb(),
        order_type: { dine_in: sb(), takeaway: sb(), parking: sb() },
        // C-1, C-2: an array, net = in − out (in is already net of change)
        by_mode: r.payments_by_mode.map((m) => ({ mode_name: m.mode_name, net_minor: m.in_minor - m.out_minor })),
        // C-7: net per taker
        takings: r.takings_by_taker.map((t) => ({ staff_id: t.staff_id, net_minor: t.amount_minor - (t.out_minor ?? 0) })),
      },
      items: [],
      leaks: perKind(emptyLeak),
      evidence: perKind(() => []),
      cash: { shifts: [] },
      waste: { by_reason: {}, by_item: {} },
    },
    live: null,
  };
}
