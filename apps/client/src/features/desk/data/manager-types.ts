import type { BillRef } from '../../billing/contracts';
import type { HubResult } from '../../../api/hub-admin';
import type { CashNotes, CloseBusinessDayResult, CloseShiftResult, CountShiftResult, HandoverCountResult, NotReceivedReason, RecordCardSettlementResult } from '../../billing/contracts';
import type { CardSettlementRow, DeskShift, MoneyFlagRow, ToVerifyRow } from './types';

// 05 v1.0.43 DU-20 – DU-24 (shift + Manager tools): what My shift and Manager tools read and write — desk-build's
// contracts (05 v1.0.41 DB-4, DB-5 / DB-28, DB-10, DB-15, DB-20; billing/contracts.ts) and the screens' own views of
// GAPS G-5 (day-close check) / G-4 (money trail, from the 04 audit log) / G-13 (difference reason), which no 05 row
// reads in one query. The live adapter is data/manager-live.ts; the in-memory fake for tests is
// the test-only manager fake (test code only).

export type { HubResult };

/** DB-10: the blind count by notes (rupee denominations of `COUNT_NOTES`) and the coins as an amount */
export type ShiftNotes = CashNotes;

/** the reasons of a cash difference (frame ShiftCloseResult; G-13 `reason_code`) */
export const DIFF_REASONS = ['change', 'petty', 'card_as_cash', 'unknown', 'count_again'] as const;
export type DiffReason = (typeof DIFF_REASONS)[number];

export interface ShiftData {
  /** §6.16 + DB-20 / DB-4; 404 SHIFT_NOT_FOUND = no own open shift */
  shift(): Promise<HubResult<DeskShift>>;
  /** §6.17 + DB-10 `notes` (counted_minor = Σ notes, the screen's figure; the hub computes its own from the notes) */
  countShift(p: { shift_id: string; counted_minor: number; notes: ShiftNotes }): Promise<HubResult<CountShiftResult>>;
  /** §6.19 DG-7 + DB-10 */
  handoverCount(p: { shift_id: string; counted_minor: number; notes: ShiftNotes; to_staff_id: string }): Promise<HubResult<HandoverCountResult>>;
  /** §6.18 (skip-blind-count) */
  skipCount(p: { shift_id: string; note?: string }): Promise<HubResult<CloseShiftResult>>;
  /** G-13 (no 05 row yet): the reason and note of a cash difference after the count. `saved: false` = the hub has no
   *  field for it yet: the reason stays on this screen only (spec question U3-Q1). */
  explainDifference(p: { shift_id: string; reason: DiffReason; note?: string }): Promise<HubResult<{ saved: boolean }>>;
  /** who can take over (the sign-in roster) */
  roster(): Promise<HubResult<Array<{ staff_id: string; display_name: string }>>>;
}

/** a money row of a payment mode on Today so far */
export interface ByMode {
  mode_name: string;
  /** 'card' = a card-kind mode (the Card KPI) */
  kind: 'cash' | 'card' | 'other';
  net_minor: number;
  change_minor: number;
  /** null = the hub does not give a count (X report) */
  count: number | null;
  /** ⚠️ 05 v1.0.50 QD-9 (R3-9): this wallet's payments not verified yet (the X's DB-4 `unverified` entries), else 0 */
  to_verify_minor?: number;
}

/** §6.26 X (+ DG-12: every open bill from §6.2) as Today so far / Manager home read it */
export interface TodayView {
  business_date: string;
  issued_at: number;
  net_minor: number;
  bills: number;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-17): whole rupees (the X's average rounded half up) */
  average_minor: number;
  /** DG-12: §6.2's rows (identifier · opened at; "Open too long" = flagged) */
  open: { due_minor: number; rows: Array<{ identifier: string; opened_at: number; flagged: boolean }> };
  by_mode: ByMode[];
  card_minor: number;
  discounts: { count: number; value_minor: number };
  free: { count: number | null; value_minor: number };
  voids: { count: number; value_minor: number };
  reopens: { count: number; value_minor: number };
  petty: { count: number; value_minor: number };
  /** ⚠️ 05 v1.0.48 QB-7 (R2-8): the day's staff advances (the X's `petty_cash` rows of kind `advance`) */
  advances: { value_minor: number };
  shifts: Array<{ name: string; opened_at: number | null; closed_at: number | null; open: boolean; variance_minor: number | null }>;
  /** ⚠️ 05 v1.0.47 QA-13 (F42): `not_required` = invoices PRA does not need ("Not needed", never "sending…") */
  fiscal: { acked: number; pending: number; rejected: number; not_required: number };
}

