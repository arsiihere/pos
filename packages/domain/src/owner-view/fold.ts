import type { ReportDocInput } from '../billing/docs.js';
import type { OwnerDayFormsPart } from '../forms/index.js';
import {
  DISCOUNT_CODE_PATTERN,
  ID_KEY_PATTERN,
  OWNER_DAY_SCHEMA_VERSION,
  OWNER_EVIDENCE_MAX,
  OWNER_HOURS_MAX,
  REASON_CODE_PATTERN,
  type OwnerDay,
  type OwnerDeliveries,
  type OwnerBuying,
  type OwnerPurchases,
  type OwnerStock,
  type OwnerEvidence,
  type OwnerItem,
  type OwnerItemsMeta,
  type OwnerQr,
  type OwnerLeak,
  type OwnerShift,
  type OwnerShortage,
  type OwnerVoidEvidence,
} from './types.js';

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

/** Read 3: one of the session's invoices (sale or credit). */
export interface OwnerInvoiceRow {
  series: 'sale' | 'credit';
  bill_id: string;
  issued_at: number;
  total_minor: number;
  /** 12 v1.6 (QA) R3-02: delivery counts in Sales, Bills and the hours, in no order-type row (07 facts deferred, 12-Q42). */
  order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery';
  /** A return's credit whose money has not gone back yet (the X leaves it out). */
  unrefunded: boolean;
  /** v0.9.8 Q-21: a sale a reopen credit of this session undid (05's report counts no bill for it); absent = false. */
  undone?: boolean;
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
  /** Read 3. */
  invoices: readonly OwnerInvoiceRow[];
  /** §3.3 (R3, G-5): Food cost's day rows (reads 5–8 through 08 `foodCostDayFrom`), as the doc carries them. */
  items: readonly OwnerItem[];
  /** Q07-1, Q07-9: Food cost's coverage + revenue and the units not yet charged (the hub works them out with items). */
  items_meta?: OwnerItemsMeta;
  /** 02q X-10a */
  qr?: OwnerQr;
  /** ⚠️ 08 v1.4.9 E6-3: the newest session's deliveries; absent on any other. */
  deliveries?: OwnerDeliveries;
  /** ⚠️ 15 v0.3 O-37 */
  purchases?: OwnerPurchases;
  buying?: OwnerBuying;
  stock?: OwnerStock;
  /** ⚠️ 16 v0.2 K-7: the day's closed sheet; null = none. */
  shortage?: OwnerShortage | null;
  /** ⚠️ 17 v0.4 C-33: the forms of the day; null = none used, absent = could not be built. */
  forms?: OwnerDayFormsPart | null;
  /** Read 9: the session's audit rows of the 5 leak actions (C-3; owner G-6: not order_cancelled, nor item_removed before any print; v0.9.6 Q-5), oldest first. */
  audit: readonly OwnerAuditRow[];
  /** Read 11: the session's waste lines, valued by the hub. */
  waste: readonly OwnerWasteRow[];
  /** Read 12: what the §7.5 label templates need, by bill, order and seating id. */
  labels: { bills: Readonly<Record<string, OwnerLabelFacts>>; orders: Readonly<Record<string, OwnerLabelFacts>>; seatings: Readonly<Record<string, OwnerLabelFacts>> };
  /** Open session only (null when closed): what `live` is made of (§3.5, §5.3, A6, G-11). */
  live: OwnerLiveInputs | null;
}

/** An open bill of the X (05 `open_bill_rows`), already without its identifier, customer name and phone (C-8). */
export interface OwnerOpenBillInput {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  opened_at: number;
  due_minor: number;
}

export interface OwnerLiveInputs {
  open_bills: readonly OwnerOpenBillInput[];
  /** The billing setting the X flags open bills by; compose compares with `now` (C-9). */
  flag_minutes: number;
  /** The X's `deskReport.unverified` count and value; `oldest_at` from read 12's MIN(bill_payments.added_at). */
  to_verify: { count: number; value_minor: number; oldest_at: number | null };
  /** null = the branch has no fiscal adapter (QA1 MINOR). */
  fiscal: { pending: number; acked: number; rejected: number } | null;
}

