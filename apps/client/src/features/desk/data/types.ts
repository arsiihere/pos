import type { BuyerEntry } from '../../billing/BillSheets';
import type { HubResult } from '../../../api/hub-admin';
import type {
  AddPaymentResult,
  AdvancesToday,
  BillByCodeResult,
  BillRef,
  BillsTodayRow,
  BillHold,
  BillView,
  BillViewPayment,
  BillViewReturn,
  BillViewSplit,
  GiveBackView,
  CardSettlementRow,
  CloseSplitResult,
  FiscalStatusView,
  MoneyFlagRow,
  OpenBillRow,
  OpenShiftResult,
  PaymentModeView,
  ShiftView,
  SheetResult,
  ToVerifyRow,
  TotalByMode,
} from '../../billing/contracts';

// 05 v1.0.43 DU-1 – DU-30: what the cash desk reads and writes — lane-05/desk-build's contracts (05 v1.0.41,
// billing/contracts.ts) as they are, plus the few UI fields no 05 row gives yet (U-1 – U-4, listed in
// docs/plans/05-desk-ui-spec-draft.md): the live adapter (data/live.ts) fills those from what the hub does give, else
// null / false — never a made-up value.

export type { AdvancesToday, BillHold, BillRef, BillsTodayRow, CardSettlementRow, HubResult, MoneyFlagRow, ToVerifyRow };

/** DB-11 `bills-today` row of a bill that exists (rows of a seating / key with no bill row yet carry `bill_id: null`;
 *  the desk's Paid today never lists them) */
export type DeskTodayRow = BillsTodayRow & { bill_id: string };

/** DB-1 `GET /queries/payment-modes` */
export type PaymentModeRow = PaymentModeView;
/** DB-14 */
export type BillByCode = BillByCodeResult;
/** DB-2 (4) */
export type TotalsByMode = TotalByMode;

/** §6.2 row (DB-11 `phone_last4`, DB-13 `asked_at`, `block_reasons`) + the UI gaps */
export interface DeskRow extends OpenBillRow {
  /** UI gap U-1: the waiter (dine-in) / customer first name — no 05 row; null = the identifier alone */
  who_name: string | null;
  /** UI gap U-2: a seating's display name when it is not a number ("Family 2"); null = "Table {identifier}" */
  place_name: string | null;
  /** UI gap U-3: every order of the bill is ready — no 05 row; false = no chip */
  ready: boolean;
  /** D-2: the bill's discount request was answered yes since the desk last read it (from the 01d answer frame) */
  approved: boolean;
}

export interface OpenBillsDesk {
  bills: DeskRow[];
  as_of_seq: number;
  /** page time of this read (the "as of" line when the hub goes away) */
  read_at: number;
  /** ⚠️ 05 v1.0.70 QA12-3: approved returns still to give back (To pay's "Give back" rows) */
  give_backs?: GiveBackView[];
  /** ⚠️ 05 v1.0.76 QA17-8: the open day and its day report (the counter header); null: none open or an older hub */
  day?: { business_date: string; dr: string } | null;
}

/** §6.1 payment; `reference` = the code / reference text when the hub gives it (U-8: it gives `has_reference` only),
 *  else null. (⚠️ 05 v1.0.50 S3: no `undo_until` — the 2-minute undo is gone.) */
export interface DeskPayment extends BillViewPayment {
  reference: string | null;
}

export interface DeskSplit extends Omit<BillViewSplit, 'payments'> {
  payments: DeskPayment[];
}

/** §6.1 bill view with DB-2 `totals_by_mode`, DB-12 `returns` always present (empty when the hub sends none) */
export interface DeskBill extends Omit<BillView, 'splits' | 'totals_by_mode' | 'returns'> {
  splits: DeskSplit[];
  totals_by_mode: TotalByMode[];
  returns: BillViewReturn[];
  /** DB-13 from the bill's rail row (the bill view has none); null = not asked / not known */
  asked_at: number | null;
  /** UI gaps U-1, U-2 */
  waiter_name: string | null;
  place_name: string | null;
}

/** §6.16 (DB-4 `unverified`, DB-9, DB-20) */
export interface DeskShift extends ShiftView {
  unverified: { count: number; amount_minor: number };
  /** ⚠️ 05 v1.0.50 S5 */
  not_received_minor: number;
  /** ⚠️ 05 v1.0.57 P8 (R6-10): Not received marked after the shift closed */
  /** ⚠️ 05 v1.0.59 QA7-1 (R7-1): the manager who marked it is the sign-off */
  after_close?: Array<{ payment_id: string; mode_name: string; amount_minor: number; at: number; by_staff_id: string; by_name: string | null }>;
  /** UI gap U-4: bills closed in this shift — no 05 row; the live adapter counts the shift's payments */
  bills_count: number;
  /** ⚠️ 05 v1.0.81 QA21-35: "Bills · my shift" — one per bill (a bill split in 2 is 1); absent = an older hub */
  paid_bills_count?: number;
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
};

