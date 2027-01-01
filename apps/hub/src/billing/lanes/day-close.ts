// 05 §6.25, §3.13, B25 (task 25; 05-plan §3 row 25, G-74, G-77, R-76): 05's day-close guard and appender on 01a's
// `CloseBusinessDay` lists (rows A-3, A-4; commands/close-business-day.ts), registered by registerBilling after 04's
// void guard (registerVoids runs first in buildHubServer), so 04's `void_pending` answers before any 05 reason.
// Guard, in this order, the first hit refuses `409 DAY_CLOSE_BLOCKED` (≤ 40 listed, `count` via `COUNT(*) OVER ()`):
//   'shift_open'        open shifts of any day (1, `shifts_open_staff`);
//   'variance_pending'  shifts of any day with a pending sign-off (1, `shifts_signoff_pending`; R-76);
//   'requests_open'     ⚠️ 05 v1.0.59 QA7-1 (R7-1): every open request, any kind (1, `alerts_open_requests`);
//   'held_items'        ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): an open bill's held round (orders.held = 1, not billed, not
//                       cancelled, carried or not) with its live lines — Send now or Remove from bill first; never
//                       carried, never closed over (1, `heldItems`; CarryOverOrders refuses the same list);
//   'unbilled_orders'   orders with billed_at and cancelled_at NULL, not carried for the open day (1), one row per
//                       bill with its due (⚠️ v1.0.37 BUG-11: + keyBalances, seatingBalances, 2);
//   'card_settlement_missing' ⚠️ 05 v1.0.41 DB-28 (round 2; replaces DB-5's "not a blocker"); ⚠️ 05 v1.0.50 S1: per active
//                       card METHOD, only with `card_check_at_day_close` on: `{ mode_ids, count }` (`card_method_settlements`). Was: every active card machine
//                       of a branch that takes cards (an active `card`-kind mode, the Z's own rule) needs its typed
//                       total for the open business date: `{ machine_ids, count }` (1, `card_settlements`). Unverified
//                       or flagged wallet payments never block (DB-4, D-22).
// Appender (row A-4): `ZReportIssued { business_date, z_no, report }` (hub stream; `report` = buildReport's Z).
// ⚠️ 05 v1.0.59 QA7-1: it closes no request any more (was: the open 05 / 02b comp / hand_over_unpaid requests obsolete) —
// `requests_open` refuses a close while one is open. 01a then appends 03a's releases and BusinessDayClosed.
// Statements: the guard ≤ 7 (⚠️ v1.0.59: + `requests_open`; ⚠️ v1.0.72: + `held_items`; it stops at its first hit); the appender 8 — Z number (1),
// buildReport's facts through 26b's loadReportInput (6, its Z statements 1–6), the Z's unverified and card
// settlement (1). Bound ≤ 14: 6 + 8.
import { suppliersReport } from '../../suppliers/report.js';
import { deliveryReport } from '../queries/delivery-report.js';
import { MANAGER_REQUEST_FILTER } from '../manager-requests.js';
import { buildReport, lateFromDishes, type ReportWarning } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { CARD_CHECK_AT_DAY_CLOSE_DEFAULT, draftOf, ZReportIssued, ZReportIssuedPayload, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import type { DayCloseAppender, DayCloseGuard } from '../../commands/close-business-day.js';
import type { CommandCtx } from '../../commands/registry.js';
import type { Clock } from '../../lib/clock.js';
import type { ReadOrderHead } from '../../orders/exports.js';
import { roundLate } from '../../orders/round-late.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { voidIdentifier } from '../../voids/identifier.js';
import { hubBilling } from '../defaults.js';
import { keyBalances, seatingBalances } from '../queries/key-balances.js';
import { cardMethodsToType, deskReport } from '../queries/desk-money.js';
import { loadReportInput } from '../queries/reports.js';

/** §3.13: at most this many rows listed per reason; `count` is all of them. */
export const DAY_CLOSE_LISTED = 40;

// The guard has no clock of its own (01a's `DayCloseGuard` takes `(db, state)`), so `open_minutes` reads the hub clock
// bound by registerBilling, the bindBillPrints pattern; the appender's buildReport warnings go to the bound logger.
// Unbound (a unit call) → 0 minutes, warnings dropped.
/** ids-only warning fields: buildReport's (R-84 (2)) or the skipped Z's (R-85). */
type WarnFields = ReportWarning | { code: 'z_skipped_no_config'; business_date: string };
type WarnLog = (fields: WarnFields, msg: string) => void;
let hubClock: Clock | null = null;
let warnLog: WarnLog | null = null;

/** registerBilling: the clock `open_minutes` is measured on and the logger of buildReport's warnings. */
export function bindDayClose(o: { clock: Clock; warn: WarnLog }): void {
  hubClock = o.clock;
  warnLog = o.warn;
}

// ------------------------------------------------------------------------------------------------ guard reads

// §3.13 'shift_open': `{ shift_id, staff_name, opened_at, is_drawer, drawer_name }`, oldest first. Names from
// `staff_names` (never stored with the shift, H16-5); ⚠️ 05 v1.0.47 QA-3 (F39): `drawer_name` = the drawer device's own
// name (null when not a drawer shift). 1 statement.
export const OPEN_SHIFTS = `SELECT s.shift_id, n.display_name AS staff_name, s.opened_at, s.drawer_device_id IS NOT NULL AS is_drawer,
       d.device_name AS drawer_name, COUNT(*) OVER () AS count
  FROM shifts s LEFT JOIN staff_names n ON n.staff_id = s.staff_id LEFT JOIN devices d ON d.device_id = s.drawer_device_id
  WHERE s.state = 'open'
  ORDER BY s.opened_at, s.shift_id
  LIMIT ${DAY_CLOSE_LISTED}`;

// §3.13 'variance_pending' (R-76): `{ shift_id, staff_name, closed_at, alert_id }`, `alert_id` = `variance_alert_id`,
// oldest close first. 1 statement (`shifts_signoff_pending`).
const PENDING_SIGNOFFS = `SELECT s.shift_id, n.display_name AS staff_name, s.closed_at, s.variance_alert_id AS alert_id,
       COUNT(*) OVER () AS count
  FROM shifts s LEFT JOIN staff_names n ON n.staff_id = s.staff_id
  WHERE s.variance_state = 'pending'
  ORDER BY s.closed_at, s.shift_id
  LIMIT ${DAY_CLOSE_LISTED}`;

// ⚠️ 05 v1.0.59 QA7-1 (R7-1, 01d v1.3.19 DN-12): 'requests_open' — every open request, any kind (`request_json` set),
// `{ alert_id, kind, identifier, requester_name, raised_at }`, oldest first. 1 statement (`alerts_open_requests`).
// ⚠️ 01d v1.3.22 DN-13 (05 v1.0.61 QA8-6, R8-6): only requests a manager answers block the day close (the domain's
// one list); a Running late notice (`slip_warning`) carries a request but never blocks it
const OPEN_REQUESTS = `SELECT alert_id, kind, json_extract(details_json, '$.identifier') AS identifier,
       json_extract(display_json, '$.requester_name') AS requester_name, raised_at, COUNT(*) OVER () AS count
  FROM alerts INDEXED BY alerts_open_requests WHERE state = 'open' AND request_json IS NOT NULL
   AND ${MANAGER_REQUEST_FILTER}
  ORDER BY raised_at, raised_seq
  LIMIT ${DAY_CLOSE_LISTED}`;

interface RequestRow {
  alert_id: string;
  kind: string;
  identifier: string | null;
  requester_name: string | null;
  raised_at: number;
  count: number;
}

// 02b §3.4 `billed_minor` per line (a copy of orders/exports.ts BILLED: 02b does not export the SQL text and 05 edits
// no 02b file): item / option_child = refundable − comp − comp_voided − removed − refund; deal_part = 0; deal =
// line_total − Σ its parts' money out. A pending weight contributes 0.
const BILLED = `CASE l.line_kind
    WHEN 'deal_part' THEN 0
    WHEN 'deal' THEN COALESCE(l.line_total_minor, 0) - COALESCE(
      (SELECT SUM(p.comp_minor + p.comp_voided_minor + p.removed_minor + p.refund_minor)
         FROM order_lines p WHERE p.order_id = l.order_id AND p.parent_order_item_id = l.order_item_id AND p.line_kind = 'deal_part'), 0)
    ELSE l.refundable_minor - l.comp_minor - l.comp_voided_minor - l.removed_minor - l.refund_minor
  END`;

// §3.13 'unbilled_orders' (⚠️ 05 v1.0.37, QA-R2 BUG-11: one row per bill): the unbilled, uncancelled, not carried
// orders of any business date (an earlier day's order carried yesterday blocks again unless carried today, #63c),
// grouped by their bill — dine-in by the seating of seating_orders, takeaway / parking by bill_key, else the order
// alone; ≤ 40 bills, oldest first; `count` = the bills. Each row: the group's first order (its id, identifier parts,
// placed_at), every order id of the group in placed order, and `gross_minor` = Σ the group's lines' 02b billed_minor
// (only for a group with no bill to read a due from). 1 statement; the dues are keyBalances / seatingBalances (2).
export const UNBILLED = `WITH u AS (
  SELECT o.order_id, o.order_type, o.business_date, o.token, o.car_number, o.car_type, o.placed_at, o.bill_key, so.seating_id,
         CASE WHEN o.order_type = 'dine_in' THEN COALESCE('s:' || so.seating_id, 'o:' || o.order_id)
              ELSE COALESCE('k:' || o.bill_key, 'o:' || o.order_id) END AS g
    FROM orders o
    LEFT JOIN seating_orders so ON so.order_id = o.order_id
   WHERE o.billed_at IS NULL AND o.cancelled_at IS NULL
     -- ⚠️ 05 v1.0.39 (owner 2026-11-28 QA-R3, BUG-9): carried for THIS close — 02b's carried_over flag, set by the carry
     -- and cleared by every BusinessDayClosed — never "a carried_orders row of the open date": a day closed and started
     -- again on the same date (01a restart) keeps that row, and the order would leave unlisted and be day-closed unpaid
     AND o.carried_over = 0),
grp AS (
  SELECT g, COUNT(*) OVER () AS count,
         (SELECT x.order_id FROM u x WHERE x.g = u.g ORDER BY x.placed_at, x.order_id LIMIT 1) AS first_id,
         (SELECT json_group_array(y.order_id) FROM (SELECT order_id FROM u x WHERE x.g = u.g ORDER BY x.placed_at, x.order_id) y) AS order_ids_json
    FROM u GROUP BY g
   ORDER BY MIN(placed_at), MIN(order_id)
   LIMIT ${DAY_CLOSE_LISTED})
SELECT r.order_id, r.order_type, r.business_date, r.token, r.car_number, r.car_type, r.placed_at, r.bill_key, r.seating_id,
       grp.count, grp.order_ids_json, s.primary_table_id,
       (SELECT json_group_array(st.table_id ORDER BY st.joined_at, st.table_id)
          FROM seating_tables st WHERE st.seating_id = r.seating_id) AS table_ids_json,
       (SELECT COALESCE(SUM(${BILLED}), 0) FROM order_lines l WHERE l.order_id IN (SELECT order_id FROM u x WHERE x.g = grp.g)) AS gross_minor
  FROM grp
  JOIN u r ON r.order_id = grp.first_id
  LEFT JOIN seatings s ON s.seating_id = r.seating_id
 ORDER BY r.placed_at, r.order_id`;

interface ShiftRow {
  shift_id: string;
  staff_name: string | null;
  opened_at: number;
  is_drawer: number;
  drawer_name: string | null;
  count: number;
}

interface SignoffRow {
  shift_id: string;
  staff_name: string | null;
  closed_at: number | null;
  alert_id: string | null;
  count: number;
}

interface UnbilledRow {
  order_id: string;
  order_type: ReadOrderHead['order_type'];
  business_date: string;
  token: number | null;
  car_number: string | null;
  car_type: ReadOrderHead['car_type'];
  placed_at: number;
  count: number;
  bill_key: string | null;
  seating_id: string | null;
  order_ids_json: string;
  primary_table_id: string | null;
  table_ids_json: string | null;
  gross_minor: number;
}

/** §3.5 (04) identifier text of a listed order: the void card's, so the two day-close lists read alike. 0 statements. */
function identifierOf(state: Readonly<EngineState>, r: UnbilledRow): string {
  const head: ReadOrderHead = {
    order_id: r.order_id,
    order_type: r.order_type,
    placed_by: '',
    billed_at: null,
    business_date: r.business_date,
    root_placed_at: r.placed_at,
    token: r.token,
    car_number: r.car_number,
    car_type: r.car_type,
    seating_id: null,
    primary_table_id: r.primary_table_id,
    holder_staff_id: null,
    seating_state: null,
    table_ids: r.table_ids_json === null ? [] : (JSON.parse(r.table_ids_json) as string[]),
  };
  return voidIdentifier(state, head);
}

// ⚠️ 05 v1.0.72 QA14-12: the held rounds of open bills (optionally only those among `?` — a JSON array of order ids),
// each with its live top-level lines (name, units), oldest first, ≤ DAY_CLOSE_LISTED. 1 statement.
const HELD = `SELECT o.order_id, o.order_type, o.business_date, o.token, o.car_number, o.car_type, o.placed_at, o.bill_key,
       so.seating_id, COUNT(*) OVER () AS count, '[]' AS order_ids_json, s.primary_table_id,
       (SELECT json_group_array(st.table_id ORDER BY st.joined_at, st.table_id)
          FROM seating_tables st WHERE st.seating_id = so.seating_id) AS table_ids_json,
       0 AS gross_minor,
       (SELECT json_group_array(json_object('name', l.name, 'units', l.units - l.removed_units - l.voided_units, 'sale_unit', l.sale_unit, 'quantity', l.quantity))
          FROM order_lines l
         WHERE l.order_id = o.order_id AND l.parent_order_item_id IS NULL AND l.units - l.removed_units - l.voided_units > 0) AS lines_json
  FROM orders o
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
  LEFT JOIN seatings s ON s.seating_id = so.seating_id
 WHERE o.held = 1 AND o.billed_at IS NULL AND o.cancelled_at IS NULL
   AND (? IS NULL OR o.order_id IN (SELECT value FROM json_each(?)))
 ORDER BY o.placed_at, o.order_id
 LIMIT ${DAY_CLOSE_LISTED}`;

/** ⚠️ 05 v1.0.94 D7G-1 (additive): a line's sale unit and weight — a weighed line reads "1.25 kg Fried Fish" */
export interface DayCloseLine {
  name: string;
  units: number;
  sale_unit?: string | null;
  quantity?: number | null;
}
export interface HeldBill {
  order_id: string;
  identifier: string;
  lines: DayCloseLine[];
}

/**
 * ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): the held (unsent) rounds still on open bills — the day close refuses to carry
 * or close over them until the desk chose Send now or Remove from bill (`409 DAY_CLOSE_BLOCKED { reason: 'held_items',
 * orders: [{ order_id, identifier, lines: [{ name, units }] }], count }`). `only` = these order ids (CarryOverOrders).
 * A held round with no live line left holds nothing. 1 statement.
 */
export function heldItems(db: Database.Database, state: Readonly<EngineState>, only?: readonly string[]): { code: 'DAY_CLOSE_BLOCKED'; details: { reason: 'held_items'; orders: HeldBill[]; count: number } } | null {
  const ids = only === undefined ? null : JSON.stringify(only);
  const rows = db.prepare(HELD).all(ids, ids) as Array<UnbilledRow & { lines_json: string }>; // 1
  // a split piece line is one row per part (02b STAB-5): the list reads one line per name ("4 × Naan")
  const byName = (lines: HeldBill['lines']): HeldBill['lines'] => {
    const out: HeldBill['lines'] = [];
    for (const l of lines) {
      // ⚠️ 05 v1.0.94 D7G-1: a weighed line keeps its own row (its weight), never summed by name
      const had = l.sale_unit === 'g' || l.sale_unit === 'ml' ? undefined : out.find((x) => x.name === l.name && x.sale_unit !== 'g' && x.sale_unit !== 'ml');
      if (had === undefined) out.push({ ...l });
      else had.units += l.units;
    }
    return out;
  };
  const orders = rows.map((r) => ({ order_id: r.order_id, identifier: identifierOf(state, r), lines: byName(JSON.parse(r.lines_json) as HeldBill['lines']) })).filter((o) => o.lines.length > 0);
  if (orders.length === 0) return null;
  return { code: 'DAY_CLOSE_BLOCKED', details: { reason: 'held_items', orders, count: Math.max(orders.length, rows[0]!.count - (rows.length - orders.length)) } };
}

/** ⚠️ 05 v1.0.76 QA17-19: one order of the kitchen's open work, its lines grouped by name; `late_min` on the late list */
export interface KitchenOrder {
  order_id: string;
  identifier: string;
  order_type: string;
  lines: DayCloseLine[];
  late_min?: number;
}
/** ⚠️ 05 v1.0.76 QA17-19 (additive X field `kitchen_open`, R29): the kitchen still working at the day close */
export interface KitchenOpen {
  /** paid (billed) lines the kitchen never got (not fired; a held round not sent is `held_orders`, not here) */
  unfired_paid: KitchenOrder[];
  /** fired, not done (cooking) */
  cooking: KitchenOrder[];
  /** done, not served (dine-in) / not handed over (takeaway, parking) */
  waiting: KitchenOrder[];
  /** rounds late by the tile's own rule (⚠️ 03b v1.0.55 KR4-2: a dish past its own time, or a passed promise with a dish not fired) */
  late: KitchenOrder[];
}

const KITCHEN = `SELECT o.order_id, o.order_type, o.business_date, o.token, o.car_number, o.car_type, o.placed_at, o.bill_key,
       o.held, o.billed_at, o.ready_at_ms, s.closed_at AS seat_closed_at, so.seating_id, 0 AS count, '[]' AS order_ids_json, s.primary_table_id,
       (SELECT json_group_array(st.table_id ORDER BY st.joined_at, st.table_id)
          FROM seating_tables st WHERE st.seating_id = so.seating_id) AS table_ids_json,
       0 AS gross_minor,
       (SELECT json_group_object(l.order_item_id, json_object('name', l.name, 'sale_unit', l.sale_unit, 'quantity', l.quantity)) FROM order_lines l WHERE l.order_id = o.order_id) AS names_json
  FROM orders o
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
  LEFT JOIN seatings s ON s.seating_id = so.seating_id
 WHERE o.order_id IN (SELECT value FROM json_each(?)) AND o.cancelled_at IS NULL
 ORDER BY o.placed_at, o.order_id`;

/**
 * ⚠️ 05 v1.0.76 QA17-19 (MAJOR, lead ruling): the day-close checklist's "Kitchen still working" — from engine memory
 * (the live food lines: not fired, fired, done) and 1 statement (the orders' heads and line names). A held round not
 * sent is left out (`held_orders` names it). A cleared table (its seating closed) lists only its paid food never fired.
 * At most DAY_CLOSE_LISTED orders per list.
 */
export function kitchenOpen(db: Database.Database, state: Readonly<EngineState>, now: number): KitchenOpen {
  type Bucket = 'unfired' | 'cooking' | 'waiting';
  const byOrder = new Map<string, Array<{ id: string; units: number; bucket: Bucket }>>();
  for (const l of Object.values(state.lines ?? {})) {
    if (l.units <= 0 || (l.stage !== 'added' && l.stage !== 'cooking' && l.stage !== 'done')) continue;
    const bucket: Bucket = l.stage === 'done' ? 'waiting' : l.fired_at === null && l.stage === 'added' ? 'unfired' : 'cooking';
    byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), { id: l.order_item_id, units: l.units, bucket }]);
  }
  const out: KitchenOpen = { unfired_paid: [], cooking: [], waiting: [], late: [] };
  if (byOrder.size === 0) return out;
  const rows = db.prepare(KITCHEN).all(JSON.stringify([...byOrder.keys()])) as Array<UnbilledRow & { held: number; billed_at: number | null; ready_at_ms: number | null; seat_closed_at: number | null; names_json: string | null }>; // 1
  const push = (list: KitchenOrder[], o: KitchenOrder) => void (list.length < DAY_CLOSE_LISTED && list.push(o));
  for (const r of rows) {
    const billed = r.billed_at !== null;
    if (r.held === 1 && !billed) continue; // QA14-12: the held round's own list
    const names = r.names_json === null ? {} : (JSON.parse(r.names_json) as Record<string, { name: string; sale_unit: string | null; quantity: number | null }>);
    const identifier = identifierOf(state, r);
    const grouped = (b: Bucket): KitchenOrder['lines'] => {
      const lines: KitchenOrder['lines'] = [];
      for (const l of byOrder.get(r.order_id)!.filter((x) => x.bucket === b)) {
        const name = names[l.id]?.name ?? '';
        const weighed = names[l.id]?.sale_unit === 'g' || names[l.id]?.sale_unit === 'ml'; // ⚠️ 05 v1.0.94 D7G-1
        const had = weighed ? undefined : lines.find((x) => x.name === name && x.sale_unit == null);
        if (had === undefined) lines.push(weighed ? { name, units: l.units, sale_unit: names[l.id]!.sale_unit, quantity: names[l.id]!.quantity } : { name, units: l.units });
        else had.units += l.units;
      }
      return lines;
    };
    const head = { order_id: r.order_id, identifier, order_type: r.order_type };
    const unfired = grouped('unfired');
    if (billed && unfired.length > 0) push(out.unfired_paid, { ...head, lines: unfired });
    if (r.seat_closed_at !== null) continue; // a cleared table: nobody waits for its food (paid food never fired stays)
    const cooking = grouped('cooking');
    if (cooking.length > 0) push(out.cooking, { ...head, lines: cooking });
    const waiting = grouped('waiting');
    if (waiting.length > 0) push(out.waiting, { ...head, lines: waiting });
    // ⚠️ 03b v1.0.55 KR4-2: the Pass's number (its latest dish by its own time)
    const late_min = lateFromDishes({ ...roundLate(state, { order_id: r.order_id, held: r.held === 1 && !billed, ready_at_ms: r.ready_at_ms }, now), now_ms: now })?.minutes;
    if (late_min !== undefined) push(out.late, { ...head, lines: [...cooking, ...unfired], late_min });
  }
  return out;
}

