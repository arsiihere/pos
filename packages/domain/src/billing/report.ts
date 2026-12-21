import { VOID_DISPOSITIONS } from '../voids.js';
import type { ReportDocInput } from './docs.js';
import type { FISCAL_ROW_STATES, INVOICE_SERIES, PAYMENT_CLASSES } from './types.js';

// 05 §6.26, B26, §3.13; §11 task 26a (plan PL-2: before task 25, whose day-close appender calls it, §6.25).
// The one pure X / Z builder: the hub passes the rows of its ≤ 6 (Z) / ≤ 8 (X) statements, 06 / 07 the same facts
// from synced events. No IO, no clock (issued_at is given), integer minor units only. The result is 4a's
// `ReportDocInput` (staff ids only, H16-5; `mode_name` / `category_name` embedded, G-9).
// Every output list is sorted by its key, so a rebuild from seq 0 gives the identical report whatever the row order (#66).

type PaymentClass = (typeof PAYMENT_CLASSES)[number];

export interface ReportInvoiceTax {
  tax_code: string;
  label: string;
  tax_profile_id: string;
  payment_class: PaymentClass;
  rate_bp: number;
  tax_minor: number;
}

/** One invoice issued in the report's day (`invoices_day`, both series) with its `invoice_taxes` rows. */
export interface ReportInvoice {
  invoice_id: string;
  series: (typeof INVOICE_SERIES)[number];
  bill_id: string;
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  rounding_minor: number;
  total_minor: number;
  taxes: readonly ReportInvoiceTax[];
  fiscal_state: (typeof FISCAL_ROW_STATES)[number];
  /** Sale invoices with `discount_minor > 0`: the bill's discount (reason, requester, approver from the audit fold). */
  discount: {
    reason_code: string;
    requester_staff_id: string;
    approver_staff_id: string | null;
    /** ⚠️ 05 v1.0.79 QA18-8: the decision (its DiscountApplied event) — the parts of a split bill share it, so the
     *  discount counts once; absent → one decision per invoice */
    decision_id?: string | null;
    /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): when the discount was decided (its DiscountApplied recorded_at) */
    at?: number;
  } | null;
  /** Credit invoices: the reopen's `reason_code` (BillReopened). */
  credit_reason_code: string | null;
  /**
   * ⚠️ 05 v1.0.48 QB-6 (R2-6): a credit invoice's original (`invoices.ref_invoice_id`); absent / null on a sale or an
   * older caller. A sale invoice a reopen's credit of the day names leaves the bills count and the average.
   */
  ref_invoice_id?: string | null;
  /**
   * ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2): Σ this invoice's delivery-charge lines (the branch's charge
   * item), after discount; absent / 0 = none (R29 additive). Out of "Gross" / "Net sales (items)", its own line.
   */
  delivery_charge_minor?: number;
  /**
   * ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): a return's credit note — the approver of its return
   * (`bill_returns.approver_staff_id`); absent / null = not a return's (a reopen's, a sale). R29 additive.
   */
  return_approver_staff_id?: string | null;
}

export interface ReportShiftRow {
  shift_id: string;
  staff_id: string;
  float_minor: number;
  expected_cash_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39: the shift's wallet money marked Not received — its own line, never in expected cash (absent = 0, R29) */
  not_received_minor?: number;
  counted_minor: number | null;
  variance_minor: number | null;
  count_skipped: boolean;
  variance_state: 'pending' | 'approved' | 'disputed' | null;
  /** ⚠️ 05 v1.0.57 P8 (R6-10): wallet payments marked Not received after the shift closed — its own lines, each with its
   *  own sign-off; the shift's figures never include them (absent = none) */
  /** ⚠️ 05 v1.0.59 QA7-1 (R7-1): the manager who marked it is the sign-off (`by_staff_id`); no request, no sign-off state */
  after_close?: ReadonlyArray<{ mode_name: string; amount_minor: number; by_staff_id: string }>;
  /** ⚠️ 05 v1.0.62 QA9-20 (R9-20): when the shift opened and closed (null = still open) — two shifts of one person are told
   *  apart by them (absent on an older caller, R29) */
  opened_at?: number;
  closed_at?: number | null;
  /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): the counter's latest ShiftDifferenceExplained reason (null / absent: none) */
  reason_code?: string | null;
}

/** ⚠️ 05 v1.0.68 QA11-6 (R11-6): the bills carried in / out — how many, and the money they still owe. */
export interface ReportForwardBills {
  count: number;
  amount_minor: number;
}

/** A live payment on a split that is not closed (at the day's open = brought forward; at issue = carried forward). */
export interface ReportForwardPayment {
  mode_id: string;
  mode_name: string;
  /** The staff of the payment's shift. */
  shift_staff_id: string;
  direction: 'in' | 'out';
  amount_minor: number;
}

