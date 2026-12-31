import { groupByPartOf, lineQtyText, isUrduText, printablePart, sumOptionTexts, type Doc, type DocBlock, type Identifier, type LineDetail } from '@pos/domain';
import { stationPlan, type EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import { buildLineDetails } from '../../kds/contracts.js';
import { optionText, plainOptionTexts, tableLabel } from '../../kds/details.js';
import { rootPlacedAtSql, tokenDate } from '../../kds/token-date.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { mapText } from '../escpos.js';
import { buildKitchenTicketDoc, NAME_URDU, NOTE_URDU, type KitchenTicketInput } from './kitchen-ticket.js';
import { customerReadyAt } from './ready-at.js';

// 03c §3.3 (ticket layout), §3.5 (slips, REPRINT), §3.6 (render at send), task c10. Builders for the worker (c14):
// each renders one job at send from the hub tables and the engine and returns its Doc, or null when it is empty
// (kitchen / first / cancel with nothing left, a stale slip or COMING UP: the worker cancels it, not sent).
// Statements: a ticket job = 1 read (ticket + ticket_lines + order_lines + orders, + the station's toggles) +
// 03b buildLineDetails (2); COMING UP = buildLineDetails (2) over stationPlan. Content from 03b's details; an order
// no longer in the engine falls back to order_lines and config names. No prices, no COMP, no zone-served lines.

export interface RenderCtx {
  db: Database.Database;
  state: EngineState;
  now: number;
  /** hubTime(clock).utc_offset_ms: the 12-hour times are branch-local. */
  utc_offset_ms: number;
  width_cols: 32 | 48;
}

/** The job fields a render needs (the worker maps `print_jobs` + its payload to this). */
export type RenderJob =
  | { kind: 'kitchen'; ticket_id: string; is_reprint: boolean }
  | { kind: 'reprint'; ticket_id: string; is_reprint: boolean }
  /**
   * §3.3 payload `{ ticket_id, order_item_id, units: p.units ?? null }` (null = whole line) + the row's job_id /
   * created_at (to find the earlier cancel jobs of the line).
   */
  | {
      kind: 'cancel';
      job_id: string;
      created_at: number;
      ticket_id: string;
      order_item_id: string;
      units: number | null;
      is_reprint: boolean;
      /** 03c v1.0.8 §3.3 (04 Q-15): `payload.slip = 'moved'` → the MOVED TO STOCK slip; absent → CANCELLED */
      slip?: 'moved' | 'refunded';
    }
  | {
      kind: 'first';
      ticket_id: string;
      order_item_ids: string[];
      reason: 'boost' | 'expedite';
      is_reprint: boolean;
      /** ⚠️ 03c v1.0.19 PQ1-3 / PQ1-4: the MOVED (from / to) or WEIGHED slip; absent → FIRST */
      slip?: 'table_moved' | 'weighed';
      from?: string;
      to?: string;
    }
  | { kind: 'coming_up'; station_id: string; created_at: number; is_reprint: boolean };

/** 03c v1.0.8 §3.5 text key `print.slip.moved_to_stock` ("moved to stock — finish cooking, keep"); paper text per 04 Q-17. */
export const MOVED_TO_STOCK = 'MOVED TO STOCK - FINISH & KEEP';
/** ⚠️ 03c v1.0.26 PQ14-1 (QA14-14): a line of a bill returned in full before it was served (English ASCII on paper) */
export const REFUNDED_DONT_COOK = "REFUNDED - DON'T COOK";

/** §3.5: a COMING UP older than this at send is stale. */
export const COMING_UP_STALE_MS = 600_000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A business date on paper, "7 Mar" (the kitchen ticket's form beside a carried token; 03c v1.0.45 CD-1: the token slip's). */
export function shortDay(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m}`;
}

/** 03b §3.1 identifier text: "T4 + T5", "#12", "#12 10 Nov", "PARKING LEB 1234 SEDAN". */
export function identifierText(id: Identifier): string {
  if (id.kind === 'table') return id.label;
  if (id.kind === 'token' || id.kind === 'delivery') {
    // ⚠️ Changed by 12 v1.3 (row ID-1): a delivery reads "D12"
    const mark = id.kind === 'token' ? '#' : 'D';
    if (id.date === null) return `${mark}${id.token}`;
    return `${mark}${id.token} ${shortDay(id.date)}`;
  }
  return `PARKING ${id.car_number} ${id.car_type.toUpperCase()}`;
}

/** Branch-local date on paper, "24 Nov 2026". */
export function dayText(at: number, utc_offset_ms: number): string {
  const d = new Date(at + utc_offset_ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** 12-hour branch-local time, "1:22 PM". */
export function clock12(at: number, utc_offset_ms: number): string {
  const d = new Date(at + utc_offset_ms);
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---- the ticket read (1 statement) --------------------------------------------------------------------------------

interface Row {
  ticket_id: string;
  station_id: string;
  order_id: string;
  fired_at: number;
  show_taker: number | null;
  output_mode: string | null; // ⚠️ 03c v1.0.29 PQ17-1
  show_order_id: number | null;
  order_item_id: string;
  done_at: number | null;
  line_kind: 'item' | 'option_child' | 'deal' | 'deal_part';
  name: string;
  sale_unit: 'piece' | 'g' | 'ml';
  units: number;
  live_units: number;
  kitchen_note: string | null;
  options_json: string | null; // 02b v1.0.7: the line's plain options [{ name, quantity }], NULL = none (B3-2)
  part_of: string | null; // 03c v1.0.15 §3.3 (STAB-5): the first part of a split line (02b v1.0.20 §3.2 step 4a)
  part_count: number; // ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): the parts of the line's part_of group (0 when not split)
  part_index: number; // ⚠️ 03c v1.0.24 PQ2-2: its place among them by added_at, order_item_id (1-based)
  parent_kind: Row['line_kind'] | null;
  parent_name: string | null;
  options: string; // JSON [{ name, live }] of the live option children with no ticket line of their own
  order_type: LineDetail['order_type'];
  business_date: string;
  root_placed_at: number | null; // ⚠️ 03b v1.0.54 TR-1: when the token's root was placed
  token: number | null;
  car_number: string | null;
  car_type: 'sedan' | 'mini' | 'large' | null;
  order_note: string | null;
  placed_by_name: string | null;
  primary_table_id: string | null;
  party_size: number | null; // ⚠️ 03c v1.0.17 SL-8: the who line ("Bilal - 4 guests")
  customer_name: string | null; // ⚠️ 03c v1.0.17 SL-8: the who line, first name only (takeaway / parking)
  d_area: string | null; // ⚠️ 12 v1.4 row P-1: a delivery's area (the who line; the customer's name never prints)
  d_paid: number | null; // ⚠️ 12 v1.4 row P-2: a delivery key's paid state at print (every live order billed)
  d_plan: 'cod' | 'prepaid' | null; // ⚠️ 12 v1.5 DR-8: the key's pay plan (CASH AT DOOR for an unpaid COD)
  tables: string; // JSON table ids of the open seating, join order
  r_order_item_id: string | null;
  r_name: string | null;
  r_order_type: LineDetail['order_type'] | null;
  r_business_date: string | null;
  r_root_placed_at: number | null;
  r_token: number | null;
  r_car_number: string | null;
  r_car_type: 'sedan' | 'mini' | 'large' | null;
  r_primary_table_id: string | null;
  r_tables: string;
  earlier_cancelled: number; // Σ units of the cancel jobs of this line before the one rendered (0 for other kinds)
  paid: number; // ⚠️ 05 v1.0.50 S6: 1 = fired by the bill's closing payment (or an old QB-13 "pack")
  fired_now: number; // ⚠️ 03c v1.0.32 PQ21-10: 1 = a paid fire, the pay prompt's Send now included
  token_ready_at_ms: number | null; // ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1): a takeaway token's stored ready time
  order_ready_at_ms: number | null; // ⚠️ 03c v1.0.19 PQ1-2 (D1-17): the order's stored ready time (03a RT-1)
  weight_pending: number; // ⚠️ 03c v1.0.19 PQ1-4 (D1-9): 1 = a weighed line waiting for its weight
  served_at: number | null; // ⚠️ 03c v1.0.19 PQ1-5 (D1-1 guard)
  quantity: number | null; // ⚠️ 03c v1.0.19 PQ1-4: g / ml of a weighed line, null while pending
  wanted_g: number | null; // 02q §3.9: "ABOUT 1 KG"
  qr: number; // 02q §8.2: 1 = a guest's round
}

interface OrderPart {
  order_type: LineDetail['order_type'];
  business_date: string;
  root_placed_at: number | null; // ⚠️ 03b v1.0.54 TR-1: when the token's root was placed
  token: number | null;
  car_number: string | null;
  car_type: 'sedan' | 'mini' | 'large' | null;
  primary_table_id: string | null;
  tables: string;
}

const TICKET_SQL = `
SELECT t.ticket_id, t.station_id, t.order_id, t.fired_at, so.show_taker, so.show_order_id, so.mode AS output_mode,
       tl.order_item_id, tl.done_at,
       l.line_kind, l.name, l.sale_unit, l.units, l.units - l.removed_units - l.voided_units AS live_units, l.kitchen_note,
       l.options_json, l.part_of, (l.line_total_minor IS NULL) AS weight_pending, l.served_at, l.quantity, l.wanted_g, (o.guest_member_id IS NOT NULL) AS qr,
       -- ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): the part's group size and its index in it (added_at, order_item_id)
       (SELECT COUNT(*) FROM order_lines g WHERE g.order_id = l.order_id AND g.part_of = l.part_of) AS part_count,
       (SELECT COUNT(*) FROM order_lines g WHERE g.order_id = l.order_id AND g.part_of = l.part_of
           AND (g.added_at < l.added_at OR (g.added_at = l.added_at AND g.order_item_id <= l.order_item_id))) AS part_index,
       p.line_kind AS parent_kind, p.name AS parent_name,
       (SELECT json_group_array(json_object('name', c.name, 'live', c.live))
          FROM (SELECT c0.name, c0.units - c0.removed_units - c0.voided_units AS live FROM order_lines c0
                 WHERE c0.order_id = l.order_id AND c0.parent_order_item_id = l.order_item_id
                   AND c0.line_kind = 'option_child' AND c0.is_food = 0 AND c0.served_from_zone_id IS NULL
                   AND c0.units - c0.removed_units - c0.voided_units > 0
                   AND NOT EXISTS (SELECT 1 FROM ticket_lines x WHERE x.order_item_id = c0.order_item_id)
                 ORDER BY c0.added_at, c0.rowid) c) AS options,
       o.order_type, o.business_date, ${rootPlacedAtSql('o')} AS root_placed_at, o.token, o.car_number, o.car_type, o.order_note, o.ready_at_ms AS order_ready_at_ms,
       s.display_name AS placed_by_name, se.primary_table_id, se.party_size, o.customer_name,
       -- ⚠️ 12 v1.4 rows P-1, P-2: a delivery's area and its key's paid state, inside this statement (0 extra)
       (SELECT k.area_name FROM delivery_keys k WHERE o.order_type = 'delivery' AND o.table_key = 'delivery:' || k.root_order_id) AS d_area,
       (SELECT k.pay_plan FROM delivery_keys k WHERE o.order_type = 'delivery' AND o.table_key = 'delivery:' || k.root_order_id) AS d_plan,
       (SELECT CASE WHEN COUNT(*) > 0 AND SUM(d.billed) = COUNT(*) THEN 1 ELSE 0 END FROM delivery_orders d
         WHERE o.order_type = 'delivery' AND d.bill_key = o.table_key AND d.cancelled = 0) AS d_paid,
       (SELECT MAX(tk.ready_at_ms) FROM orders tk WHERE o.order_type = 'takeaway' AND tk.order_type = 'takeaway'
           AND tk.business_date = o.business_date AND tk.token = o.token AND tk.bill_key IS o.bill_key AND tk.cancelled_at IS NULL) AS token_ready_at_ms,
       (SELECT json_group_array(st.table_id)
          FROM (SELECT st0.table_id FROM seating_tables st0 WHERE st0.seating_id = se.seating_id
                 ORDER BY st0.joined_at, st0.table_id) st) AS tables,
       r.order_item_id AS r_order_item_id, r.name AS r_name,
       ro.order_type AS r_order_type, ro.business_date AS r_business_date, ${rootPlacedAtSql('ro')} AS r_root_placed_at, ro.token AS r_token,
       ro.car_number AS r_car_number, ro.car_type AS r_car_type, rse.primary_table_id AS r_primary_table_id,
       (SELECT json_group_array(st.table_id)
          FROM (SELECT st0.table_id FROM seating_tables st0 WHERE st0.seating_id = rse.seating_id
                 ORDER BY st0.joined_at, st0.table_id) st) AS r_tables,
       (SELECT COALESCE(SUM(json_extract(j.payload, '$.units')), 0) FROM print_jobs j
         WHERE j.ticket_id = t.ticket_id AND j.kind = 'cancel' AND j.is_reprint = 0  -- a re-sent slip is not a new cancel
           AND json_extract(j.payload, '$.order_item_id') = tl.order_item_id
           AND (j.created_at < @before_at OR (j.created_at = @before_at AND j.job_id < @before_id))) AS earlier_cancelled,
       -- ⚠️ 05 v1.0.50 S6: a dine-in / parking line fired by its bill's closing payment (FireDispatched.paid) — or, still
       -- readable, an old QB-13 "pack" (05 UnsentLinesPacked on its bill's stream): the ticket says PAID
       -- ⚠️ 03c v1.0.32 PQ21-10 (03b KQ21-10, QA21-10): a fire by the pay prompt's Send now (at_pay) only once the money
       -- is taken: its order billed when the ticket renders (a ticket queued behind an offline printer, printed after Paid)
       (COALESCE((SELECT json_extract(fe.payload, '$.paid') FROM events fe WHERE fe.event_id = t.fire_event_id), 0) = 1
        AND (COALESCE((SELECT json_extract(fe.payload, '$.at_pay') FROM events fe WHERE fe.event_id = t.fire_event_id), 0) = 0
             OR (SELECT o.billed_at FROM orders o WHERE o.order_id = l.order_id) IS NOT NULL)
        OR EXISTS (SELECT 1 FROM bill_orders bo
                 JOIN events pe ON pe.stream_type = 'bill' AND pe.stream_id = bo.bill_id AND pe.event_type = 'UnsentLinesPacked'
                 JOIN json_each(pe.payload, '$.order_item_ids') pj ON pj.value = tl.order_item_id
                WHERE bo.order_id = l.order_id)) AS paid
       -- ⚠️ 03c v1.0.32 PQ21-10: fired by a payment or by the pay prompt (paid, with or without at_pay): READY BY = fire + cook
       , COALESCE((SELECT json_extract(fe.payload, '$.paid') FROM events fe WHERE fe.event_id = t.fire_event_id), 0) AS fired_now
  FROM tickets t
  JOIN ticket_lines tl ON tl.ticket_id = t.ticket_id
  JOIN order_lines l ON l.order_item_id = tl.order_item_id
  JOIN orders o ON o.order_id = t.order_id
  LEFT JOIN station_outputs so ON so.station_id = t.station_id
  LEFT JOIN staff s ON s.staff_id = o.placed_by
  LEFT JOIN order_lines p ON p.order_item_id = l.parent_order_item_id
  LEFT JOIN seating_orders sto ON sto.order_id = o.order_id
  LEFT JOIN seatings se ON se.seating_id = sto.seating_id
  LEFT JOIN order_lines r ON r.order_item_id = l.return_of
  LEFT JOIN orders ro ON ro.order_id = r.order_id
  LEFT JOIN seating_orders rsto ON rsto.order_id = ro.order_id
  LEFT JOIN seatings rse ON rse.seating_id = rsto.seating_id
 WHERE t.ticket_id = @ticket_id
 ORDER BY l.added_at, l.rowid`;

interface TicketLine {
  order_item_id: string;
  done: boolean;
  /** ⚠️ 03c v1.0.29 PQ17-1: a printer-only station's line done / served before its ticket was sent */
  done_at_pass?: boolean;
  live_units: number;
  units: number;
  earlier_cancelled: number;
  text: string; // "3 x Naan - for Chicken Karahi", "1 x Chicken Karahi (Karahi combo)"
  name: string;
  options: string[];
  kitchen_note: string | null;
  return_of: { mode: 'fix' | 'remake' | null; item_name: string; identifier: Identifier } | null; // mode null: engine gone
  first: boolean; // engine mark boost / expedite
  /** ⚠️ 05 v1.0.50 S6: fired by the closing payment (the ticket says PAID) */
  paid: boolean;
  /** ⚠️ 03c v1.0.32 PQ21-10: fired now by a payment or the pay prompt's Send now (READY BY = fire + cook) */
  fired_now: boolean;
  part_of: string | null; // v1.0.15 (STAB-5)
  /** ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): the group's size and this part's 1-based index (count 0: not split) */
  part_count: number;
  part_index: number;
  /** ⚠️ 03c v1.0.24 PQ2-2: "1 of 2" when this ticket carries only some of the group's parts (set by groupParts) */
  part_label: string | null;
  for_parent: string | null;
  deal_name: string | null;
  /** ⚠️ 03c v1.0.19 PQ1-4 (D1-9): "- Weigh first" under it */
  weight_pending: boolean;
  /** ⚠️ 03c v1.0.19 PQ1-5 (D1-1 guard): served (engine stage or order_lines.served_at): never printed again */
  served: boolean;
  /** ⚠️ 03c v1.0.19 PQ1-4: the WEIGHED slip's weight ("1.25 kg", "750 g"); null while pending or a piece line */
  weight_text: string | null;
  /** 02q §3.9: what the guest asked for, while the weight is pending */
  wanted_text: string | null;
}

interface Ticket {
  station_id: string;
  fired_at: number;
  order_id: string;
  identifier: Identifier;
  order_type: LineDetail['order_type'];
  placed_by_name: string | null;
  /** 02q §8.2 */
  qr: boolean;
  party_size: number | null;
  customer_name: string | null;
  /** ⚠️ 12 v1.4 rows P-1, P-2: a delivery's area and paid state; null on every other ticket */
  delivery: { area: string; paid: boolean; cod: boolean } | null;
  show_taker: boolean;
  /** ⚠️ 03c v1.0.29 PQ17-1: the station's output is `printer` (no screen) */
  printer_only: boolean;
  show_order_id: boolean;
  order_note: string | null;
  /** ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1): the takeaway token's one stored ready time; null on any other ticket */
  token_ready_at_ms: number | null;
  /** ⚠️ 03c v1.0.19 PQ1-2 (D1-17): the order's one stored ready time (03a RT-1), every station's READY BY */
  order_ready_at_ms: number | null;
  lines: TicketLine[];
}

function lineText(units: number, name: string, for_parent: string | null, deal_name: string | null): string {
  return `${units} x ${name}${for_parent === null ? '' : ` - for ${for_parent}`}${deal_name === null ? '' : ` (${deal_name})`}`;
}

/** From stored data: the open seating's tables (primary first, then join order), else the primary table alone. */
function fallbackIdentifier(r: OrderPart, state: EngineState): Identifier {
  if (r.order_type === 'dine_in') {
    const names = new Map((branchConfig()?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
    const joined = (JSON.parse(r.tables) as string[]).filter((t) => t !== r.primary_table_id);
    const ids = r.primary_table_id === null ? joined : [r.primary_table_id, ...joined];
    return { kind: 'table', label: ids.map((t) => tableLabel(names.get(t) ?? t)).join(' + ') };
  }
  if (r.order_type === 'takeaway') {
    return { kind: 'token', token: r.token ?? 0, date: tokenDate(state, r) };
  }
  // ⚠️ 12 v1.4 row P-1 (jobs.ts:272-276): a delivery's "D12"
  if (r.order_type === 'delivery') {
    return { kind: 'delivery', token: r.token ?? 0, date: tokenDate(state, r) };
  }
  return { kind: 'parking', car_number: r.car_number ?? '', car_type: r.car_type ?? 'sedan' };
}

function fallbackReturn(r: Row, state: EngineState): Ticket['lines'][number]['return_of'] {
  if (r.r_order_item_id === null || r.r_order_type === null) return null;
  const identifier = fallbackIdentifier(
    {
      order_type: r.r_order_type,
      business_date: r.r_business_date ?? '',
      root_placed_at: r.r_root_placed_at,
      token: r.r_token,
      car_number: r.r_car_number,
      car_type: r.r_car_type,
      primary_table_id: r.r_primary_table_id,
      tables: r.r_tables,
    },
    state,
  );
  return { mode: null, item_name: r.r_name ?? '', identifier };
}

/** §3.6: 3 statements. null = no such ticket (or none of its lines left in order_lines). */
function readTicket(db: Database.Database, state: EngineState, ticket_id: string, before: { at: number; id: string } = { at: -1, id: '' }): Ticket | null {
  const rows = db.prepare(TICKET_SQL).all({ ticket_id, before_at: before.at, before_id: before.id }) as Row[];
  const first = rows[0];
  if (first === undefined) return null;
  const details = buildLineDetails(db, state, rows.map((r) => r.order_item_id));
  const any = rows.map((r) => details.get(r.order_item_id)).find((d) => d !== undefined);
  return {
    station_id: first.station_id,
    fired_at: first.fired_at,
    order_id: first.order_id,
    identifier: any?.identifier ?? fallbackIdentifier(first, state),
    order_type: first.order_type,
    placed_by_name: first.placed_by_name,
    qr: first.qr === 1,
    party_size: first.party_size,
    customer_name: first.customer_name,
    delivery: first.order_type === 'delivery' ? { area: first.d_area ?? '', paid: first.d_paid === 1, cod: first.d_plan === 'cod' } : null,
    show_taker: first.show_taker !== 0,
    printer_only: first.output_mode === 'printer',
    show_order_id: first.show_order_id !== 0,
    order_note: first.order_note,
    token_ready_at_ms: first.token_ready_at_ms ?? null,
    order_ready_at_ms: first.order_ready_at_ms ?? null,
    lines: rows.map((r): TicketLine => {
      const d = details.get(r.order_item_id);
      const mark = state.lines[r.order_item_id]?.mark ?? null;
      const for_parent = d !== undefined ? d.for_parent : r.line_kind === 'option_child' ? r.parent_name : null;
      const deal_name = d !== undefined ? d.deal_name : r.line_kind === 'deal_part' && r.parent_kind === 'deal' ? r.parent_name : null;
      const name = d?.item_name ?? r.name;
      return {
        order_item_id: r.order_item_id,
        // ⚠️ 03a v1.2.18 LN-5 (QA2 D2-4): a counter line done at its fire (fire guard, done_at ≤ the ticket's fired_at) is
        // not "done" for paper: the counter station's printer still prints its ticket (and its slips)
        done: r.done_at !== null && r.done_at > first.fired_at,
        live_units: r.live_units,
        units: r.units,
        earlier_cancelled: r.earlier_cancelled,
        text: lineText(r.live_units, name, for_parent, deal_name),
        name,
        // Options always from this read, with or without the engine (live, station-less, not zone-served, no own ticket
        // line), with their units ("+ 2 x Raita"): LineDetail.options also lists zone-served children. ⚠️ Changed by
        // v1.0.3 (owner 2026-11-11, B3-2): then the plain options from order_lines.options_json, scaled as 03b §4.4.
        options: [
          ...(JSON.parse(r.options) as Array<{ name: string; live: number }>).map((c) => optionText(c.name, c.live)),
          ...plainOptionTexts(r.options_json, r),
        ],
        kitchen_note: d !== undefined ? d.kitchen_note : r.kitchen_note,
        return_of: d !== undefined ? d.return_of : fallbackReturn(r, state),
        first: mark === 'boost' || mark === 'expedite',
        paid: r.paid === 1,
        fired_now: r.fired_now === 1,
        part_of: r.part_of,
        part_count: r.part_count,
        part_index: r.part_index,
        part_label: null,
        for_parent,
        deal_name,
        weight_pending: r.weight_pending === 1,
        served: r.served_at !== null || state.lines[r.order_item_id]?.stage === 'served',
        weight_text: r.sale_unit === 'piece' || r.quantity === null ? null : weightText(r.quantity, r.sale_unit),
        wanted_text: r.weight_pending !== 1 || r.wanted_g === null ? null : `ABOUT ${weightText(r.wanted_g, 'g').toUpperCase()}`,
      };
    }),
  };
}

/**
 * ⚠️ Changed by v1.0.15 (owner 2026-11-22, STAB-5 phase 3), §3.3: the lines of one ticket with the same `part_of` (a
 * split line's parts) are one row at the first part's place — units summed ("3 x Naan"), the `+` options summed by
 * name ("+ 3 x Raita"), the kitchen note once (the first part's). Parts on other tickets print there.
 */
function groupParts(lines: readonly TicketLine[]): TicketLine[] {
  return groupByPartOf(lines, (l) => l.part_of).map((g) => {
    const f = g[0]!;
    const part_label = partLabel(g);
    if (g.length === 1) return { ...f, part_label };
    const live_units = g.reduce((n, l) => n + l.live_units, 0);
    return {
      ...f,
      part_label,
      live_units,
      units: g.reduce((n, l) => n + l.units, 0),
      text: lineText(live_units, f.name, f.for_parent, f.deal_name),
      options: sumOptionTexts(g.map((l) => l.options)),
      first: g.some((l) => l.first),
    };
  });
}

/**
 * ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): the parts of a `part_of` group on one ticket that are not the whole group say which
 * they are: "1 of 2"; several on one ticket "1-2 of 3" (a run) or "1, 3 of 3". The whole group (or a line not split) → null.
 */
function partLabel(g: readonly TicketLine[]): string | null {
  const f = g[0]!;
  if (f.part_of === null || f.part_count <= 1 || g.length >= f.part_count) return null;
  const at = g.map((l) => l.part_index).sort((a, b) => a - b);
  const run = at.every((n, i) => n === at[0]! + i);
  const which = at.length === 1 ? `${at[0]}` : run ? `${at[0]}-${at[at.length - 1]}` : at.join(', ');
  return `${which} of ${f.part_count}`;
}

// ---- layout ---------------------------------------------------------------------------------------------------------

const stationName = (station_id: string): string => branchConfig()?.stations.find((s) => s.station_id === station_id)?.name ?? station_id;
const isCounterStation = (station_id: string): boolean => branchConfig()?.stations.find((s) => s.station_id === station_id)?.is_counter === true;

/** "TANDOOR                 1:22 PM" on one line when both fit, else two lines (the time right-aligned). */
function spread(left: string, right: string, cols: number, bold: boolean): DocBlock[] {
  const l = mapText(left);
  if (l.length + 1 + right.length <= cols) return [{ text: l + ' '.repeat(cols - l.length - right.length) + right, bold }];
  return [{ text: l, bold }, { text: right, bold, align: 'right' }];
}

const reprintHeader = (is_reprint: boolean): DocBlock[] => (is_reprint ? [{ text: '** REPRINT **', bold: true, align: 'center' }] : []);

/**
 * ⚠️ 03c v1.0.17 SL-8 (R14; README P10 – P13): the order-type bar text — `TABLE 7` / `TABLE 4 + 5` (a numeric table's
 * `T` dropped), `TOKEN 57`, `PARKING LEA-4471` (the plate only). ⚠️ 03c v1.0.20 PQ8-1 (05 v1.0.61 R8-20): a token is
 * named as every screen and receipt names it — `TOKEN 4` (an older day keeps its date: `TOKEN 13 10 Nov`), never "#4".
 */
export function kitchenBarText(id: Identifier): string {
  if (id.kind === 'table') return `TABLE ${id.label.split(' + ').map((p) => /^T([0-9]+)$/.exec(p)?.[1] ?? p).join(' + ')}`;
  if (id.kind === 'token') return `TOKEN ${identifierText(id).replace(/^#/, '')}`;
  // ⚠️ Changed by 12 v1.3 (row K-1, ID-1): "DELIVERY D12"
  if (id.kind === 'delivery') return `DELIVERY ${identifierText(id)}`;
  return `PARKING ${id.car_number}`;
}

/**
 * ⚠️ 03c v1.0.17 SL-8: the station's ready-by — the latest booked cook end (land − carry) of the ticket's lines in the
 * engine (03c §4.2 `customerReadyAt`'s land), null when none is known. Memory only.
 */
/** ⚠️ 03c v1.0.31 PQ19-12: the fire + the longest cook time of the ticket's lines in the engine; else the station's
 *  ready-by; null (no READY BY line) when neither is known — never the fire time alone. Memory only. */
function fireAndCook(state: EngineState, lines: readonly TicketLine[], fired_at: number): number | null {
  const cooks = lines.map((l) => state.lines[l.order_item_id]?.cook_ms ?? 0).filter((ms) => ms > 0);
  return cooks.length > 0 ? fired_at + Math.max(...cooks) : readyByOf(state, lines);
}

function readyByOf(state: EngineState, lines: readonly TicketLine[]): number | null {
  let at: number | null = null;
  for (const l of lines) {
    const line = state.lines[l.order_item_id];
    if (line === undefined) continue;
    const t = customerReadyAt(state, line);
    if (t !== null) at = Math.max(at ?? -Infinity, t.land_at - line.carry_ms);
  }
  return at;
}

/**
 * SL-8 who line: customer first name (takeaway / parking), the taker (station toggle), guests (dine-in). ⚠️ 12 v1.4 row
 * P-1 (D3-m37, jobs.ts:434): a delivery prints its area in the name's place — the customer's name never, no rider line.
 */
function whoOf(t: Ticket): string | null {
  const parts: string[] = [];
  const first = t.customer_name?.trim().split(/\s+/)[0] ?? '';
  if (t.delivery !== null) {
    if (t.delivery.area !== '') parts.push(t.delivery.area);
  } else if (t.order_type !== 'dine_in' && first !== '') parts.push(first.slice(0, 16));
  if (t.qr) parts.push('QR');
  if (t.show_taker && t.placed_by_name !== null) parts.push(t.placed_by_name);
  if (t.order_type === 'dine_in' && t.party_size !== null && t.party_size > 0) parts.push(`${t.party_size} guests`);
  return parts.length === 0 ? null : parts.join(' - ');
}

// ⚠️ 03c v1.0.17 SL-8 (R14): the golden ticket layout (kitchen-ticket.ts). No internal ids: `show_order_id` no longer
// prints `#…`; options and the kitchen note are `- ` lines (⚠️ 03c v1.0.19 PQ1-1, was `»`); the order note closes the ticket.
const WEIGH_FIRST = 'Weigh first'; // ⚠️ 03c v1.0.19 PQ1-4 (D1-9)

/**
 * ⚠️ 03c v1.0.19 PQ1-4, ⚠️ Changed by 02b v1.0.64 DN-B91 (07 QA4): a weight on paper reads as on every screen — THE
 * function `lineQtyText` ("1.25 kg", "0.75 kg", "0.5 L"; was "750 g" / "l").
 */
/** ⚠️ 05 v1.0.94 D7G-1: a slip's "<n> x <item>" — a weighed line its weight ("1.25 kg Fried Fish"; was "1 x Fried Fish") */
function slipQty(l: Pick<TicketLine, 'name' | 'weight_text'>, units: number): string {
  return l.weight_text !== null ? `${l.weight_text} ${l.name}` : `${units} x ${l.name}`;
}

export function weightText(quantity: number, unit: 'g' | 'ml'): string {
  return lineQtyText({ sale_unit: unit, quantity, units: 1 })!;
}
/**
 * ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): an item on paper — its name's printable part, its options, the kitchen note's
 * printable part ("NOTE: kam namak"; no NOTE line when nothing is left), then ONE bold "NOTE IN URDU - SEE SCREEN"
 * line when the name or the note lost characters the printer's PC437 cannot print (never "?"), then "Weigh first".
 */
function itemOnPaper(l: TicketLine): KitchenTicketInput['items'][number] {
  const name = printablePart(lineText(l.live_units, l.name, l.for_parent, l.deal_name).replace(/^\d+ x /, ''));
  const note = printablePart(l.kitchen_note ?? '');
  // 02q §3.10 (QA P5-15): the commas around an Urdu part that is not on the paper go with it
  if (note.lost) note.text = note.text.split(',').map((x) => x.trim()).filter((x) => x !== '').join(', ');
  // ⚠️ 03c v1.0.24 PQ2-1 (lead H-15): an option name the same — its printable part ("2 x" kept), none left → no line
  const options = l.options.map((o) => {
    const m = /^(\d+ x )(.+)$/.exec(o);
    const p = printablePart(m === null ? o : m[2]!);
    return { text: p.text === '' ? null : `${m?.[1] ?? ''}${p.text}`, lost: p.lost };
  });
  const otherLost = name.lost || options.some((o) => o.lost);
  const notePicture = note.lost && isUrduText(l.kitchen_note!);
  return {
    units: l.live_units,
    name: name.text,
    ...(l.part_label === null ? {} : { part: l.part_label }), // ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40)
    mods: [
      ...options.flatMap((o) => (o.text === null ? [] : [o.text])),
      // ⚠️ 03c v1.0.43 NP-1 (02q §3.10): an Urdu note is drawn; the text lines stand in where it cannot be
      ...(notePicture ? [{ picture: l.kitchen_note!, instead: [...(note.text !== '' ? [`NOTE: ${note.text}`] : []), ...(otherLost ? [] : [NOTE_URDU])] }] : note.text !== '' ? [`NOTE: ${note.text}`] : []),
      ...(otherLost || (note.lost && !notePicture) ? [NOTE_URDU] : []),
      ...(l.wanted_text === null ? [] : [l.wanted_text]),
      ...(l.weight_pending ? [WEIGH_FIRST] : []), // ⚠️ PQ1-4
      // ⚠️ 02b v1.0.64 DN-B91 (07 QA4: a 0.7 kg line had no weight on the ticket): the weight under a weighed line's name
      ...(!l.weight_pending && l.weight_text !== null ? [l.weight_text] : []),
    ],
    ...(l.done_at_pass === true ? { done_at_pass: true } : {}), // ⚠️ 03c v1.0.29 PQ17-1
  };
}

function ticketDoc(t: Ticket, lines: TicketLine[], ctx: RenderCtx, is_reprint: boolean): Doc {
  // ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39, lead H-15): every free text prints its printable part; the header's (table label,
  // station, staff / customer name) lost characters → one bold NOTE IN URDU line under the header
  const barP = printablePart(kitchenBarText(t.identifier));
  const bar = barP.text;
  const stationP = printablePart(stationName(t.station_id));
  const whoP = printablePart(whoOf(t) ?? '');
  const orderNote = printablePart(t.order_note ?? '');
  // ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1, R5-54): a takeaway ticket prints the token's ONE stored time (its slip's and
  // receipt's: QA's Token 10 ticket said 7:43, its slip 7:46); a table / parking ticket keeps the station's ready-by
  // ⚠️ 03c v1.0.19 PQ1-2 (D1-17): a table / parking ticket prints the order's stored ready time (03a RT-1, the tablet's
  // "Food together"), so every station's ticket of a round shows one time; the station estimate only when none is stored
  const stored = t.order_type === 'takeaway' && t.token_ready_at_ms !== null ? t.token_ready_at_ms : t.order_ready_at_ms;
  // ⚠️ 03c v1.0.22 PQ10-5 (05 v1.0.65 QA10-11, R10-11): a held round fired later (a PAID ticket after the payment) prints
  // the READY BY of the moment it fired — a stored time already past at the fire is stale (T14: "9:20" printed at 10:04),
  // so the station's ready-by from the engine at the fire is printed instead (no READY BY line when none is known)
  // ⚠️ 03c v1.0.23 PQ11-2 (05 v1.0.68 QA11-7, R11-7 — a regression of R10-11; lead ruling): a PAID ticket (a held round
  // fired by the bill's closing payment) is wanted NOW — its READY BY is the time it fired, never a station estimate
  // after it (T14 fired 3:44, said 3:49) nor a stored time
  const paid = lines.some((l) => l.paid);
  // ⚠️ Changed by 03c v1.0.24 PQ2-5 (QA2 D2-9; was the R10-11 rule: the plan when the stored time is behind the fire):
  // a dine-in ticket prints the round's ONE promise (02b v1.0.45 DN-B39, `orders.ready_at_ms`) whenever it has one, even
  // past at the fire; a remake / return ticket (a line with return_of) keeps its station's own ready-by (the promise
  // when the engine knows none); PAID keeps the fire time (PQ11-2); takeaway / parking unchanged
  const remake = lines.some((l) => l.return_of !== null);
  // ⚠️ Changed by 03c v1.0.31 PQ19-12 (QA19-12, lead ruling): a PAID ticket's READY BY = its fire + the cook time of
  // its lines (the longest), never the fire / print time itself (T1: "TANDOOR 4:57 PM · READY BY 4:57 PM", Late from 5:05)
  // ⚠️ 03c v1.0.32 PQ21-10 (QA21-10): the pay prompt's Send now keeps that READY BY with no PAID bar
  const ready = paid || lines.some((l) => l.fired_now)
    ? fireAndCook(ctx.state, lines, t.fired_at)
    : remake
      ? (readyByOf(ctx.state, lines) ?? stored)
      : t.order_type === 'dine_in' && stored !== null
        ? stored
        : stored !== null && stored >= t.fired_at
          ? stored
          : readyByOf(ctx.state, lines);
  return buildKitchenTicketDoc(
    {
      bar,
      first: lines.some((l) => l.first) ? `FIRST - ${bar} IS EATING` : null,
      paid, // ⚠️ 05 v1.0.50 S6
      ...(t.delivery === null ? {} : { delivery_paid: t.delivery.paid, delivery_cod: t.delivery.cod }), // ⚠️ 12 v1.4 row P-2; 12 v1.5 DR-8
      reprint: is_reprint,
      station: stationP.text,
      fired_text: clock12(t.fired_at, ctx.utc_offset_ms),
      ready_by_text: ready === null ? null : clock12(ready, ctx.utc_offset_ms),
      // ⚠️ 03c v1.0.25 PQ12-1 (QA12-8): a counter station (`is_counter: true`, 01a v2.14; done at fire, 03a LN-5) → READY NOW
      ...(isCounterStation(t.station_id) ? { ready_now: true } : {}),
      who: whoP.text === '' ? null : whoP.text,
      ...(barP.lost || stationP.lost || whoP.lost ? { header_urdu: true } : {}), // ⚠️ 03c v1.0.24 PQ2-1 (lead H-15)
      returns: lines.flatMap((l) => {
        if (l.return_of === null) return [];
        const was = `${identifierText(l.return_of.identifier)} ${l.return_of.item_name}`;
        const mode = l.return_of.mode === null ? '' : ` - ${l.return_of.mode.toUpperCase()}`;
        const r = printablePart(`** RETURN${mode} - was ${was} **`); // ⚠️ 03c v1.0.24 PQ2-1 (lead H-15): the line under it
        return r.lost ? [r.text, NOTE_URDU] : [r.text];
      }),
      items: lines.map(itemOnPaper), // ⚠️ 03c v1.0.24 PQ2-1
      note: orderNote.text === '' ? null : orderNote.text,
      ...(orderNote.lost && isUrduText(t.order_note!) ? { note_picture: t.order_note! } : {}), // ⚠️ 03c v1.0.43 NP-1
      ...(orderNote.lost ? { note_urdu: true } : {}), // ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39)
    },
    ctx.width_cols,
  );
}

/** A kitchen slip line: its printable text and whether a free text in it lost characters (03c v1.0.24 PQ2-1). */
type SlipLine = { text: string; lost: boolean };

/**
 * ⚠️ 03c v1.0.24 PQ2-1 (lead 2026-12-07): a slip line whose interpolated free texts (item name, table label) keep only
 * their printable part (`printablePart`), never "?"; a lost character marks the line for the bold NAME_URDU line.
 */
function slipLine(strings: TemplateStringsArray, ...free: (string | number)[]): SlipLine {
  let text = strings[0]!;
  let lost = false;
  free.forEach((v, i) => {
    const p = printablePart(String(v));
    lost ||= p.lost;
    text += p.text + strings[i + 1]!;
  });
  return lost ? { text: text.replace(/ {3,}/g, '  ').trim(), lost } : { text, lost };
}

/** A slip line in bold, the bold NAME_URDU line under it when it lost characters. */
const slipBlocks = (l: SlipLine, bold: boolean): DocBlock[] => [{ text: l.text, ...(bold ? { bold } : {}) }, ...(l.lost ? [{ text: NAME_URDU, bold: true }] : [])];

/** The station / time header of a slip; the station name's printable part, NAME_URDU once under it (PQ2-1). */
function slipHeader(station_id: string, ctx: RenderCtx): DocBlock[] {
  const station = printablePart(stationName(station_id));
  return [
    ...spread(station.text.toUpperCase(), clock12(ctx.now, ctx.utc_offset_ms), ctx.width_cols, false),
    ...(station.lost ? [{ text: NAME_URDU, bold: true }] : []),
  ];
}

function slipDoc(t: Ticket, texts: SlipLine[], ctx: RenderCtx, is_reprint: boolean): Doc {
  return {
    width_cols: ctx.width_cols,
    blocks: [...reprintHeader(is_reprint), ...slipHeader(t.station_id, ctx), ...texts.flatMap((l) => slipBlocks(l, true)), { cut: true }],
  };
}

function comingUpDoc(ctx: RenderCtx, station_id: string, is_reprint: boolean): Doc {
  const plan = stationPlan(ctx.state, station_id, ctx.now).lines;
  const details = buildLineDetails(ctx.db, ctx.state, plan.map((l) => l.order_item_id));
  const blocks: DocBlock[] = [
    ...reprintHeader(is_reprint),
    { text: 'COMING UP', size: 2, bold: true, align: 'center' },
    ...slipHeader(station_id, ctx),
    { text: '='.repeat(ctx.width_cols) },
  ];
  let n = 0;
  // v1.0.15 §3.3 (STAB-5): planned parts of one part_of with the same fire time are one row
  const live = plan.flatMap((p) => {
    const d = details.get(p.order_item_id);
    return d === undefined || d.units <= 0 ? [] : [{ p, d }];
  });
  for (const g of groupByPartOf(live, ({ p, d }) => (d.part_of === undefined || d.part_of === null ? null : `${d.part_of} ${p.fire_ms}`))) {
    const { p, d } = g[0]!;
    n += 1;
    const what = lineText(
      g.reduce((u, x) => u + x.d.units, 0),
      d.item_name,
      d.for_parent,
      d.deal_name,
    );
    blocks.push(...slipBlocks(slipLine`${clock12(p.fire_ms, ctx.utc_offset_ms)}  ${identifierText(d.identifier)}  ${what}`, false));
  }
  if (n === 0) blocks.push({ text: 'Nothing coming up' });
  blocks.push({ cut: true });
  return { width_cols: ctx.width_cols, blocks };
}

/**
 * §3.6 render at send. kitchen → the not-done live lines; reprint → every live line; cancel / first → their slip
 * (null when the line is done / served / gone); coming_up → stationPlan (null when older than 10 min).
 */
export function renderJob(ctx: RenderCtx, job: RenderJob): Doc | null {
  if (job.kind === 'coming_up') {
    if (ctx.now - job.created_at > COMING_UP_STALE_MS) return null;
    return comingUpDoc(ctx, job.station_id, job.is_reprint);
  }
  const t = readTicket(ctx.db, ctx.state, job.ticket_id, job.kind === 'cancel' ? { at: job.created_at, id: job.job_id } : undefined);
  if (t === null) return null;
  const ident = identifierText(t.identifier);
  if (job.kind === 'kitchen' || job.kind === 'reprint') {
    const every = job.kind === 'reprint';
    // ⚠️ 03c v1.0.29 PQ17-1 (QA17-3, lead ruling 9 Dec): a printer-only station (no screen: Tandoor, BBQ, Handi) hears of a
    // line only on paper, so its kitchen job prints every live line; one done or served before the send prints with
    // DONE AT PASS - CHECK BEFORE MAKING under it (never cancelled `empty`). A screen / both station keeps the rule below.
    if (job.kind === 'kitchen' && t.printer_only) {
      const lines = groupParts(t.lines.filter((l) => l.live_units > 0)).map((l) => (l.done || l.served ? { ...l, done_at_pass: true } : l));
      return lines.length === 0 ? null : ticketDoc(t, lines, ctx, job.is_reprint);
    }
    // ⚠️ 03c v1.0.19 PQ1-5 (D1-1 guard): a served line never prints again
    const lines = groupParts(t.lines.filter((l) => l.live_units > 0 && !l.served && (every || !l.done)));
    return lines.length === 0 ? null : ticketDoc(t, lines, ctx, every || job.is_reprint);
  }
  if (job.kind === 'cancel') {
    const l = t.lines.find((x) => x.order_item_id === job.order_item_id);
    // ⚠️ 03c v1.0.26 PQ14-1: the refund's own serve marks the line done in the same batch; its slip still prints
    if (l === undefined || (l.done && job.slip !== 'refunded')) return null;
    // §3.5: a partial slip names its units, the units left are read at send (D2); a whole-line slip (units null)
    // names the units still to cancel = ordered units − the units of the line's earlier cancel jobs (02b M-5).
    // C1-2 (a), 03c v1.0.4 §3.5: a cancel with units that leaves no live units at send prints the whole form with
    // the job's units (a removal before the print made no cancel job, so "ordered − earlier" would overcount).
    const body =
      job.units === null
        ? slipLine`${ident}  ${slipQty(l, Math.max(0, l.units - l.earlier_cancelled))}`
        : l.live_units === 0
          ? slipLine`${ident}  ${slipQty(l, job.units)}`
          : slipLine`${ident}  - ${slipQty(l, job.units)}  ${l.live_units} left`;
    // v1.0.8 §3.5 (04 Q-15, Q-17): a moved share prints the bold MOVED TO STOCK line (`print.slip.moved_to_stock`,
    // English ASCII on paper), then the CANCELLED line's body without the word CANCELLED, same unit forms.
    const stock: SlipLine = { text: MOVED_TO_STOCK, lost: false };
    // ⚠️ 03c v1.0.26 PQ14-1 (QA14-14): a refunded line prints the bold REFUNDED - DON'T COOK line, then the same body
    if (job.slip === 'refunded') return slipDoc(t, [{ text: REFUNDED_DONT_COOK, lost: false }, body], ctx, job.is_reprint);
    return slipDoc(t, job.slip === 'moved' ? [stock, body] : [{ ...body, text: `CANCELLED  ${body.text}` }], ctx, job.is_reprint);
  }
  const ids = new Set(job.order_item_ids);
  const lines = groupParts(t.lines.filter((l) => ids.has(l.order_item_id) && !l.done && !l.served && l.live_units > 0));
  if (lines.length === 0) return null;
  // ⚠️ 03c v1.0.19 PQ1-3 (D1-4): "MOVED  <item>  <from> -> <to>"; PQ1-4 (D1-9): "WEIGHED  <item>  <weight>" (two
  // spaces, as CANCELLED / FIRST: PC437 paper prints no "·")
  // ⚠️ 03c v1.0.24 PQ2-1 (lead 2026-12-07): every free text keeps its printable part, NAME_URDU under a lossy line
  // ⚠️ 05 v1.0.94 D7G-1: a weighed line names its weight ("Fried Fish 1.25 kg"), never a count
  const item = (l: TicketLine): string => (l.weight_text !== null ? `${l.name} ${l.weight_text}` : l.live_units > 1 ? `${l.name} x${l.live_units}` : l.name);
  if (job.slip === 'table_moved') return slipDoc(t, lines.map((l) => slipLine`MOVED  ${item(l)}  ${job.from ?? ''} -> ${job.to ?? ''}`), ctx, job.is_reprint);
  if (job.slip === 'weighed') return slipDoc(t, lines.map((l) => slipLine`WEIGHED  ${l.name}  ${l.weight_text ?? ''}`), ctx, job.is_reprint);
  return slipDoc(t, lines.map((l) => slipLine`FIRST  ${ident}  ${slipQty(l, l.live_units)} (${job.reason})`), ctx, job.is_reprint);
}
