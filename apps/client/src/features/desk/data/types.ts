import type { HubResult } from '../../../api/hub-admin';
import type {
  AddPaymentResult,
  BillRef,
  BillView,
  BillViewPayment,
  BillViewSplit,
  CloseSplitResult,
  OpenBillRow,
  OpenShiftResult,
  ShiftView,
  SheetResult,
} from '../../billing/contracts';

// 05 v1.0.43 DU-1 – DU-30: what the cash desk reads and writes. The existing 05 shapes (billing/contracts.ts) plus the
// fields and endpoints of lane-05/desk-build's 05 v1.0.41 rows DB-1 – DB-20, typed here from that spec text. In PHASE 1
// the new parts come from the FIXTURE adapter (data/fixture.ts); PHASE 2 swaps it for desk-build's billing api and
// deletes this file's duplicates of their contract types.

export type { BillRef, HubResult };

/** DB-1 `GET /queries/payment-modes` */
export interface PaymentModeRow {
  mode_id: string;
  name: string;
  kind: 'cash' | 'card' | 'static_qr' | string;
  payment_class: 'cash' | 'digital';
  wallet: 'easypaisa' | 'jazzcash' | 'bank_raast' | null;
  reference_required: boolean;
  reference_pattern: string | null;
  tax_rate_bp: number | null;
  tax_set: boolean;
  qr: { url: string; sha256: string } | null;
}

/** §6.2 row + DB-13 (`asked_at`, `block_reasons`) + DB-11 (`phone_last4`) */
export interface DeskRow extends OpenBillRow {
  asked_at: number | null;
  block_reasons: string[];
  phone_last4: string | null;
  /** UI gap U-1 (no 05 row yet; listed in build-shots/REPORT.md): the waiter (dine-in) / customer first name (key
   *  bills, view-customer-contact only) shown "Table 7 · Bilal"; null = the identifier alone */
  who_name: string | null;
  /** UI gap U-2: a seating's display name when it is not a number ("Family 2"); null = "Table {identifier}" */
  place_name: string | null;
  /** UI gap U-3: every order of the bill is ready (02b ready state) — the "Ready" chip */
  ready: boolean;
  /** the bill's open request was answered yes since the desk last read it (D-2) — "Approved" */
  approved: boolean;
}

export interface OpenBillsDesk {
  bills: DeskRow[];
  as_of_seq: number;
  /** page time of this read (the "as of" line when the hub goes away) */
  read_at: number;
}

/** DB-2 (4) */
export interface TotalsByMode {
  mode_id: string;
  class: 'cash' | 'digital';
  tax_rate_bp: number | null;
  total_minor: number | null;
}

/** DB-19 */
export interface DeskPayment extends BillViewPayment {
  undo_until: number | null;
  /** DB-3: the card approval code / wallet reference as stored (upper-cased on card); null = none */
  reference: string | null;
}

export interface DeskSplit extends Omit<BillViewSplit, 'payments'> {
  payments: DeskPayment[];
  /** DB-2 (4) */
  dues_by_mode?: Array<{ mode_id: string; due_minor: number; refund_due_minor: number }>;
}

/** §6.1 + DB-2 `totals_by_mode`, DB-12 `returned_units` / `returns`, DB-13 asked-at */
export interface DeskBill extends Omit<BillView, 'splits' | 'lines'> {
  lines: Array<BillView['lines'][number] & { returned_units?: number }>;
  splits: DeskSplit[];
  totals_by_mode: TotalsByMode[];
  returns: Array<{ return_id: string; credit_invoice_ref: string; credit_minor: number; refunds: Array<{ mode_id: string; amount_minor: number }>; refunded: boolean; at: number }>;
  asked_at: number | null;
  /** UI gap U-1 */
  waiter_name: string | null;
  place_name: string | null;
}

/** §6.16 + DB-20 (`drawer_held_by`, `limits`, `drop_prompt`) + DB-4 `unverified` */
export interface DeskShift extends ShiftView {
  drawer_held_by: { staff_name: string } | null;
  limits: { petty_cash_limit_minor: number; advance_daily_cap_minor: number; drawer_drop_limit_minor: number };
  drop_prompt: boolean;
  unverified: { count: number; amount_minor: number };
  /** Σ bills closed in this shift (the takings strip); UI gap U-4 (count of the shift's closes) */
  bills_count: number;
}

