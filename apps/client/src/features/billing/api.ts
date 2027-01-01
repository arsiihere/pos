import type { HubResult } from '../../api/hub-admin';
import { permitStateIn, type PermitState } from './final-permit';
import { newUlid } from '../../app/ulid';
import type { DoorPayment } from '../staff/orders/delivery/cash/door-list-model';
import type { EtaDraft } from '../staff/orders/contracts';
import type {
  BillHold,
  AddPaymentResult,
  BillByCodeResult,
  AdvancesToday,
  CountedOrNotes,
  RecordPettyCashPayload,
  BillPrint,
  BillRef,
  BillsTodayParams,
  BillsTodayRow,
  BillView,
  CardSettlementRow,
  BackupStatusView,
  CloseBusinessDayResult,
  CloseShiftResult,
  CloseSplitResult,
  CountShiftResult,
  ExplainDifferencePayload,
  ExplainDifferenceResult,
  FiscalStatusView,
  HandoverCountResult,
  MoneyFlagRow,
  OpenBillsBody,
  OpenShiftResult,
  PaymentModesBody,
  RecordCardSettlementResult,
  ReopenResult,
  RecordReturnRefundPayload,
  ReturnPreview, ShiftCountPreview,
  RecordReturnRefundResult,
  ReturnFromInvoicePayload,
  ReturnFromInvoiceResult,
  RecordPettyCashResult,
  SettlePettyAdvanceResult,
  PrintCartCheckBillResult,
  PrintCheckBillResult,
  SetSplitsPayload,
  SetSplitsResult,
  SheetResult,
  ShiftView,
  VarianceReason,
  RequestNote,
  ToVerifyRow,
  VerifyPaymentPayload,
  VerifyPaymentResult,
  VerifyState,
  XReportView,
  BusinessDayView,
  ZReportView,
} from './contracts';

// 05 §6 (task 34 on): the billing queries and commands on the staff api's query() / command() (the shell's own
// transport, features/staff/api.ts — no second client, socket or token).

/** ⚠️ 05 v1.0.93 D7F-3: `GET /queries/remove-preview` */
export interface RemovePreview {
  before_minor: number;
  after_minor: number;
  paid_minor: number;
}

export interface BillingTransport {
  /** ⚠️ 00 v1.16 CR-5: `opts.signal` — a read for a selection, never joined; aborted by the caller */
  query<T>(path: string, schema?: undefined, opts?: { signal?: AbortSignal }): Promise<HubResult<T>>;
  /** F §6.3 cursor pages (the Z list) */
  page<T>(path: string): Promise<HubResult<{ data: T; next_cursor: string | null }>>;
  command<T>(commandType: string, payload: unknown, opts?: { commandId?: string }): Promise<HubResult<T>>;
}

/** `path` + the set, non-empty params, URL-encoded, in the given order. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
  const qs = Object.entries(params)
    .filter((e): e is [string, string] => e[1] !== undefined && e[1] !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return qs === '' ? path : `${path}?${qs}`;
}

/** §6.1 query string of a bill ref (`bill_id`, else `seating_id`, else `order_id`). */
export function billQuery(ref: BillRef): string {
  const [k, v] = Object.entries(ref)[0] as [string, string];
  return `${k}=${encodeURIComponent(v)}`;
}