/** Read 9: one audit row (`audit_entries` columns, the payload's codes, the line's price and item; C-3, N-5). */
export interface OwnerAuditRow {
  seq: number;
  action: 'item_voided' | 'item_removed' | 'line_comped' | 'comp_removed' | 'bill_items_returned' | 'unpaid_handover_approved';
  actor_staff_id: string | null;
  approver_staff_id: string | null;
  order_id: string | null;
  table_id: string | null;
  /** The row's subject (a return's bill). */
  subject_id: string | null;
  amount_minor: number | null;
  recorded_at: number;
  reason_code: string | null;
  comp_category: string | null;
  consumed_by_kind: string | null;
  refund_minor: number | null;
  units: number | null;
  value_minor: number | null;
  order_item_id: string | null;
  unit_price_minor: number | null;
  /** The line's item, or a deal header's deal (its name is in names.items). */
  item_id: string | null;
  /** v0.9.8 Q07-76: a deal part folds into its header's row; absent on older inputs. */
  line_kind?: string | null;
  /** final kit Q07-100: the line's sale unit (`order_lines.sale_unit`); g / ml = weighed */
  sale_unit?: string | null;
  parent_order_item_id?: string | null;
  /** A void: a printed check showed the line before the void (`CHECK_SHOWED_BEFORE`, A2). */
  after_print: boolean;
}

/** Read 11: one waste line of the session (not reversed), its value in minor units; null when it froze no cost (cooked, G-7). */
export interface OwnerWasteRow {
  stock_item_id: string;
  reason_code: string;
  value_minor: number | null;
  actor_id: string;
}

/** Read 12: the facts of a bill's or an order's §7.5 label (never a plate, a name or a phone). */
export interface OwnerLabelFacts {
  order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery' | null;
  table_id: string | null;
  token: number | null;
  car_type: string | null;
}

const sb = () => ({ sales_minor: 0, bills: 0 });

/** The weekday (0 = Sunday) of a YYYY-MM-DD business date. */
export function weekdayOf(business_date: string): number {
  return new Date(`${business_date}T00:00:00Z`).getUTCDay();
}

/** §3.2: tax by class from the report's tax rows (one row per tax code and label, summed over profiles and classes). */
/** Q07-40: the report's tax lines 1:1, in its order (payment class, tax code, profile, rate, label). */
function taxesOf(report: ReportDocInput): OwnerDay['sums']['money']['taxes'] {
  return report.sales.taxes.map(({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }) => ({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }));
}

const HOUR = 3_600_000;

/**
 * §3.2 (A3): hourly buckets by clock hour of the business date — `h = floor((t − day0) / 1 h)`, day0 = local midnight
 * of `business_date` = `Date.UTC(business_date) − utc_offset_ms`; past midnight keeps going (24, 25, …); h < 0 (a clock
 * change) counts in 0; from 36 on into `h_over`. Credits at their own time; an open session leaves out unrefunded
 * credits, as the X does, so Σ = Sales. A bill counts once, in the bucket (and order type) of its first sale invoice a
 * reopen did not undo (v0.9.8 Q-21: as 05's report counts bills).
 */
