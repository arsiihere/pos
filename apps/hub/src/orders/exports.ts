// 02b §4.2 read exports over `orders` / `order_lines` (§5) and 02a's `seating_orders` (P-1c, read-only join).
// Each export is exactly one SQL statement. "Live orders" (§3.13) = cancelled_at IS NULL; billed orders still count.
// Convention: an export takes `db`, runs 1 statement and never throws. Exception (⚠️ 04 row Q-2; G-16): `readOrder`
// takes the command's `ctx` (it reads through `ctx.tx.db` inside the caller's transaction) and throws
// `404 ORDER_NOT_FOUND`; it is still 1 statement.
import { rootPlacedAtSql } from '../kds/token-date.js';
import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { CommandCtx } from '../commands/registry.js';
import type { SeatingRow } from '../tables/contracts.js';
import type { LineView, OrdersOf, OrderLines, OrderType, OrderView, SeatingTotals } from './contracts.js';
import { buildSubmit } from './build-submit.js';
import { billedMinor, liveUnits } from './ledger.js';
import { prepareDraft, type EtaDraft } from './queries/eta-preview.js';

// §3.4 billed_minor: item / option_child = refundable − comp − comp_voided − removed − refund; deal_part = 0;
// deal = line_total − Σ over its parts of (comp + comp_voided + removed + refund). A pending weight has refundable 0
// and a NULL total, so it contributes 0; a return line has refundable 0.
const BILLED = `CASE l.line_kind
    WHEN 'deal_part' THEN 0
    WHEN 'deal' THEN COALESCE(l.line_total_minor, 0) - COALESCE(
      (SELECT SUM(p.comp_minor + p.comp_voided_minor + p.removed_minor + p.refund_minor)
         FROM order_lines p WHERE p.order_id = l.order_id AND p.parent_order_item_id = l.order_item_id AND p.line_kind = 'deal_part'), 0)
    ELSE l.refundable_minor - l.comp_minor - l.comp_voided_minor - l.removed_minor - l.refund_minor
  END`;

/**
 * ⚠️ 02b v1.0.61 DN-B82 (QA24-6; was QA19-7's readOrder-only EXISTS): THE rule for "this line's kitchen ticket printed" —
 * an acked, uncancelled `kitchen` / `reprint` job of the line's ticket. RemoveItems' stage check (`readOrder`) and every
 * line read (`LINE_COLUMNS`: seating-orders, order-view) read this one fragment, so what the Remove dialog offers free is
 * what the hub removes free. `l` = the order_lines alias. Indexed (ticket_lines PK, print_jobs_ticket); same statement.
 */
export const TICKET_PRINTED = (l: string): string => `EXISTS (SELECT 1 FROM ticket_lines tl JOIN print_jobs pj ON pj.ticket_id = tl.ticket_id
                WHERE tl.order_item_id = ${l}.order_item_id AND pj.kind IN ('kitchen', 'reprint')
                  AND pj.acked_at IS NOT NULL AND pj.cancelled_at IS NULL)`;

const LINE_COLUMNS = `l.order_item_id AS l_order_item_id, l.order_id AS l_order_id, l.parent_order_item_id, l.line_kind,
  l.item_id, l.deal_id, l.name, l.sale_unit, l.quantity, l.units, l.comped_units, l.removed_units, l.voided_units,
  l.returned_units, l.refundable_minor, l.comp_minor, l.comp_voided_minor, l.removed_minor, l.refund_minor,
  l.line_total_minor, ${BILLED} AS billed_minor, l.return_of, l.served_from_zone_id, l.added_at, l.served_at,
  l.served_source, l.served_by, l.is_food, l.kitchen_note, l.options_json, l.tax_profile_id, l.unit_price_minor, l.part_of,
  l.served_refunded, l.taken_back_at, l.taken_back_by, l.wanted_g, ${TICKET_PRINTED('l')} AS ticket_printed,
  EXISTS (SELECT 1 FROM handover_lines hl WHERE hl.order_item_id = l.order_item_id) AS handed_over`;

