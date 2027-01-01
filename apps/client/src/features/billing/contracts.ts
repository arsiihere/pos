import type { AfterPrintAct, BillSummary, DiffReason, MoneyFlag, ReportDeliveryOpen, ReportDocInput, ReturnReason, ShiftRiderMoney, VoidDisposition } from '@pos/domain';

// 05 §6.2 `GET /queries/open-bills?floor_id?` (as the hub's apps/hub/src/billing/queries/open-bills.ts answers it;
// `state: 'projected'` is a seating / key with no bill row yet, `bill_id: null`).

// ⚠️ 12 v1.6 (QA) bug 20 (12 Q-1 (c)): the hub's open-bills / bill views carry delivery keys too
export type BillOrderType = 'dine_in' | 'takeaway' | 'parking' | 'delivery';

export interface OpenBillRow {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  identifier: string;
  order_type: BillOrderType;
  state: 'projected' | 'open' | 'partly_paid';
  total_default_minor: number;
  paid_minor: number;
  /** ⚠️ 05 v1.0.35 §6.2 (run 3 R3-B-1, D3): Σ the open splits' balance_minor (each split's total less its own payments) */
  due_minor: number;
  /** ⚠️ 05 v1.0.36 §6.2 (QA BUG-16): Σ the open splits' as-paid totals — the row's amount, as the bill page shows it */
  open_total_minor: number;
  /** ⚠️ 05 v1.0.36 §6.2 (QA BUG-16): Σ the open splits' net payments — the row's "Paid"; open_total − open_paid = due */
  open_paid_minor: number;
  check_printed_at: number | null;
  opened_at: number;
  open_minutes: number;
  flagged: boolean;
  partly_paid: boolean;
  has_open_request: boolean;
  /** ⚠️ 05 v1.0.41 DB-11 (G-33, R2-5): the takeaway / parking key's phone, last 4 digits only (never the number) */
  phone_last4: string | null;
  /** ⚠️ 05 v1.0.65 QA10-6 (R10-6): opened before the open business day began (absent from an older hub) */
  from_earlier_day?: boolean;
  /** ⚠️ 05 v1.0.72 QA14-21: a carried row from a day with today's date — that day's report ("DR-0001"); absent otherwise */
  from_dr?: string;
  /** ⚠️ 05 v1.0.65 QA10-12: the typed customer name, full (absent from an older hub) */
  customer_name?: string | null;
  /** ⚠️ 05 v1.0.41 DB-13: when the bill was asked for (tablet Bill, check bill, or the key all ready); null = not asked */
  asked_at: number | null;
  /** ⚠️ 05 v1.0.41 DB-13: the pre-check, computed by the hub at read */
  block_reasons: DeskPrecheckReason[];
  /** ⚠️ 05 v1.0.50 S2: the counter taking payment for this bill (live), null = none; absent = an older hub */
  hold?: BillHold | null;
  /** ⚠️ 05 v1.0.64 D2: a round was sent after the ask (and after the last check bill) — "+ new items"; absent = an older hub */
  new_items?: boolean;
  /** ⚠️ 05 v1.0.81 QA21-3: handed over unpaid with a manager's approval — asked, first in Waiting to pay; absent = no */
  unpaid_handover?: true;
  /** ⚠️ 05 v1.0.91 QA26-11 (additive): a takeaway / parking row whose every live line is at a counter station — ready now
   *  (the hub's `counterOnlyLines`, its slip's and receipt's rule); absent otherwise */
  ready_now?: true;
  /** ⚠️ 12 v1.6 (QA, owner D-9; R-4): a delivery's money — 'desk' now, or 'door' (cash at the door, with the kitchen or rider); absent = not a delivery / an older hub */
  delivery_pay?: 'desk' | 'door';
  /** 02q X-9: how the guests want to pay, chosen on their phone with "Bill please"; absent otherwise */
  asked_mode?: string;
}

/** ⚠️ 05 v1.0.50 S2 (one bill, one counter): the bill view's / open-bills row's `hold` — the device taking payment. */
export interface BillHold {
  device_id: string;
  device_name: string | null;
  staff_name: string | null;
  /** when this device took the hold (hub clock) */
  since: number;
  /** its last heartbeat (StartPaying); the hold is gone 60 s after it */
  last_seen: number;
}

/** ⚠️ 05 v1.0.41 DB-13: `OpenBillRow.block_reasons` (label: `billing.precheck.<reason>`). */
export type DeskPrecheckReason = 'void_pending' | 'weight_pending' | 'tax_unresolved' | 'mode_tax_not_set' | 'fiscal_not_ready'; // ⚠️ 05 v1.0.50 S6: QB-13's unsent_items removed

export interface OpenBillsBody {
  bills: OpenBillRow[];
  as_of_seq: number;
  /** ⚠️ 05 v1.0.70 QA12-3 (additive; absent from an older hub): approved returns still to give back */
  give_backs?: GiveBackView[];
  /** ⚠️ 05 v1.0.76 QA17-8 (additive): the open day and its day report (the counter header); null: no day open */
  day?: { business_date: string; dr: string } | null;
}

/** ⚠️ 05 v1.0.70 QA12-3: §6.2 `give_backs[]` — one approved return whose money is not given back yet */
export interface GiveBackView {
  return_id: string;
  bill_id: string;
  identifier: string;
  order_type: 'dine_in' | 'takeaway' | 'parking' | string;
  invoice_id: string;
  invoice_ref: string;
  credit_invoice_id: string;
  credit_invoice_ref: string;
  refund_minor: number;
  returned_at: number;
  requester_name: string | null;
  approver_name: string | null;
}