function timeline(i: OwnerInputs) {
  const day0 = Date.parse(`${i.session.business_date}T00:00:00Z`) - i.utc_offset_ms;
  const counted = i.invoices.filter((v) => i.session.closed || v.series === 'sale' || !v.unrefunded);
  const hours: Array<{ sales_minor: number; bills: number }> = [];
  const h_over = sb();
  const order_type = { dine_in: sb(), takeaway: sb(), parking: sb(), delivery: sb() }; // ⚠️ D-2 (owner 2026-12-21): + delivery
  const seen = new Set<string>();
  const sorted = [...counted].sort((a, b) => a.issued_at - b.issued_at);
  for (const v of sorted) {
    const h = Math.max(0, Math.floor((v.issued_at - day0) / HOUR));
    const cell = h < OWNER_HOURS_MAX ? (hours[h] ??= sb()) : h_over;
    const signed = v.series === 'sale' ? v.total_minor : -v.total_minor;
    const kind = order_type[v.order_type];
    cell.sales_minor += signed;
    kind.sales_minor += signed;
    if (v.series === 'sale' && v.undone !== true && !seen.has(v.bill_id)) {
      seen.add(v.bill_id);
      cell.bills += 1;
      kind.bills += 1;
    }
  }
  for (let h = 0; h < hours.length; h += 1) hours[h] ??= sb();
  const unrefunded = i.session.closed ? 0 : i.invoices.filter((v) => v.series === 'credit' && v.unrefunded).reduce((n, v) => n + v.total_minor, 0);
  return { hours, h_over, order_type, unrefunded };
}

// ------------------------------------------------------------------------------------------------ §3.4 leakage

/** One attributed rupee row of a kind: its splits and, when it has a ref, its evidence row. */
interface Attributed {
  value_minor: number;
  requester_id: string | null;
  approver_id: string | null;
  reason_code: string | null;
  evidence: (OwnerEvidence & { after_print?: boolean }) | null;
}

const key = (k: string | null | undefined, pattern: RegExp = ID_KEY_PATTERN): string | null => (typeof k === 'string' && k !== '__proto__' && pattern.test(k) ? k : null);
const add = (rec: Record<string, number>, k: string | null, v: number): void => {
  if (k !== null) rec[k] = (rec[k] ?? 0) + v;
};

/**
 * A kind from its value, count and rows: requester / approver / reason splits over the rows; "Other"
 * (`unattributed_minor`) = the value no row attributes; the newest 50 evidence rows (newest first).
 */
function leakOf(value_minor: number, count: number, rows: readonly Attributed[], reason: RegExp = REASON_CODE_PATTERN, byReason?: Record<string, number>) {
  const by_requester: Record<string, number> = {};
  const by_approver: Record<string, number> = {};
  const by_reason: Record<string, number> = {};
  let attributed = 0;
  for (const r of rows) {
    attributed += r.value_minor;
    add(by_requester, key(r.requester_id), r.value_minor);
    add(by_approver, key(r.approver_id), r.value_minor);
    if (byReason === undefined) add(by_reason, key(r.reason_code, reason), r.value_minor);
  }
  for (const [k, v] of Object.entries(byReason ?? {})) add(by_reason, key(k, reason), v);
  const evidence = rows
    .map((r) => r.evidence)
    .filter((e): e is NonNullable<Attributed['evidence']> => e !== null)
    .sort((a, b) => b.at - a.at)
    .slice(0, OWNER_EVIDENCE_MAX);
  return { leak: { value_minor, count, by_requester, by_approver, by_reason, unattributed_minor: value_minor - attributed } satisfies OwnerLeak, evidence };
}

/** §7.5 label templates only: `Table <name>`, `#<token>`, `Parking <car_type>`, `<item> × <units>`, `<staff> shift`. */
function labeller(i: OwnerInputs) {
  const n = i.names;
  const place = (f: OwnerLabelFacts | undefined, table_id: string | null = null): string => {
    const table = f?.table_id ?? table_id;
    if (f?.order_type === 'takeaway') return `#${f.token ?? '—'}`;
    if (f?.order_type === 'parking') return `Parking ${f.car_type?.toUpperCase() ?? '—'}`; // Q07-36: "Parking SEDAN"
    if (f?.order_type === 'delivery') return `D${f.token ?? '—'}`; // 12 v1.6 (QA) R3-02: the D-token (12 K-1 identifier)
    return `Table ${(table === null ? undefined : n.tables[table]) ?? '—'}`;
  };
  return {
    seating: (id: string) => place(i.labels.seatings[id]),
    bill: (id: string | null | undefined) => place(id == null ? undefined : i.labels.bills[id]),
    order: (id: string | null, table_id: string | null) => place(id === null ? undefined : i.labels.orders[id], table_id),
    // final kit Q07-100: a weighed line (sale unit g / ml) has no count to show (kg deferred, §12.3, Q07-23)
    line: (item_id: string | null, units: number | null, sale_unit?: string | null) =>
      `${(item_id === null ? undefined : n.items[item_id]) ?? '—'}${sale_unit === 'g' || sale_unit === 'ml' ? ' · weighed' : ` × ${units ?? '—'}`}`,
    shift: (staff_id: string) => `${n.staff[staff_id] ?? '—'} shift`,
  };
}