/** DB-11 */
export interface BillsTodayRow {
  bill_id: string;
  state: 'open' | 'partly_paid' | 'closed' | 'projected';
  identifier: string;
  order_type: 'dine_in' | 'takeaway' | 'parking';
  table_name: string | null;
  token: string | null;
  plate: string | null;
  customer_first_name: string | null;
  phone_last4: string | null;
  opened_at: number;
  closed_at: number | null;
  total_minor: number;
  paid_minor: number;
  methods: Array<{ mode_id: string; name: string; amount_minor: number }>;
  invoices: Array<{ invoice_id: string; invoice_ref: string; fiscal_number: string | null; split_no: number }>;
  taken_by_name: string | null;
  reopen_count: number;
  reprint_count: number;
  returned_minor: number;
}

/** DB-14 */
export interface BillByCode {
  bill_ref: { seating_id: string } | { order_id: string };
  bill_id: string | null;
  state: string;
  identifier: string;
}

/** DB-18 */
export interface AdvancesToday {
  staff_id: string;
  used_minor: number;
  cap_minor: number;
  left_minor: number;
  open_requests: number;
  open_advances: Array<{ entry_id: string; amount_minor: number; recorded_at: number; recipient_name: string }>;
}

/** DB-4 */
export interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  identifier: string;
  mode_id: string;
  mode_name: string;
  wallet: PaymentModeRow['wallet'];
  amount_minor: number;
  reference: string;
  taken_by_name: string | null;
  recorded_at: number;
  state: 'unverified' | 'flagged' | 'verified';
  by_name: string | null;
  at: number | null;
}

/** DB-5 */
export interface CardSettlementRow {
  machine_id: string;
  name: string;
  pos_total_minor: number;
  machine_total_minor: number | null;
  difference_minor: number | null;
  flagged: boolean;
}

/** DB-15 */
export interface MoneyFlagRow {
  flag: 'after_print' | 'many_reopens' | 'large_tender' | 'payment_removed' | 'refund';
  at: number;
  bill_id: string | null;
  identifier: string | null;
  staff_id: string;
  staff_name: string;
  amount_minor: number | null;
  detail: string;
}

export type AddPaymentPayload = {
  bill_ref: BillRef;
  split_no: number;
  mode_id: string;
  direction: 'in' | 'out';
  amount_minor: number;
  expected_due_minor: number;
  tendered_minor?: number;
  reference?: string;
  tender_confirmed?: true;
  /** DB-5 */
  card_machine_id?: string;
};

/** Everything the desk screens call. One instance per desk (built over the shell's transport). */
export interface DeskData {
  openBills(): Promise<HubResult<OpenBillsDesk>>;
  bill(ref: BillRef): Promise<HubResult<DeskBill>>;
  paymentModes(): Promise<HubResult<PaymentModeRow[]>>;
  /** 404 SHIFT_NOT_FOUND = no own open shift */
  shift(): Promise<HubResult<DeskShift>>;
  billsToday(o: { q?: string; state?: 'all' | 'paid' | 'open'; cursor?: string | null }): Promise<HubResult<{ data: BillsTodayRow[]; next_cursor: string | null }>>;
  billByCode(code: string): Promise<HubResult<BillByCode>>;
  advancesToday(staff_id: string): Promise<HubResult<AdvancesToday>>;
  toVerify(o: { state?: 'unverified' | 'flagged' | 'verified' | 'all' }): Promise<HubResult<{ data: ToVerifyRow[]; next_cursor: string | null }>>;
  cardSettlement(): Promise<HubResult<CardSettlementRow[]>>;
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;

  addPayment(p: AddPaymentPayload): Promise<HubResult<AddPaymentResult>>;
  closeSplit(p: { bill_ref: BillRef; split_no: number; expected_total_minor: number }): Promise<HubResult<CloseSplitResult>>;
  removePayment(p: { payment_id: string; reason_code: 'wrong_mode' | 'wrong_amount' | 'customer_changed' | 'other'; note?: string }): Promise<HubResult<{ payment_id: string; pending?: { alert_id: string } }>>;
  /** DB-6 */
  setServiceCharge(p: { bill_ref: BillRef; on: boolean }): Promise<HubResult<{ bill_id: string; changed: boolean }>>;
  applyDiscount(p: { bill_ref: BillRef; kind: 'amount' | 'percent'; value: number; reason_code: string; note?: string }): Promise<HubResult<SheetResult>>;
  printCheckBill(p: { bill_ref: BillRef }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  printBillDocument(p: { doc: 'receipt' | 'credit_note'; ref_id: string }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  openShift(p: { float_minor: number; as_drawer: boolean }): Promise<HubResult<OpenShiftResult>>;
  /** 05a v1.0.10 CD-1 / v1.0.11 CD-2: the customer display shows this mode's QR and amount (null clears it) */
  showPayQr(p: { bill_ref: BillRef; mode_id: string; amount_minor: number } | null): void;
}