/**
 * ⚠️ 05 v1.0.41 DB-28; ⚠️ 05 v1.0.50 S1 (replaces "per active card machine"): with the branch setting
 * `card_check_at_day_close` on (absent = on), the active CARD METHODS (`card`-kind modes) with no typed total for the
 * open business date, in the settings' order → `{ reason: 'card_settlement_missing', mode_ids, count }`; none when the
 * check is off or the branch has no active card method. 1 statement (0 with nothing to check).
 */
function cardSettlementMissing(db: Database.Database, state: Readonly<EngineState>): ReturnType<DayCloseGuard> {
  const day = state.business_day;
  const config = branchConfig();
  if (day === null || config === null) return null;
  const settings = hubBilling(config).settings;
  if (!(settings.card_check_at_day_close ?? CARD_CHECK_AT_DAY_CLOSE_DEFAULT)) return null;
  const active = settings.payment_modes.filter((m) => m.kind === 'card' && m.is_active);
  if (active.length === 0) return null;
  // ⚠️ 05 v1.0.59 QA7-8 (R7-8): typed in THIS day session (a second session on the same date never inherits them)
  // ⚠️ 05 v1.0.80 QA19-31: only a method with card money this day session (no Rs 0 total to save)
  const toType = cardMethodsToType(db, settings, { day: day.business_date, opened_at: day.opened_at }); // 1
  const mode_ids = active.map((m) => m.mode_id).filter((id) => toType.has(id));
  if (mode_ids.length === 0) return null;
  return { code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids, count: mode_ids.length } };
}