type LineRow = Omit<LineView, 'order_item_id' | 'order_id' | 'live_units' | 'zone_served' | 'is_food' | 'options' | 'ticket_printed' | 'wanted_g' | 'handed_over'> & {
  wanted_g: number | null; // 02q §5.1
  /** 24 §2, 0 / 1 */
  handed_over: number;
  l_order_item_id: string;
  l_order_id: string;
  is_food: number;
  /** migration 0016: `[{ name, quantity }]` in payload order, NULL = none */
  options_json: string | null;
  /** ⚠️ 02b v1.0.58 DN-B78: migration 0044 */
  served_refunded: number;
  /** 24 v0.3 §3: migration 0067 */
  taken_back_at: number | null;
  taken_back_by: string | null;
  /** ⚠️ 02b v1.0.61 DN-B82: TICKET_PRINTED, 0 / 1 */
  ticket_printed: number;
};

/** ⚠️ 02b v1.0.11 §4.2 (Q-7): `order_lines.options_json` → `LineView.options`, in memory (0 statements); NULL → []. */
export function lineOptions(options_json: string | null): LineView['options'] {
  return options_json === null ? [] : (JSON.parse(options_json) as LineView['options']);
}

function toLine(r: LineRow): LineView {
  return {
    order_item_id: r.l_order_item_id,
    order_id: r.l_order_id,
    parent_order_item_id: r.parent_order_item_id,
    line_kind: r.line_kind,
    item_id: r.item_id,
    deal_id: r.deal_id,
    name: r.name,
    sale_unit: r.sale_unit,
    quantity: r.quantity,
    units: r.units,
    live_units: r.units - r.removed_units - r.voided_units,
    comped_units: r.comped_units,
    removed_units: r.removed_units,
    voided_units: r.voided_units,
    returned_units: r.returned_units,
    refundable_minor: r.refundable_minor,
    comp_minor: r.comp_minor,
    comp_voided_minor: r.comp_voided_minor,
    removed_minor: r.removed_minor,
    refund_minor: r.refund_minor,
    line_total_minor: r.line_total_minor,
    billed_minor: r.billed_minor,
    return_of: r.return_of,
    part_of: r.part_of ?? null, // 02b v1.0.21 (STAB-5), same statement
    served_from_zone_id: r.served_from_zone_id,
    zone_served: r.served_from_zone_id !== null,
    added_at: r.added_at,
    served_at: r.served_at,
    served_source: r.served_source,
    served_by: r.served_by ?? null, // ⚠️ 02b v1.0.42 DN-4, same statement
    is_food: r.is_food === 1,
    kitchen_note: r.kitchen_note,
    options: lineOptions(r.options_json),
    tax_profile_id: r.tax_profile_id, // ⚠️ 02b v1.0.16 (05 row Q-1), same statement
    unit_price_minor: r.unit_price_minor, // ⚠️ 02b v1.0.16 (05 R-7, R-17), same statement
    ...(r.served_refunded === 1 ? { refunded: true as const } : {}), // ⚠️ 02b v1.0.58 DN-B78, same statement
    ...(r.taken_back_at === null ? {} : { taken_back: { at: r.taken_back_at, by: r.taken_back_by } }), // 24 §3, same statement
    ...(r.wanted_g === null ? {} : { wanted_g: r.wanted_g }), // 02q §3.9, same statement
    ...(r.handed_over === 1 ? { handed_over: true as const } : {}), // 24 §2, same statement
    ticket_printed: r.ticket_printed === 1, // ⚠️ 02b v1.0.61 DN-B82, same statement
  };
}