const refOf = (prefix: string, id: string | null | undefined): string | null => (typeof id === 'string' && /^[0-9A-Za-z_-]{1,64}$/.test(id) ? `${prefix}:${id}` : null);

function leaksOf(i: OwnerInputs) {
  const r = i.report;
  const label = labeller(i);
  const ev = (at: number | undefined, ref: string | null, lbl: string, a: Omit<Attributed, 'evidence'>) =>
    at === undefined || ref === null ? null : { at, ref, label: lbl, value_minor: a.value_minor, requester_id: key(a.requester_id), approver_id: key(a.approver_id), reason_code: a.reason_code };
  const att = (a: Omit<Attributed, 'evidence'>, evidence: (a: Omit<Attributed, 'evidence'>) => Attributed['evidence']): Attributed => ({ ...a, evidence: evidence(a) });
  const rows = (action: OwnerAuditRow['action']) => i.audit.filter((a) => a.action === action);

  // discount: the report's value and count; splits and evidence from its entries (05 patch)
  const discount = leakOf(
    r.sales.discounts.value_minor,
    r.sales.discounts.count,
    r.sales.discounts.entries.map((e) => att({ value_minor: e.value_minor, requester_id: e.requester_staff_id, approver_id: e.approver_staff_id, reason_code: key(e.reason_code, DISCOUNT_CODE_PATTERN) }, (a) => ev(e.at, refOf('bill', e.bill_id), label.bill(e.bill_id), a))),
    DISCOUNT_CODE_PATTERN,
  );

  // comp (A5): comps − removals; a comp_removed cancels the newest earlier line_comped of its line
  const comped = rows('line_comped');
  const cancelled = new Set<OwnerAuditRow>();
  for (const x of rows('comp_removed')) {
    const hit = comped.filter((c) => c.order_item_id === x.order_item_id && c.seq < x.seq && !cancelled.has(c)).at(-1);
    if (hit !== undefined) cancelled.add(hit);
  }
  const compRows = comped.filter((c) => !cancelled.has(c));
  const comp = leakOf(
    r.comps.value_minor - r.comps.removals.value_minor,
    compRows.length,
    compRows.map((c) => att({ value_minor: c.amount_minor ?? c.value_minor ?? 0, requester_id: c.actor_staff_id, approver_id: c.approver_staff_id, reason_code: key(c.comp_category, REASON_CODE_PATTERN) }, (a) => ev(c.recorded_at, refOf('line', c.order_item_id), label.line(c.item_id, c.units, c.sale_unit), a))),
  );

  // reopen: the report's entries (05 patch)
  const reopen = leakOf(
    r.reopens.value_minor,
    r.reopens.count,
    r.reopens.entries.map((e) => att({ value_minor: e.value_minor ?? 0, requester_id: e.requester_staff_id, approver_id: e.approver_staff_id, reason_code: key(e.reason_code, REASON_CODE_PATTERN) }, (a) => ev(e.at, refOf('bill', e.bill_id), label.bill(e.bill_id), a))),
  );

  // return: credits − reopens; reasons from returns_by_reason (no reopen credit in it); people from bill_items_returned
  const byReason = Object.fromEntries(Object.entries(r.returns_by_reason ?? {}).map(([k, v]) => [k, v.value_minor]));
  const returned = rows('bill_items_returned');
  const ret = leakOf(
    r.credits.value_minor - r.reopens.value_minor,
    Object.values(r.returns_by_reason ?? {}).reduce((n, v) => n + v.count, 0),
    returned.map((x) => att({ value_minor: x.amount_minor ?? 0, requester_id: x.actor_staff_id, approver_id: x.approver_staff_id, reason_code: key(x.reason_code, REASON_CODE_PATTERN) }, (a) => ev(x.recorded_at, refOf('bill', x.subject_id), label.bill(x.subject_id), a))),
    REASON_CODE_PATTERN,
    byReason,
  );

  // void (D-1: not on the day report): refund, else units × unit price; A2 after-print over all voids. v0.9.6 Q-5: a
  // removal after a printed check showed the line is a void too (read 9 sends only those, after_print true)
  // v0.9.8 Q07-76, v0.9.9 Q-22: a deal part's row folds into a row of its deal (the newest at or before it, else the
  // first after it), whatever the order or action (02b writes a command's lines in first-touch order, so a part listed
  // before its deal comes first; a part voided before the deal is removed is another action). A deal is ONE row with
  // the deal's name and its whole value and counts once; a part with no row of its deal stays its own
  const acts = [...rows('item_voided'), ...rows('item_removed')].sort((a, b) => a.seq - b.seq).map((v) => ({ v, value: v.refund_minor ?? (v.units ?? 0) * (v.unit_price_minor ?? 0) }));
  const voided = acts.filter((x) => x.v.line_kind !== 'deal_part' || !acts.some((h) => h.v.line_kind !== 'deal_part' && h.v.order_item_id === x.v.parent_order_item_id));
  for (const part of acts) {
    if (part.v.line_kind !== 'deal_part') continue;
    const heads = voided.filter((h) => h.v.line_kind !== 'deal_part' && h.v.order_item_id === part.v.parent_order_item_id);
    const head = heads.filter((h) => h.v.seq <= part.v.seq).at(-1) ?? heads[0];
    if (head !== undefined) head.value += part.value;
  }
  const voidRows = voided.map(({ v, value }) =>
    att({ value_minor: value, requester_id: v.actor_staff_id, approver_id: v.approver_staff_id, reason_code: key(v.reason_code, REASON_CODE_PATTERN) }, (a) => {
      const e = ev(v.recorded_at, refOf('line', v.order_item_id), label.line(v.item_id, v.units, v.sale_unit), a);
      return e === null ? null : { ...e, after_print: v.after_print };
    }),
  );
  const total = voided.reduce((n, x) => n + x.value, 0);
  const vd = leakOf(total, voided.length, voidRows);
  const printed = voided.filter((x) => x.v.after_print);
  const voidLeak = { ...vd.leak, after_print_count: printed.length, after_print_minor: printed.reduce((n, x) => n + x.value, 0) };

  // unpaid handover: the approved due
  const handed = rows('unpaid_handover_approved');
  const unpaid = leakOf(
    handed.reduce((n, x) => n + (x.amount_minor ?? 0), 0),
    handed.length,
    handed.map((x) => att({ value_minor: x.amount_minor ?? 0, requester_id: x.actor_staff_id, approver_id: x.approver_staff_id, reason_code: null }, (a) => ev(x.recorded_at, refOf('order', x.order_id), label.order(x.order_id, x.table_id), a))),
  );

  // cash short: Σ negative variance of the report's shifts; not received by shift (+ after close)
  const shiftAt = (sh: ReportDocInput['shifts'][number]) => sh.closed_at ?? sh.opened_at ?? i.session.opened_at;
  const short = r.shifts.filter((sh) => (sh.variance_minor ?? 0) < 0);
  const cash_short = leakOf(
    short.reduce((n, sh) => n - (sh.variance_minor ?? 0), 0),
    short.length,
    short.map((sh) => att({ value_minor: -(sh.variance_minor ?? 0), requester_id: sh.staff_id, approver_id: null, reason_code: key(sh.reason_code, REASON_CODE_PATTERN) }, (a) => ev(shiftAt(sh), refOf('shift', sh.shift_id), label.shift(sh.staff_id), a))),
  );
  const nrRows: Attributed[] = [];
  for (const sh of r.shifts) {
    // ⚠️ Changed by 12r v0.10 (07 v0.9.17 row O-2): what was taken off the cashier after her shift closed (a minus line) names
    // her no more; the loss itself stays in the kind's value, unattributed
    const standing = (sh.not_received_minor ?? 0) + (sh.after_close ?? []).reduce((n, ac) => n + Math.min(0, ac.amount_minor), 0);
    if (standing > 0) nrRows.push(att({ value_minor: standing, requester_id: sh.staff_id, approver_id: null, reason_code: null }, (a) => ev(shiftAt(sh), refOf('shift', sh.shift_id), label.shift(sh.staff_id), a)));
    for (const ac of sh.after_close ?? []) if (ac.amount_minor > 0) nrRows.push({ value_minor: ac.amount_minor, requester_id: sh.staff_id, approver_id: ac.by_staff_id ?? null, reason_code: null, evidence: null });
  }
  const not_received = leakOf(r.not_received?.amount_minor ?? 0, r.not_received?.count ?? 0, nrRows);

  // waste: read 11's values, by reason (and stock item, in sums.waste)
  // waste (G-7): raw lines carry their frozen-cost value; cooked lines (null) are counted in waste.unvalued_count only
  const valued = valuedWaste(i.waste);
  const waste = leakOf(
    valued.reduce((n, w) => n + w.value_minor, 0),
    valued.length,
    valued.map((w) => ({ value_minor: w.value_minor, requester_id: w.actor_id, approver_id: null, reason_code: key(w.reason_code, REASON_CODE_PATTERN), evidence: null })),
  );

  const leaks = { discount: discount.leak, comp: comp.leak, reopen: reopen.leak, return: ret.leak, void: voidLeak, unpaid_handover: unpaid.leak, cash_short: cash_short.leak, not_received: not_received.leak, waste: waste.leak };
  const strip = (e: Attributed['evidence'] & object): OwnerEvidence => {
    const { after_print: _a, ...rest } = e;
    void _a;
    return rest;
  };
  const evidence = {
    discount: discount.evidence.map(strip),
    comp: comp.evidence.map(strip),
    reopen: reopen.evidence.map(strip),
    return: ret.evidence.map(strip),
    void: vd.evidence as OwnerVoidEvidence[],
    unpaid_handover: unpaid.evidence.map(strip),
    cash_short: cash_short.evidence.map(strip),
    not_received: not_received.evidence.map(strip),
    waste: waste.evidence.map(strip),
  };
  return { leaks, evidence };
}