/** ⚠️ 05 v1.0.41 DB-11 §6.2b `GET /queries/bills-today` one row (newest first; `bill_id` null for a projected bill). */
export interface BillsTodayRow {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  state: 'paid' | 'open';
  identifier: string;
  order_type: BillOrderType;
  table_name: string | null;
  token: number | null;
  plate: string | null;
  customer_first_name: string | null;
  /** ⚠️ 05 v1.0.65 QA10-12: the full typed name (absent from an older hub) */
  customer_name?: string | null;
  /** last 4 digits only; the desk never gets the number */
  phone_last4: string | null;
  opened_at: number;
  closed_at: number | null;
  total_minor: number;
  paid_minor: number;
  methods: Array<{ mode_id: string; name: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43): each invoice as paid (absent fields from an older hub) */
  invoices: Array<{ invoice_id: string; invoice_ref: string; fiscal_number: string | null; split_no: number; total_minor?: number; paid_at?: number; paid_by_name?: string | null; /** ⚠️ 05 v1.0.57 P2 (R6-3): who took its money, each their own amount */ payers?: Array<{ staff_id: string; name: string | null; amount_minor: number; mine: boolean }>; methods?: Array<{ mode_id: string; name: string }>; mine?: boolean; /** ⚠️ 05 v1.0.81 QA21-5: no copy of its receipt has reached paper yet */ receipt_not_printed?: true; /** ⚠️ 05 v1.0.84 QA22-2: this receipt's own reprints; absent = an older hub */ reprint_count?: number; /** ⚠️ 05 v1.0.103 FB-13c: a Final bill the branch can still send to its authority */ system_only?: true }>;
  taken_by_name: string | null;
  reopen_count: number;
  reprint_count: number;
  returned_minor: number;
  /** ⚠️ 05 v1.0.50 S8 (R3-12, F43): the hub's one figure of the bill after its returns; absent (an older hub) = total − returned */
  net_minor?: number;
  /** ⚠️ 05 v1.0.52 QA4-17 (R4-17, S5): its payments marked Not received (minor); absent = an older hub */
  not_received_minor?: number;
}

/** ⚠️ 05 v1.0.41 DB-11: the bills-today filters (`q` ≤ 40: bill code / invoice ref / fiscal no., table, token, plate, name, phone, amount). */
export interface BillsTodayParams {
  q?: string;
  state?: 'all' | 'paid' | 'open';
  cursor?: string | null;
  /** at most 50 */
  limit?: number;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-19): only the caller's own open shift's bills ("Paid · my shift") */
  shift?: 'mine';
}

/** ⚠️ 05 v1.0.41 DB-14 §6.1c `GET /queries/bill-by-code`: the bill a scanned code names. */
export interface BillByCodeResult {
  bill_ref: { seating_id: string } | { order_id: string };
  bill_id: string | null;
  state: 'projected' | 'open' | 'partly_paid' | 'closed';
  identifier: string;
}

/** 05 §6 header: a command or the bill query names its bill by one of these. */
export type BillRef = { bill_id: string } | { seating_id: string } | { order_id: string };

// 05 §6.1 `GET /queries/bill` (as apps/hub/src/billing/queries/bill.ts answers it): the parts the client screens read.

export interface Totals {
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  /** ⚠️ 05 v1.0.41 DB-2 (3): one row per (profile, tax, rate group); a mixed split's rows name their group's `mode_ids` */
  taxes: Array<{ tax_profile_id: string; tax_code: string; label: string; payment_class: 'cash' | 'digital'; rate_bp: number; base_minor: number; tax_minor: number; rate_ref: string | null; mode_ids?: string[] }>;
  rounding_minor: number;
  total_minor: number;
}

/** ⚠️ 05 v1.0.41 DB-2 (4): one payment mode's due and refund due on a split (`AddPayment.expected_due_minor`). */
export interface ModeDue {
  mode_id: string;
  due_minor: number;
  refund_due_minor: number;
}

/** ⚠️ 05 v1.0.41 DB-2 (4): the open part's due at one active mode; `tax_rate_bp` / `total_minor` null = no rate set. */
export interface TotalByMode {
  mode_id: string;
  class: 'cash' | 'digital';
  tax_rate_bp: number | null;
  total_minor: number | null;
}

export interface BillViewPayment {
  payment_id: string;
  mode_id: string;
  mode_name: string;
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  change_minor: number;
  has_reference: boolean;
  taken_by_name: string | null;
  /** 05 v1.0.29 (R-90): decides "own payment" for RemovePayment by id (§6.10), never by name. */
  taken_by_staff_id: string;
}

export type SplitPlan = null | { lines: Array<{ order_item_id: string; units: number }> } | { share_minor: number } | { n: number; k: number };

export interface BillViewSplit {
  split_no: number;
  state: 'open' | 'closed';
  plan: SplitPlan;
  payments: BillViewPayment[];
  totals: { cash: Totals; digital: Totals; as_paid: Totals };
  balance_minor: number;
  /** ⚠️ 05 v1.0.37 §6.1 (QA-R2, R2-1): the split's four dues as the hub computes them (0 on a closed split); absent on an older hub */
  dues?: SplitDues;
  /** ⚠️ 05 v1.0.41 DB-2 (4): per active mode with a rate (the hub computes them; pro rata on a mixed split); absent on an older hub */
  dues_by_mode?: ModeDue[];
  /** 05 v1.0.29 (R-90): `invoice_id` is the `ref_id` of PrintBillDocument { doc: 'receipt' } (§6.22). */
  /** ⚠️ 05 v1.0.81 QA21-1: `lines` — this receipt's own lines and the units returned from it; absent = an older hub */
  invoice: { invoice_id: string; invoice_ref: string; fiscal_number: string | null; fiscal_state: string | null; lines?: Array<{ order_item_id: string; units: number; returned_units: number }> } | null;
}

export interface BillViewLine {
  order_item_id: string;
  order_id: string;
  name: string;
  units: number;
  /** ⚠️ 05 v1.0.94 D7G-1 (additive): the sale unit and weight (g / ml; null while waiting for one); absent = an older hub
   *  (pieces). Every place that shows the line's quantity reads `lineQtyText` / `lineItemText` (@pos/domain) */
  sale_unit?: 'piece' | 'g' | 'ml' | null;
  quantity?: number | null;
  /** §3.1 base. ⚠️ 05 v1.0.44 DB-41: a `pending_void` line keeps its full base while the void waits (the bill as it
   *  stands now); DB-42: on a CLOSED bill the invoiced amount, `returned_units` beside it (credit: `returns[]`) */
  base_minor: number;
  tax_profile_id: string | null;
  /** ⚠️ 05 v1.0.53 S6b: `held` = a line of a held round (on the bill, not sent to the kitchen yet) */
  tags: Array<'comp' | 'pending_void' | 'weight_needed' | 'tax_unresolved' | 'held'>;
  /** §6.1 (R-29): the line joined the open remainder after a split of this cycle closed */
  added_after_close: boolean;
  /** v1.0.33 §6.1 (STAB-5): the first part of a split line (02b v1.0.20); null / absent (an older hub) = not split */
  part_of?: string | null;
  /** ⚠️ 05 v1.0.91 QA26-1 (additive): a deal part's deal line / an option child's item line — an item split places it with
   *  that line (§3.8 `deal_whole` / `option_with_parent`); null / absent = none */
  parent_order_item_id?: string | null;
  /** ⚠️ 05 v1.0.40 §6.1 (DG-10, B6): units closed splits invoiced of this line, any mode; absent (an older hub) = read the
   *  closed item plans */
  closed_units?: number;
  /** ⚠️ 05 v1.0.41 §6.1 (DB-12): units returned from the bill's live sale invoices (a CLOSED bill); absent (an older hub) = 0 */
  returned_units?: number;
  /** §6.1 / 02b Q-7: the line's plain options (per unit, as ordered); ⚠️ 05 v1.0.69 DQ2-1 shown under the line; absent = none */
  options?: Array<{ name: string; quantity: number }>;
}

