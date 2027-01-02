import { childQuantity, ownLateRule, type Identifier, type LineDetail } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';
import { lineLateRule } from '../sync/order-rules.js';
import { rootOrderIdOf } from '../orders/root-order.js';
import { currentTableOf } from '../tables/reads.js';
import { rootPlacedAtSql, tokenDate } from './token-date.js';

// 03b §3.1, §4.2, §4.4 (task b11): line details for the KDS, the Pass and 03c's tickets. Two statements per call:
// one read over order_lines + orders (+ the parent, the option children, the returned line and its order, the order
// taker's name) and one 02a currentTableOf for every dine-in order named. Station, point and times come from the
// engine (D7); a line the engine does not hold has no details (the screens show a placeholder, §3.3).

type OrderType = LineDetail['order_type'];
type CarType = 'sedan' | 'mini' | 'large';

interface OrderPart {
  order_id: string;
  order_type: OrderType;
  business_date: string;
  root_placed_at: number | null;
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
}

interface Row {
  order_item_id: string;
  order_id: string;
  line_kind: 'item' | 'option_child' | 'deal' | 'deal_part';
  name: string;
  sale_unit: 'piece' | 'g' | 'ml';
  quantity: number | null;
  live_units: number;
  kitchen_note: string | null;
  options_json: string | null; // 02b v1.0.7: the plain options [{ name, quantity }], NULL = none
  order_type: OrderType;
  business_date: string;
  root_placed_at: number;
  bill_key: string | null;
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
  order_note: string | null;
  placed_by_name: string | null;
  part_of: string | null; // 03b v1.0.11 (STAB-5): order_lines.part_of (02b v1.0.20)
  weight_pending: 0 | 1; // ⚠️ 03b v1.0.23 KQ1-4 (D1-9): line_total_minor IS NULL (02b §3.6 Weigh later)
  wanted_g: number | null; // 02q §3.9
  qr: 0 | 1; // 02q §8.2
  taken_back_at: number | null; // 24 §3
  taken_back_by_name: string | null;
  parent_kind: Row['line_kind'] | null;
  parent_name: string | null;
  children: string; // JSON [{ id, name, live }] of the line's option children
  r_order_item_id: string | null;
  r_name: string | null;
  r_order_id: string | null;
  r_order_type: OrderType | null;
  r_business_date: string | null;
  r_root_placed_at: number | null;
  r_token: number | null;
  r_car_number: string | null;
  r_car_type: CarType | null;
}

const SQL = `
SELECT l.order_item_id, l.order_id, l.line_kind, l.name, l.sale_unit, l.quantity, l.units - l.removed_units - l.voided_units AS live_units,
       l.kitchen_note, l.options_json, l.part_of, (l.line_total_minor IS NULL) AS weight_pending, l.wanted_g, (o.guest_member_id IS NOT NULL) AS qr, o.order_type, o.business_date, ${rootPlacedAtSql('o')} AS root_placed_at, o.bill_key, o.token, o.car_number, o.car_type, o.order_note,
       s.display_name AS placed_by_name, l.taken_back_at, tb.display_name AS taken_back_by_name,
       p.line_kind AS parent_kind, p.name AS parent_name,
       (SELECT json_group_array(json_object('id', c.order_item_id, 'name', c.name, 'live', c.units - c.removed_units - c.voided_units))
          FROM (SELECT * FROM order_lines c0
                 WHERE c0.order_id = l.order_id AND c0.parent_order_item_id = l.order_item_id AND c0.line_kind = 'option_child'
                 ORDER BY c0.added_at, c0.rowid) c) AS children,
       r.order_item_id AS r_order_item_id, r.name AS r_name,
       ro.order_id AS r_order_id, ro.order_type AS r_order_type, ro.business_date AS r_business_date, ${rootPlacedAtSql('ro')} AS r_root_placed_at, ro.token AS r_token,
       ro.car_number AS r_car_number, ro.car_type AS r_car_type
  FROM (SELECT DISTINCT value FROM json_each(?)) j
  JOIN order_lines l ON l.order_item_id = j.value
  JOIN orders o ON o.order_id = l.order_id
  LEFT JOIN staff s ON s.staff_id = o.placed_by
  LEFT JOIN staff tb ON tb.staff_id = l.taken_back_by
  LEFT JOIN order_lines p ON p.order_item_id = l.parent_order_item_id
  LEFT JOIN order_lines r ON r.order_item_id = l.return_of
  LEFT JOIN orders ro ON ro.order_id = r.order_id`;

