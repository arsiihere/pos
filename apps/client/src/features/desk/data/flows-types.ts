import type { BillRef, RecordPettyCashResult, ReopenResult, ReturnPreview, SetSplitsPayload, SetSplitsResult, SettlePettyAdvanceResult } from '../../billing/contracts';
import type { DeskBill, DeskData, DeskPayment, HubResult } from './types';

// 05 v1.0.43 DU-4, DU-15 – DU-19 (lane U2, desk flows): what the split / discount / paid today / reopen / return /
// payments-on-a-bill / petty / advance / drawer / drop screens call beyond DeskData. Typed from 05 v1.0.41 rows DB-6,
// DB-7, DB-9, DB-11, DB-12, DB-18 – DB-20 and 05 v1.0.40 DG-1 – DG-5 (lane-05/desk-build), plus today's billing api
// (SetSplits, ReopenBill, RecordPettyCash, SettlePettyAdvance, WithdrawRequest). PHASE 1: the fixture
// (data/flows-fixture.ts) or today's hub + FIXTURE defaults (data/flows-hybrid.ts); PHASE 2 swaps both for
// desk-build's billing api.

/** the signed-in person (the shell's session): "own" payments (DG-5) and "never to yourself" (DG-1) */
export interface DeskMe {
  staff_id: string;
  name: string;
}

/** the 01d request kinds the desk raises (05 v1.0.40 DG-2 / DG-3 / DG-5, v1.0.41 DB-9 / DB-12) */
export type FlowRequestKind = 'discount' | 'reopen' | 'return_items' | 'petty_cash' | 'petty_settle' | 'remove_payment';

/** 01d `GET /queries/my-requests` row as the desk reads it. UI gap U-5 (no 05 row): the answer's device name. */
export interface RequestAnswer {
  alert_id: string;
  kind: FlowRequestKind | string;
  state: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'closed';
  raised_at: number;
  answerer_name: string | null;
  answer_device_name: string | null;
  answered_at: number | null;
}

/** ⚠️ 05 v1.0.47 QA-29 (F23): one of my own requests still waiting (01d my-requests, state pending) — its lock line
 *  ("T11 · Discount · Sana", never an amount) */
export interface MyWaiting {
  alert_id: string;
  kind: string;
  raised_at: number;
  text: string;
  /** ⚠️ 01d v1.3.41 QA26-5: who it waits for (my-requests `waiting_for`, shown through waitingForText); null / absent = not sent */
  waiting_for?: string[] | null;
  /** ⚠️ 14 v0.3 P-24: a supplier's payment: the button says Withdraw, as the same request does under "Suppliers to pay" */
  withdraw?: boolean;
}

/** who approved a reopen / return (UI gap U-6: 01d answer facts on the bill view — approver, device, time) */
export interface ApprovalFacts {
  by_name: string;
  device_name: string | null;
  at: number;
}

/** DB-19 `undo_until` + UI gap U-7: the payment's time (the payment row "Sana · 2:05 PM") */
export interface FlowPayment extends DeskPayment {
  recorded_at?: number | null;
}

/** DB-12 `returns[]` + UI gap U-6 (what came back, why, who approved) */
export interface FlowReturn {
  return_id: string;
  credit_invoice_ref: string;
  /** ⚠️ 05 v1.0.50 QD-7 (R3-7): the credit note's invoice id — PrintBillDocument's `ref_id` (§6.22 takes the id, never
   *  the ref); absent = the hub does not give it yet (no print is sent) */
  credit_invoice_id?: string;
  credit_minor: number;
  refunds: Array<{ mode_id: string; amount_minor: number }>;
  refunded: boolean;
  at: number;
  lines?: Array<{ order_item_id: string; units: number }>;
  /** ⚠️ 05 v1.0.81 QA21-1: the receipt it was returned from */
  invoice_id?: string;
  reason_code?: string;
  /** ⚠️ 05 v1.0.88 QA23-8 (counter): the return's typed note ("Guest changed mind before cooking") */
  note?: string | null;
  approved?: ApprovalFacts | null;
}

/** the bill view the flows read: DeskBill + the optional UI-gap facts above */
export interface FlowBill extends DeskBill {
  returns: FlowReturn[];
  /** UI gap U-6: the last reopen of this bill — credit note and who approved it (ReopenGiveBack facts) */
  reopened?: { credit_invoice_ref: string; approved: ApprovalFacts | null } | null;
}

export const asFlowBill = (b: DeskBill): FlowBill => b as FlowBill;
export const paymentsOf = (b: DeskBill): FlowPayment[] => b.splits.flatMap((s) => s.payments as FlowPayment[]);