/** §3.5: per shift from the report's shifts (05 patch `shift_id`, `reason_code`); a shift without an id (an older Z) is left out. */
function shiftsOf(r: ReportDocInput): OwnerShift[] {
  return r.shifts.flatMap((sh) =>
    sh.shift_id === undefined
      ? []
      : [
          {
            shift_id: sh.shift_id,
            staff_id: sh.staff_id,
            opened_at: sh.opened_at ?? null,
            closed_at: sh.closed_at ?? null,
            expected_minor: sh.expected_minor,
            counted_minor: sh.counted_minor,
            variance_minor: sh.variance_minor,
            state: sh.signoff_state,
            reason_code: key(sh.reason_code, REASON_CODE_PATTERN),
            not_received_minor: (sh.not_received_minor ?? 0) + (sh.after_close ?? []).reduce((n, a) => n + a.amount_minor, 0),
          },
        ],
  );
}

const valuedWaste = (rows: readonly OwnerWasteRow[]) => rows.filter((w): w is OwnerWasteRow & { value_minor: number } => w.value_minor !== null);

function wasteOf(rows: readonly OwnerWasteRow[]): OwnerDay['sums']['waste'] {
  const by_reason: Record<string, number> = {};
  const by_item: Record<string, number> = {};
  for (const w of valuedWaste(rows)) {
    add(by_reason, key(w.reason_code, REASON_CODE_PATTERN), w.value_minor);
    add(by_item, key(w.stock_item_id), w.value_minor);
  }
  const unvalued_count = rows.length - valuedWaste(rows).length;
  return unvalued_count > 0 ? { by_reason, by_item, unvalued_count } : { by_reason, by_item };
}