/** ⚠️ 03b v1.0.27 KQ12-1: order → the primary table of its seating, for the orders whose seating was cleaned. 1 statement. */
function clearedSeatingTableOf(db: Database.Database, order_ids: readonly string[]): Map<string, string> {
  const rows = db
    .prepare(
      `SELECT so.order_id AS order_id, s.primary_table_id AS primary_table_id
         FROM (SELECT DISTINCT value FROM json_each(?)) j
         JOIN seating_orders so ON so.order_id = j.value
         JOIN seatings s ON s.seating_id = so.seating_id
        WHERE s.state = 'CLOSED' AND s.close_reason = 'cleaned'`,
    )
    .all(JSON.stringify(order_ids)) as Array<{ order_id: string; primary_table_id: string }>;
  return new Map(rows.map((r) => [r.order_id, r.primary_table_id]));
}

/**
 * §3.1: a line's point is EngineLine.point_id (the routed point, PT-1), else its station's point (01a branchConfig);
 * 0 statements. ⚠️ 03b v1.0.48 KQ28-1 (owner ruling 11, QA27 #48): the same for EVERY station — a "Ready at once"
 * (`is_counter`) line is on its order's Pass card like any dish (⚠️ 03a v1.2.24 LN-10: started at its fire, done by the Pass's Ready tap) and goes out with the
 * order's hand-over. ~~v1.0.28 KQ13-1: a dine-in counter line had no point~~ (withdrawn). One rule for every Pass
 * reader (catch-up, frames, line details, Ready, Hand over, audiences, bag-ready, idle hold) and the tile (02a DN-105).
 */
export function pointOfLine(state: EngineState, order_item_id: string): string | null {
  const line = state.lines[order_item_id];
  if (line === undefined) return null;
  if (line.point_id !== null) return line.point_id;
  return branchConfig()?.stations.find((s) => s.station_id === line.station_id)?.point_id ?? null;
}

/** 01d P-1: a table name gets the "T" prefix only when it is all digits ("4" → "T4", "Family 2" as is). */
export function tableLabel(name: string): string {
  return /^[0-9]+$/.test(name) ? `T${name}` : name;
}

/** §4.4 (v1.0.3, B3-2): an option entry, "name", or "<q> x name" when the quantity is > 1. */
export function optionText(name: string, quantity: number): string {
  return quantity > 1 ? `${quantity} x ${name}` : name;
}

/**
 * §4.4 (v1.0.3, B3-2): a line's plain options (02b v1.0.7 `order_lines.options_json`) as option entries, each quantity
 * scaled to the line's live units with 01c childQuantity: a piece line → quantity × live units; a g / ml item line →
 * the quantity once (never per gram). A deal part scales as a piece (its units are its portions, the g / ml part's
 * = the deal quantity), as 02b's option charges and cascade do (build-submit B2, ledger cascadeUnits).
 */
export function plainOptionTexts(
  options_json: string | null,
  line: { line_kind: string; sale_unit: 'piece' | 'g' | 'ml'; live_units: number },
): string[] {
  if (options_json === null) return [];
  const unit = line.line_kind === 'deal_part' ? 'piece' : line.sale_unit;
  return (JSON.parse(options_json) as Array<{ name: string; quantity: number }>).map((o) =>
    optionText(o.name, childQuantity(Math.max(0, o.quantity), Math.max(0, line.live_units), unit)),
  );
}

/** How the orders are named on a screen (the current table, "T7 + T8"; "Token 14"; the car): 1 statement with a dine-in order, + 1 for cleared tables. */
export function identifierOf(db: Database.Database, state: EngineState, dineIn: ReadonlySet<string>): (o: OrderPart) => Identifier {
  const tables = currentTableOf(db, [...dineIn]);
  // ⚠️ 03b v1.0.27 KQ12-1 (QA12-1 (4)): a dine-in order with no current table whose seating was CLOSED by CleanTable
  // (`close_reason = 'cleaned'`) is "table cleared": its food stays on the Pass. 1 statement, only for such orders.
  const gone = [...dineIn].filter((id) => !tables.has(id));
  const cleared = gone.length === 0 ? new Map<string, string>() : clearedSeatingTableOf(db, gone);
  const config = branchConfig();
  const tableNames = new Map((config?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));

  return (o) => {
    if (o.order_type === 'dine_in') {
      const current = tables.get(o.order_id);
      // Primary first, then the joined tables in join order; with no seating row, the engine's table at submit.
      const gonePrimary = current === undefined ? cleared.get(o.order_id) : undefined;
      const ids =
        current === undefined
          ? [gonePrimary ?? state.orders[o.order_id]?.table_id].filter((t): t is string => typeof t === 'string')
          : [current.primary_table_id, ...current.table_ids.filter((t) => t !== current.primary_table_id)];
      const label = ids.map((t) => tableLabel(tableNames.get(t) ?? t)).join(' + ');
      return gonePrimary === undefined ? { kind: 'table', label } : { kind: 'table', label, cleared: true };
    }
    if (o.order_type === 'takeaway') return { kind: 'token', token: o.token ?? 0, date: tokenDate(state, o) };
    // ⚠️ 12 v1.4 row K-1 (ID-1): a delivery's "D12" on every screen and ticket
    if (o.order_type === 'delivery') return { kind: 'delivery', token: o.token ?? 0, date: tokenDate(state, o) };
    return { kind: 'parking', car_number: o.car_number ?? '', car_type: o.car_type ?? 'sedan' };
  };
}