/** Everything the desk screens call. One instance per desk (built over the shell's transport). */
export interface DeskData {
  openBills(): Promise<HubResult<OpenBillsDesk>>;
  /** ⚠️ 00 v1.16 CR-5: `signal` — a read for a selection (the desk's open bill); aborted when the cashier switches */
  bill(ref: BillRef, o?: { signal?: AbortSignal }): Promise<HubResult<DeskBill>>;
  paymentModes(): Promise<HubResult<PaymentModeRow[]>>;
  /** 404 SHIFT_NOT_FOUND = no own open shift */
  /** ⚠️ 05 v1.0.71 QA13-11: `shift_id` = that shift (a closed one too); absent = my open shift */
  shift(shift_id?: string): Promise<HubResult<DeskShift>>;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-19): `shift: 'mine'` = only the caller's open shift's bills ("Paid · my shift") */
  billsToday(o: { q?: string; state?: 'all' | 'paid' | 'open'; cursor?: string | null; shift?: 'mine' }): Promise<HubResult<{ data: DeskTodayRow[]; next_cursor: string | null }>>;
  billByCode(code: string): Promise<HubResult<BillByCode>>;
  advancesToday(staff_id: string): Promise<HubResult<AdvancesToday>>;
  toVerify(o: { state?: 'unverified' | 'flagged' | 'verified' | 'all' }): Promise<HubResult<{ data: ToVerifyRow[]; next_cursor: string | null }>>;
  cardSettlement(): Promise<HubResult<CardSettlementRow[]>>;
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;
  /** ⚠️ 05 v1.0.48 QB-9 (R2-11): the PRA status (§6.27) the bill's footer reads; absent = not known (no line) */
  fiscalStatus?(): Promise<HubResult<FiscalStatusView>>;
  /** ⚠️ 05 v1.0.103 FB-13c */
  fiscalizeLater?(invoice_id: string): Promise<HubResult<{ changed: boolean } | { pending: { alert_id: string } }>>;

  addPayment(p: AddPaymentPayload): Promise<HubResult<AddPaymentResult>>;
  closeSplit(p: { bill_ref: BillRef; split_no: number; expected_total_minor: number; buyer?: BuyerEntry; fiscalize?: boolean; approval_alert_id?: string }): Promise<HubResult<CloseSplitResult>>; // ⚠️ 05 v1.0.103 FB-12, FB-13
  removePayment(p: { payment_id: string; reason_code?: 'wrong_mode' | 'wrong_amount' | 'customer_changed' | 'other'; note?: string }): Promise<HubResult<{ payment_id: string; pending?: { alert_id: string } }>>;
  /** ⚠️ 05 v1.0.50 S7: removing the service charge from this bill — a manager request (reason + note), as a discount */
  removeServiceCharge(p: { bill_ref: BillRef; reason_code: string; note?: string }): Promise<HubResult<{ bill_id: string; changed?: boolean; pending?: { alert_id: string } }>>;
  /** ⚠️ 05 v1.0.74 QA16-10: "Undo a free item" (§6.14 `RemoveComp`): done at once with the grant, else a manager request */
  removeComp(p: { order_item_id: string; reason_code: string; note?: string }): Promise<HubResult<{ pending?: { alert_id: string } }>>;
  applyDiscount(p: { bill_ref: BillRef; kind: 'amount' | 'percent'; value: number; reason_code: string; note?: string; pin?: string }): Promise<HubResult<SheetResult>>;
  printCheckBill(p: { bill_ref: BillRef }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  printBillDocument(p: { doc: 'receipt' | 'credit_note'; ref_id: string; once?: true }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  openShift(p: { float_minor: number; as_drawer: boolean }): Promise<HubResult<OpenShiftResult>>;
  /** ⚠️ 05 v1.0.50 S2: this counter starts paying (Cash / Card / QR, split / mixed) — also the 20 s heartbeat */
  startPaying(p: { bill_ref: BillRef }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /** ⚠️ 05 v1.0.50 S2: this counter leaves the pay panel */
  stopPaying(p: { bill_id: string }): Promise<HubResult<{ bill_id: string; changed: boolean }>>;
  /** ⚠️ 02b v1.0.38 §6.6a S6b: Send on a held round of the bill */
  sendHeldOrder?(p: { order_id: string; at_pay?: true }): Promise<HubResult<{ order_id: string; sent: boolean }>>; // ⚠️ 02b v1.0.52 DN-B61: + at_pay
  /** ⚠️ 05 v1.0.50 S2: "I'll take it" — the hold moves to this counter */
  takeOverBill(p: { bill_id: string }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /**
   * ⚠️ 05 v1.0.60 QA7-2 (R7-2; replaces CD-1's showPayQr and QB-8's showPayAmount): what the customer display shows —
   * the bill this counter is paying now (`pay`: the mode picked and the hub's due at it, derived from the live hold on
   * every bill read), `paid` once a close took money, null = idle. Called on every change; never a cached bill.
   */
  showOnDisplay(p: DeskShow | null): void;
}

/** ⚠️ 05 v1.0.60 QA7-2 (R7-2): the one thing the customer display shows for the desk */
export type DeskShow = { kind: 'pay'; mode_id: string; amount_minor: number } | { kind: 'paid'; amount_minor: number; mode_id?: string }; // ⚠️ 05 v1.0.73 QA15-9: + mode_id
