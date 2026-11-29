import type { HubResult } from '../../../api/hub-admin';
import type { CloseBusinessDayResult, CloseShiftResult, CountShiftResult, HandoverCountResult } from '../../billing/contracts';
import type { CardSettlementRow, DeskShift, MoneyFlagRow, ToVerifyRow } from './types';

// 05 v1.0.43 DU-20 – DU-24 (lane U3, shift + Manager tools): what My shift and Manager tools read and write. The
// existing 05 shapes (billing/contracts.ts) plus lane-05/desk-build's 05 v1.0.41 rows DB-4, DB-5 / DB-28, DB-10,
// DB-15, DB-20 and GAPS G-5 (day-close check) / G-4 (money trail) / G-13 (difference reason), typed here from that
// text. PHASE 1: the new parts come from the FIXTURE adapter (manager-fixture.ts) or the FIXTURE defaults of the
// hybrid one (manager-hybrid.ts); PHASE 2 swaps them for desk-build's billing api.

export type { HubResult };

/** DB-10: the blind count by notes (rupee denominations of `COUNT_NOTES`) and the coins as an amount */
export interface ShiftNotes {
  n5000: number;
  n1000: number;
  n500: number;
  n100: number;
  n50: number;
  n20: number;
  n10: number;
  coins_minor: number;
}

/** the reasons of a cash difference (frame ShiftCloseResult; G-13 `reason_code`) */
export const DIFF_REASONS = ['change', 'petty', 'card_as_cash', 'unknown', 'count_again'] as const;
export type DiffReason = (typeof DIFF_REASONS)[number];

export interface ShiftData {
  /** §6.16 + DB-20 / DB-4; 404 SHIFT_NOT_FOUND = no own open shift */
  shift(): Promise<HubResult<DeskShift>>;
  /** §6.17 + DB-10 `notes` (counted_minor = Σ notes) */
  countShift(p: { shift_id: string; counted_minor: number; notes: ShiftNotes }): Promise<HubResult<CountShiftResult>>;
  /** §6.19 DG-7 + DB-10 */
  handoverCount(p: { shift_id: string; counted_minor: number; notes: ShiftNotes; to_staff_id: string }): Promise<HubResult<HandoverCountResult>>;
  /** §6.18 (skip-blind-count) */
  skipCount(p: { shift_id: string; note?: string }): Promise<HubResult<CloseShiftResult>>;
  /** G-13 (no 05 row yet): the reason and note of a cash difference after the count. `saved: false` = the hub has no
   *  field for it yet (hybrid): the reason stays on this screen only (spec question U3-Q1). */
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
}

/** §6.26 X (+ DG-12: every open bill from §6.2) as Today so far / Manager home read it */
export interface TodayView {
  business_date: string;
  issued_at: number;
  net_minor: number;
  bills: number;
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
  shifts: Array<{ name: string; opened_at: number | null; closed_at: number | null; open: boolean; variance_minor: number | null }>;
  fiscal: { acked: number; pending: number; rejected: number };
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
  /** FIXTURE (no field on the Z today): who closed the day */
  closed_by: string | null;
  print: 'printed' | 'failed' | 'waiting' | 'none';
  /** R-87: only the latest Z of a date prints again */
  latest: boolean;
}

/** G-4 (no 05 row yet): one money change of the day (Money trail) */
export type TrailKind = 'discount' | 'free' | 'void' | 'reopen' | 'payment' | 'service' | 'diff' | 'drawer' | 'return' | 'advance';
export interface TrailRow {
  id: string;
  at: number;
  kind: TrailKind;
  bill_id: string | null;
  bill: string | null;
  amount_minor: number | null;
  /** a desk string key of the reason (reason chips), else the text as given */
  reason: string;
  asked: { name: string; device: string };
  approved: { name: string; device: string } | null;
}

/** G-5: every day-close guard at once (read-only) */
export interface DayCheck {
  voids: { count: number; rows: Array<{ identifier: string; item: string; requester_name: string }> };
  shifts: Array<{ shift_id: string; staff_name: string; opened_at: number | null; is_drawer: boolean }>;
  diffs: Array<{ shift_id: string; staff_name: string; amount_minor: number; reason: DiffReason | null }>;
  unbilled: Array<{ order_ids: string[]; identifier: string; due_minor: number; open_minutes: number }>;
  /** DB-5 / DB-28: one row per active card machine (a blocker until typed) */
  card: CardSettlementRow[];
  /** DB-4: unverified + flagged wallet payments (warn, never block) */
  verify: { count: number; amount_minor: number };
  fiscal_pending: number;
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

export interface ManagerData {
  today(): Promise<HubResult<TodayView>>;
  printToday(): Promise<HubResult<{ printed: boolean; printer_name: string | null }>>;
  closedDays(cursor: string | null): Promise<HubResult<{ rows: ClosedDayRow[]; next_cursor: string | null }>>;
  printDay(business_date: string): Promise<HubResult<{ printed: boolean; printer_name: string | null }>>;
  /** DB-4 */
  toVerify(state: 'unverified' | 'all'): Promise<HubResult<ToVerifyRow[]>>;
  verifyPayment(p: { payment_id: string; outcome: 'verified' | 'flagged' }): Promise<HubResult<{ changed: boolean }>>;
  /** G-4 */
  moneyTrail(): Promise<HubResult<TrailRow[]>>;
  /** DB-15 */
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;
  /** G-5 */
  dayCheck(): Promise<HubResult<DayCheck>>;
  /** DB-5 / DB-28 */
  recordCardSettlement(p: { machine_id: string; machine_total_minor: number; note?: string }): Promise<HubResult<CardSettlementRow>>;
  carryOver(p: { order_ids: string[]; reason_code: string; note?: string }): Promise<HubResult<{ order_ids: string[] }>>;
  /** 01a §6.18b; 409 DAY_CLOSE_BLOCKED = a guard the check did not show (the hub's guard order) */
  closeDay(): Promise<HubResult<CloseBusinessDayResult>>;
  /** R-85: the newest Z of a date (its number), null = none */
  zOf(business_date: string): Promise<HubResult<{ z_no: number } | null>>;
}