/**
 * §6.25 05 guard (rows A-3, R-76): `shift_open`, then `variance_pending`, then ⚠️ v1.0.59 `requests_open`, then
 * ⚠️ v1.0.72 `held_items`, then `unbilled_orders`; the first hit refuses `DAY_CLOSE_BLOCKED { reason, <list>, count }`,
 * else null; ⚠️ DB-28: then `card_settlement_missing`. ≤ 7 statements.
 */
export const billingDayCloseGuard: DayCloseGuard = (db: Database.Database, state: Readonly<EngineState>) => {
  const open = db.prepare(OPEN_SHIFTS).all() as ShiftRow[]; // 1
  if (open.length > 0) {
    return {
      code: 'DAY_CLOSE_BLOCKED',
      details: {
        reason: 'shift_open',
        shifts: open.map((r) => ({ shift_id: r.shift_id, staff_name: r.staff_name, opened_at: r.opened_at, is_drawer: r.is_drawer === 1, drawer_name: r.drawer_name })),
        count: open[0]!.count,
      },
    };
  }
  const pending = db.prepare(PENDING_SIGNOFFS).all() as SignoffRow[]; // 2
  if (pending.length > 0) {
    return {
      code: 'DAY_CLOSE_BLOCKED',
      details: {
        reason: 'variance_pending',
        shifts: pending.map((r) => ({ shift_id: r.shift_id, staff_name: r.staff_name, closed_at: r.closed_at, alert_id: r.alert_id })),
        count: pending[0]!.count,
      },
    };
  }
  // ⚠️ 05 v1.0.59 QA7-1 (R7-1): any open request blocks the close (the day close lists every one)
  const requests = db.prepare(OPEN_REQUESTS).all() as RequestRow[]; // 3
  if (requests.length > 0) {
    return {
      code: 'DAY_CLOSE_BLOCKED',
      details: {
        reason: 'requests_open',
        requests: requests.map((r) => ({ alert_id: r.alert_id, kind: r.kind, identifier: r.identifier, requester_name: r.requester_name, raised_at: r.raised_at })),
        count: requests[0]!.count,
      },
    };
  }
  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): a held round on an open bill is never closed over (nor carried)
  const held = heldItems(db, state); // 4
  if (held !== null) return held;
  const unbilled = unbilledOrders(db, state); // 5 – 7
  if (unbilled.orders.length === 0) return cardSettlementMissing(db, state); // 6
  return { code: 'DAY_CLOSE_BLOCKED', details: { reason: 'unbilled_orders', orders: unbilled.orders, count: unbilled.count } };
};