/** §4.2: details of the engine lines among `order_item_ids`; 2 statements (none for an empty list). */
export function buildLineDetails(db: Database.Database, state: EngineState, order_item_ids: readonly string[]): Map<string, LineDetail> {
  const out = new Map<string, LineDetail>();
  if (order_item_ids.length === 0) return out;
  const rows = (db.prepare(SQL).all(JSON.stringify(order_item_ids)) as Row[]).filter(
    (r) => state.lines[r.order_item_id] !== undefined && r.line_kind !== 'deal',
  );
  const dineIn = new Set<string>();
  for (const r of rows) {
    if (r.order_type === 'dine_in') dineIn.add(r.order_id);
    if (r.r_order_type === 'dine_in' && r.r_order_id !== null) dineIn.add(r.r_order_id);
  }
  const identifier = identifierOf(db, state, dineIn);

  for (const r of rows) {
    const line = state.lines[r.order_item_id]!;
    const late = ownLateRule(lineLateRule(r.order_item_id)); // ⚠️ 23 v0.2 E-11a (memory)
    const point_id = pointOfLine(state, r.order_item_id);
    if (point_id === null) continue;
    const children = JSON.parse(r.children) as Array<{ id: string; name: string; live: number }>;
    const return_of =
      line.return_of === null || r.r_order_item_id === null || r.r_order_id === null || r.r_order_type === null
        ? null
        : {
            order_item_id: r.r_order_item_id,
            mode: line.return_of.mode,
            item_name: r.r_name ?? '',
            identifier: identifier({
              order_id: r.r_order_id,
              order_type: r.r_order_type,
              business_date: r.r_business_date ?? '',
              root_placed_at: r.r_root_placed_at,
              token: r.r_token,
              car_number: r.r_car_number,
              car_type: r.r_car_type,
            }),
          };
    out.set(r.order_item_id, {
      order_item_id: r.order_item_id,
      order_id: r.order_id,
      station_id: line.station_id,
      point_id,
      identifier: identifier(r),
      order_type: r.order_type,
      item_name: r.name,
      units: r.live_units,
      sale_unit: r.line_kind === 'deal_part' ? 'piece' : r.sale_unit, // ⚠️ 05 v1.0.94 D7G-1 (a deal part is pieces, as `optionText`)
      quantity: r.quantity,
      line_kind: r.line_kind as LineDetail['line_kind'],
      // A child at its own station shows its parent ("3 x Naan - for Chicken Karahi"); a deal part its deal.
      for_parent: r.line_kind === 'option_child' ? r.parent_name : null,
      deal_name: r.line_kind === 'deal_part' && r.parent_kind === 'deal' ? r.parent_name : null,
      // §4.4: option children with no station (never engine lines) ride on their parent's row, live ones only, with
      // their live units; then the plain options (v1.0.3, B3-2).
      options: [
        ...children.filter((c) => state.lines[c.id] === undefined && c.live > 0).map((c) => optionText(c.name, c.live)),
        ...plainOptionTexts(r.options_json, r),
      ],
      kitchen_note: r.kitchen_note,
      order_note: r.order_note,
      return_of,
      cook_ms: line.cook_ms,
      prep_ms: line.prep_ms,
      from_stock: line.from_stock,
      placed_by_name: r.placed_by_name,
      // 03b v1.0.11 §4.4 (STAB-5): the screens and tickets group a split line's parts by it
      part_of: r.part_of,
      root_order_id: rootOrderIdOf(r.bill_key), // ⚠️ 03b v1.0.54 TR-1: same statement
      // ⚠️ 03b v1.0.16 §3.10 D7 (R3-M-1): the engine's recorded move source, live and on catch-up (memory)
      ...(line.from_point_name === null ? {} : { moved_from: line.from_point_name }),
      // ⚠️ 03b v1.0.23 KQ1-4 (D1-9) same statement; KQ1-3 (D1-3) the engine mark (memory)
      weight_pending: r.weight_pending === 1,
      paid: line.mark === 'paid',
      ...(r.qr === 1 ? { qr: true as const } : {}),
      ...(r.wanted_g !== null && r.weight_pending === 1 ? { wanted_g: r.wanted_g } : {}),
      ...(late === undefined ? {} : { late }),
      ...(r.taken_back_at === null ? {} : { taken_back: { at: r.taken_back_at, by_name: r.taken_back_by_name, started_at: line.started_at } }), // 24 §2, same statement
    });
  }
  return out;
}
