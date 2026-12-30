import type { RiderMoneyLine } from '../../billing/rider-lines';
import type { SupplierDay, ReportDeliveryOpen } from '@pos/domain';
import type { HubResult } from '../../../api/hub-admin';
import type { MessageKey } from '../../../i18n/en';
import type { BackupStatusView, CashNotes, CloseBusinessDayResult, CloseShiftResult, CountShiftResult, HandoverCountResult, KitchenOrderRow, RecordCardSettlementResult, VerifyPaymentPayload, ZPrintView, InventoryCountView } from '../../billing/contracts';
import type { DoorPayment } from '../../staff/orders/delivery/cash/door-list-model';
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
  /** ⚠️ 05 v1.0.71 QA13-11: `shift_id` = that shift (a closed one too); absent = my open shift */
  shift(shift_id?: string): Promise<HubResult<DeskShift>>;
  /** §6.17 + DB-10 `notes` (counted_minor = Σ notes, the screen's figure; the hub computes its own from the notes) */
  /** ⚠️ 05 v1.0.59 QA7-3: the reason (and its note) of a difference, given before the close */
  countShift(p: { shift_id: string; counted_minor: number; notes: ShiftNotes; reason_code?: DiffReason; note?: string }): Promise<HubResult<CountShiftResult>>;
  /** ⚠️ 05 v1.0.55 QA5-44 (R5-44): counted · should be · difference BEFORE the close (nothing written); absent = an older hub */
  countPreview?(p: { shift_id: string; counted_minor: number }): Promise<HubResult<{ expected_minor: number; variance_minor: number; not_received_minor?: number; sign_off: boolean }>>;
  /** §6.19 DG-7 + DB-10 */
  handoverCount(p: { shift_id: string; counted_minor: number; notes: ShiftNotes; to_staff_id: string; reason_code?: DiffReason; note?: string }): Promise<HubResult<HandoverCountResult>>;
  /** §6.18 (skip-blind-count) */
  skipCount(p: { shift_id: string; note?: string }): Promise<HubResult<CloseShiftResult>>;
  /** G-13 (no 05 row yet): the reason and note of a cash difference after the count. `saved: false` = the hub has no
   *  field for it yet: the reason stays on this screen only (spec question U3-Q1). */
  explainDifference(p: { shift_id: string; reason: DiffReason; note?: string }): Promise<HubResult<{ saved: boolean }>>;
  /** who can take over (the sign-in roster) */
  roster(): Promise<HubResult<Array<{ staff_id: string; display_name: string }>>>;
  /** ⚠️ 05 v1.0.67 SM-4 (system map B7.2): print the counted shift's report slip; absent = an older hub (no slip) */
  printShiftReport?(shift_id: string): Promise<HubResult<{ printed: boolean; printer_name: string | null }>>;
}

/** a money row of a payment mode on Today so far */
export interface ByMode {
  mode_name: string;
  /** 'card' = a card-kind mode (the Card KPI); ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): 'wallet' = a static-QR mode, its own line,
   *  never in "Card" */
  kind: 'cash' | 'card' | 'wallet' | 'other';
  net_minor: number;
  change_minor: number;
  /** null = the hub does not give a count (X report) */
  count: number | null;
  /** ⚠️ 05 v1.0.50 QD-4: a wallet's payments not verified yet (the X's `unverified` of this mode); absent = none */
  to_verify?: { count: number; amount_minor: number };
}