/**
 * ⚠️ 05 v1.0.65 QA10-8 (R10-8): THE unpaid-orders list of the day close — the guard's `unbilled_orders` and the X's
 * `unbilled_orders` (the day-close checklist reads it from the start: the row red, Carry offered at once, the Close
 * button "N to fix" before any tap). ≤ 3 statements (UNBILLED, then the key / seating dues only when listed).
 */
export function unbilledOrders(db: Database.Database, state: Readonly<EngineState>): { orders: UnbilledOrder[]; count: number } {
  const unbilled = db.prepare(UNBILLED).all() as UnbilledRow[]; // 1
  if (unbilled.length === 0) return { orders: [], count: 0 };
  // ⚠️ v1.0.37 (BUG-11): each bill's due — Σ its open splits' balances (§6.2a), before pending voids (2, 3)
  const keyed = unbilled.filter((r) => r.order_type !== 'dine_in' && r.bill_key !== null);
  const seated = unbilled.filter((r) => r.order_type === 'dine_in' && r.seating_id !== null);
  const keyDue = keyBalances(db, [...new Set(keyed.map((r) => r.bill_key as string))]);
  const seatDue = seatingBalances(db, [...new Set(seated.map((r) => r.seating_id as string))]);
  const dueOf = (r: UnbilledRow): number =>
    (r.order_type === 'dine_in' ? (r.seating_id === null ? undefined : seatDue.get(r.seating_id)?.due_minor) : r.bill_key === null ? undefined : keyDue.get(r.bill_key)?.due_minor) ?? r.gross_minor;
  const now = hubClock?.branchNow() ?? null;
  return {
    orders: unbilled.map((r) => ({
      order_id: r.order_id,
      order_ids: JSON.parse(r.order_ids_json) as string[],
      identifier: identifierOf(state, r),
      // v1.0.37: the bill's due; `total_minor` carries the same number for an older client
      total_minor: dueOf(r),
      due_minor: dueOf(r),
      placed_at: r.placed_at,
      open_minutes: now === null ? 0 : Math.max(0, Math.floor((now - r.placed_at) / 60_000)),
    })),
    count: unbilled[0]!.count,
  };
}
export interface UnbilledOrder {
  order_id: string;
  order_ids: string[];
  identifier: string;
  total_minor: number;
  due_minor: number;
  placed_at: number;
  open_minutes: number;
}