/** §4.2 / §3.13: Σ billed_minor over the seating's live orders' lines; order_count = live orders (billed ones count). */
export const seatingTotals: SeatingTotals = (db: Database.Database, seating_id: string) => {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(b.billed), 0) AS total_minor, COUNT(DISTINCT o.order_id) AS order_count
         FROM seating_orders so
         JOIN orders o ON o.order_id = so.order_id AND o.cancelled_at IS NULL
         LEFT JOIN (SELECT l.order_id, ${BILLED} AS billed FROM order_lines l) b ON b.order_id = o.order_id
        WHERE so.seating_id = ?`,
    )
    .get(seating_id) as { total_minor: number; order_count: number };
  return { total_minor: row.total_minor, order_count: row.order_count };
};

/** §4.2: lines per order, ordered by added_at then insertion (rowid). Every requested id has an entry. */
export const orderLines: OrderLines = (db: Database.Database, order_ids: readonly string[]) => {
  const out = new Map<string, LineView[]>(order_ids.map((id) => [id, []]));
  if (order_ids.length === 0) return out;
  const rows = db
    .prepare(
      `SELECT ${LINE_COLUMNS} FROM order_lines l
        WHERE l.order_id IN (SELECT value FROM json_each(?))
        ORDER BY l.order_id, l.added_at, l.rowid`,
    )
    .all(JSON.stringify(order_ids)) as LineRow[];
  for (const r of rows) out.get(r.l_order_id)!.push(toLine(r));
  return out;
};

type OrderRow = LineRow & {
  order_id: string;
  order_type: OrderView['order_type'];
  table_key: string;
  business_date: string;
  token: number | null;
  car_number: string | null;
  car_type: OrderView['car_type'];
  order_note: string | null;
  placed_by: string;
  placed_at: number;
  follow_up: number;
  cancelled_at: number | null;
  billed_at: number | null;
  held: number;
  held_after: string | null;
  fired_at_pay: number; // ⚠️ 05 v1.0.77 QA17-F1
  held_removed: number | null;
  day_closed_at: number | null;
  sent_after_reconnect: number;
  has_phone: number;
  ready_at_ms: number | null;
  guest_name: string | null; // 02q §8.2
};

/**
 * ⚠️ 05 v1.0.77 QA17-F1: a round fired by a payment (the paid fire clears `held`, orders
 * projection) — it was held (OrderHeld) and never sent by hand (no HeldOrderSent), and reads `held = 0`. Read from the
 * order's own events (events_stream; no column, no migration), inside the same statement.
 */
export const HELD_FIRED_AT_PAY_SQL = `(o.held = 0
   AND EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'order' AND e.stream_id = o.order_id AND e.event_type = 'OrderHeld')
   AND NOT EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'order' AND e.stream_id = o.order_id AND e.event_type = 'HeldOrderSent'))`;

/**
 * ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7): a held order's OrderHeld `after` ('karahi' for the chained naan round), read from the
 * event itself (events_stream; no column, no migration), only for a held order; inside the same statement.
 */
export const HELD_AFTER_SQL = `(CASE WHEN o.held = 1 OR ${HELD_FIRED_AT_PAY_SQL} THEN (SELECT json_extract(e.payload, '$.after') FROM events e
   WHERE e.stream_type = 'order' AND e.stream_id = o.order_id AND e.event_type = 'OrderHeld' ORDER BY e.seq DESC LIMIT 1) END)`;

/**
 * ⚠️ 05 v1.0.72 QA14-12 (lead ruling, Option 1, (3)): the units of a held round removed at the counter at pay (05's
 * audit-only `HeldLinesRemoved` on the seating's bill streams; its top-level lines only), only for a held order; inside
 * the same statement (events_stream index per bill; no column, no migration).
 */
export const HELD_REMOVED_SQL = `(CASE WHEN o.held = 1 OR ${HELD_FIRED_AT_PAY_SQL} THEN (SELECT SUM(json_extract(j.value, '$.units'))
   FROM bills b JOIN events e ON e.stream_type = 'bill' AND e.stream_id = b.bill_id AND e.event_type = 'HeldLinesRemoved'
   JOIN json_each(e.payload, '$.lines') j
   JOIN order_lines hl ON hl.order_item_id = json_extract(j.value, '$.order_item_id') AND hl.parent_order_item_id IS NULL
  WHERE b.seating_id = so.seating_id AND json_extract(e.payload, '$.order_id') = o.order_id) END)`;

/**
 * §4.2: the seating's orders (every order of seating_orders, cancelled ones included, flagged `cancelled`) with their
 * lines, one joined statement; orders by placed_at, order_id; lines by added_at, insertion order.
 */
export const ordersOf: OrdersOf = (db: Database.Database, seating_id: string) => {
  const rows = db
    .prepare(
      `SELECT o.order_id, o.order_type, o.table_key, o.business_date, o.token, o.car_number, o.car_type, o.order_note,
              o.placed_by, o.placed_at, o.follow_up, o.cancelled_at, o.billed_at, o.held, o.day_closed_at,
              o.sent_after_reconnect, o.phone IS NOT NULL AS has_phone, o.ready_at_ms,
              CASE WHEN o.guest_member_id IS NULL THEN NULL ELSE (SELECT COALESCE(m.name, 'Guest ' || m.n) FROM qr_members m WHERE m.member_id = o.guest_member_id) END AS guest_name,
              ${HELD_AFTER_SQL} AS held_after, ${HELD_FIRED_AT_PAY_SQL} AS fired_at_pay, ${HELD_REMOVED_SQL} AS held_removed,
              ${LINE_COLUMNS}
         FROM seating_orders so
         JOIN orders o ON o.order_id = so.order_id
         LEFT JOIN order_lines l ON l.order_id = o.order_id
        WHERE so.seating_id = ?
        ORDER BY o.placed_at, o.order_id, l.added_at, l.rowid`,
    )
    .all(seating_id) as OrderRow[];
  const out: OrderView[] = [];
  for (const r of rows) {
    let order = out[out.length - 1];
    if (order === undefined || order.order_id !== r.order_id) {
      order = {
        order_id: r.order_id,
        order_type: r.order_type,
        table_key: r.table_key,
        business_date: r.business_date,
        token: r.token,
        car_number: r.car_number,
        car_type: r.car_type,
        order_note: r.order_note,
        placed_by: r.placed_by,
        ...(r.guest_name === null ? {} : { guest_name: r.guest_name }),
        placed_at: r.placed_at,
        follow_up: r.follow_up === 1,
        cancelled: r.cancelled_at !== null,
        cancelled_at: r.cancelled_at,
        billed: r.billed_at !== null,
        billed_at: r.billed_at,
        held: r.held === 1 && r.billed_at === null, // ⚠️ 02b v1.0.38 S6b
        held_after: r.held === 1 && r.billed_at === null && r.held_after === 'karahi' ? 'karahi' : null, // ⚠️ 02b v1.0.45 DN-B38
        held_paid: heldPaid(r),
        ...(r.held_removed !== null && r.held_removed > 0 ? { held_removed: r.held_removed } : {}), // ⚠️ 05 v1.0.72 QA14-12
        day_closed_at: r.day_closed_at,
        sent_after_reconnect: r.sent_after_reconnect === 1,
        has_phone: r.has_phone === 1,
        ready_at_ms: r.ready_at_ms, // ⚠️ 05 v1.0.56 L1
        lines: [],
      };
      out.push(order);
    }
    if (r.l_order_item_id !== null) order.lines.push(toLine(r));
  }
  return out;
};

/** ⚠️ 02b v1.0.46 DN-B49 (QA12-6): the one rule — a held round fired by a payment (⚠️ 05 v1.0.77 QA17-F1: the paid
 *  fire clears `held`, `fired_at_pay` = HELD_FIRED_AT_PAY_SQL; a projection folded before it keeps held = 1 and billed);
 *  a round sent by hand has HeldOrderSent; its naan-after-karahi mark is the OrderHeld.after already read */
export function heldPaid(r: { held: number; billed_at: number | null; held_after: string | null; fired_at_pay: number }): 'after_karahi' | 'plain' | null {
  if (r.fired_at_pay !== 1 && (r.held !== 1 || r.billed_at === null)) return null;
  return r.held_after === 'karahi' ? 'after_karahi' : 'plain';
}

/** 02b §4.2 `readOrder` head (04 row Q-2; G-14, G-16). */
export interface ReadOrderHead {
  order_id: string;
  order_type: OrderType;
  placed_by: string;
  billed_at: number | null;
  business_date: string;
  /** ⚠️ 02b v1.0.75 TR-1: when the order whose token this is was placed (`rootPlacedAtSql`), for the date beside it */
  root_placed_at: number;
  token: number | null;
  car_number: string | null;
  car_type: OrderView['car_type'];
  /** 02a seating_orders → seatings (read-only join, P-1c, no state filter): the order's last seating */
  seating_id: string | null;
  /** non-null for a closed seating too; "no current table" is `table_ids.length === 0` (G-14) */
  primary_table_id: string | null;
  holder_staff_id: string | null;
  /** ⚠️ Changed by 05 (row T-3 (4), H2-14), 02a v1.1.9 §4.2: the seating's `s.state` (same statement); null without one */
  seating_state: SeatingRow['state'] | null;
  /** the seating's seating_tables, joined_at then table_id (02a currentTableOf's order); [] once the seating is cleaned */
  table_ids: string[];
}

/**
 * 02b §4.2 `readOrder` line: the line view plus the zone count of a zone line (§3.10), (⚠️ Changed by v1.0.12, 04
 * Q-14) `order_lines.station_id` — the line's ItemAdded.station_id, NULL for a deal header (04 §3.1 engine line) — and
 * (⚠️ Changed by v1.0.13, 04 Q-19) the line's `option_quantity` (§5), so each line is a §3.4 `LedgerRef`. ⚠️ Changed by
 * 05 (row Q-1; R-7, R-17): `tax_profile_id` and `unit_price_minor` come with `LineView` (§5), still 1 statement.
 */
export type ReadOrderLine = LineView & {
  zone_on_hand: number | null;
  station_id: string | null;
  option_quantity: number | null;
  /** ⚠️ 02b QA19-7: the line's kitchen ticket printed (an acked, uncancelled kitchen / reprint job of its ticket), same statement */
  ticket_printed: boolean;
};

// One statement: the order, its seating (02a, P-1c) with its tables (aggregate ORDER BY inside, SQLite ≥ 3.44), and its
// lines with the zone count of each zone line.
const READ_ORDER = `SELECT o.order_id, o.order_type, o.placed_by, o.billed_at, o.token, o.car_number, o.car_type, o.business_date,
       ${rootPlacedAtSql('o')} AS root_placed_at, so.seating_id, s.primary_table_id, s.holder_staff_id, s.state AS seating_state,
       (SELECT json_group_array(st.table_id ORDER BY st.joined_at, st.table_id)
          FROM seating_tables st WHERE st.seating_id = so.seating_id) AS table_ids_json,
       l.order_item_id, l.parent_order_item_id, l.line_kind, l.item_id, l.deal_id, l.name, l.sale_unit, l.quantity,
       l.units, l.comped_units, l.removed_units, l.voided_units, l.returned_units, l.refundable_minor, l.comp_minor,
       l.comp_voided_minor, l.removed_minor, l.refund_minor, l.line_total_minor, l.return_of, l.served_from_zone_id,
       l.added_at, l.served_at, l.served_source, l.is_food, l.kitchen_note, l.options_json, l.station_id, l.option_quantity, l.tax_profile_id,
       l.unit_price_minor, l.part_of, l.taken_back_at, l.taken_back_by, zs.on_hand AS zone_on_hand,
       ${TICKET_PRINTED('l')} AS ticket_printed
  FROM orders o
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
  LEFT JOIN seatings s ON s.seating_id = so.seating_id
  LEFT JOIN order_lines l ON l.order_id = o.order_id
  LEFT JOIN zone_stock zs ON zs.zone_id = l.served_from_zone_id AND zs.item_id = l.item_id
 WHERE o.order_id = ?
 ORDER BY l.added_at, l.rowid`;

type ReadOrderRow = Omit<ReadOrderHead, 'table_ids'> & { table_ids_json: string | null } & Omit<
    ReadOrderLine,
    'order_id' | 'live_units' | 'billed_minor' | 'zone_served' | 'is_food' | 'order_item_id' | 'options' | 'ticket_printed' | 'taken_back'
  > & { taken_back_at: number | null; taken_back_by: string | null; order_item_id: string | null; is_food: number; options_json: string | null; ticket_printed: number };

/**
 * 02b §4.2 (04 row Q-2; G-14, G-16): the order head and its lines, 1 statement, through `ctx.tx.db`; throws
 * `404 ORDER_NOT_FOUND`. Used by `RemoveItems` and 04's identifier / `VoidItems`.
 */
export function readOrder(ctx: CommandCtx, order_id: string): { order: ReadOrderHead; lines: ReadOrderLine[] } {
  const rows = ctx.tx.db.prepare(READ_ORDER).all(order_id) as ReadOrderRow[];
  const first = rows[0];
  if (first === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  const { order_type, placed_by, billed_at, business_date, root_placed_at, token, car_number, car_type, seating_id, primary_table_id, holder_staff_id, seating_state } = first;
  // json_group_array over no rows is '[]'; a NULL seating gives NULL (no seating_tables row matches NULL).
  const table_ids = first.table_ids_json === null ? [] : (JSON.parse(first.table_ids_json) as string[]);
  const lines: ReadOrderLine[] = rows
    .filter((r): r is ReadOrderRow & { order_item_id: string } => r.order_item_id !== null)
    .map((r) => ({
      order_item_id: r.order_item_id,
      order_id,
      parent_order_item_id: r.parent_order_item_id,
      line_kind: r.line_kind,
      item_id: r.item_id,
      deal_id: r.deal_id,
      name: r.name,
      sale_unit: r.sale_unit,
      quantity: r.quantity,
      units: r.units,
      live_units: liveUnits(r),
      comped_units: r.comped_units,
      removed_units: r.removed_units,
      voided_units: r.voided_units,
      returned_units: r.returned_units,
      refundable_minor: r.refundable_minor,
      comp_minor: r.comp_minor,
      comp_voided_minor: r.comp_voided_minor,
      removed_minor: r.removed_minor,
      refund_minor: r.refund_minor,
      line_total_minor: r.line_total_minor,
      billed_minor: 0,
      return_of: r.return_of,
      part_of: r.part_of ?? null, // 02b v1.0.21 (STAB-5), same statement
      served_from_zone_id: r.served_from_zone_id,
      zone_served: r.served_from_zone_id !== null,
      added_at: r.added_at,
      served_at: r.served_at,
      served_source: r.served_source,
      is_food: r.is_food === 1,
      kitchen_note: r.kitchen_note,
      options: lineOptions(r.options_json), // 02b v1.0.11 §4.2 LineView (Q-7)
      tax_profile_id: r.tax_profile_id, // ⚠️ 02b v1.0.16 §4.2 (05 row Q-1), same statement
      unit_price_minor: r.unit_price_minor, // ⚠️ 02b v1.0.16 §4.2 (05 R-7, R-17), same statement
      zone_on_hand: r.zone_on_hand,
      station_id: r.station_id,
      option_quantity: r.option_quantity,
      ticket_printed: r.ticket_printed === 1,
      ...(r.taken_back_at === null ? {} : { taken_back: { at: r.taken_back_at, by: r.taken_back_by } }), // 24 §3, same statement
    }));
  // §3.4 billed_minor (the ledger's rule; a deal from its parts)
  for (const l of lines) l.billed_minor = billedMinor(l, l.line_kind === 'deal' ? lines.filter((p) => p.parent_order_item_id === l.order_item_id && p.line_kind === 'deal_part') : []);
  const order: ReadOrderHead = {
    order_id,
    order_type,
    placed_by,
    billed_at,
    business_date,
    root_placed_at,
    token,
    car_number,
    car_type,
    seating_id,
    primary_table_id,
    holder_staff_id,
    seating_state,
    table_ids,
  };
  return { order, lines };
}

// ⚠️ 02b v1.0.25 §4.2 `priceCartDraft` (hostile run 2 R2-M-8; run 3 R3-M-6; row TK-15): the priced bill lines of an
// unsent takeaway / parking draft for 05's `PrintCartCheckBill`. §3.2 step 4 per draft line, then steps 4a–7 on the
// accepted lines exactly as eta-preview (`prepareDraft`, `submitBuildCtx` with no table and follow_up false,
// `expandParts`, `buildSubmit`); stops before step 8: no zone count, station, stock or pickup check, no engine call,
// nothing written, no id stored. Each CartBillLine is derived as the `orders` fold derives `order_lines` (§5): units by
// the fold's unit rule, unit_price_minor by 05 R-7, base_minor = the fresh line's billed amount. The open-day check is
// the caller's. ≤ 1 statement (item_availability; 0 with no item).

export interface CartBillLine {
  key: string;
  order_item_id: string;
  parent_order_item_id: string | null;
  line_kind: ItemAddedPayload['line_kind'];
  name: string;
  units: number;
  unit_price_minor: number | null;
  base_minor: number | null;
  tax_profile_id: string | null;
  options: Array<{ name: string; quantity: number }>;
  part_of: string | null;
  /** ⚠️ 05 v1.0.94 D7G-1 (additive): the sale unit and weight (g / ml; null while pending) */
  sale_unit?: ItemAddedPayload['sale_unit'];
  quantity?: number | null;
  weight_pending: boolean;
}

export interface PriceCartDraftCtx {
  db: Database.Database;
  state: EngineState;
  now: number;
  utc_offset_ms: number;
}

export function priceCartDraft(config: BranchConfig, draft: EtaDraft, ctx: PriceCartDraftCtx): { lines: CartBillLine[]; refusals: Array<{ key: string; code: string; details: Record<string, unknown> }> } {
  if (draft.order_type !== 'takeaway' && draft.order_type !== 'parking') {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'draft.order_type', message: 'takeaway_or_parking_only' }] });
  }
  const p = prepareDraft(ctx.db, ctx.state, config, draft, { now: ctx.now, utc_offset_ms: ctx.utc_offset_ms }, null, false);
  const refusals = [...p.refused.entries()]
    .sort(([a], [b]) => a - b)
    .map(([n, r]) => ({ key: draft.lines[n]!.key, code: r.code, details: r.details }));
  const accepted = p.expanded.lines.filter((l) => !p.refused.has(p.lineOf.get(l.order_item_id)!));
  if (accepted.length === 0) return { lines: [], refusals };
  const built = buildSubmit(config, { ...p.input, lines: accepted }, p.buildCtx);
  const byId = new Map(built.itemAdded.map((a) => [a.order_item_id, a]));
  // §3.4 Units (the fold's lineUnits): quantity for piece lines; 1 for g / ml and while a weight is pending; a g / ml
  // deal part has its deal's units.
  const unitsOf = (a: ItemAddedPayload): number => {
    if (a.line_kind === 'deal_part' && a.sale_unit !== 'piece') {
      const deal = a.parent_order_item_id === null ? undefined : byId.get(a.parent_order_item_id);
      return deal === undefined ? 1 : unitsOf(deal);
    }
    return a.sale_unit !== 'piece' || a.quantity === null ? 1 : a.quantity;
  };
  const lines = built.itemAdded.map((a): CartBillLine => {
    const units = unitsOf(a);
    const pending = a.line_total_minor === null;
    return {
      key: p.keyOf.get(a.order_item_id)!,
      order_item_id: a.order_item_id,
      parent_order_item_id: a.parent_order_item_id,
      line_kind: a.line_kind,
      name: a.name,
      units,
      // 05 R-7 (the fold's unitPriceMinor): round_half_up(total ÷ units), null while a weight is pending
      unit_price_minor: pending || units < 1 ? null : Number((2n * BigInt(a.line_total_minor!) + BigInt(units)) / (2n * BigInt(units))),
      // §3.4 billed of a fresh line: item / option child / deal = line_total_minor, deal part 0
      base_minor: pending ? null : a.line_kind === 'deal_part' ? 0 : a.line_total_minor,
      tax_profile_id: a.tax_class_id,
      options: a.options.map((o) => ({ name: o.name, quantity: o.quantity })),
      part_of: a.part_of ?? null,
      weight_pending: pending,
      // ⚠️ 05 v1.0.94 D7G-1 (additive): the sale unit and weight — the cart's check bill prints "1.25 kg"
      sale_unit: a.line_kind === 'deal_part' ? 'piece' : a.sale_unit,
      quantity: a.sale_unit === 'piece' || a.line_kind === 'deal_part' ? units : a.quantity,
    };
  });
  return { lines, refusals };
}