export interface ReportInput {
  kind: 'x' | 'z';
  z_no: number | null;
  business_date: string;
  issued_at: number;
  currency_code: string;
  /**
   * ⚠️ 05 v1.0.61 QA8-2 (R8-2): the whole currency unit in minor units (10^exponent) — the average bill is rounded half
   * up to it, so no derived amount leaves the hub with paise. Absent = 1 (the minor unit; older callers, fixtures).
   */
  unit_minor?: number;
  invoices: readonly ReportInvoice[];
  /**
   * ⚠️ Changed by 05 v1.0.101 (row FB-3): the authority adapter key the split is printed for — the branch's when its
   * adapter ≠ none (after `switched_at`), else a sent invoice's snapshot key on that day. Absent = no split (older callers).
   */
  fiscal_authority?: string;
  /**
   * ⚠️ Changed by 05 v1.0.101 (row FB-10 Reports, FB-3): the day's `InvoiceFiscalizedLater` of invoices issued on an
   * earlier business day (that day's Z already printed) — the sending day's third line "Sent later (earlier days)".
   * Read only with `fiscal_authority`. Absent or empty = no line.
   */
  fiscal_sent_later?: ReadonlyArray<{ gross_minor: number; tax_minor: number }>;
  /** `shift_takings` rows of the day's shifts, with the mode name joined. */
  takings: ReadonlyArray<{ mode_id: string; mode_name: string; taken_by_staff_id: string; in_minor: number; out_minor: number; change_minor: number }>;
  /** 02b `LineComped` of the day. */
  comps: ReadonlyArray<{ value_minor: number }>;
  /** 02b `LineCompRemoved` of the day. */
  comp_removals: ReadonlyArray<{ comp_minor: number }>;
  /** 04 `ItemVoided` of the day. */
  /** ⚠️ 05 v1.0.103 D-19: `return_void` = a return's return-void (its alert is a `bill_returns` row's): out of `voids` */
  voids: ReadonlyArray<{ disposition: string | null; units: number; refund_minor?: number | undefined; comp_voided_minor?: number | undefined; return_void?: boolean | undefined }>;
  /** ⚠️ 05 v1.0.73 QA15-17: the day's held rounds removed at pay (HeldLinesRemoved, audit `held_removed`, 05 v1.0.72 QA14-12) under Comps, voids, reopens; absent when none (R29 additive) */
  held_removed?: ReadonlyArray<{ amount_minor: number }>;
  /**
   * `BillReopened` of the day with the credit invoices it issued (in `invoices`). `reopen_id` = the BillReopened
   * event's id (the caller supplies it; it is only echoed in a warning).
   */
  /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): + `at`, the reopen's audit `recorded_at` (absent: an older caller) */
  reopens: ReadonlyArray<{ reopen_id: string; requester_staff_id: string; approver_staff_id: string | null; credit_invoice_ids: readonly string[]; at?: number }>;
  /** `BillClosedEmpty` of the day with the totals of its credit invoices; ⚠️ 05 v1.0.80 QA19-21: and the return that
   * leaves its bill returned in full, with the bill's return credits (once per bill). */
  full_refunds: ReadonlyArray<{ bill_id: string; credit_totals_minor: readonly number[] }>;
  /** Petty-cash entries on the day's shifts, with the category name joined (⚠️ 05 v1.0.41 DB-9: drops too, kind `drop`). */
  petty: ReadonlyArray<{ category_name: string; kind: string; amount_minor: number }>;
  /** Advances not settled at issue (any day). */
  open_advances: ReadonlyArray<{ staff_id: string; amount_minor: number; at: number }>;
  /** The day's shifts. */
  shifts: readonly ReportShiftRow[];
  /** `shift_signoffs` of the day, any shift date. */
  /** ⚠️ 05 v1.0.62 QA9-3 (R9-3): + the counter's reason code (absent / null: none, an older caller) */
  variance_signoffs: ReadonlyArray<{ shift_date: string; staff_id: string; variance_minor: number; outcome: string; approver_staff_id: string | null; signed_at: number; reason_code?: string | null }>;
  /** Shifts of any date with `variance_state = 'pending'` at issue. */
  pending_signoffs: ReadonlyArray<{ shift_date: string; staff_id: string; variance_minor: number; reason_code?: string | null }>;
  /** X only (ignored for a Z). */
  open_bills: ReadonlyArray<{ identifier: string; open_minutes: number }>;
  open_bill_flag_minutes: number;
  /** ⚠️ 05 v1.0.68 QA11-6 (R11-6; additive): + each carried bill's money (open-bills' due; absent = an older caller) */
  carried_over: ReadonlyArray<{ label: string; carried_in: boolean; amount_minor?: number }>;
  /** ⚠️ 05 v1.0.68 QA11-6 (R11-6): the previous Z's `carried_bills` (absent: none, or a Z issued before v1.0.68) */
  brought_bills?: ReportForwardBills;
  brought_forward: readonly ReportForwardPayment[];
  carried_forward: readonly ReportForwardPayment[];
}

