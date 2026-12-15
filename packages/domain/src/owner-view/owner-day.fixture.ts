import { OWNER_LEAK_KINDS, type OwnerDay, type OwnerLeak, type OwnerLeakKind, type OwnerSalesBills } from './types.js';

// 07 v0.9.2 §5.3: hand-made OwnerDay docs for the merge / compose / rules tests (batch 3 does not wait for the fold).

export const HOUR = 3_600_000;
export const MIN = 60_000;
/** A +05:00 hub (T29). */
export const OFFSET = 5 * HOUR;

/** Local midnight of `date` on a +05:00 hub (§3.2 day0). */
export const day0 = (date: string): number => Date.parse(`${date}T00:00:00Z`) - OFFSET;
/** Hub-clock instant of local `hh:mm` on `date` (a +05:00 hub). */
export const at = (date: string, hh: number, mm = 0): number => day0(date) + hh * HOUR + mm * MIN;

export const sb = (sales_minor: number, bills: number): OwnerSalesBills => ({ sales_minor, bills });
export const emptyLeak = (): OwnerLeak => ({ value_minor: 0, count: 0, by_requester: {}, by_approver: {}, by_reason: {}, unattributed_minor: 0 });
const perKind = <T>(f: () => T) => Object.fromEntries(OWNER_LEAK_KINDS.map((k) => [k, f()])) as Record<OwnerLeakKind, T>;

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export interface DayOpts {
  date?: string;
  id?: string;
  seq?: number;
  closed?: boolean;
  /** Sales per local clock hour from midnight (index = hour). */
  hours?: number[];
  bills?: number;
  opened_at?: number;
}

/** One session doc; Sales = Σ hours. Closed unless `closed: false` (then `live` is an empty live block). */
export function dayDoc(o: DayOpts = {}): OwnerDay {
  const date = o.date ?? '2026-12-11';
  const hours = (o.hours ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000, 20_000]).map((s) => sb(s, s > 0 ? 1 : 0));
  const sales = hours.reduce((a, h) => a + h.sales_minor, 0);
  const bills = o.bills ?? hours.reduce((a, h) => a + h.bills, 0);
  const closed = o.closed ?? true;
  const id = o.id ?? `D${date.replaceAll('-', '')}`;
  return {
    schema_version: 1,
    meta: {
      branch_id: 'BR_1',
      business_day_id: id,
      business_date: date,
      weekday: weekdayOf(date),
      utc_offset_ms: OFFSET,
      open_seq: o.seq ?? Number(date.replaceAll('-', '')),
      opened_at: o.opened_at ?? at(date, 9),
      closed_at: closed ? at(date, 23) : null,
      closed,
      z_no: closed ? 1 : null,
      names: { staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} },
    },
    sums: {
      money: {
        sales_minor: sales,
        sale_tax_minor: 0,
        sale_service_charge_minor: 0,
        credits_minor: 0,
        unrefunded_credits_minor: 0,
        bills,
        bills_average_minor: bills === 0 ? 0 : Math.round(sales / bills),
        taxes: [],
        hours,
        h_over: sb(0, 0),
        order_type: { dine_in: sb(sales, bills), takeaway: sb(0, 0), parking: sb(0, 0) },
        by_mode: [{ mode_name: 'Cash', net_minor: sales }],
        takings: [],
      },
      items: [],
      leaks: perKind(emptyLeak),
      evidence: perKind((): OwnerDay['sums']['evidence']['discount'] => []),
      cash: { shifts: [] },
      waste: { by_reason: {}, by_item: {} },
    },
    live: closed
      ? null
      : { open_bills: [], flag_minutes: 45, to_verify: { count: 0, value_minor: 0, oldest_at: null }, fiscal: { pending: 0, acked: 0, rejected: 0 } },
  };
}