/** §5.3 (A6, C-8): `live` of the open session: open bills by ref (bill:, else order:, else seating:) with a template label. */
function liveOf(i: OwnerInputs): OwnerDay['live'] {
  const l = i.live;
  if (l === null) return null;
  const label = labeller(i);
  const open_bills = l.open_bills.flatMap((b) => {
    const ref = refOf('bill', b.bill_id) ?? refOf('order', b.order_id) ?? refOf('seating', b.seating_id);
    if (ref === null) return [];
    const lbl = b.bill_id !== null ? label.bill(b.bill_id) : b.order_id !== null ? label.order(b.order_id, null) : label.seating(b.seating_id!);
    return [{ kind: b.bill_id === null ? ('no_bill' as const) : ('bill' as const), ref, label: lbl, opened_at: b.opened_at, due_minor: b.due_minor }];
  });
  return { open_bills, flag_minutes: l.flag_minutes, to_verify: { ...l.to_verify }, fiscal: l.fiscal === null ? null : { ...l.fiscal } };
}

export function foldOwnerDay(i: OwnerInputs): OwnerDay {
  const { session: s, report: r } = i;
  const t = timeline(i);
  const { leaks, evidence } = leaksOf(i);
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
        unrefunded_credits_minor: t.unrefunded,
        bills: r.bills.count,
        bills_average_minor: r.bills.average_minor,
        taxes: taxesOf(r),
        hours: t.hours,
        h_over: t.h_over,
        order_type: t.order_type,
        // C-1, C-2: an array, net = in − out (in is already net of change)
        by_mode: r.payments_by_mode.map((m) => ({ mode_name: m.mode_name, net_minor: m.in_minor - m.out_minor })),
        // C-7: net per taker; v0.9.7 Q07-63: 05's amount_minor is already in − out (report.ts), taken as is
        takings: r.takings_by_taker.map((t) => ({ staff_id: t.staff_id, net_minor: t.amount_minor })),
        // ⚠️ 07 v0.9.13 FB-O1: the report's by_fiscal (05 FB-3) as is; no authority → absent
        ...(r.sales.by_fiscal === undefined
          ? {}
          : {
              fiscal: {
                authority: r.sales.by_fiscal.authority,
                sent_gross_minor: r.sales.by_fiscal.sent.gross_minor,
                sent_tax_minor: r.sales.by_fiscal.sent.tax_minor,
                system_only_gross_minor: r.sales.by_fiscal.system_only.gross_minor,
                system_only_tax_minor: r.sales.by_fiscal.system_only.tax_minor,
                sent_later_gross_minor: r.sales.by_fiscal.sent_later?.gross_minor ?? 0,
                sent_later_tax_minor: r.sales.by_fiscal.sent_later?.tax_minor ?? 0,
              },
            }),
      },
      items: [...i.items],
      ...(i.items_meta === undefined ? {} : { items_meta: { ...i.items_meta } }),
      ...(i.qr === undefined ? {} : { qr: { ...i.qr } }),
      leaks,
      evidence,
      cash: { shifts: shiftsOf(r) },
      waste: wasteOf(i.waste),
    },
    live: liveOf(i),
    ...(i.deliveries === undefined ? {} : { deliveries: i.deliveries }), // ⚠️ 08 v1.4.9 E6-3
    ...(i.purchases === undefined ? {} : { purchases: i.purchases }), // ⚠️ 15 v0.3 O-37
    ...(i.buying === undefined ? {} : { buying: i.buying }), // ⚠️ 15 v0.4 O-38
    ...(i.stock === undefined ? {} : { stock: i.stock }),
    ...(i.shortage === undefined ? {} : { shortage: i.shortage }), // ⚠️ 16 v0.2 K-7
    ...(i.forms === undefined ? {} : { forms: i.forms }), // ⚠️ 17 v0.4 C-33
  };
}