/** ⚠️ 05 v1.0.41 §6.1 (DB-12): one return of a CLOSED bill; `refunded` once RecordReturnRefund gave the money back. */
export interface BillViewReturn {
  return_id: string;
  credit_invoice_ref: string;
  /** ⚠️ 05 v1.0.50 QD-7 (R3-7): the credit note's invoice id, PrintBillDocument `credit_note`'s `ref_id`; absent = older hub */
  credit_invoice_id?: string;
  credit_minor: number;
  /** the credit by the invoice's payment modes: what RecordReturnRefund pays out, one payment per mode */
  refunds: Array<{ mode_id: string; amount_minor: number }>;
  refunded: boolean;
  at: number;
  /** ⚠️ 05 v1.0.46 DB-45: why (the reason code) and who approved it — name, time, the answer's device (null unknown) */
  reason_code?: string;
  approved_by_name?: string | null;
  approved_at?: number;
  approver_device_name?: string | null;
  /** ⚠️ 05 v1.0.61 QA8-NIT: the lines this return took back (every return); absent = an older hub */
  lines?: Array<{ order_item_id: string; units: number }>;
  /** ⚠️ 05 v1.0.81 QA21-1: the receipt (sale invoice) it was returned from; absent = an older hub */
  invoice_id?: string;
  /** ⚠️ 05 v1.0.88 QA23-8 (counter): the return's typed note; null without one, absent = an older hub */
  note?: string | null;
  /** ⚠️ 05 v1.0.103 D-10b: how it went back, per mode, once refunded; `reference` (the approval code) only with the full
   *  view, for staff screens only — never printed. Absent = not refunded yet / an older hub */
  refunded_by?: Array<{ mode_id: string; mode_name: string; amount_minor: number; reference?: string | null }>;
}

/** §6.1 `discount`: the whole bill's (B7). */
export interface BillDiscount {
  kind: 'amount' | 'percent';
  value: number;
  reason_code: string;
  /** ⚠️ 05 v1.0.88 QA23-8 (counter): the discount's typed note; null without one, absent = an older hub */
  note?: string | null;
  frozen_minor: number | null;
  discount_minor: number;
}

export interface BillView {
  bill_id: string | null;
  state: 'projected' | 'open' | 'partly_paid' | 'closed';
  order_type: BillOrderType;
  identifier: string;
  lines: BillViewLine[];
  splits: BillViewSplit[];
  currency: { code: string; exponent: number };
  as_of_seq: number;
  /** ⚠️ 05 v1.0.54 QA5-3 (R5-3): THE hub bill summary (as the bill stands) and per mode (the rest paid by it) */
  summary?: BillSummary;
  /** the hub's (§6.1): the tax is inside the prices (G-24); ⚠️ 05 v1.0.113 TI-1 reads it */
  prices_include_tax?: boolean;
  summary_by_mode?: Record<string, BillSummary>;
  /** ⚠️ 05 v1.0.58 QA6-27 (R6-27): a token's stored ready / pickup time (null: dine-in, parking, none) */
  ready_at_ms?: number | null;
  service_charge: { rate_bp: number; removed: boolean };
  discount: BillDiscount | null;
  totals_default: Totals;
  /** ⚠️ 05 v1.0.41 DB-2 (4): per active mode, the open part's due at that mode (the desk shows only these); absent on an older hub */
  totals_by_mode?: TotalByMode[];
  open_requests: Array<{ kind: string; alert_id: string }>;
  prints: BillPrint[];
  /** §6.1 / R-29: one entry per §3.3 rule that would refuse a close now, pinned `reason`, the §9 error's `details` */
  blocks: BillBlock[];
  /** R-29: the "Reopened" chip while ≥ 1 and the bill is not CLOSED */
  reopen_count: number;
  check_printed_at: number | null;
  /** ⚠️ 05 v1.0.50 S9: the last printed check bill (total at the default class, when); null = none; absent = an older hub */
  check_bill?: { total_minor: number; printed_at: number } | null;
  /** ⚠️ 05 v1.0.68 QA11-9 (R11-9): the printed check bill shows an old amount ("Old amount — print again"); absent = an older hub */
  check_old?: boolean;
  /** ⚠️ 05 v1.0.61 QA8-9 (R8-9, 03c PQ8-3): the bill's kitchen tickets that did not print, by printer; absent = an older hub */
  not_printed?: Array<{ printer_name: string; order_item_ids: string[] }>;
  buyer: { required: boolean; threshold_minor: number | null; waived: boolean };
  /** ⚠️ 05 v1.0.41 §6.1 (DB-12): a CLOSED bill's returns, oldest first; absent (an older hub) = none */
  returns?: BillViewReturn[];
  /** ⚠️ 05 v1.0.44 §6.1 (DB-39): who closed a CLOSED bill, when, on which device (null fields = unknown); null while not
   *  closed; absent (an older hub) = unknown. The paid-elsewhere text: errors.ts `paidElsewhereText` */
  closed_by?: BillClosedBy | null;
  /** ⚠️ 05 v1.0.50 S2: the counter taking payment for this bill (live), null = none; absent = an older hub */
  hold?: BillHold | null;
}

/** ⚠️ 05 v1.0.44 DB-39: a closer — also the extra details of AddPayment / CloseSplit's `409 BILL_NOT_OPEN`. */
export interface BillClosedBy {
  by_staff_name: string | null;
  at: number;
  device_name: string | null;
}

/** §6.1 pinned block reasons in §3.3 rule order (R-29). */
export const BLOCK_REASONS = ['bill_not_open', 'void_pending', 'weight_pending', 'tax_unresolved', 'discount_pending', 'buyer_id_required', 'balance_due', 'shares_sum'] as const; // ⚠️ 05 v1.0.50 S6: QB-13's unsent_items removed
export interface BillBlock {
  reason: (typeof BLOCK_REASONS)[number] | string;
  split_no: number | null;
  details: Record<string, unknown>;
}

/** §6.6 / §6.8 answers: applied, unchanged, or held for approval (R-59: an open request answers the same way). */