/** DB-12 */
export type ReturnReason = 'cold' | 'wrong_item' | 'quality' | 'late' | 'other';
export interface ReturnFromInvoicePayload {
  invoice_id: string;
  lines: Array<{ order_item_id: string; units: number }> | 'all';
  reason_code: ReturnReason;
  note?: string;
}

/** §6.20 + DB-9 (`drop`, `bag_no`) */
export interface PettyPayload {
  kind: 'out' | 'in' | 'advance' | 'drop';
  amount_minor: number;
  category_id?: string;
  paid_to?: string;
  advance_staff_id?: string;
  bag_no?: string;
  note?: string;
}

/** G-17: OpenCashDrawer (no 05 row yet; MAPPING "client missing today") */
export type DrawerReason = 'change_for_customer' | 'check_cash' | 'other';

export interface FlowsData {
  me(): DeskMe | null;
  /** §6.5 SetSplits (equal / items / amount / none) */
  setSplits(p: SetSplitsPayload): Promise<HubResult<SetSplitsResult>>;
  /** 01d WithdrawRequest ("Take back") */
  withdrawRequest(alert_id: string): Promise<HubResult<unknown>>;
  /** 01d my-requests, one row (the waiting card follows it) */
  request(alert_id: string): Promise<HubResult<RequestAnswer>>;
  /** ⚠️ 05 v1.0.47 QA-29 (F23): my requests still waiting (01d my-requests), each with Take back on the desk */
  myRequests?(): Promise<HubResult<MyWaiting[]>>;
  /** §6.13 ReopenBill (approvable: a manager on their phone) */
  reopenBill(p: { bill_id: string; reason_code: string; note?: string }): Promise<HubResult<ReopenResult>>;
  /** DB-12 ReturnFromInvoice — always a `return_items` request */
  returnFromInvoice(p: ReturnFromInvoicePayload): Promise<HubResult<{ pending: { alert_id: string } }>>;
  /** DB-12 RecordReturnRefund — the money goes out, once. ⚠️ 05 v1.0.50 S8: in cash from this drawer, `{ return_id }` only */
  recordReturnRefund(p: { return_id: string; mode_id?: string; reference?: string }): Promise<HubResult<{ return_id: string; refunds: Array<{ mode_id: string; amount_minor: number }>; credit_invoice_id?: string }>>; // ⚠️ 05 v1.0.50 QD-7: + credit_invoice_id (additive)
  /** ⚠️ 05 v1.0.48 QB-2 (R2-Q2): the hub's figure of a return before it is asked (`GET /queries/return-preview`) */
  returnPreview?(invoice_id: string, lines: Array<{ order_item_id: string; units: number }> | 'all'): Promise<HubResult<ReturnPreview>>;
  /** §6.20 RecordPettyCash (+ DB-9 `drop`; DG-2 an advance always asks) */
  recordPettyCash(p: PettyPayload): Promise<HubResult<RecordPettyCashResult>>;
  /** DG-3 SettlePettyAdvance — always a `petty_settle` request */
  settlePettyAdvance(p: { entry_id: string; spent_minor: number; returned_minor: number; note?: string }): Promise<HubResult<SettlePettyAdvanceResult>>;
  /** G-17 OpenCashDrawer with a reason */
  openCashDrawer(p: { reason_code: DrawerReason; note?: string }): Promise<HubResult<{ opened: boolean }>>;
  /** the sign-in roster (advance recipients, Q-12) */
  people(): Promise<HubResult<Array<{ staff_id: string; name: string }>>>;
  /** billing settings `petty_categories` (active) */
  pettyCategories(): Array<{ category_id: string; name: string }>;
  /** billing settings `discount_reasons` */
  discountReasons(): Array<{ code: string; label: string }>;
  /** ⚠️ 05 v1.0.57 P9 (R6-11): the hub's real new cash total (the asked discount REPLACING the bill's); absent = a fixture without it */
  discountPreview?(ref: BillRef, d: { kind: 'amount' | 'percent'; value: number }): Promise<HubResult<{ total_minor: number }>>;
  /** ⚠️ 05 v1.0.86 QA23-2: the hub's quote of an equal split (SetSplits' own); absent = a fixture / an older shell without it */
  splitPreview?(ref: BillRef, n: number): Promise<HubResult<{ shares: Array<{ split_no: number; cash_minor: number; digital_minor: number }> }>>;
  /** G-18 "Show bill on customer screen" (no 05a row yet) */
  /** G-18: a bill on the customer screen — no 05a message yet; absent = the desk does not offer it */
  showBillOnScreen?: (bill_id: string) => void;
}

export type DeskFlowsData = DeskData & FlowsData;