/** §6.26 Z list row as Closed days shows it */
export interface ClosedDayRow {
  business_date: string;
  z_no: number;
  net_minor: number;
  cash_minor: number;
  card_minor: number;
  /** Σ the day's shift differences */
  diff_minor: number;
  /** who closed the day; null ("—") = the Z does not say (05 v1.0.41 §6.26 has no closer) */
  closed_by: string | null;
  print: 'printed' | 'failed' | 'waiting' | 'none';
  /** R-87: only the latest Z of a date prints again */
  latest: boolean;
}

/** G-4 (no 05 row yet): one money change of the day (Money trail), read from the 04 audit log */
/** ⚠️ 05 v1.0.47 R-Q4 (QA-6, F33): `not_received` = a wallet payment marked Not received (audit `payment_not_received`) */
/** ⚠️ 05 v1.0.48 QB-1 (R2-Q1): `stray_card` — a card charged on a bill already paid (`stray_card_charge`), its own kind */
export type TrailKind = 'discount' | 'free' | 'void' | 'reopen' | 'payment' | 'not_received' | 'service' | 'diff' | 'drawer' | 'return' | 'advance' | 'stray_card' | 'card_release'; // ⚠️ 05 v1.0.49 QC-3: + card_release (card_machine_released)
export interface TrailRow {
  id: string;
  at: number;
  kind: TrailKind;
  bill_id: string | null;
  bill: string | null;
  amount_minor: number | null;
  /** a desk string key of the reason (reason chips), else the text as given */
  reason: string;
  /** ⚠️ 05 v1.0.47 QA-12 (F17): `asked.device` = the audit row's `device_name` (the device the act was recorded on);
   *  `approved.device` null ("—"): the audit row names one device only */
  asked: { name: string; device: string | null };
  approved: { name: string; device: string | null } | null;
  /** ⚠️ 05 v1.0.48 QB-10 (R2-13): a service-charge row — true "Service charge on", false "Service charge off" (absent: not one) */
  on?: boolean;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-21): an advance row's recipient by name (null: not known) */
  to?: string | null;
}

/** G-5: every day-close guard at once (read-only) */
export interface DayCheck {
  voids: { count: number; rows: Array<{ identifier: string; item: string; requester_name: string }> };
  /**
   * ⚠️ 05 v1.0.47 QA-3 (F39): the day's open shifts from the hub (the X's shifts not counted and not skipped; the
   * X names no shift id: `shift_id` null until a 409 DAY_CLOSE_BLOCKED `shift_open` gives the hub's own list)
   */
  shifts: Array<{ shift_id: string | null; staff_name: string; opened_at: number | null; is_drawer: boolean; drawer_name?: string | null }>;
  diffs: Array<{ shift_id: string; staff_name: string; amount_minor: number; reason: DiffReason | null }>;
  /**
   * bills still needing money. `confirmed` = the hub's own day-close list (409 DAY_CLOSE_BLOCKED `unbilled_orders`,
   * every order id of the bill, carried orders left out) — a blocker with Carry to tomorrow; false = §6.2's open bills,
   * which cannot tell a carried bill and name at most the root order: shown as a warning, the hub decides at Close.
   */
  unbilled: Array<{ order_ids: string[]; identifier: string; due_minor: number; open_minutes: number; confirmed: boolean }>;
  /** DB-5 / DB-28: one row per active card machine (a blocker until typed) */
  card: CardSettlementRow[];
  /**
   * ⚠️ 05 v1.0.50 QD-8 (R3-Q1 6, contract 5): the day's open `stray_card_charge` requests (a card charged on a paid
   * bill, not refunded yet) — a blocker. Absent = the hub's read does not say (a 409 `refunds_open` still lists them).
   */
  refunds?: Array<{ alert_id: string; identifier: string; amount_minor: number; raised_at: number | null }>;
  /** DB-4: unverified + flagged wallet payments (warn, never block) */
  verify: { count: number; amount_minor: number };
  fiscal_pending: number;
  /** ⚠️ 05 v1.0.47 QA-13 (F42): every invoice of the day is `not_required` (none sent, waiting or refused): "Not needed" */
  fiscal_not_needed?: boolean;
}