export interface BillingApi {
  /**
   * §6.2: every bill that still needs money, in server order (⚠️ 05 v1.0.41 DB-13: asked first, oldest asked first);
   * `floor_id` narrows it to one floor, ⚠️ DB-11 `q` searches it as bills-today does.
   */
  openBills(floor_id?: string, q?: string): Promise<HubResult<OpenBillsBody>>;
  /** ⚠️ 05 v1.0.41 DB-11 §6.2b: the day's closed and open bills, newest first, searchable; a page and its next cursor. */
  billsToday(params?: BillsTodayParams): Promise<HubResult<{ data: { bills: BillsTodayRow[] }; next_cursor: string | null }>>;
  /** ⚠️ 05 v1.0.41 DB-14 §6.1c: a scanned / typed bill code → its bill; unknown → 404 BILL_CODE_NOT_FOUND. */
  billByCode(code: string): Promise<HubResult<BillByCodeResult>>;
  /** §6.3: the check bill on the bill printer of the zone / floor (or `printer_id`). */
  printCheckBill(payload: { bill_ref: BillRef; printer_id?: string }): Promise<HubResult<PrintCheckBillResult>>;
  /**
   * ⚠️ 05 v1.0.35 §6.3a (OR-5; D9): the paper check bill of an unsent takeaway / parking cart, or of an addition cart
   * (`draft.adds_to_order_id`). Not queueable: sent on the staff transport only, never through the QueueStore.
   */
  printCartCheckBill(payload: { draft: EtaDraft & { adds_to_order_id?: string }; printer_id?: string }): Promise<HubResult<PrintCartCheckBillResult>>;
  /** §6.5: re-plan the open splits. A retry after a lost reply resends the same command_id (00 M47, handbook §10). */
  setSplits(payload: SetSplitsPayload): Promise<HubResult<SetSplitsResult>>;
  /** §6.1: the bill view (totals from the hub only). */
  bill(ref: BillRef, o?: { signal?: AbortSignal }): Promise<HubResult<BillView>>;
  /** §6.9: one payment on a split (dues, rounding and change come back). */
  /** §6.9; ⚠️ v1.0.37 (R2-1): `expected_due_minor` = the due field the amount is held to, as the screen shows it */
  /** ⚠️ 05 v1.0.50 S1: no `card_machine_id` (card machines removed; the hub ignores it from an older page) */
  addPayment(payload: { bill_ref: BillRef; split_no: number; mode_id: string; direction: 'in' | 'out'; amount_minor: number; expected_due_minor: number; tendered_minor?: number; reference?: string; tender_confirmed?: true }): Promise<HubResult<AddPaymentResult>>; // ⚠️ 05 v1.0.50 S6: QB-13's unsent removed
  /** §6.12: close a split; `expected_total_minor` = the total the screen showed (rule 7). */
  closeSplit(payload: { bill_ref: BillRef; split_no: number; expected_total_minor: number; buyer?: { name: string; tax_id: { type: string; value: string } }; /** ⚠️ 05 v1.0.101 FB-1 / v1.0.103 FB-12: true = Final with {AUTHORITY}, false = Final bill */ fiscalize?: boolean; /** ⚠️ 05 v1.0.103 FB-13: the approved Final bill request */ approval_alert_id?: string }): Promise<HubResult<CloseSplitResult>>; // ⚠️ 05 v1.0.50 S6: QB-13's unsent removed
  /** §6.13 (`reopen-bill`, approvable): reopen a CLOSED / PARTLY_PAID bill — a credit per closed split's sale invoice. */
  reopenBill(payload: { bill_id: string; reason_code: string; note?: string }): Promise<HubResult<ReopenResult>>;
  /** ⚠️ 05 v1.0.41 §6.13b (DB-12, `take-payment`): return units (or 'all') from a CLOSED bill's sale invoice — always a manager request. */
  returnFromInvoice(payload: ReturnFromInvoicePayload): Promise<HubResult<ReturnFromInvoiceResult>>;
  /** ⚠️ 05 v1.0.41 §6.13c (DB-12, `take-payment`): give a return's money back, per mode, from the caller's own shift; once only. */
  recordReturnRefund(payload: RecordReturnRefundPayload): Promise<HubResult<RecordReturnRefundResult>>;
  /** §6.10 (take-payment; another's payment also close-shift-for-others): remove a payment of an open split, with its reason. */
  removePayment(payload: { payment_id: string; reason_code?: 'wrong_mode' | 'wrong_amount' | 'customer_changed' | 'other'; note?: string }): Promise<HubResult<{ payment_id: string; bill_id: string; split_no: number; pending?: { alert_id: string } }>>;
  /** §6.11 (approvable): close without buyer details; holds for every later split and after a reopen. */
  waiveBuyerId(payload: { bill_id?: string; order_id?: string; note?: string }): Promise<HubResult<SheetResult | { bill_id: string; changed: false; reason: 'not_required' }>>;
  /** §6.6 (approvable) / §6.7: the whole bill's discount. */
  applyDiscount(payload: { bill_ref: BillRef; kind: 'amount' | 'percent'; value: number; reason_code: string; note?: string; pin?: string }): Promise<HubResult<SheetResult>>;
  removeDiscount(payload: { bill_id: string; reason_code: string; note?: string }): Promise<HubResult<SheetResult>>;
  /** ⚠️ 05 v1.0.41 DB-6: the one-tap service charge on a dine-in bill (`take-payment`, never a request). */
  /** §6.8; ⚠️ 05 v1.0.50 S7: the manager request (remove-service-charge, approvable) to remove the charge from one bill. */
  removeServiceCharge(payload: { bill_ref: BillRef; reason_code: string; note?: string }): Promise<HubResult<SheetResult>>;
  /** ⚠️ 05 v1.0.74 QA16-10: §6.14 `RemoveComp` (approvable) — undo a free item */
  removeComp(payload: { order_item_id: string; reason_code: string; note?: string }): Promise<HubResult<{ pending: { alert_id: string } } | { removed: { units: number; comp_minor: number } }>>;
  /** 01d: the requester takes back an open request. */
  withdrawRequest(alert_id: string): Promise<HubResult<unknown>>;
  /** §6.23a: the branch's active printers by name (the Print to picker; read when it opens). */
  billPrinters(): Promise<HubResult<{ printers: Array<{ printer_id: string; name: string }> }>>;
  /** §6.23 (B18): move a waiting / failed bill-document job to another printer; the job's new status comes back. */
  retargetBillPrint(payload: { job_id: string; printer_id: string }): Promise<HubResult<Omit<BillPrint, 'doc_kind'> & { printer_id: string }>>;
  /** §6.22: reprint a receipt / credit note (REPRINT; the full buyer ID only on that customer's receipt). */
  /** §6.22: `ref_id` is the invoice id (a receipt: the sale invoice's; ⚠️ 05 v1.0.50 QD-7: a credit note: the return's
   *  `credit_invoice_id`, never the printed `credit_invoice_ref` → 404 INVOICE_NOT_FOUND) */
  printBillDocument(payload: { doc: 'receipt' | 'credit_note'; ref_id: string; printer_id?: string; once?: true }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  /** §6.16: a shift (absent → the caller's open one; none → 404 SHIFT_NOT_FOUND). Blind until counted (B23). */
  shift(shift_id?: string): Promise<HubResult<ShiftView>>;
  /** §6.15: open the caller's shift with its starting cash; `as_drawer` takes this device's drawer. */
  openShift(payload: { float_minor: number; as_drawer: boolean }): Promise<HubResult<OpenShiftResult>>;
  /** §6.17: the blind count, which also closes the shift (the drawer is free at once). */
  /** ⚠️ 05 v1.0.59 QA7-3: `reason_code` is required when the count differs (the hub refuses VALIDATION_FAILED reason_code) */
  countShift(payload: { shift_id: string; note?: string; reason_code?: string } & CountedOrNotes): Promise<HubResult<CountShiftResult>>;
  /** §6.18: close without a count (`skip-blind-count`). */
  closeShift(payload: { shift_id: string; skip_count: true; note?: string }): Promise<HubResult<CloseShiftResult>>;
  /** §6.19 (⚠️ 05 v1.0.40 DG-7): count the drawer and hand it to `to_staff_id` — the giver's shift closes, theirs opens. */
  handoverCount(payload: { shift_id: string; to_staff_id: string; reason_code?: string; note?: string } & CountedOrNotes): Promise<HubResult<HandoverCountResult>>;
  /** ⚠️ 05 v1.0.46 DB-44: the counter explains a pending difference (reason chip + note); a later one replaces it. */
  explainDifference(payload: ExplainDifferencePayload): Promise<HubResult<ExplainDifferenceResult>>;
  /** ⚠️ 05 v1.0.46 DB-44: the variance request's latest reason and note (the approver's card). */
  varianceReason(alert_id: string): Promise<HubResult<VarianceReason>>;
  /** ⚠️ 05 v1.0.56 L3 (R5-45): any manager request's reason and note (the approver's card). */
  requestNote(alert_id: string, kind?: string): Promise<HubResult<RequestNote>>;
  /** ⚠️ 05 v1.0.103 FB-13 (1) */
  finalPermitState(alert_id: string): Promise<PermitState>;
  /** ⚠️ 05 v1.0.57 P9 (R6-11): the bill's real new cash total with this discount instead of its own */
  discountPreview(ref: BillRef, d: { kind: 'amount' | 'percent'; value: number }): Promise<HubResult<{ total_minor: number; discount_minor: number; replaces: { kind: 'amount' | 'percent'; value: number } | null }>>;
  /** ⚠️ 05 v1.0.86 QA23-2: an equal split of n as SetSplits will quote it — each share by cash and by card */
  splitPreview(ref: BillRef, n: number): Promise<HubResult<{ shares: Array<{ split_no: number; cash_minor: number; digital_minor: number }> }>>;
  /** ⚠️ 05 v1.0.93 D7F-3: the bill's cash total before and after RemoveItems' plan of `lines`, and what it was paid */
  removePreview(order_id: string, lines: ReadonlyArray<{ order_item_id: string; units?: number }>): Promise<HubResult<RemovePreview>>;
  /** ⚠️ 05 v1.0.41 DB-15 (`view-reports`): the money-trail flags of a business day (default: today). */
  moneyFlags(business_date?: string): Promise<HubResult<MoneyFlagRow[]>>;
  /** §6.26: the open day's X (staff ids only; names in `staff_names`). */
  xReport(): Promise<HubResult<XReportView>>;
  /** ⚠️ 05 v1.0.81 QA21-6 / -19: the business day's window (open, else the last closed one) — every "today" range */
  businessDay(): Promise<HubResult<BusinessDayView>>;
  /** §6.26 (R-85): the Z list, newest `z_no` first, 20 a page; `cursor` from the previous page. */
  zReports(cursor: string | null): Promise<HubResult<{ data: { reports: ZReportView[] }; next_cursor: string | null }>>;
  /** §6.26 (R-85): the Z of one date, newest `z_no` first (a date closed twice has two). */
  zReportOf(business_date: string): Promise<HubResult<{ data: { reports: ZReportView[] }; next_cursor: string | null }>>;
  /** ⚠️ 05 v1.0.74 QA16-1: ONE closed day by its DR number (a date may hold two closes): that date's reports, the one with `z_no` */
  zReportByNo(business_date: string, z_no: number): Promise<HubResult<ZReportView | null>>;
  /** 01a §6.18b with 05's guard (§6.25): `409 DAY_CLOSE_BLOCKED { reason, <list>, count }` while something blocks. */
  closeBusinessDay(): Promise<HubResult<CloseBusinessDayResult>>;
  /** 10 v0.20 §4.2 (05 v1.0.97 B-2, `close-business-day`): the backup state the day-close result shows. */
  backupStatus(): Promise<HubResult<BackupStatusView>>;
  /** §6.24 (`close-business-day`): orders that stay open into tomorrow. */
  carryOverOrders(payload: { order_ids: string[]; reason_code: string; note?: string }): Promise<HubResult<{ business_date: string; order_ids: string[] }>>;
  /** §6.22 (R-87, `view-reports`): print the open day's X, or the Z of a date (its latest `z_no`); no printer → `printed: false`. */
  printReport(payload: { doc: 'x_report' } | { doc: 'z_report'; ref_id: string }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  /** ⚠️ 05 v1.0.67 SM-4 (system map B7.2): the shift report slip of a counted shift (manage-own-shift) */
  printShiftReport(payload: { shift_id: string }): Promise<HubResult<{ printed: boolean; job_id: string | null; printer_name: string | null }>>;
  /** §6.27: the fiscal line's figures (never a token). */
  fiscalStatus(): Promise<HubResult<FiscalStatusView>>;
  /** ⚠️ 05 v1.0.101 FB-10 / v1.0.103 FB-13c: "Send to {AUTHORITY}" — sent, already sent, or a manager asked */
  fiscalizeLater(invoice_id: string): Promise<HubResult<{ changed: boolean } | { pending: { alert_id: string } }>>;
  /** §6.28 (`close-business-day`): resend the pending invoices now (a rejected one is not resent). */
  retryFiscalNow(): Promise<HubResult<{ pending_count: number }>>;
  /** §6.20 (approvable): an advance / cash out / cash in on the caller's money shift; `{ pending }` when a request was raised. */
  recordPettyCash(payload: RecordPettyCashPayload): Promise<HubResult<RecordPettyCashResult>>;
  /** ⚠️ 05 v1.0.41 DB-18: a person's daily advance cap used / left and their unsettled advances. */
  advancesToday(staff_id: string): Promise<HubResult<AdvancesToday>>;
  /** §6.20: spent + returned = the advance (the hub checks); ⚠️ 05 v1.0.40 DG-3: always a request; the returned cash lands on the caller's shift. */
  settlePettyAdvance(payload: { entry_id: string; spent_minor: number; returned_minor: number; note?: string }): Promise<HubResult<SettlePettyAdvanceResult>>;
  /** ⚠️ 05 v1.0.41 DB-1 (`take-payment`): the active payment modes (wallet, code rule, QR); ⚠️ S1: every card method is a mode. */
  paymentModes(): Promise<HubResult<PaymentModesBody>>;
  /** ⚠️ 05 v1.0.41 DB-4: the To verify list (a manager: every row; a cashier: own shift's), oldest first, a page of 50. */
  toVerify(o?: { business_date?: string; state?: VerifyState | 'all'; cursor?: string | null }): Promise<HubResult<{ data: { payments: ToVerifyRow[] }; next_cursor: string | null }>>;
  /** ⚠️ 05 v1.0.41 DB-4 (`close-shift-for-others`; never one's own payment): tick a QR / wallet payment verified or flag it. */
  verifyPayment(payload: VerifyPaymentPayload): Promise<HubResult<VerifyPaymentResult>>;
  /** ⚠️ 12r v0.10 §6.7a: the payments made at the door, 30 days, newest first, 50 a page */
  doorPayments(cursor: string | null): Promise<HubResult<{ data: { payments: DoorPayment[] }; next_cursor: string | null }>>;
  /** ⚠️ 05 v1.0.50 S1 (`close-shift-for-others`): POS total vs the typed total, per card method. */
  cardSettlement(business_date?: string): Promise<HubResult<CardSettlementRow[]>>;
  /** ⚠️ 05 v1.0.50 S1 (`close-shift-for-others`; day open): a card method's typed total; re-recording replaces it. */
  recordCardSettlement(payload: { mode_id: string; typed_total_minor: number; typed_refunds_minor?: number; note?: string }): Promise<HubResult<RecordCardSettlementResult>>;
  /** ⚠️ 05 v1.0.50 S2: this counter starts paying (also the 20 s heartbeat) → the bill's `hold`; another live holder → 409 BILL_HELD_ELSEWHERE. */
  startPaying(payload: { bill_ref: BillRef }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /** ⚠️ 05 v1.0.50 S2: this counter leaves the pay panel → its hold ends. */
  stopPaying(payload: { bill_id: string }): Promise<HubResult<{ bill_id: string; changed: boolean }>>;
  /** ⚠️ 02b v1.0.38 §6.6a S6b */
  sendHeldOrder(payload: { order_id: string; at_pay?: true }): Promise<HubResult<{ order_id: string; sent: boolean }>>; // ⚠️ 02b v1.0.52 DN-B61: + at_pay
  /** ⚠️ 05 v1.0.50 S2: "I'll take it" → the hold moves here (BillTakenOver). */
  takeOverBill(payload: { bill_id: string }): Promise<HubResult<{ bill_id: string; hold: BillHold }>>;
  /** ⚠️ 05 v1.0.48 R2-Q2 (QB-2): the return's credit and refunds by mode, before asking (the hub's one computation). */
  returnPreview(invoice_id: string, lines: Array<{ order_item_id: string; units: number }> | 'all'): Promise<HubResult<ReturnPreview>>;
  /** ⚠️ 05 v1.0.55 QA5-44 (R5-44): the difference of a count before the close (nothing written) */
  shiftCountPreview(shift_id: string, counted_minor: number): Promise<HubResult<ShiftCountPreview>>;
}

// One map for every billing api instance of the page (each screen builds its own over the shell's transport): a resend
// after a lost reply keeps its command_id even if the button that sent it was mounted again (a reprint prints once).
const pending = new Map<string, string>();

export function billingApi(staff: BillingTransport, newCommandId: () => string = () => newUlid()): BillingApi {
  // a command's id is kept per command type + payload until the hub answers (a network error keeps it), as the KDS
  // api does (features/kds/actions/actions.ts): a resend after a lost reply is the same command, applied once
  async function command<T>(type: string, payload: object): Promise<HubResult<T>> {
    // `note`, `reference` and `tendered_minor` are left out of the key: the hub leaves `note` / `reference` out of the
    // payload hash (hashOmit, row H-4, H16-7), and a payment's reference is never kept on the client (B30, H1-20).
    // A resend after a lost reply with only those edited is the same command — never a second payment; a changed
    // tendered then meets the hub's same-id check instead of minting a new payment
    // `buyer` too (CloseSplit `hashOmit: ['buyer']`, B19): a buyer ID is never held in this map, and a resend with a
    // corrected buyer is the same close
    // paid_to (petty cash) is free text the hub leaves out of its hash too (H-4)
    // ⚠️ 05 v1.0.103 D-10: a refund's `reference` (RecordReturnRefund) is left out of the key the same way (hashOmit)
    const { note: _n, reference: _r, tendered_minor: _t, buyer: _b, paid_to: _p, ...hashed } = payload as { note?: unknown; reference?: unknown; tendered_minor?: unknown; buyer?: unknown; paid_to?: unknown };
    void _p;
    void _n;
    void _r;
    void _t;
    void _b;
    const key = `${type} ${JSON.stringify(hashed)}`;
    let commandId = pending.get(key);
    if (commandId === undefined) pending.set(key, (commandId = newCommandId()));
    const answer = await staff.command<T>(type, payload, { commandId });
    if (answer.ok || answer.error.kind !== 'network') pending.delete(key);
    return answer;
  }
  return {
    printCheckBill: (payload) => command<PrintCheckBillResult>('PrintCheckBill', payload),
    printCartCheckBill: (payload) => command<PrintCartCheckBillResult>('PrintCartCheckBill', payload),
    setSplits: (payload) => command<SetSplitsResult>('SetSplits', payload),
    bill: (ref, o) => (o?.signal === undefined ? staff.query<BillView>(`/queries/bill?${billQuery(ref)}`) : staff.query<BillView>(`/queries/bill?${billQuery(ref)}`, undefined, { signal: o.signal })),
    addPayment: (payload) => command<AddPaymentResult>('AddPayment', payload),
    closeSplit: (payload) => command<CloseSplitResult>('CloseSplit', payload),
    removePayment: (payload) => command('RemovePayment', payload),
    reopenBill: (payload) => command<ReopenResult>('ReopenBill', payload),
    returnFromInvoice: (payload) => command<ReturnFromInvoiceResult>('ReturnFromInvoice', payload),
    recordReturnRefund: (payload) => command<RecordReturnRefundResult>('RecordReturnRefund', payload),
    applyDiscount: (payload) => command<SheetResult>('ApplyDiscount', payload),
    removeDiscount: (payload) => command<SheetResult>('RemoveDiscount', payload),
    removeServiceCharge: (payload) => command<SheetResult>('RemoveServiceCharge', payload),
    removeComp: (payload) => command('RemoveComp', payload),
    withdrawRequest: (alert_id) => command<unknown>('WithdrawRequest', { alert_id }),
    waiveBuyerId: (payload) => command('WaiveBuyerId', payload),
    billPrinters: () => staff.query('/queries/bill-printers'),
    retargetBillPrint: (payload) => command('RetargetBillPrint', payload),
    printBillDocument: (payload) => command('PrintBillDocument', payload),
    shift: (shift_id) => staff.query<ShiftView>(shift_id === undefined ? '/queries/shift' : `/queries/shift?shift_id=${encodeURIComponent(shift_id)}`),
    openShift: (payload) => command<OpenShiftResult>('OpenShift', payload),
    countShift: (payload) => command<CountShiftResult>('CountShift', payload),
    closeShift: (payload) => command<CloseShiftResult>('CloseShift', payload),
    handoverCount: (payload) => command<HandoverCountResult>('HandoverCount', payload),
    explainDifference: (payload) => command<ExplainDifferenceResult>('ExplainDifference', payload),
    varianceReason: (alert_id) => staff.query<VarianceReason>(`/queries/variance-reason?alert_id=${encodeURIComponent(alert_id)}`),
    requestNote: async (alert_id, kind) => {
      if (kind !== 'rider_short') return staff.query<RequestNote>(`/queries/request-note?alert_id=${encodeURIComponent(alert_id)}`);
      // ⚠️ 12 v1.7 D-1 (a), H4-m15 (12r QA R-86): a rider's short has its note on its row of the requests to answer (`note_now`,
      // answerers only); its reason is the card's own
      const r = await staff.query<{ requests: ReadonlyArray<{ alert_id: string; note_now?: string }> }>('/queries/requests-to-answer');
      if (!r.ok) return r;
      const row = r.data.requests.find((x) => x.alert_id === alert_id);
      // 12r QA R-88: not in the list is no answer (never "no note")
      return row === undefined ? { ok: false, error: { kind: 'network' } } : { ok: true, data: { alert_id, kind, reason_code: null, note: row.note_now ?? null } };
    },
    // ⚠️ 05 v1.0.103 FB-13 (1): the Final bill request's state from 01d my-requests (not listed = answered and closed)
    finalPermitState: async (alert_id) => {
      const r = await staff.query<{ requests?: unknown }>('/queries/my-requests');
      if (!r.ok) return 'pending';
      return permitStateIn(Array.isArray(r.data.requests) ? r.data.requests : [], alert_id);
    },
    discountPreview: (ref, d) => {
      const [k, v] = Object.entries(ref)[0] as [string, string];
      return staff.query(`/queries/discount-preview?${k}=${encodeURIComponent(v)}&kind=${d.kind}&value=${d.value}`);
    },
    removePreview: (order_id, lines) => staff.query(`/queries/remove-preview?order_id=${encodeURIComponent(order_id)}&lines=${encodeURIComponent(JSON.stringify(lines))}`),
    splitPreview: (ref, n) => {
      const [k, v] = Object.entries(ref)[0] as [string, string];
      return staff.query(`/queries/split-preview?${k}=${encodeURIComponent(v)}&n=${n}`);
    },
    moneyFlags: (business_date) =>
      staff.query<MoneyFlagRow[]>(business_date === undefined ? '/queries/money-flags' : `/queries/money-flags?business_date=${encodeURIComponent(business_date)}`),
    xReport: () => staff.query<XReportView>('/queries/x-report'),
    businessDay: () => staff.query<BusinessDayView>('/queries/business-day'),
    zReports: (cursor) => staff.page<{ reports: ZReportView[] }>(`/queries/z-reports?limit=20${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`),
    zReportOf: (business_date) => staff.page<{ reports: ZReportView[] }>(`/queries/z-reports?business_date=${encodeURIComponent(business_date)}&limit=1`),
    zReportByNo: async (business_date, z_no) => {
      const r = await staff.page<{ reports: ZReportView[] }>(`/queries/z-reports?business_date=${encodeURIComponent(business_date)}&limit=50`);
      return r.ok ? { ok: true as const, data: r.data.data.reports.find((z) => z.z_no === z_no) ?? null } : r;
    },
    closeBusinessDay: () => command<CloseBusinessDayResult>('CloseBusinessDay', {}),
    backupStatus: () => staff.query<BackupStatusView>('/backup/status'),
    carryOverOrders: (payload) => command('CarryOverOrders', payload),
    printReport: (payload) => command('PrintReport', payload),
    printShiftReport: (payload) => command('PrintShiftReport', payload),
    fiscalStatus: () => staff.query<FiscalStatusView>('/queries/fiscal-status'),
    fiscalizeLater: (invoice_id) => command('FiscalizeLater', { invoice_id }),
    retryFiscalNow: () => command<{ pending_count: number }>('RetryFiscalNow', {}),
    recordPettyCash: (payload) => command<RecordPettyCashResult>('RecordPettyCash', payload),
    advancesToday: (staff_id) => staff.query<AdvancesToday>(`/queries/advances-today?staff_id=${encodeURIComponent(staff_id)}`),
    settlePettyAdvance: (payload) => command<SettlePettyAdvanceResult>('SettlePettyAdvance', payload),
    // ⚠️ 05 v1.0.41 DB-1, DB-4, DB-5 (lane A1)
    paymentModes: () => staff.query<PaymentModesBody>('/queries/payment-modes'),
    toVerify: (o = {}) => {
      const qs = new URLSearchParams({ limit: '50' });
      if (o.business_date !== undefined) qs.set('business_date', o.business_date);
      if (o.state !== undefined) qs.set('state', o.state);
      if (o.cursor !== undefined && o.cursor !== null) qs.set('cursor', o.cursor);
      return staff.page<{ payments: ToVerifyRow[] }>(`/queries/to-verify?${qs.toString()}`);
    },
    doorPayments: (cursor) => staff.page<{ payments: DoorPayment[] }>(`/queries/door-payments${cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`}`),
    verifyPayment: (payload) => command<VerifyPaymentResult>('VerifyPayment', payload),
    cardSettlement: (business_date) =>
      staff.query<CardSettlementRow[]>(business_date === undefined ? '/queries/card-settlement' : `/queries/card-settlement?business_date=${encodeURIComponent(business_date)}`),
    recordCardSettlement: (payload) => command<RecordCardSettlementResult>('RecordCardSettlement', payload),
    // ⚠️ 05 v1.0.50 S2
    startPaying: (payload) => command<{ bill_id: string; hold: BillHold }>('StartPaying', payload),
    stopPaying: (payload) => command<{ bill_id: string; changed: boolean }>('StopPaying', payload),
    sendHeldOrder: (payload) => command<{ order_id: string; sent: boolean }>('SendHeldOrder', payload),
    takeOverBill: (payload) => command<{ bill_id: string; hold: BillHold }>('TakeOverBill', payload),
    shiftCountPreview: (shift_id, counted_minor) => staff.query<ShiftCountPreview>(withQuery('/queries/shift-count-preview', { shift_id, counted_minor: String(counted_minor) })),
    returnPreview: (invoice_id, lines) =>
      staff.query<ReturnPreview>(`/queries/return-preview?invoice_id=${encodeURIComponent(invoice_id)}&lines=${encodeURIComponent(lines === 'all' ? 'all' : JSON.stringify(lines))}`),
    openBills: (floor_id, q) => staff.query<OpenBillsBody>(withQuery('/queries/open-bills', { floor_id, q })),
    billsToday: (params = {}) =>
      staff.page<{ bills: BillsTodayRow[] }>(
        withQuery('/queries/bills-today', { q: params.q, state: params.state, shift: params.shift, cursor: params.cursor ?? undefined, limit: params.limit === undefined ? undefined : String(params.limit) }),
      ),
    billByCode: (code) => staff.query<BillByCodeResult>(withQuery('/queries/bill-by-code', { code })),
  };
}