/** ⚠️ 05 v1.0.41 DB-15: one row of `GET /queries/money-flags` (oldest first). */
export interface MoneyFlagRow {
  flag: MoneyFlag;
  at: number;
  bill_id: string | null;
  identifier: string | null;
  staff_id: string | null;
  staff_name: string | null;
  amount_minor: number | null;
  /** after_print: the act; many_reopens: the count; large_tender: 'change_over_largest_note' | 'tender_multiple'; payment_removed / refund: the mode id */
  detail: AfterPrintAct | 'change_over_largest_note' | 'tender_multiple' | string | number | null;
}

export type SheetResult = { applied: Totals } | { bill_id: string; changed: boolean } | { bill_id: string; pending: { alert_id: string } };

/** §6.1 `prints[]` (03c `documentJobsStatus`): a bill document's print job. */
export interface BillPrint {
  job_id: string;
  doc_kind: 'check' | 'receipt' | 'credit' | string;
  state: 'waiting' | 'printing' | 'printed' | 'failed' | 'cancelled' | string;
  printer_name: string | null;
  last_error: string | null;
}

/** §6.3 `PrintCheckBill` result (`printed: false` = no bill printer, the command still succeeds, §3.16). */
export interface PrintCheckBillResult {
  bill_id: string;
  printed: boolean;
  job_id: string | null;
  printer_name: string | null;
  /** ⚠️ 05 v1.0.35 §6.3 (R3-M-1): the paper's figures — gross `total_minor` and the remaining payable */
  totals_default?: Totals;
  due_minor?: number;
}

/** ⚠️ 05 v1.0.35 §6.3a (OR-5; R2-m-1, R3-M-1) `PrintCartCheckBill` result: the paper's gross and remaining payable. */
export interface PrintCartCheckBillResult {
  printed: boolean;
  job_id: string | null;
  printer_name: string | null;
  totals_default: Totals;
  due_minor: number;
}

/** §6.5 `SetSplits` payload (bill_ref + one of the four modes). */
export type SetSplitsPayload =
  | { bill_ref: BillRef; mode: 'items'; splits: Array<{ split_no: number; lines: Array<{ order_item_id: string; units: number }> }> }
  | { bill_ref: BillRef; mode: 'amount'; splits: Array<{ split_no: number; share_minor: number }> }
  | { bill_ref: BillRef; mode: 'equal'; n: number }
  | { bill_ref: BillRef; mode: 'none' };

/** §6.5 result: the bill view's `splits`, recomputed. */
export interface SetSplitsResult {
  bill_id: string;
  splits: BillViewSplit[];
}
/** §6.9 `AddPayment` result: the split recomputed with this payment (§3.5 (7) dues; change from the hub). */
export interface AddPaymentResult {
  bill_id: string;
  payment_id: string;
  split_no: number;
  totals: { as_paid: Totals };
  balance_minor: number;
  card_due_minor: number;
  cash_due_minor: number;
  card_refund_due_minor: number;
  cash_refund_due_minor: number;
  /** ⚠️ 05 v1.0.41 DB-2 (4): the split's dues per mode after this payment; absent on an older hub */
  dues_by_mode?: ModeDue[];
  rounding_minor: number;
  change_due_minor: number;
  /** ⚠️ 05 v1.0.93 D7F-6: this payment closed the bill (BillClosedEmpty) — close no split after it */
  bill_closed?: true;
}

/** ⚠️ 05 v1.0.41 DB-2 (4): the due `AddPayment` holds a payment on `mode_id` to (`expected_due_minor`); null = not listed. */
export function modeDueOf(split: Pick<BillViewSplit, 'dues_by_mode'>, mode_id: string, direction: 'in' | 'out'): number | null {
  const d = split.dues_by_mode?.find((x) => x.mode_id === mode_id);
  if (d === undefined) return null;
  return direction === 'in' ? d.due_minor : d.refund_due_minor;
}

/** §3.5 (7) the four due fields of a split (from the latest `AddPayment` result, or derived where the view allows). */
export interface SplitDues {
  card_due_minor: number;
  cash_due_minor: number;
  card_refund_due_minor: number;
  cash_refund_due_minor: number;
}

/** §6.12 `CloseSplit` result (an empty close: `{ bill_state: 'closed', empty: true }`). */
export type CloseSplitResult =
  | { invoice_id: string; invoice_ref: string; total_minor: number; change_minor: number; bill_state: 'open' | 'partly_paid' | 'closed'; receipt: { job_id: string | null; printer_name: string | null }; fiscal_state: 'pending' | 'not_required' }
  | { bill_state: 'closed'; empty: true }
  // ⚠️ 05 v1.0.103 FB-13 (1): "Final bill" asked a manager; nothing closed yet
  | { bill_id: string; pending: { alert_id: string }; bill_state?: undefined };

// ---- 05-2 shifts (task 39): §6.15–§6.19 as the hub returns them (apps/hub/src/billing/queries/shift.ts,
// commands/open-shift.ts, commands/shift-close.ts). Blind rule (B23): before the count a cash row's sums are null and
// the view's expected / variance are null; only CountShift and HandoverCount answers reveal expected.

export interface ShiftTaking {
  mode_id: string;
  mode_name: string;
  /** ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): the mode's kind (card methods 'card', wallets 'static_qr'); absent = an older hub */
  mode_kind?: string | null;
  payment_class: 'cash' | 'digital';
  /** null on a cash row before the count (B23) */
  in_minor: number | null;
  out_minor: number | null;
  change_minor: number | null;
  /** R-51: live payments (in and out) of this shift × mode, shown before the count too */
  payments_count: number;
  /** ⚠️ 12 v1.6 R3-25 minor note: of those, the payments out (refunds); sent only when > 0 and the amounts are shown;
   * absent = none, or an older hub */
  out_count?: number;
  by: Array<{ taken_by_name: string | null; in_minor: number | null; payments_count: number }>;
}

export interface ShiftPetty {
  entry_id: string;
  kind: 'advance' | 'out' | 'in';
  amount_minor: number;
  category_name: string | null;
  paid_to: string | null;
  advance_staff_name: string | null;
  settled: boolean;
  /** ⚠️ 14 v0.3 (row M-1): a supplier's payment ('out') or money back ('in'); `can_undo`: by the reader, P-30 */
  supplier?: { name: string; undone: boolean; undoes_entry_id: string | null; can_undo: boolean };
}

export interface ShiftHandover {
  at: number;
  counted_minor: number;
  expected_minor: number;
  variance_minor: number;
  by_staff_name: string | null;
}