/** §6.26 X (+ DG-12: every open bill from §6.2) as Today so far / Manager home read it */
export interface TodayView {
  business_date: string;
  /** ⚠️ 05 v1.0.74 QA16-15: the X's `prev_day` — a same-date Day 2 names itself "8 Dec · DR-0002" (dayHeader); absent = none */
  prev_day?: { business_date: string; z_no: number } | null;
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
  /** ⚠️ 05 v1.0.50 S5: the X's `not_received` line (wallet money marked Not received; the bills stay paid) */
  not_received: { count: number; value_minor: number; /** 12r DP-12: who carries it, once a payment made at the door is among them */ by_charge?: Array<{ charge: 'cashier' | 'rider' | 'restaurant'; count: number; value_minor: number }> };
  /** 12r §11.1 (QA R-34): the X's DOOR PAYMENTS, cash given back and per method what proved to be in the account later; absent = none */
  door?: { returned: { count: number; value_minor: number }; proved_later: Array<{ mode_name: string; value_minor: number }> };
  petty: { count: number; value_minor: number };
  /** ⚠️ 05 v1.0.57 P13 (R6-30): petty cash put IN the drawer today (absent = a fixture without it) */
  petty_in?: { count: number; value_minor: number };
  /** ⚠️ 05 v1.0.48 QB-7 (R2-8): the day's staff advances (the X's `petty_cash` rows of kind `advance`) */
  advances: { value_minor: number };
  /** ⚠️ 14 v0.3 P-46: the X's `suppliers` (absent = nobody has a line yet) */
  suppliers?: SupplierDay;
  /** ⚠️ 05 v1.0.61 QA8-25: money given back on returns today (absent = a fixture without it) */
  given_back?: { value_minor: number };
  /** ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the day's returns — count, amount refunded, the approving managers' names; absent = none */
  returns?: { count: number; value_minor: number; approvers: string[] };
  /** ⚠️ 05 v1.0.61 QA8-25: the day's drops to the safe (absent = a fixture without it) */
  cash_to_safe?: { count: number; value_minor: number };
  /** ⚠️ 12 v1.6 (QA, owner D-16): the day's delivery charges (05 DZ-7 `sales.delivery_charge_minor`); absent = none */
  delivery_charge_minor?: number;
  /** ⚠️ 12 v1.6 (QA, R3-19 (3)): the X's Riders, each with the paper's non-zero lines (05 DZ-4); absent = none */
  riders?: Array<{ name: string; lines: RiderMoneyLine[]; trips: number; delivered: number; came_back: number }>;
  shifts: Array<{ name: string; opened_at: number | null; closed_at: number | null; open: boolean; variance_minor: number | null; /** ⚠️ 05 v1.0.54 R5-39: its own line */ not_received_minor?: number }>;
  /** ⚠️ 05 v1.0.47 QA-13 (F42): `not_required` = invoices PRA does not need ("Not needed", never "sending…") */
  fiscal: { acked: number; pending: number; rejected: number; not_required: number };
  /**
   * ⚠️ 05 v1.0.83 QA21-F2a: between a close and the next Start day, the LAST CLOSED business day from its day report —
   * read-only, labelled "Closed · 10 Dec" (its DR number); absent = the open day (the X)
   */
  closed?: {
    business_date: string;
    z_no: number;
    /** ⚠️ 05 v1.0.84 QA22-8: another business day closed on the same date (its labels name the DR number); absent = no */
    shared?: boolean;
  };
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
/** ⚠️ 05 v1.0.50 S1: `stray_card` (05 v1.0.48 QB-1) and `card_release` (05 v1.0.49 QC-3) removed with the card machines */
export type TrailKind = 'discount' | 'free' | 'void' | 'reopen' | 'payment' | 'not_received' | 'service' | 'diff' | 'drawer' | 'return' | 'advance' | 'take_over' | 'drop' | 'petty_out' | 'petty_in' | 'removed_after_check' | 'door_back' | 'rider_charge'; // ⚠️ 12r v0.12 DP-12 (QA R-35): + door_back (cash given back for a door payment), rider_charge (put on the rider / taken off)
// ⚠️ 05 v1.0.94 D7G-2: + removed_after_check (an item_removed with `after_check`) // ⚠️ 05 v1.0.80 QA19-18: + petty cash out / in // ⚠️ 05 v1.0.54 QA5-16: + drop (cash to safe) // ⚠️ 05 v1.0.50 S2: + take_over (bill_taken_over)
/** ⚠️ 05 v1.0.84 QA22-14: the Money trail's day — its date, closed or not, its DR number when it shares its date */
export interface TrailDay {
  business_date: string;
  closed: boolean;
  z_no?: number;
}
export interface TrailRow {
  id: string;
  at: number;
  kind: TrailKind;
  bill_id: string | null;
  bill: string | null;
  amount_minor: number | null;
  /** a desk string key of the reason (reason chips), else the text as given */
  reason: string;
  /** ⚠️ 05 v1.0.86 QA23-8: the request's typed note, shown after the reason ("Other · Guest left"); absent / null when
   *  none, or when `reason` already reads it (petty cash, a difference, a Not received mark) */
  note?: string | null;
  /** ⚠️ 05 v1.0.47 QA-12 (F17): `asked.device` = the audit row's `device_name` (the device the act was recorded on);
   *  `approved.device` null ("—"): the audit row names one device only */
  asked: { name: string; device: string | null };
  approved: { name: string; device: string | null } | null;
  /** ⚠️ 05 v1.0.48 QB-10 (R2-13): a service-charge row — true "Service charge on", false "Service charge off" (absent: not one) */
  on?: boolean;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-21): an advance row's recipient by name (null: not known) */
  to?: string | null;
  /** ⚠️ 12r v0.12 DP-12 (QA R-35): a Not received row of a door payment: who carries it, in words ("Not received: Sana") */
  carried?: string;
  /** ⚠️ 12r v0.12 DP-12 (QA R-35): a Not received row: is it the answer that stands now? (absent: an older hub, it counts) */
  stands?: boolean;
  /** ⚠️ 12r v0.12 DP-12 (QA R-35): or the charge (`receivable_id`) a rider's-charge row is about; and
   *  ⚠️ 05 v1.0.79 QA18-10: a free-item row's line (`order_item_id`) — a Comp removed nets against that line's comp */
  item?: string;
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
  /** ⚠️ 05 v1.0.74 QA16-17: the held rounds (the X's `held_orders`) — named in the unpaid row up front; absent = none */
  held?: Array<{ identifier: string; lines: Array<{ name: string; units: number; /** ⚠️ 05 v1.0.94 D7G-1 */ sale_unit?: string | null; quantity?: number | null }> }>;
  /** ⚠️ 05 v1.0.76 QA17-19: the kitchen still working (the X's `kitchen_open`); absent = none / an older hub */
  kitchen?: { unfired_paid: KitchenOrderRow[]; cooking: KitchenOrderRow[]; waiting: KitchenOrderRow[]; late: KitchenOrderRow[] };
  /** ⚠️ 05 v1.0.102 DZ-3: the delivery warnings (the X's `delivery_open`); absent = none / an older hub */
  delivery?: ReportDeliveryOpen;
  /** ⚠️ 05 v1.0.102 DZ-3: the riders' names for those rows (the X's `staff_names`) */
  riderNames?: Readonly<Record<string, string>>;
  /** ⚠️ 05 v1.0.50 S1 (DB-28): one row per card METHOD (a blocker until typed, while the branch's card check is on) */
  card: CardSettlementRow[];
  /** DB-4: unverified + flagged wallet payments (warn, never block) */
  verify: { count: number; amount_minor: number };
  /** ⚠️ 05 v1.0.62 QA9-11 (R9-11): the wallet money carried in from an earlier day (the X's `brought_forward`, each
   *  mode × person once) — named in the wallet row, never left out of Day 2's checklist */
  carried?: Array<{ mode_name: string; name: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.65 QA10-6 (R10-6): wallet payments still to verify from an earlier day (the X's `unverified` entries with
   *  `from_business_date`) — listed "To verify · from <day>", counted in the row (never green while one is open) */
  /** ⚠️ 05 v1.0.68 QA11-8: + `z_no`, the DR that closed that day session (absent from an older hub) */
  verify_from?: Array<{ business_date: string; z_no?: number; mode_name: string; name: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.76 QA17-13: today's wallet payments still to verify (already in `verify.count`), each named */
  verify_today?: Array<{ mode_name: string; name: string; amount_minor: number }>;
  /** ⚠️ 08 v1.4.7 E4-6: the inventory count (the X's `inventory_count`), a reminder, never a blocker; absent = no row */
  inventory?: InventoryCountView;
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
  /** ⚠️ 05 v1.0.65 QA10-3: the 01d kind and card label key, so the list words its amount and facts as every surface does */
  kind?: string;
  card_key?: string | null;
}



export interface ManagerData {
  today(): Promise<HubResult<TodayView>>;
  printToday(): Promise<HubResult<{ printed: boolean; printer_name: string | null; job_id?: string | null }>>; // ⚠️ 05 v1.0.71 QA13-13: + job_id
  closedDays(cursor: string | null): Promise<HubResult<{ rows: ClosedDayRow[]; next_cursor: string | null }>>;
  printDay(business_date: string): Promise<HubResult<{ printed: boolean; printer_name: string | null; job_id?: string | null }>>; // ⚠️ 05 v1.0.71 QA13-13: + job_id
  /** DB-4 */
  toVerify(state: 'unverified' | 'all'): Promise<HubResult<ToVerifyRow[]>>;
  /** ⚠️ 05 v1.0.47 QA-25; ⚠️ 05 v1.0.50 S5: Not received = `not_received` with its reason (+ note); the hub marks the payment (a shortage on its shift), never reopens the bill */
  verifyPayment(p: Exclude<VerifyPaymentPayload, { outcome: 'flagged' }>): Promise<HubResult<{ changed: boolean }>>;
  /** ⚠️ 12r v0.10 DP-12b: the payments made at the door (the order's other one); absent = not offered */
  doorPayments?(cursor: string | null): Promise<HubResult<{ data: { payments: DoorPayment[] }; next_cursor: string | null }>>;
  /** G-4 */
  moneyTrail(): Promise<HubResult<TrailRow[]>>;
  /** ⚠️ 05 v1.0.84 QA22-14: the business day the trail shows (open = today, else the last closed); absent = "today" */
  trailDay?(): Promise<HubResult<TrailDay | null>>;
  /** DB-15 */
  moneyFlags(): Promise<HubResult<MoneyFlagRow[]>>;
  /** G-5 */
  dayCheck(): Promise<HubResult<DayCheck>>;
  /** ⚠️ 08 v1.4.7 E4-7: that row alone (the X); undefined = no row */
  inventoryCount(): Promise<HubResult<InventoryCountView | undefined>>;
  /** ⚠️ 05 v1.0.50 S1 / DB-28: per card method (a non-zero difference needs `note`: 400 VALIDATION_FAILED { field: 'note' }) */
  recordCardSettlement(p: { mode_id: string; typed_total_minor: number; typed_refunds_minor?: number; note?: string }): Promise<HubResult<RecordCardSettlementResult>>;
  carryOver(p: { order_ids: string[]; reason_code: string; note?: string }): Promise<HubResult<{ order_ids: string[] }>>;
  /** 01a §6.18b; 409 DAY_CLOSE_BLOCKED = a guard the check did not show (the hub's guard order) */
  closeDay(): Promise<HubResult<CloseBusinessDayResult>>;
  /** R-85: the newest Z of a date (its number), null = none */
  /** ⚠️ 05 v1.0.70 QA12-2: `print` = the Z's latest print job (absent: not known) */
  zOf(business_date: string): Promise<HubResult<{ z_no: number; print?: ZPrintView | null } | null>>;
  /** 05 v1.0.97 B-2 (10 §4.2 `GET /backup/status`): the backup state after the close */
  backupStatus(): Promise<HubResult<BackupStatusView>>;
}