/** the 01d requests a manager answers (on their own phone), as Manager home lists them */
export interface ManagerRequest {
  alert_id: string;
  /** the hub's request title (01d `titleText`), or the frames' two kinds drawn with the desk keys */
  title: string | { k: 'appr.discount'; table: string } | { k: 'appr.variance'; name: string };
  /** a desk key (`disc.r.*`) or the text as given */
  reason: string | null;
  /** "10% of Rs 6,624" (01d v1.3.13 discount card total / %), null = not given */
  pct: { p: string; total_minor: number } | null;
  who: string | null;
  at: number;
  amount_minor: number | null;
}

/** ⚠️ 05 v1.0.49 QC-3: one active card machine; `held` = the bill on it (the open-bills row's card_on_machine) */
export interface MachineRow {
  machine_id: string;
  name: string;
  held: { bill_ref: BillRef; identifier: string; device_name: string | null; by_staff_name: string | null; since: number } | null;
}

/** ⚠️ 05 v1.0.50 QD-1 (R3-Q1 1): why a manager releases another device's card machine (CancelCardPayment `reason_code`) */
export const RELEASE_REASONS = ['counter_dead', 'customer_left', 'wrong_machine', 'other'] as const;
export type ReleaseReason = (typeof RELEASE_REASONS)[number];

export interface ManagerData {
  /** ⚠️ 05 v1.0.49 QC-3: Card machines (payment-modes `card_machines` + the open-bills locks); absent = not offered */
  cardMachines?(): Promise<HubResult<MachineRow[]>>;
  /**
   * ⚠️ 05 v1.0.49 QC-3: the hub's existing release (CancelCardPayment from the manager's device, close-shift-for-others).
   * ⚠️ 05 v1.0.50 QD-1 (R3-Q1 1): always with the reason the manager confirmed (`note` required for `other`).
   */
  releaseCardMachine?(bill_ref: BillRef, why: { reason_code: ReleaseReason; note?: string }): Promise<HubResult<unknown>>;
  today(): Promise<HubResult<TodayView>>;
  printToday(): Promise<HubResult<{ printed: boolean; printer_name: string | null }>>;
  closedDays(cursor: string | null): Promise<HubResult<{ rows: ClosedDayRow[]; next_cursor: string | null }>>;
  printDay(business_date: string): Promise<HubResult<{ printed: boolean; printer_name: string | null }>>;
  /** DB-4 */
  toVerify(state: 'unverified' | 'all'): Promise<HubResult<ToVerifyRow[]>>;
  /** ⚠️ 05 v1.0.47 R-Q4 (QA-6, QA-25): Not received = `not_received` with its reason (+ note); the hub reopens the bill */
  verifyPayment(p: { payment_id: string; outcome: 'verified' } | { payment_id: string; outcome: 'not_received'; reason_code: NotReceivedReason; note?: string }): Promise<HubResult<{ changed: boolean }>>;
  /** G-4 */
  moneyTrail(): Promise<HubResult<TrailRow[]>>;
  /** DB-15 */
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;
  /** G-5 */
  dayCheck(): Promise<HubResult<DayCheck>>;
  /** DB-5 / DB-28 (a non-zero difference needs `note`: 400 VALIDATION_FAILED { field: 'note' }) */
  recordCardSettlement(p: { machine_id: string; machine_total_minor: number; note?: string }): Promise<HubResult<RecordCardSettlementResult>>;
  carryOver(p: { order_ids: string[]; reason_code: string; note?: string }): Promise<HubResult<{ order_ids: string[] }>>;
  /** 01a §6.18b; 409 DAY_CLOSE_BLOCKED = a guard the check did not show (the hub's guard order) */
  closeDay(): Promise<HubResult<CloseBusinessDayResult>>;
  /** R-85: the newest Z of a date (its number), null = none */
  zOf(business_date: string): Promise<HubResult<{ z_no: number } | null>>;
}