// ---- ⚠️ 05 v1.0.41 DESK-BUILD lane C (DB-9, DB-10, DB-18, DB-20): the drawer reads and commands.

/** DB-9: the shift's drops to the safe — their own "Cash to safe" line, never a petty (expense) row. */
export interface ShiftCashToSafe {
  count: number;
  amount_minor: number;
  entries: Array<{ entry_id: string; amount_minor: number; bag_no: string | null; at: number }>;
}

/** DB-20: the desk-guard limits from the branch settings (a screen never uses a constant). */
export interface ShiftLimits {
  petty_cash_limit_minor: number;
  advance_daily_cap_minor: number;
  drawer_drop_limit_minor: number;
  /** ⚠️ 05 v1.0.52 QA4-21: the shift's cash out recorded without a manager so far (absent = an older hub) */
  petty_used_minor?: number;
}

/** DB-10: the blind count by notes — how many of each note (`CASH_DENOMINATIONS_MAJOR`), the coins as an amount. */
export interface CashNotes {
  n5000: number;
  n1000: number;
  n500: number;
  n100: number;
  n50: number;
  n20: number;
  n10: number;
  coins_minor: number;
}

/** DB-18 `GET /queries/advances-today?staff_id` (record-petty-cash or take-payment). */
export interface AdvancesToday {
  staff_id: string;
  /** the DG-4 Σ: recorded advances of the business day + the open advance requests */
  used_minor: number;
  cap_minor: number;
  left_minor: number;
  open_requests: number;
  /** that person's unsettled advances, any day (the settle sheet) */
  open_advances: Array<{ entry_id: string; amount_minor: number; recorded_at: number; recipient_name: string | null }>;
}

/** §6.20 `RecordPettyCash` payload; DB-9: a drop has no category, recipient or paid-to, and may carry `bag_no` (≤ 20). */
export type RecordPettyCashPayload =
  | { kind: 'advance' | 'out' | 'in'; amount_minor: number; category_id: string; paid_to?: string; advance_staff_id?: string; note?: string }
  | { kind: 'drop'; amount_minor: number; bag_no?: string; note?: string };

/** §6.17 / §6.19 count: `counted_minor`, or DB-10 `notes` (the hub computes the amount; both sent must agree). */
export type CountedOrNotes = { counted_minor: number; notes?: CashNotes } | { counted_minor?: number; notes: CashNotes };

/** §6.16 `GET /queries/shift?shift_id?` (absent → the caller's open shift; none → 404 SHIFT_NOT_FOUND). */
export interface ShiftView {
  shift_id: string;
  staff_name: string | null;
  state: 'open' | 'closed';
  is_drawer: boolean;
  opened_at: number;
  float_minor: number;
  takings: ShiftTaking[];
  petty: ShiftPetty[];
  open_advances_minor: number;
  handovers: ShiftHandover[];
  counted_minor: number | null;
  expected_minor: number | null;
  variance_minor: number | null;
  /** ⚠️ 05 v1.0.41 DB-4 / DB-20: this shift's live unverified + flagged QR / wallet payments (shown, not a blocker) */
  unverified?: { count: number; amount_minor: number };
  /** ⚠️ 05 v1.0.50 S5 / v1.0.54 R5-39: this shift's wallet money marked Not received — its own shortage line, never in the cash difference */
  not_received_minor?: number;
  /** ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 QA R3-13): the shift's rider money (the hub's shiftView sends it with a delivery block) */
  rider?: ShiftRiderMoney; // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): + handed in, change money back, short, extra, written off
  /** ⚠️ 05 DZ-7 / 12 v1.6 owner D-16: the shift's delivery charges after the count (a memo line on the close screen); absent = none */
  delivery_charge_minor?: number;
  /** ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns refunded out of this shift, after the count; absent = none */
  returns?: { count: number; amount_minor: number; approvers: Array<{ staff_id: string; name: string | null }> };
  /** ⚠️ 05 v1.0.41 DB-9 */
  cash_to_safe: ShiftCashToSafe;
  /** ⚠️ 05 v1.0.41 DB-20: this device's drawer is held by another person's open shift (DG-6), else null */
  drawer_held_by: { staff_name: string | null } | null;
  /** ⚠️ 05 v1.0.41 DB-20 */
  limits: ShiftLimits;
  /** ⚠️ 05 v1.0.41 DB-9: "Cash drop karein" — the drawer is above the branch limit; never an amount (B23) */
  drop_prompt: boolean;
  /** ⚠️ 05 v1.0.52 QA4-23 (R4-23): who can take this drawer over (cashiers, never an order taker); absent = an older hub */
  handover_to?: Array<{ staff_id: string; display_name: string }>;
  /** ⚠️ 05 v1.0.47 QA-9 (F9): the drawer device's own name ("Counter 2" on Counter 2); absent (an older hub) = not known */
  drawer_name?: string | null;
}

/** §6.15 */
export interface OpenShiftResult {
  shift_id: string;
  opened_at: number;
}

/** §6.17 (counts and closes; the first reveal of expected; R-78 `closed_requests`) */
export interface CountShiftResult {
  shift_id: string;
  closed: true;
  expected_minor: number;
  variance_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39: the shift's wallet not received — its own line, never in expected cash (absent from an older hub) */
  not_received_minor?: number;
  sign_off: { alert_id: string } | null;
  closed_requests: string[];
}

/** ⚠️ 05 v1.0.46 DB-44 `ExplainDifference` payload: the counter's reason for a pending difference; `note` ≤ 200. */
export interface ExplainDifferencePayload {
  shift_id: string;
  reason_code: DiffReason;
  note?: string;
}

/** ⚠️ 05 v1.0.46 DB-44 `ExplainDifference` result. */
export interface ExplainDifferenceResult {
  shift_id: string;
  alert_id: string;
  reason_code: DiffReason;
  has_note: boolean;
}

/**
 * ⚠️ 05 v1.0.46 DB-44 `GET /queries/variance-reason?alert_id` (`close-shift-for-others` or the counter): the latest
 * explanation of the `shift_variance` request; null until the counter explains.
 */
export interface VarianceReason {
  alert_id: string;
  shift_id: string;
  reason_code: DiffReason | null;
  note: string | null;
}

/**
 * ⚠️ 05 v1.0.56 L3 (R5-45) `GET /queries/request-note?alert_id` (the requester or a person who may answer it): the
 * reason code and the note the cashier gave for a manager request; null when there is none.
 */