// ------------------------------------------------------------------------------------------------ appender

// The next Z number: MAX + 1. 1 statement. (The last Z's carried forward, today's brought forward, is 26b's
// loadReportInput statement 6.)
const Z_NO = `SELECT COALESCE(MAX(z_no), 0) + 1 FROM z_reports`;

/**
 * §6.25 05 appender (row A-4): `ZReportIssued` (⚠️ 05 v1.0.59 QA7-1: the obsolete closes of open requests are gone — any
 * open request refuses the close). buildReport's warnings (R-84 (2)) are logged with ids only and never block. 9 statements (⚠️ 05 v1.0.41 DB-4, DB-5: + 1).
 */
export const billingDayCloseAppender: DayCloseAppender = (ctx: CommandCtx): EventDraft[] => {
  // ⚠️ 05 v1.0.59 QA7-1 (R7-1): no request is open here (`requests_open` refused the close), so nothing is closed
  const day = ctx.state.business_day!;
  const config = branchConfig();
  // ⚠️ 05 v1.0.24 (R-85): no branch config → no Z (it cannot be built: modes, categories, tables); the close still
  // succeeds (01a A-14: a close needs no stock context), a warning with ids only is logged. 1 statement.
  if (config === null) {
    warnLog?.({ code: 'z_skipped_no_config', business_date: day.business_date }, 'z report skipped: no branch config');
    return [];
  }
  const z_no = ctx.tx.db.prepare(Z_NO).pluck().get() as number; // 1
  // 26b's loader, in this transaction: its Z statements 1–6 (§6.25 buildReport ≤ 6)
  const input = loadReportInput(ctx.tx.db, config, { kind: 'z', z_no, business_date: day.business_date, opened_at: day.opened_at, issued_at: ctx.clock.branchNow() }); // 2–7
  const report = {
    ...buildReport(input, {
      // R-84 (2): ids only (the reopen and the missing credit), never an amount or a name
      warn: (w) => warnLog?.({ code: w.code, reopen_id: w.reopen_id, credit_invoice_id: w.credit_invoice_id }, 'z report: reopen credit missing'),
    }),
    // ⚠️ 05 v1.0.41 DB-4, DB-5: the day's unverified static QR payments and the card settlement, frozen at the close (1)
    ...deskReport(ctx.tx.db, config, { day: day.business_date, opened_at: day.opened_at }), // 8
    // ⚠️ 05 v1.0.102 DZ-1, DZ-2 (12 v1.6 §4.3 BL-4): RIDERS and DELIVERY OPEN frozen at the close (0 without a delivery block, else + 4)
    ...deliveryReport(ctx.tx.db, config, { business_date: day.business_date, opened_at: day.opened_at, issued_at: ctx.clock.branchNow() }),
    ...suppliersReport(ctx.tx.db), // ⚠️ 14 v0.3 M-2: + 1, + 2 with a supplier's line
  };
  const payload = ZReportIssuedPayload.parse({ business_date: day.business_date, z_no, report });
  const issued = draftOf(ZReportIssued, {
    stream_type: 'hub',
    stream_id: ctx.branch.branchId,
    payload,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  });
  return [issued];
};
