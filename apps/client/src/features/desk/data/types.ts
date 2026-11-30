import type { HubResult } from '../../../api/hub-admin';
import type {
  AddPaymentResult,
  AdvancesToday,
  BillByCodeResult,
  BillRef,
  BillsTodayRow,
  BillHold,
  BillView,
  RecordStrayCardChargePayload,
  RecordStrayCardChargeResult,
  BillViewPayment,
  BillViewReturn,
  BillViewSplit,
  CardSettlementRow,
  CloseSplitResult,
  FiscalStatusView,
  MoneyFlagRow,
  OpenBillRow,
  OpenShiftResult,
  PaymentModeView,
  ShiftView,
  SheetResult,
  StartCardPaymentPayload,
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
  /** UI gap U-4: bills closed in this shift — no 05 row; the live adapter counts the shift's payments */
  bills_count: number;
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
  /** ⚠️ 05 v1.0.48 QB-13 (R2-34): dine-in / parking lines not sent to the kitchen yet — fire them in this close, or pack */
  unsent?: UnsentChoice;
};

/** ⚠️ 05 v1.0.48 QB-13: the cashier's answer for lines not sent yet on a closing request */
export type UnsentChoice = 'send_now' | 'pack';

/** DB-5 an active card machine of the branch */
export interface CardMachine {
  machine_id: string;
  name: string;
}

/** Everything the desk screens call. One instance per desk (built over the shell's transport). */
export interface DeskData {
  openBills(): Promise<HubResult<OpenBillsDesk>>;
  bill(ref: BillRef): Promise<HubResult<DeskBill>>;
  paymentModes(): Promise<HubResult<PaymentModeRow[]>>;
  /** ⚠️ 05 v1.0.47 QA-20 (F1; DB-5): the branch's active card machines (`payment-modes` `card_machines`) */
  cardMachines(): Promise<HubResult<CardMachine[]>>;
  /** 404 SHIFT_NOT_FOUND = no own open shift */
  shift(): Promise<HubResult<DeskShift>>;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-19): `shift: 'mine'` = only the caller's open shift's bills ("Paid · my shift") */
  billsToday(o: { q?: string; state?: 'all' | 'paid' | 'open'; cursor?: string | null; shift?: 'mine' }): Promise<HubResult<{ data: DeskTodayRow[]; next_cursor: string | null }>>;
  billByCode(code: string): Promise<HubResult<BillByCode>>;
  advancesToday(staff_id: string): Promise<HubResult<AdvancesToday>>;
  toVerify(o: { state?: 'unverified' | 'flagged' | 'verified' | 'all' }): Promise<HubResult<{ data: ToVerifyRow[]; next_cursor: string | null }>>;
  cardSettlement(): Promise<HubResult<CardSettlementRow[]>>;
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;
  /** ⚠️ 05 v1.0.48 QB-9 (R2-11): the PRA status (§6.27) the bill's footer reads; absent = not known (no line) */
  fiscalStatus?(): Promise<HubResult<FiscalStatusView>>;

  addPayment(p: AddPaymentPayload): Promise<HubResult<AddPaymentResult>>;
  closeSplit(p: { bill_ref: BillRef; split_no: number; expected_total_minor: number; unsent?: UnsentChoice }): Promise<HubResult<CloseSplitResult>>;
  removePayment(p: { payment_id: string; reason_code: 'wrong_mode' | 'wrong_amount' | 'customer_changed' | 'other'; note?: string }): Promise<HubResult<{ payment_id: string; pending?: { alert_id: string } }>>;
  /** DB-6 */
  /** ⚠️ 05 v1.0.48 QB-11 (R2-20): a removal after the check bill carries the reason the cashier picked */
  setServiceCharge(p: { bill_ref: BillRef; on: boolean; reason_code?: string; note?: string }): Promise<HubResult<{ bill_id: string; changed: boolean; pending?: { alert_id: string } }>>;
  applyDiscount(p: { bill_ref: BillRef; kind: 'amount' | 'percent'; value: number; reason_code: string; note?: string }): Promise<HubResult<SheetResult>>;
  printCheckBill(p: { bill_ref: BillRef }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  printBillDocument(p: { doc: 'receipt' | 'credit_note'; ref_id: string }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  openShift(p: { float_minor: number; as_drawer: boolean }): Promise<HubResult<OpenShiftResult>>;
  /** ⚠️ 05 v1.0.47 QA-10 / QA-23 (F13): the card lane started on this device's machine (bill view `card_on_machine`) */
  startCardPayment(p: StartCardPaymentPayload): Promise<HubResult<unknown>>;
  /** ⚠️ 05 v1.0.47 QA-10 / QA-23 (F13): the card was not charged — the marker cleared */
  cancelCardPayment(p: { bill_ref: BillRef }): Promise<HubResult<unknown>>;
  /** ⚠️ 05 v1.0.50 S2: this counter starts paying (Cash / Card / QR, split / mixed) — also the 20 s heartbeat */
  startPaying(p: { bill_ref: BillRef }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /** ⚠️ 05 v1.0.50 S2: this counter leaves the pay panel */
  stopPaying(p: { bill_id: string }): Promise<HubResult<{ bill_id: string; changed: boolean }>>;
  /** ⚠️ 05 v1.0.50 S2: "I'll take it" — the hold moves to this counter */
  takeOverBill(p: { bill_id: string }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /** ⚠️ 05 v1.0.48 QB-1 (R2-Q1): "Yes, it was charged" on a bill already paid / closed — recorded, a manager alerted */
  recordStrayCardCharge(p: RecordStrayCardChargePayload): Promise<HubResult<RecordStrayCardChargeResult>>;
  /** 05a v1.0.10 CD-1 / v1.0.11 CD-2: the customer display shows this mode's QR and amount (null clears it) */
  showPayQr(p: { bill_ref: BillRef; mode_id: string; amount_minor: number } | null): void;
  /** ⚠️ 05 v1.0.48 QB-8 (R2-16): a cash / card payment shows the bill and its amount at that method on the customer
   *  display (null clears it); absent = no display */
  showPayAmount?(p: { bill_ref: BillRef; lines: Array<{ name: string; qty: number; line_minor: number | null }>; total_minor: number } | null): void;
}