export interface RequestNote {
  alert_id: string;
  kind: string;
  reason_code: string | null;
  note: string | null;
  /** ⚠️ 05 v1.0.58 QA6-12 (R6-12): a payment removal's payment — method and who took it (absent on other kinds) */
  payment?: { mode_id: string; mode_name: string; mode_kind: string | null; wallet: string | null; amount_minor: number; taken_by_name: string | null; taken_at: number; /** ⚠️ 05 v1.0.106 PC-6: only on a give-back */ direction?: 'out' };
  /** ⚠️ 05 v1.0.59 QA7-11 (R7-11): a discount's bill now and with this discount instead (the hub's cash totals) */
  /** ⚠️ 05 v1.0.61 QA8-24: + base_minor, the pre-tax subtotal the percent is of (absent from an older hub) */
  discount?: { now_minor: number; after_minor: number; discount_minor: number; replaces_minor: number | null; base_minor?: number };
  /** ⚠️ 05 v1.0.61 QA8-16 (R8-16): a return's bill was paid by — each method once (absent on other kinds / an older hub) */
  paid_by?: Array<{ mode_id: string; mode_name: string; mode_kind: string | null; wallet: string | null }>;
}

/** §6.18 (R-78: `closed_requests`, `open_advances`; never blocking, no `pending`) */
export interface CloseShiftResult {
  closed: { shift_id: string };
  closed_requests: string[];
  open_advances: Array<{ entry_id: string; advance_staff_id: string; amount_minor: number }>;
}

/** §6.19 (the shift stays open; this count's expected only) */
export interface HandoverCountResult {
  shift_id: string;
  counted_minor: number;
  expected_minor: number;
  variance_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39 */
  not_received_minor?: number;
  /** ⚠️ 05 v1.0.40 DG-7, B16: over the threshold the giver's variance goes for sign-off, as a close */
  sign_off: { alert_id: string } | null;
  /** ⚠️ 05 v1.0.40 DG-7: the receiver's new drawer shift */
  to_shift_id: string;
}

/** §6.20 RecordPettyCash: `pending` when the entry waits for a `petty_cash` request (no event yet; the approval writes it). */
export interface RecordPettyCashResult {
  entry_id: string;
  /** ⚠️ 05 v1.0.48 QB-7: `sent_to` = the answerers' display names (never the recipient); absent on an older hub */
  pending?: { alert_id: string; sent_to?: string[] };
}

/** §6.20 SettlePettyAdvance; ⚠️ 05 v1.0.40 DG-3 (D-1): always a `petty_settle` request, settled on its approval. */
export interface SettlePettyAdvanceResult {
  entry_id: string;
  pending: { alert_id: string };
}

// ---- 05-2 reports (task 42): §6.26 / §6.27 as the hub returns them (apps/hub/src/billing/queries/reports.ts,
// fiscal/status.ts). The report is @pos/domain's ReportDocInput (staff ids only, H16-5); names come in `staff_names`.

/** §6.26 `GET /queries/x-report` */
export interface XReportView {
  report: ReportDocInput;
  staff_names: Record<string, string>;
  /** ⚠️ 05 v1.0.47 QA-3 (F39, additive): every shift open now (`state = 'open'`), with its person and drawer */
  open_shifts?: Array<{ shift_id: string; staff_name: string | null; opened_at: number; is_drawer: boolean; drawer_device_id: string | null; drawer_name: string | null }>;
  /** ⚠️ 05 v1.0.62 QA9-11 (R9-11): when the business day opened (absent on an older hub) */
  day_opened_at?: number;
  /** ⚠️ 05 v1.0.72 QA14-10 (lead Q2): when the previous business day closed — the Money trail starts there (absent on an older hub; null = no earlier Z) */
  prev_closed_at?: number | null;
  /** ⚠️ 05 v1.0.72 QA14-21: the previous business day (its date and Z number); null = none; absent on an older hub */
  prev_day?: { business_date: string; z_no: number } | null;
  /** ⚠️ 05 v1.0.74 QA16-17: the held (unsent) rounds the day close refuses over (the guard's list); absent on an older hub */
  held_orders?: Array<{ order_id: string; identifier: string; lines: Array<{ name: string; units: number; /** ⚠️ 05 v1.0.94 D7G-1 */ sale_unit?: string | null; quantity?: number | null }> }>;
  /** ⚠️ 05 v1.0.76 QA17-19: the kitchen still working — paid lines not fired, cooking, not served / handed over, late
   *  (absent on an older hub) */
  kitchen_open?: { unfired_paid: KitchenOrderRow[]; cooking: KitchenOrderRow[]; waiting: KitchenOrderRow[]; late: KitchenOrderRow[] };
  /** ⚠️ 05 v1.0.102 DZ-3 (12 v1.6 §3.9): the delivery day-close warnings (the same object as the report's `delivery.open`); absent = none / an older hub */
  delivery_open?: ReportDeliveryOpen;
  /** ⚠️ 05 v1.0.65 QA10-8 (R10-8): the day close's own unpaid list, every order id (absent from an older hub) */
  unbilled_orders?: Array<{ order_id: string; order_ids: string[]; identifier: string; due_minor: number; open_minutes: number }>;
  /** ⚠️ 05 v1.0.54 QA5-9 (R5-9): every waiting void and money request (absent from an older hub) */
  waiting?: Array<{ alert_id: string; kind: string; identifier: string | null; item: string | null; requester_name: string | null; table_code: string | null }>;
  /** ⚠️ 08 v1.4.7 E4-3: what is not counted for the open day; absent = off, nothing to count, or an older hub */
  inventory_count?: InventoryCountView;
}
/** ⚠️ 08 v1.4.7 E4-3 */
export type InventoryCountView = { not_counted: number; needed: number; names: string[]; total: number } | { unreadable: true };

/** 05 v1.0.32 §6.26 (R-93): a Z's latest print job state (03c document-job states + 'expired': swept after 7 days) */
export type ZPrintState = 'waiting' | 'printing' | 'printed' | 'failed' | 'cancelled' | 'expired';

/** 05 v1.0.32 §6.26 (R-93): the Z's latest print job; ids, state and printer name only */
export interface ZPrintView {
  job_id: string;
  state: ZPrintState;
  /** null when 'expired' or the printer row is gone */
  printer_name: string | null;
}