// ---------------------------------------------------------------------------------------------------- helpers

function int(v: number, what: string): number {
  if (!Number.isSafeInteger(v)) throw new RangeError(`buildReport: ${what} is not an integer amount: ${v}`);
  return v;
}

function sum(values: Iterable<number>, what: string): number {
  let s = 0;
  for (const v of values) s += int(v, what);
  return int(s, what);
}

/** Plain code-unit order (never locale), so the order is the same on every machine. */
function cmp(a: readonly (string | number)[], b: readonly (string | number)[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return a.length - b.length;
}

/** A sorted copy (rows are never mutated); the key is total, so equal keys are equal rows. */
function sortBy<R>(rows: readonly R[], key: (r: R) => readonly (string | number)[]): R[] {
  return [...rows].sort((a, b) => cmp(key(a), key(b)));
}

/** Groups rows by a key tuple, folds each group, returns the groups sorted by key. */
function groupBy<R, A>(
  rows: Iterable<R>,
  key: (r: R) => readonly (string | number)[],
  init: () => A,
  add: (acc: A, r: R) => void,
): Array<{ key: readonly (string | number)[]; acc: A }> {
  const map = new Map<string, { key: readonly (string | number)[]; acc: A }>();
  for (const r of rows) {
    const k = key(r);
    const id = JSON.stringify(k);
    let g = map.get(id);
    if (g === undefined) {
      g = { key: k, acc: init() };
      map.set(id, g);
    }
    add(g.acc, r);
  }
  return [...map.values()].sort((a, b) => cmp(a.key, b.key));
}

/** Non-negative numerator / positive divisor, rounded half up, exact (BigInt). */
function divHalfUp(n: number, d: number): number {
  const N = BigInt(n);
  const D = BigInt(d);
  const q = (2n * N + D) / (2n * D);
  return Number(q);
}

const SIGNOFF_LABEL = { pending: 'pending sign-off', approved: 'approved', disputed: 'disputed' } as const;

// --------------------------------------------------------------------------------------------------- builder

/** 05 v1.0.23 R-84: a reopen naming a credit invoice that is not among the day's credits (ids only, no text). */
export interface ReportWarning {
  code: 'reopen_credit_missing';
  reopen_id: string;
  credit_invoice_id: string;
}

export interface BuildReportOptions {
  warn?: (w: ReportWarning) => void;
}

function forwardBills<K extends 'brought_bills' | 'carried_bills'>(key: K, rows: readonly ReportForwardBills[]): Partial<Record<K, ReportForwardBills>> {
  const count = rows.reduce((a, r) => a + r.count, 0);
  if (count === 0) return {};
  return { [key]: { count, amount_minor: int(rows.reduce((a, r) => a + r.amount_minor, 0), 'carried bills') } } as Partial<Record<K, ReportForwardBills>>;
}

/**
 * ⚠️ 12 v1.6 (QA 2026-12-21, owner D-16 → R3-13): Σ the delivery-charge lines of the input's credit invoices (DZ-7's
 * `delivery_charge_minor` on a credit note: a reopen's carries the charge line, a whole-bill return's too, a food-only
 * return's none). The X adds it as `credits.delivery_charge_minor` so Today so far's "Delivery charges" is net, next to
 * "Sales after returns" (a reopened bill's charge once, a refunded one out). Not in the Z (`ZReportIssued` unchanged).
 */
export function creditDeliveryChargeMinor(input: Pick<ReportInput, 'invoices'>): number {
  return sum(input.invoices.filter((i) => i.series === 'credit').map((i) => i.delivery_charge_minor ?? 0), 'delivery_charge_minor');
}

export function buildReport(input: ReportInput, opts?: BuildReportOptions): ReportDocInput {
  const sales = input.invoices.filter((i) => i.series === 'sale');
  const credits = input.invoices.filter((i) => i.series === 'credit');

  // 05 v1.0.22 R-83 (1): every `sales` line (gross, discount, service charge, taxes, rounding, total) is over
  // sale-series invoices only; credits reduce the Z total separately (net_after_credits = Σ sale − Σ credit).
  // ⚠️ 05 DZ-7 (owner D-4 2026-12-21, 12 v1.6 R-2): the delivery charges are their own line, never item sales — Gross
  // and "Net sales (items)" are the items only, so Gross + Discounts = Net and Net + Delivery charges + service charge +
  // tax + rounding = Total still hold (the charge line takes no discount, BL-1; an after-discount figure keeps both true)
  const deliveryCharge = sum(sales.map((i) => i.delivery_charge_minor ?? 0), 'delivery_charge_minor');
  const gross = int(sum(sales.map((i) => i.subtotal_minor), 'subtotal_minor') - deliveryCharge, 'gross');
  const salesTotal = sum(sales.map((i) => i.total_minor), 'total_minor');

  // 05 v1.0.22 R-83 (3): discounts from the sale invoices' `discount_minor`; method `approval` when the discount has an
  // approver, else `direct`. ⚠️ 05 v1.0.79 QA18-8: counted once per DECISION (the bill's DiscountApplied), never per
  // split part — one 10 % on T6 split in two is one discount of Rs 272 (count, by reason, By person), not 2 × Rs 136.
  const discounted = sales.filter((i) => int(i.discount_minor, 'discount_minor') > 0);
  const discountValue = sum(discounted.map((i) => i.discount_minor), 'discount_minor');
  const discountOf = (i: ReportInvoice) => {
    if (i.discount === null) throw new Error(`buildReport: sale invoice ${i.invoice_id} has a discount but no discount record`);
    return i.discount;
  };
  const decisions = new Map<string, { first: string; bill_id: string; d: NonNullable<ReportInvoice['discount']>; value_minor: number }>();
  for (const i of [...discounted].sort((a, b) => cmp([a.invoice_id], [b.invoice_id]))) {
    const d = discountOf(i);
    const k = d.decision_id != null ? `${i.bill_id}\u0000${d.decision_id}` : `\u0001${i.invoice_id}`;
    const x = decisions.get(k);
    if (x === undefined) decisions.set(k, { first: i.invoice_id, bill_id: i.bill_id, d, value_minor: i.discount_minor });
    else x.value_minor += i.discount_minor;
  }
  const oneEach = [...decisions.values()];
  const discountByReason = groupBy(
    oneEach,
    (x) => [x.d.reason_code],
    () => ({ count: 0, value_minor: 0 }),
    (a, x) => {
      a.count += 1;
      a.value_minor += x.value_minor;
    },
  ).map((g) => ({ reason_code: String(g.key[0]), count: g.acc.count, value_minor: g.acc.value_minor }));
  const discountEntries = oneEach.map(({ d, bill_id, value_minor }) => ({
    requester_staff_id: d.requester_staff_id,
    approver_staff_id: d.approver_staff_id,
    method: d.approver_staff_id !== null ? 'approval' : 'direct', // 05 v1.0.22 R-83 (3)
    value_minor,
    // ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): the reason, the bill and (when the caller has it) the time
    reason_code: d.reason_code,
    bill_id,
    ...(d.at === undefined ? {} : { at: d.at }),
  }));

  // §6.26 (J-2): one line per `invoice_taxes` key (tax code, profile, class). 05 v1.0.22 R-83 (2): a key that
  // carries two rate_bp or label values in the day is split into one row per (key, rate, label), never merged.
  const taxes = groupBy(
    sales.flatMap((i) => i.taxes),
    (t) => [t.payment_class, t.tax_code, t.tax_profile_id, t.rate_bp, t.label],
    () => ({ tax_minor: 0 }),
    (a, t) => {
      a.tax_minor += int(t.tax_minor, 'tax_minor');
    },
  ).map((g) => ({
    tax_code: String(g.key[1]),
    label: String(g.key[4]),
    tax_profile_id: String(g.key[2]),
    payment_class: g.key[0] as PaymentClass,
    rate_bp: Number(g.key[3]),
    tax_minor: int(g.acc.tax_minor, 'tax_minor'),
  }));

  const creditValue = sum(credits.map((i) => i.total_minor), 'total_minor');
  const creditByReason = groupBy(
    credits,
    (i) => [i.credit_reason_code ?? ''],
    () => ({ count: 0, value_minor: 0 }),
    (a, i) => {
      a.count += 1;
      a.value_minor += i.total_minor;
    },
  ).map((g) => ({ reason_code: String(g.key[0]), count: g.acc.count, value_minor: g.acc.value_minor }));

  // Payments by mode (in, out, change) and takings by taker (Q10: in − out).
  const paymentsByMode = groupBy(
    input.takings,
    (t) => [t.mode_name, t.mode_id],
    () => ({ in_minor: 0, out_minor: 0, change_minor: 0 }),
    (a, t) => {
      a.in_minor += int(t.in_minor, 'in_minor');
      a.out_minor += int(t.out_minor, 'out_minor');
      a.change_minor += int(t.change_minor, 'change_minor');
    },
  ).map((g) => ({ mode_name: String(g.key[0]), ...g.acc }));
  const takingsByTaker = groupBy(
    input.takings,
    (t) => [t.taken_by_staff_id],
    () => ({ amount_minor: 0, out_minor: 0 }),
    (a, t) => {
      a.amount_minor += t.in_minor - t.out_minor;
      a.out_minor += t.out_minor;
    },
    // ⚠️ 05 v1.0.71 QA13-20: the net stays; the cash a taker paid out (a give-back from their drawer) is named too, so
    // the paper shows it on its own line, never netted silently. Absent when 0 (additive).
  ).map((g) => ({ staff_id: String(g.key[0]), amount_minor: int(g.acc.amount_minor, 'takings'), ...(g.acc.out_minor > 0 ? { out_minor: int(g.acc.out_minor, 'takings out') } : {}) }));

  // 05 v1.0.22 R-83 (4): voids by disposition (04 G-8, from ItemVoided), counted in units; a void without
  // `refund_minor` is worth 0. Order: 04's VOID_DISPOSITIONS, then no disposition (null) last.
  const dispositionRank = (d: string | null) => {
    const i = d === null ? -1 : (VOID_DISPOSITIONS as readonly string[]).indexOf(d);
    return d === null ? VOID_DISPOSITIONS.length + 1 : i === -1 ? VOID_DISPOSITIONS.length : i;
  };
  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): a return's return-voids are not voids — the return is on its own
  // Returns line (its comp given up stays in Voided comps)
  const voids = groupBy(
    input.voids.filter((v) => v.return_void !== true),
    (v) => [dispositionRank(v.disposition), v.disposition ?? ''],
    () => ({ disposition: null as string | null, count: 0, value_minor: 0 }),
    (a, v) => {
      a.disposition = v.disposition;
      a.count += int(v.units, 'units');
      a.value_minor += int(v.refund_minor ?? 0, 'refund_minor'); // 05 v1.0.22 R-83 (4)
    },
  ).map((g) => g.acc);

  // 05 v1.0.22 R-83 (7): a reopen's value = Σ the totals of the credit invoices it issued (in the same day).
  // 05 v1.0.23 R-84: a reopen naming a credit that is not a credit invoice of the day is skipped whole (not in
  // count, value or entries) and reported through `opts.warn` once per missing id, so a day close is never blocked.
  // The callback is the caller's; buildReport itself does no IO.
  const creditTotal = new Map(credits.map((c) => [c.invoice_id, c.total_minor]));
  const reopens = sortBy(input.reopens, (r) => [r.requester_staff_id, r.approver_staff_id ?? '', ...r.credit_invoice_ids, r.reopen_id]).filter(
    (r) => {
      const missing = r.credit_invoice_ids.filter((id) => !creditTotal.has(id));
      for (const id of missing) opts?.warn?.({ code: 'reopen_credit_missing', reopen_id: r.reopen_id, credit_invoice_id: id });
      return missing.length === 0;
    },
  );
  const reopenValue = sum(
    reopens.flatMap((r) => r.credit_invoice_ids.map((id) => creditTotal.get(id)!)),
    'reopen value',
  );
  // ⚠️ 07 v0.9.1 §4.3 rows 4, 5 (05 patch, owner Y-4; R29 additive): each counted reopen's bill, reason and value from its
  // own credit invoices; the day's other credits (returns) by their ItemsReturned reason, so Σ returns_by_reason =
  // credits − reopens and a reopen and a return are each counted once.
  const creditById = new Map(credits.map((c) => [c.invoice_id, c]));
  const reopenAttribution = (r: (typeof reopens)[number]) => {
    const first = r.credit_invoice_ids.length === 0 ? undefined : creditById.get(r.credit_invoice_ids[0]!);
    if (first === undefined) return {};
    return {
      ...(first.credit_reason_code == null ? {} : { reason_code: first.credit_reason_code }),
      value_minor: sum(r.credit_invoice_ids.map((id) => creditTotal.get(id)!), 'reopen entry value'),
      bill_id: first.bill_id,
    };
  };
  const countedReopenCredits = new Set(reopens.flatMap((r) => r.credit_invoice_ids));
  const returnsByReason: Record<string, { count: number; value_minor: number }> = Object.create(null) as Record<string, { count: number; value_minor: number }>;
  for (const c of credits) {
    if (countedReopenCredits.has(c.invoice_id)) continue;
    const key = c.credit_reason_code ?? '';
    const acc = (returnsByReason[key] ??= { count: 0, value_minor: 0 });
    acc.count += 1;
    acc.value_minor = int(acc.value_minor + c.total_minor, 'returns_by_reason');
  }

  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the Returns line — the counted return credit notes (one return = one
  // credit note), Σ their totals, by approver (ids, sorted); absent when none
  const returnCredits = credits.filter((c) => c.return_approver_staff_id != null);
  const returns =
    returnCredits.length === 0
      ? undefined
      : {
          count: returnCredits.length,
          value_minor: sum(returnCredits.map((c) => c.total_minor), 'returns'),
          approvers: groupBy(
            returnCredits,
            (c) => [c.return_approver_staff_id!],
            () => ({ count: 0, value_minor: 0 }),
            (a, c) => {
              a.count += 1;
              a.value_minor = int(a.value_minor + c.total_minor, 'returns approver');
            },
          ).map((g) => ({ approver_staff_id: String(g.key[0]), ...g.acc })),
        };

  // 05 v1.0.22 R-83 (6): bills = distinct bills of the day's sale invoices; average = sales total / count,
  // rounded half up. 05 v1.0.22 R-83 (6), integrator call: a day with no bills has average 0 (no division by zero).
  // 05 v1.0.23 R-84 (reading 4 kept): a bill with at least one sale invoice in the day counts, even if it later
  // closed empty that day; §3.10's "not in bills count / average" applies only to bills with no sale invoice that day.
  // ⚠️ 05 v1.0.48 QB-6 (R2-6, R2-14): a sale invoice a reopen of the day credited whole (its credit names it in
  // `ref_invoice_id`; a corrections reopen — ⚠️ 05 v1.0.50 S5: never a "Not received", which no longer reopens) is no longer a paid bill — the bill is open again: it leaves
  // the count and the average until a new sale invoice closes it. A return's partial credit is not a reopen's.
  const reopenCredits = new Set(input.reopens.flatMap((r) => r.credit_invoice_ids));
  const undone = new Set(credits.filter((c) => reopenCredits.has(c.invoice_id) && c.ref_invoice_id != null).map((c) => c.ref_invoice_id as string));
  const paidSales = sales.filter((i) => !undone.has(i.invoice_id));
  const billCount = new Set(paidSales.map((i) => i.bill_id)).size;
  // ⚠️ 05 v1.0.50 QD-12 (R2-17 regression): the average is net of the day's return credits on those bills (a credit not a
  // reopen's, naming a paid sale invoice): Σ paid sales − Σ their returns, ÷ the bills (the count stays)
  const paidIds = new Set(paidSales.map((i) => i.invoice_id));
  const returned = credits.filter((c) => !reopenCredits.has(c.invoice_id) && c.ref_invoice_id != null && paidIds.has(c.ref_invoice_id));
  // ⚠️ 05 v1.0.61 QA8-2 (R8-2): in whole currency units (half up)
  const unit = input.unit_minor ?? 1;
  // ⚠️ 05 v1.0.84 QA22-12 (lead ruling 11 Dec; supersedes v1.0.72's QA14 NIT, which left a bill refunded in full — and
  // so a Rs 0 bill — out of the average only): the count and the average use ONE set, every paid bill of the day
  const average =
    billCount <= 0
      ? 0
      : divHalfUp(sum(paidSales.map((i) => i.total_minor), 'total_minor') - sum(returned.map((c) => c.total_minor), 'total_minor'), billCount * unit) * unit;

  // Shifts (B23). 05 v1.0.22 R-83 (8): the X hides expected (and so variance) for every shift not counted,
  // a skipped one too; the Z shows expected for every shift, a skipped one included.
  const shifts = sortBy(input.shifts, (s) => [s.staff_id, s.shift_id]).map((s) => {
    const hide = input.kind === 'x' && s.counted_minor === null; // 05 v1.0.22 R-83 (8)
    return {
      shift_id: s.shift_id, // ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive)
      staff_id: s.staff_id,
      float_minor: int(s.float_minor, 'float_minor'),
      expected_minor: hide ? null : int(s.expected_cash_minor, 'expected_cash_minor'),
      counted_minor: s.counted_minor === null ? null : int(s.counted_minor, 'counted_minor'),
      variance_minor: hide || s.variance_minor === null ? null : int(s.variance_minor, 'variance_minor'),
      // ⚠️ 05 v1.0.54 R5-39: the wallet not received, its own line (only when there is some; an older report has none)
      ...((s.not_received_minor ?? 0) > 0 ? { not_received_minor: int(s.not_received_minor!, 'not_received_minor') } : {}),
      skipped: s.count_skipped,
      signoff_state: s.variance_state === null ? null : SIGNOFF_LABEL[s.variance_state],
      // ⚠️ 05 v1.0.62 QA9-20 (R9-20): the shift's times (only when the caller has them, R29)
      ...(s.opened_at === undefined ? {} : { opened_at: s.opened_at, closed_at: s.closed_at ?? null }),
      // ⚠️ 05 v1.0.57 P8 (R6-10): the After close lines, their own sign-off each
      ...((s.after_close ?? []).length > 0
        ? { after_close: s.after_close!.map((a) => ({ mode_name: a.mode_name, amount_minor: int(a.amount_minor, 'after_close.amount_minor'), signoff_state: null, by_staff_id: a.by_staff_id })) }
        : {}),
      // ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): the counter's reason, only when there is one
      ...(s.reason_code == null ? {} : { reason_code: s.reason_code }),
    };
  });

  // 05 v1.0.22 R-83 (5): brought / carried forward lines by (mode, the payment's shift staff), in − out.
  const forward = (rows: readonly ReportForwardPayment[]) =>
    groupBy(
      rows,
      (p) => [p.mode_name, p.mode_id, p.shift_staff_id],
      () => ({ amount_minor: 0 }),
      (a, p) => {
        a.amount_minor += p.direction === 'in' ? int(p.amount_minor, 'amount_minor') : -int(p.amount_minor, 'amount_minor');
      },
    ).map((g) => ({ mode_name: String(g.key[0]), staff_id: String(g.key[2]), amount_minor: int(g.acc.amount_minor, 'forward') }));

  // ⚠️ Changed by 05 v1.0.101 (row FB-3): sent = the outbox row is not `not_required` (fiscalized at close or sent
  // later the same day, FB-10); a credit nets against the kind of its own row (H6-8: it follows its original)
  const kind = () => ({ invoice_count: 0, gross_minor: 0, tax_minor: 0 });
  const sent = kind();
  const systemOnly = kind();
  for (const i of input.invoices) {
    const k = i.fiscal_state === 'not_required' ? systemOnly : sent;
    const sign = i.series === 'credit' ? -1 : 1;
    if (i.series === 'sale') k.invoice_count += 1;
    k.gross_minor += sign * int(i.total_minor, 'total_minor');
    k.tax_minor += sign * i.taxes.reduce((a, t) => a + int(t.tax_minor, 'tax_minor'), 0);
  }
  // the caller names the authority (FB-3: the day close does when the adapter ≠ none or a day's invoice was sent, from
  // that invoice's snapshot); not named → no split, the X / Z byte-identical to v1.0.100
  // ⚠️ 05 v1.0.101 FB-10 (Reports): an earlier day's invoice sent today — its own day's Z stays as it was (history)
  const later = input.fiscal_sent_later ?? [];
  const sentLater =
    later.length === 0
      ? {}
      : {
          sent_later: {
            invoice_count: later.length,
            gross_minor: later.reduce((a, l) => a + int(l.gross_minor, 'sent_later.gross_minor'), 0),
            tax_minor: later.reduce((a, l) => a + int(l.tax_minor, 'sent_later.tax_minor'), 0),
          },
        };
  const byFiscal = input.fiscal_authority === undefined ? {} : { by_fiscal: { authority: input.fiscal_authority.toUpperCase(), sent, system_only: systemOnly, ...sentLater } };

  const fiscal = { pending: 0, acked: 0, rejected: 0, not_required: 0 };
  for (const i of input.invoices) fiscal[i.fiscal_state] += 1;

  return {
    kind: input.kind,
    z_no: input.z_no,
    business_date: input.business_date,
    issued_at: input.issued_at,
    currency_code: input.currency_code,
    sales: {
      invoice_count: sales.length,
      gross_minor: gross,
      discounts: { count: oneEach.length, value_minor: discountValue, by_reason: discountByReason, entries: discountEntries },
      service_charge_minor: sum(sales.map((i) => i.service_charge_minor), 'service_charge_minor'),
      net_minor: int(gross - discountValue, 'net'), // §3.1: Net = Σ line bases − discount (⚠️ DZ-7: the item lines)
      ...(deliveryCharge === 0 ? {} : { delivery_charge_minor: deliveryCharge }), // ⚠️ 05 DZ-7: absent when none (R29)
      taxes,
      rounding_minor: sum(sales.map((i) => i.rounding_minor), 'rounding_minor'), // §6.26 (§25): its own line
      total_minor: salesTotal,
      ...byFiscal,
    },
    credits: { count: credits.length, value_minor: creditValue, by_reason: creditByReason },
    net_after_credits_minor: int(salesTotal - creditValue, 'net_after_credits'), // B26: Z = Σ sale − Σ credit
    payments_by_mode: paymentsByMode,
    comps: {
      value_minor: sum(input.comps.map((c) => c.value_minor), 'comp value_minor'),
      voided_minor: sum(input.voids.map((v) => v.comp_voided_minor ?? 0), 'comp_voided_minor'),
      removals: { count: input.comp_removals.length, value_minor: sum(input.comp_removals.map((c) => c.comp_minor), 'comp_minor') },
    },
    voids,
    ...((input.held_removed ?? []).length === 0 ? {} : { held_removed: { count: input.held_removed!.length, value_minor: sum(input.held_removed!.map((h) => h.amount_minor), 'held removed') } }),
    reopens: {
      count: reopens.length,
      value_minor: reopenValue,
      entries: reopens.map((r) => ({
        requester_staff_id: r.requester_staff_id,
        approver_staff_id: r.approver_staff_id,
        ...(r.at === undefined ? {} : { at: r.at }), // ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive)
        ...reopenAttribution(r), // ⚠️ 07 v0.9.1 §4.3 row 4
      })),
    },
    // ⚠️ 07 v0.9.1 §4.3 row 5 (05 patch, Y-4; R29 additive): absent when the day has no return credit
    ...(Object.keys(returnsByReason).length === 0 ? {} : { returns_by_reason: { ...returnsByReason } }),
    ...(returns === undefined ? {} : { returns }), // ⚠️ 05 v1.0.103 D-19 (R29 additive)
    // ⚠️ 05 v1.0.41 DB-9 (owner R7): a drop to the safe is not an expense — its own "Cash to safe" line, never a petty row
    petty_cash: groupBy(
      input.petty.filter((p) => p.kind !== 'drop'),
      (p) => [p.category_name, p.kind],
      () => ({ amount_minor: 0 }),
      (a, p) => {
        a.amount_minor += int(p.amount_minor, 'petty amount_minor');
      },
    ).map((g) => ({ category_name: String(g.key[0]), kind: String(g.key[1]), amount_minor: g.acc.amount_minor })),
    cash_to_safe: {
      count: input.petty.filter((p) => p.kind === 'drop').length,
      amount_minor: sum(input.petty.filter((p) => p.kind === 'drop').map((p) => p.amount_minor), 'drop amount_minor'),
    },
    open_advances: sortBy(input.open_advances, (a) => [a.staff_id, a.at, a.amount_minor]).map((a) => ({
      staff_id: a.staff_id,
      amount_minor: int(a.amount_minor, 'advance amount_minor'),
      age_minutes: Math.max(0, Math.floor((input.issued_at - a.at) / 60_000)), // 05 v1.0.22 R-83 (7): floored
    })),
    shifts,
    variance_signoffs: sortBy(input.variance_signoffs, (v) => [v.shift_date, v.staff_id, v.signed_at, v.outcome, v.approver_staff_id ?? '', v.variance_minor]).map((v) => ({
      shift_date: v.shift_date,
      staff_id: v.staff_id,
      amount_minor: int(v.variance_minor, 'variance_minor'),
      outcome: v.outcome,
      approver_staff_id: v.approver_staff_id,
      at: v.signed_at,
      // ⚠️ 05 v1.0.62 QA9-3 (R9-3): the counter's reason (only when there is one; R29)
      ...(v.reason_code == null ? {} : { reason_code: v.reason_code }),
    })),
    pending_signoffs: sortBy(input.pending_signoffs, (p) => [p.shift_date, p.staff_id, p.variance_minor]).map((p) => ({
      shift_date: p.shift_date,
      staff_id: p.staff_id,
      amount_minor: int(p.variance_minor, 'variance_minor'),
      ...(p.reason_code == null ? {} : { reason_code: p.reason_code }), // ⚠️ 05 v1.0.62 QA9-3
    })),
    takings_by_taker: takingsByTaker,
    full_refunds: {
      count: input.full_refunds.length,
      // 05 v1.0.22 R-83 (7): Σ the totals of the BillClosedEmpty's credit invoices (already inside credits)
      value_minor: sum(input.full_refunds.flatMap((f) => f.credit_totals_minor), 'full refund'),
    },
    fiscal,
    bills: { count: billCount, average_minor: average },
    // §6.26, M-8: open bills on the X only; flagged = open_minutes > open_bill_flag_minutes (§6.2)
    open_bills:
      input.kind === 'x'
        ? sortBy(input.open_bills, (b) => [b.identifier, b.open_minutes]).map((b) => ({ identifier: b.identifier, open_minutes: b.open_minutes, flagged: b.open_minutes > input.open_bill_flag_minutes }))
        : [],
    carried_over: sortBy(input.carried_over, (c) => [c.label, c.carried_in ? 1 : 0]).map((c) => ({ label: c.label, carried_in: c.carried_in })),
    // ⚠️ 05 v1.0.68 QA11-6 (R11-6): Brought / Carried forward name the carried bills — count + money — from the same
    // carried list (carried out = carried by this day, not carried in and still waiting); absent when none
    ...forwardBills('brought_bills', input.brought_bills === undefined ? [] : [input.brought_bills]),
    ...forwardBills(
      'carried_bills',
      input.carried_over.filter((c) => !c.carried_in).map((c) => ({ count: 1, amount_minor: c.amount_minor ?? 0 })),
    ),
    brought_forward: forward(input.brought_forward),
    carried_forward: forward(input.carried_forward),
  };
}