/** ⚠️ 05 v1.0.81 QA21-6 / -19 `GET /queries/business-day`: the open business day, else the last closed one; null = none yet */
export interface BusinessDayView {
  // ⚠️ 05 v1.0.84 QA22-8 / -14: + the previous business day's date and report number (absent = an older hub)
  day: { business_date: string; opened_at: number; closed_at: number | null; prev_closed_at: number | null; z_no: number | null; prev_business_date?: string | null; prev_z_no?: number | null } | null;
  /** ⚠️ 08 v1.4.7 E4-4: the latest closed day while neither it nor a later one has a daily sheet; absent = none, off, or an older hub */
  inventory_sheet?: { business_day_id: string; business_date: string; /** only when another day has the same date */ z_no?: number } & ({ not_counted: number; needed: number } | { not_counted: null });
}

/** §6.26 `GET /queries/z-reports` row (R-85: keyed by `z_no`; a date can have several) */
export interface ZReportView {
  business_date: string;
  z_no: number;
  report: ReportDocInput;
  staff_names: Record<string, string>;
  /** 05 v1.0.32 §6.26 (R-93): null = no Z print job was written (not printed) */
  print: ZPrintView | null;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-25): who closed the day; null = unknown; absent (an older hub) = not known */
  closed_by_name?: string | null;
}

/** ⚠️ 05 v1.0.103 FB-12: the "Final with {AUTHORITY}" / "Final bill" buttons' read */
export interface FinalChoiceView {
  available: boolean;
  /** the uppercased adapter key ("PRA"); null when the adapter is none */
  authority: string | null;
  by_order_type: Record<'dine_in' | 'takeaway' | 'parking' | 'delivery', boolean>;
  /** the caller's grant of close-bill-system-only */
  override: 'allowed' | 'requires_approval' | 'not_granted';
  no_code_mode_ids: string[];
}

/** §6.27 `GET /queries/fiscal-status` (never a token, never a buyer) */
export interface FiscalStatusView {
  /** ⚠️ 05 v1.0.103 FB-12; absent = an older hub (one "Final bill" button, no `fiscalize` sent) */
  final_choice?: FinalChoiceView;
  jurisdiction_id: string;
  adapter_key: string;
  environment: 'sandbox' | 'production';
  adapter_health: 'ok' | 'failing' | 'unknown';
  last_success_at: number | null;
  pending_count: number;
  oldest_pending_age_ms: number | null;
  rejected_count: number;
  catch_up_window_ms: number | null;
  stuck: boolean;
  token_missing: Array<{ pos_id: string; name: string }>;
  tokens: Array<{ pos_id: string; name: string; set_at: number }>;
}

/** 01a §6.18b `CloseBusinessDay` result: `changed: false` with a `reason` when nothing was closed. */
export interface CloseBusinessDayResult {
  business_date: string | null;
  opened_at: number | null;
  closed_at: number | null;
  changed: boolean;
  reason?: 'not_open' | 'opened_recently';
}

/** 10 v0.20 §4.2 `GET /backup/status` (05 v1.0.97 B-2; desk session with `close-business-day`, or admin): the backup
 *  state — `reason` is the local failure (`failed`) or the USB one (`local_only`); times are the pairs' own (A22b). */
export interface BackupStatusView {
  /** `due` (10 v0.22 BR-23): no backup since the last closing, or the day still open — never "you may switch off" */
  state: 'running' | 'due' | 'done' | 'local_only' | 'failed';
  reason: string | null;
  local_at: number | null;
  usb_at: number | null;
}

/** ⚠️ 05 v1.0.41 §6.13b (DB-12): units of a sale invoice, or 'all' (everything left); `other` needs a note. */
export interface ReturnFromInvoicePayload {
  invoice_id: string;
  lines: Array<{ order_item_id: string; units: number }> | 'all';
  reason_code: ReturnReason;
  note?: string;
  /** ⚠️ 12 v1.5 (05 row BL-3, 12 D-6): the return-voids' disposition for a delivery's unserved units (04's set; absent = wastage) */
  disposition?: VoidDisposition;
}

/** ⚠️ 05 v1.0.41 §6.13b (DB-12): always a manager request (`return_items`); the credit as computed when asked. */
export interface ReturnFromInvoiceResult {
  pending: { alert_id: string };
  return_id: string;
  credit_minor: number;
}

/** ⚠️ 05 v1.0.50 S8: §6.13c. ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): the money goes back by the mode the
 *  cashier picks (`mode_id`; absent = cash on the hub), a card's machine code / a wallet's reference in `reference`
 *  (never kept on the client, H1-20). */
export interface RecordReturnRefundPayload {
  return_id: string;
  mode_id?: string;
  reference?: string;
}

/** ⚠️ 05 v1.0.48 R2-Q2 (QB-2): `GET /queries/return-preview?invoice_id&lines` ('all' or JSON [{ order_item_id, units }]) — the hub's one computation. */
/** ⚠️ 05 v1.0.55 QA5-44 (R5-44): `GET /queries/shift-count-preview?shift_id&counted_minor` — the count's figures, written nowhere */
export interface ShiftCountPreview {
  shift_id: string;
  counted_minor: number;
  expected_minor: number;
  variance_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39: the wallet money marked Not received — its own line, never in expected / variance */
  not_received_minor?: number;
  /** |variance| above the branch's threshold: the close will ask why */
  sign_off: boolean;
}

export interface ReturnPreview {
  /** ⚠️ 05 v1.0.50 S8: the one hub figure (no per-mode refunds: cash back) */
  credit_minor: number;
  /** ⚠️ 12 v1.6 (QA R3-24, owner D-22): the delivery charge that comes back with the last food line (part of
   *  `credit_minor`); absent = not added (R29 additive) */
  delivery_charge_minor?: number;
  /** ⚠️ 12 v1.6 (owner D-26): the last food line back while the charge sits on another receipt — return it there */
  delivery_charge_elsewhere?: { invoice_ref: string };
}


/** ⚠️ 05 v1.0.41 §6.13c (DB-12): one payment out per refund mode, from the caller's own shift. */
export interface RecordReturnRefundResult {
  return_id: string;
  payments: Array<{ payment_id: string; mode_id: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.50 QD-7 (R3-7): the credit note's invoice id — the `ref_id` of PrintBillDocument `credit_note`
   *  (never `credit_invoice_ref`, its printed number: 404); absent (an older hub) = read the bill view's return */
  credit_invoice_id?: string;
}

/** §6.13 ReopenBill result: the mode the hub decided (§3.10) and the credit notes it issued, or the request raised. */
export type ReopenResult = { reopened: { mode: 'full' | 'corrections'; credits: Array<{ invoice_ref: string; total_minor: number }> } } | { pending: { alert_id: string } };

// ---- ⚠️ 05 v1.0.41 (owner 2026-11-29 DESK-BUILD) lane A1: payment modes, static QR, To verify, card settlement
// (DB-1, DB-3, DB-4, DB-5, DB-22) as the hub returns them (apps/hub/src/billing/queries/desk-money.ts,
// commands/desk-money.ts).

export type Wallet = 'easypaisa' | 'jazzcash' | 'bank_raast';
export type PaymentModeKind = 'cash' | 'card' | 'wallet' | 'online' | 'other' | 'static_qr';

/** DB-1 `GET /queries/payment-modes` row: active modes by `sort_order`. */
export interface PaymentModeView {
  mode_id: string;
  name: string;
  kind: PaymentModeKind;
  payment_class: 'cash' | 'digital';
  /** set on a `static_qr` mode only */
  wallet: Wallet | null;
  reference_required: boolean;
  /** DB-3: the effective pattern (a card mode's default `^[A-Z0-9]{6}$`), null = any text */
  reference_pattern: string | null;
  /** DB-2: null = not set (the hub refuses payment on it) */
  tax_rate_bp: number | null;
  tax_set: boolean;
  /** `url` = `/assets/payment-qr/<mode_id>?v=<sha256 first 12>` (any device of the branch, 05a CD-2) */
  qr: { url: string; sha256: string } | null;
}

/** DB-1: the active modes (⚠️ 05 v1.0.50 S1: no card machines; each card method is its own mode). */
export interface PaymentModesBody {
  modes: PaymentModeView[];
}

/** ⚠️ 05 v1.0.50 S5: + not_received (the payment stays, marked) */
export type VerifyState = 'unverified' | 'flagged' | 'verified' | 'not_received';

/** DB-4 `GET /queries/to-verify` row. */
export interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  identifier: string;
  mode_id: string;
  mode_name: string;
  wallet: Wallet | null;
  amount_minor: number;
  reference: string | null;
  taken_by_name: string | null;
  /** ⚠️ 05 v1.0.59 QA7-1 (R7-22, additive): the taker's shift is already closed — Not received lands After close */
  shift_closed?: boolean;
  recorded_at: number;
  state: VerifyState;
  by_name: string | null;
  at: number | null;
  /** ⚠️ 05 v1.0.81 QA21-2 (additive): an earlier business day's payment still to verify — that day's date; absent = this day */
  from_business_date?: string;
  /** ⚠️ 05 v1.0.116 B-1 (b) (12r v0.10 DP-12): taken at the door */
  door?: DoorToVerify;
}

/** who carries a door payment that never came */
export type VerifyCharge = 'cashier' | 'rider' | 'restaurant';
export interface DoorToVerify {
  door_payment_id: string;
  order_id: string;
  rider_staff_id: string;
  rider_name: string | null;
  seen_minor: number | null;
  has_photo: boolean;
  /** ⚠️ 12r v0.12 PH-2 (QA R-58), additive: his phone still has to send it */
  photo_due?: boolean;
  /** the answer now, when it is not received */
  charge: VerifyCharge | null;
  /** what the rider would owe: the cash price */
  rider_owes_minor: number | null;
  /** cash the customer already got back for "too much", and who that is (12r QA R-36) */
  given_back_minor: number;
  customer_name: string | null;
}
/** ⚠️ 05 v1.0.116 B-1 (c) (12r v0.10 DP-12b): received, but under another number; `door_payment_id` = the order's other payment */
export interface FoundPayment {
  reference: string;
  seen_minor: number;
  door_payment_id?: string;
  rider_took_cash?: false;
}

/** ⚠️ 05 v1.0.47 R-Q4 (QA-6, F27 / F28): why a wallet payment was not received (the confirm's reason chips) */
export const NOT_RECEIVED_REASONS = ['not_in_account', 'wrong_amount', 'other'] as const;
export type NotReceivedReason = (typeof NOT_RECEIVED_REASONS)[number];

/**
 * DB-4 `VerifyPayment` payload. ⚠️ 05 v1.0.47 R-Q4 (QA-6): "Not received" is `outcome: 'not_received'` with its
 * required `reason_code` (+ an optional note); the hub removes the payment, reopens the bill to To pay and writes the
 * trail row `payment_not_received`. `flagged` is the DB-4 answer it replaces (kept for an older hub's type only).
 */
export type VerifyPaymentPayload =
  | { payment_id: string; outcome: 'verified'; note?: string; found?: FoundPayment }
  | { payment_id: string; outcome: 'not_received'; reason_code: NotReceivedReason; note?: string; charge?: VerifyCharge }
  | { payment_id: string; outcome: 'flagged'; note?: string };

/** DB-4 `VerifyPayment` result (`changed: false` = the same answer again, nothing written). */
export interface VerifyPaymentResult {
  payment_id: string;
  outcome: 'verified' | 'flagged' | 'not_received';
  changed: boolean;
}

/** ⚠️ 05 v1.0.50 S1 `GET /queries/card-settlement` row — one card METHOD's day (typed total null = "Not entered";
 *  flagged = difference ≠ 0). The X / Z `card_methods` row. */
export interface CardSettlementRow {
  mode_id: string;
  name: string;
  pos_total_minor: number;
  typed_total_minor: number | null;
  difference_minor: number | null;
  flagged: boolean;
  /** ⚠️ 12 v1.6 R3-28 note (additive; absent on an older hub): the slip's two lines — POS card sales / refunds (≥ 0) */
  pos_sales_minor?: number;
  pos_refunds_minor?: number;
  /** the typed sales / refunds lines (null = Not entered) */
  typed_sales_minor?: number | null;
  typed_refunds_minor?: number | null;
  /** ⚠️ 05 v1.0.117 CT-1: card money changed after the total was typed — it must be typed again (absent = no) */
  changed_since_typed?: boolean | undefined;
}

/** ⚠️ 05 v1.0.50 S1 `RecordCardSettlement { mode_id, typed_total_minor, typed_refunds_minor? (12 v1.6 R3-28), note? }` result. */
export interface RecordCardSettlementResult {
  business_date: string;
  mode_id: string;
  pos_total_minor: number;
  typed_total_minor: number;
  difference_minor: number;
  flagged: boolean;
}

/** ⚠️ 05 v1.0.76 QA17-19: one order of the X's `kitchen_open` (its lines by name; `late_min` on the late list) */
export interface KitchenOrderRow {
  order_id: string;
  identifier: string;
  order_type: string;
  lines: Array<{ name: string; units: number; /** ⚠️ 05 v1.0.94 D7G-1 */ sale_unit?: string | null; quantity?: number | null }>;
  late_min?: number;
}
