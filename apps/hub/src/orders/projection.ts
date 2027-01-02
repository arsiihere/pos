import type { LedgerLine } from './ledger.js';
import { phoneKey } from './phone-key.js';
import { readyAtAccept } from './ready-at-accept.js';
import type {
  ItemAddedPayload,
  ItemRemovedPayload,
  ItemReturnedPayload,
  ItemServedPayload,
  ItemVoidedPayload,
  LineCompedPayload,
  LineCompRemovedPayload,
  LineWeightSetPayload,
  LinePriceSetPayload,
  LinesPackSetPayload,
  OrderCancelledPayload,
  OrderContactSetPayload,
  OrderEmptiedPayload,
  OrderLinesMovedPayload,
  OrderPlacedPayload,
  OrdersBilledPayload,
  OrdersCarriedOverPayload,
  OrdersUnbilledPayload,
  OpenOrderBillChangedPayload,
  PosEvent,
  UnpaidHandoverApprovedPayload,
  ZoneStockAddedPayload,
  ZoneStockSetPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection } from '../projections/registry.js';

// 02b §5: the one projection `orders` (with `reset`). It writes orders, order_lines and zone_stock and reads only
// its own events and its own three tables (02a T19: no fold reads another projection, so replay is identical in any
// registration order, test 28). Times are the envelope recorded_at. Folds never cascade (§3.4): every cascaded line
// has its own event.

// §5 projection bullet. OrderLinesAdded is listed there but carries no column of these tables: return_of comes from
// ItemAdded.return_of (owner 2026-11-11 AD-15), so OrderLinesAdded is not folded.
export const ORDERS_EVENT_TYPES: readonly string[] = [
  'OrderPlaced',
  'ItemAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemReturned',
  'ItemServed',
  'LineWeightSet',
  'LinePriceSet', // ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (f)): a delivery charge line re-priced
  'LineComped',
  'OrderContactSet',
  'OrderCancelled',
  'OrdersBilled',
  // ⚠️ Changed by 05 (rows Q-2, Q-4, Q-5), 02b v1.0.16 §5.
  'OrdersUnbilled',
  'LineCompRemoved',
  'OrdersCarriedOver',
  'BusinessDayClosed',
  'ZoneStockAdded',
  'ZoneStockSet',
  // ⚠️ Changed by v1.0.25 run 3 (R3-M-1), §5: pickup_boosted (0029_orders_takeaway)
  'OrderBoosted',
  // ⚠️ Changed by v1.0.25 run 3 (R3-M-2, R3-M-5, R3-M-8), §5, §6.19 (D2): the named order's unpaid hand-over approval
  // and its clear (OrdersBilled / OrdersUnbilled clear it too)
  'UnpaidHandoverApproved',
  'OpenOrderBillChanged',
  // ⚠️ 02b v1.0.38 S6b: a held round (orders.held, 0038) — set by OrderHeld, cleared by HeldOrderSent
  'OrderHeld',
  'HeldOrderSent',
  // ⚠️ 05 v1.0.77 QA17-F1: ... and by a paid fire (FireDispatched `paid: true`, 05 S6 / DN-B61): a
  // round fired by a payment — the split holding it paid while the bill stays open, or the whole bill — is held nowhere
  'FireDispatched',
  // 21 §4 (02b v1.0.79 CO-1): dishes go to a new order; the order they leave empty; the pack mark
  'OrderLinesMoved',
  'OrderEmptied',
  'LinesPackSet',
];

/** §5: the `orders` projection. */
export function ordersProjection(): Projection {
  return {
    name: 'orders',
    eventTypes: [...ORDERS_EVENT_TYPES],
    apply(tx, event) {
      applyOrders(tx, event);
    },
    reset(tx) {
      tx.prepare('DELETE FROM orders').run();
      tx.prepare('DELETE FROM order_lines').run();
      tx.prepare('DELETE FROM zone_stock').run();
    },
  };
}

function applyOrders(tx: Database.Database, event: PosEvent): void {
  const at = event.recorded_at;
  switch (event.event_type) {
    case 'OrderPlaced':
      return applyPlaced(tx, event);
    case 'OrderHeld':
      // ⚠️ 02b v1.0.44 DN-B33 (review H-4): a held round has no accept-time ready time (05 L1 is a plan at accept, and a
      // held round is not planned); its time is the engine's plan once HeldOrderSent lands (readers fall back to it)
      tx.prepare('UPDATE orders SET held = 1, ready_at_ms = NULL WHERE order_id = ?').run((event.payload as { order_id: string }).order_id);
      return;
    case 'HeldOrderSent': {
      // ⚠️ 02b v1.0.45 DN-B40 (QA2 D2-9): the send-time promise is the round's stored promise (ready_at_ms); absent (an
      // event written before v1.0.45) → unchanged (null; readers fall back to the engine's plan, DN-B33)
      const p = event.payload as { order_id: string; promise_ms?: number };
      if (p.promise_ms === undefined) tx.prepare('UPDATE orders SET held = 0 WHERE order_id = ?').run(p.order_id);
      else tx.prepare('UPDATE orders SET held = 0, ready_at_ms = ? WHERE order_id = ?').run(p.promise_ms, p.order_id);
      return;
    }
    case 'FireDispatched': {
      // ⚠️ 05 v1.0.77 QA17-F1: once fired by any path, a round is not held anywhere (the engine clears its
      // `held` on the same paid fire, 03a EQ1-3). An engine fire (no `paid`) never touches a held round. 1 statement.
      const p = event.payload as { order_item_ids: string[]; paid?: boolean };
      if (p.paid !== true) return;
      tx.prepare(
        `UPDATE orders SET held = 0 WHERE held = 1
            AND order_id IN (SELECT l.order_id FROM order_lines l JOIN json_each(?) j ON j.value = l.order_item_id)`,
      ).run(JSON.stringify(p.order_item_ids));
      return;
    }

    case 'ItemAdded':
      return applyAdded(tx, event.payload as ItemAddedPayload, at, event.seq); // ⚠️ 08c (02b row O-3): + added_seq
    case 'ItemRemoved':
      return applyRemoved(tx, event.payload as ItemRemovedPayload);
    case 'ItemVoided':
      return applyVoided(tx, event.payload as ItemVoidedPayload);
    case 'ItemReturned': {
      // §6.19 / O20: engine view only, money unchanged. A return is of the whole served line (§3.8): its live units.
      const p = event.payload as ItemReturnedPayload;
      tx.prepare('UPDATE order_lines SET returned_units = units - removed_units - voided_units WHERE order_item_id = ?').run(p.order_item_id);
      return;
    }
    case 'ItemServed': {
      // §6.19, §3.7 / §3.12 (Q-6): served_at = min(served_at ?? recorded_at, recorded_at); a served line keeps its first serve.
      const p = event.payload as ItemServedPayload;
      const servedAt = Math.min(p.served_at ?? at, at);
      // ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): served_by = the staff actor of a `tap` serve (MarkServed); NULL for
      // estimated / zone and a station-session actor (no staff, actor_id null)
      const servedBy = p.source === 'tap' ? event.actor_id : null;
      // ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1): a return's close marks the line `served_refunded` (the tablet's "Refunded")
      tx.prepare(
        `UPDATE order_lines SET served_at = ?, served_source = ?, served_by = ?, served_refunded = ?,
                served_as = (SELECT o.order_type FROM orders o WHERE o.order_id = order_lines.order_id) -- 21 R-4, R-25
         WHERE served_at IS NULL AND order_item_id IN (SELECT value FROM json_each(?))`,
      ).run(servedAt, p.source, servedBy, p.reason === 'refunded' ? 1 : 0, JSON.stringify(p.order_item_ids));
      return;
    }
    case 'LineWeightSet': {
      // §3.4 Weights / §6.19: the weighed line starts at 0; refundable_minor = line_total_minor. ⚠️ Changed by 05
      // (R-7, R-17): unit_price_minor = round_half_up(line_total_minor ÷ units); only item lines are weighed
      // (set-line-weight) and a weighed line has 1 unit, so it is the weighed total (§3.4; same statement).
      const p = event.payload as LineWeightSetPayload;
      tx.prepare(
        `UPDATE order_lines SET quantity = ?, line_total_minor = ?, refundable_minor = ?, unit_price_minor = ?
         WHERE order_item_id = ?`,
      ).run(p.quantity, p.line_total_minor, p.line_total_minor, p.line_total_minor, p.order_item_id);
      return;
    }
    case 'LinePriceSet': {
      // ⚠️ 12 v1.4 §3.4 CH-2 (02b v1.0.69 row Q-1 (f)): a charge line's new price (quantity 1, one unit): its unit price,
      // total and refundable amount, as LineWeightSet sets a weighed line's (same statement)
      const p = event.payload as LinePriceSetPayload;
      tx.prepare('UPDATE order_lines SET line_total_minor = ?, refundable_minor = ?, unit_price_minor = ?, price_minor = ? WHERE order_item_id = ?').run(p.price_minor, p.price_minor, p.price_minor, p.price_minor, p.order_item_id);
      return;
    }
    case 'LineComped': {
      // §3.4: a comp takes the next free shares; value_minor is this line's own share (children have their own event).
      const p = event.payload as LineCompedPayload;
      tx.prepare('UPDATE order_lines SET comped_units = comped_units + ?, comp_minor = comp_minor + ? WHERE order_item_id = ?').run(
        p.units,
        p.value_minor,
        p.order_item_id,
      );
      return;
    }
    case 'OrderContactSet': {
      // O17: the contact columns come only from this event.
      const p = event.payload as OrderContactSetPayload;
      // ⚠️ Changed by v1.0.25 (02b-TK R1), §3.1, §5: + phone_key, the matching key (never leaves the hub)
      tx.prepare('UPDATE orders SET customer_name = ?, phone = ?, phone_key = ? WHERE order_id = ?').run(
        p.customer_name,
        p.phone,
        p.phone === null ? null : phoneKey(p.phone),
        p.order_id,
      );
      return;
    }
    case 'OrderBoosted': {
      // ⚠️ Changed by v1.0.25 run 3 (R3-M-1), §3.8, D1: a boost of a pickup order keeps the pickup time and marks it
      const p = event.payload as { order_id: string };
      tx.prepare('UPDATE orders SET pickup_boosted = 1 WHERE order_id = ? AND pickup_at_ms IS NOT NULL').run(p.order_id);
      return;
    }
    case 'OrderCancelled': {
      const p = event.payload as OrderCancelledPayload;
      tx.prepare('UPDATE orders SET cancelled_at = ? WHERE order_id = ? AND cancelled_at IS NULL').run(at, p.order_id);
      return;
    }
    case 'OrdersBilled': {
      // §3.3 Billed: every bill, every order type.
      const p = event.payload as OrdersBilledPayload;
      tx.prepare('UPDATE orders SET billed_at = ? WHERE billed_at IS NULL AND order_id IN (SELECT value FROM json_each(?))').run(
        at,
        JSON.stringify(p.order_ids),
      );
      clearApprovals(tx, p.order_ids); // ⚠️ 02b v1.0.25 §6.19 (R3-M-5): the last close ends the effective approval
      return;
    }
    case 'OrdersUnbilled': {
      // ⚠️ Changed by 05 (row Q-2), §3.3 Unbilled: back to the state before BILLED, and off the day close (H1-11).
      const p = event.payload as OrdersUnbilledPayload;
      tx.prepare('UPDATE orders SET billed_at = NULL, day_closed_at = NULL WHERE order_id IN (SELECT value FROM json_each(?))').run(
        JSON.stringify(p.order_ids),
      );
      clearApprovals(tx, p.order_ids); // ⚠️ 02b v1.0.25 §6.19 (R3-M-5): a reopen ends the effective approval
      return;
    }
    case 'UnpaidHandoverApproved': {
      // ⚠️ 02b v1.0.25 §5, §6.19 (R3-M-2, R3-M-8; D2): the named order only, with the due verified at approval time
      const p = event.payload as UnpaidHandoverApprovedPayload;
      tx.prepare('UPDATE orders SET unpaid_handover_approved_at = ?, unpaid_handover_approved_due_minor = ? WHERE order_id = ?').run(at, p.due_minor, p.order_id);
      return;
    }
    case 'OpenOrderBillChanged': {
      // ⚠️ 02b v1.0.25 §6.19 (R3-M-3, R3-M-5, R3-M-8; D2): the writer decided which approvals ended; no billing read here
      const p = event.payload as OpenOrderBillChangedPayload;
      clearApprovals(tx, p.approval_cleared_order_ids);
      return;
    }
    case 'LineCompRemoved': {
      // ⚠️ Changed by 05 (row Q-4), §3.9: this line's own units and comp share leave the comp, never below 0.
      const p = event.payload as LineCompRemovedPayload;
      tx.prepare(
        'UPDATE order_lines SET comped_units = MAX(0, comped_units - ?), comp_minor = MAX(0, comp_minor - ?) WHERE order_item_id = ?',
      ).run(p.units, p.comp_minor, p.order_item_id);
      return;
    }
    case 'OrdersCarriedOver': {
      // ⚠️ Changed by 05 (row Q-5), §3.3 Day close: 05's hub-stream event (05 §6.24); only order_ids is read here.
      const p = event.payload as OrdersCarriedOverPayload;
      tx.prepare('UPDATE orders SET carried_over = 1 WHERE order_id IN (SELECT value FROM json_each(?))').run(JSON.stringify(p.order_ids));
      return;
    }
    case 'OrderLinesMoved':
      return applyLinesMoved(tx, event.payload as OrderLinesMovedPayload, at);
    case 'OrderEmptied': {
      // 21 §4: the columns of a cancelled order, so "is it live?" stays right everywhere; moved_to_order_id tells them apart
      const p = event.payload as OrderEmptiedPayload;
      tx.prepare('UPDATE orders SET cancelled_at = COALESCE(cancelled_at, ?), moved_to_order_id = ? WHERE order_id = ?').run(at, p.moved_to_order_id, p.order_id);
      return;
    }
    case 'LinesPackSet': {
      const p = event.payload as LinesPackSetPayload;
      tx.prepare('UPDATE order_lines SET pack = ? WHERE order_item_id IN (SELECT value FROM json_each(?))').run(p.pack ? 1 : 0, JSON.stringify(p.order_item_ids));
      return;
    }
    case 'BusinessDayClosed':
      return applyDayClosed(tx, at);
    case 'ZoneStockAdded': {
      const p = event.payload as ZoneStockAddedPayload;
      zoneAdd(tx, p.zone_id, p.item_id, p.quantity);
      return;
    }
    case 'ZoneStockSet': {
      const p = event.payload as ZoneStockSetPayload;
      tx.prepare(
        `INSERT INTO zone_stock (zone_id, item_id, on_hand) VALUES (?, ?, ?)
         ON CONFLICT (zone_id, item_id) DO UPDATE SET on_hand = excluded.on_hand`,
      ).run(p.zone_id, p.item_id, p.on_hand);
      return;
    }
    default:
      return;
  }
}

// §5 `orders` row (§6.19). placed_by = envelope actor_id, placed_at = recorded_at; contact columns stay NULL (O17).
// 02b writes only dine_in / takeaway / parking with business_date and a staff actor (§3.1, §3.2, E-1); an OrderPlaced
// without them (an event logged before E-1) is not a 02b order and gets no row. ⚠️ Changed by 12 v1.4 (02b v1.0.69
// row Q-1 (c)): a delivery order (business date + staff actor) is kept (was: every delivery skipped).
function applyPlaced(tx: Database.Database, event: PosEvent): void {
  const p = event.payload as OrderPlacedPayload;
  if (p.business_date === undefined || event.actor_id === null) return;
  tx.prepare(
    `INSERT INTO orders (order_id, order_type, table_key, business_date, token, car_number, car_type, order_note,
                         placed_by, placed_at, follow_up, sent_after_reconnect, bill_key, pickup_at_ms, ready_at_ms, guest_member_id, first_placed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    p.order_id,
    p.order_type,
    p.table_key,
    p.business_date,
    p.token ?? null,
    p.car_number ?? null,
    p.car_type ?? null,
    p.order_note ?? null,
    event.actor_id,
    event.recorded_at,
    p.follow_up ? 1 : 0,
    p.sent_after_reconnect === true ? 1 : 0,
    billKey(tx, p),
    // ⚠️ Changed by v1.0.25 (02b-TK R4), §5: the event's pickup (null on every order logged before v1.0.25)
    p.pickup_at_ms ?? null,
    // ⚠️ 05 v1.0.56 L1 (R5-54; 03a v1.2.15 RT-1): the order's ready time, computed once here at accept
    readyAtAccept(p, event.recorded_at),
    p.guest?.member_id ?? null, // 02q §5.1
    event.recorded_at, // 21 §4: the same as placed_at on a round that was ordered
  );
}

// 21 §4: the new round at the target and its lines. `placed_at` is now (the bill's rates are today's), `first_placed_at`
// the old round's. The note goes along; the guest's own mark (02q) does not: another table's phones must not see it.
function applyLinesMoved(tx: Database.Database, p: OrderLinesMovedPayload, at: number): void {
  const o = p.order;
  // the engine's rule (03a v1.2.31): the latest of what is planned now and, with any dish that keeps its place, the old promise
  const planned = new Set(p.replan);
  const isNew = (g: (typeof p.groups)[number]) => g.order_item_ids.every((id) => planned.has(id));
  const promises = p.groups.flatMap((g) => (g.promise_ms === null || !g.order_item_ids.some((id) => planned.has(id)) ? [] : [g.promise_ms]));
  const newest = promises.length === 0 ? null : Math.max(...promises);
  const allNew = p.groups.length > 0 && p.groups.every(isNew);
  tx.prepare(
    `INSERT INTO orders (order_id, order_type, table_key, business_date, token, car_number, car_type, order_note, placed_by,
                         placed_at, follow_up, sent_after_reconnect, bill_key, pickup_at_ms, ready_at_ms, held, first_placed_at, moved_from_order_id)
     SELECT ?, ?, ?, ?, ?, ?, ?, s.order_note, COALESCE(?, s.placed_by), ?, s.follow_up, 0, ?, ?, CASE WHEN ? THEN ? ELSE MAX(COALESCE(s.ready_at_ms, ?), COALESCE(?, s.ready_at_ms)) END, ?, ?, s.order_id
       FROM orders s WHERE s.order_id = ?`,
  ).run(
    p.order_id,
    o.order_type,
    o.table_key,
    o.business_date,
    o.token,
    o.parking?.car_number ?? null,
    o.parking?.car_type ?? null,
    o.first_placed_by,
    at,
    o.order_type === 'dine_in' ? null : o.bill_key, // as OrderPlaced: a table is billed through its seating
    o.pickup_at_ms,
    o.held || (allNew && newest !== null) ? 1 : 0,
    o.held ? null : newest,
    newest,
    newest,
    o.held ? 1 : 0,
    o.first_placed_at_ms,
    p.from_order_id,
  );
  const pack = new Set(p.pack);
  const renamed = new Map(p.lines.flatMap((l) => (l.new_order_item_id === undefined ? [] : [[l.order_item_id, l.new_order_item_id] as const])));
  const move = tx.prepare('UPDATE order_lines SET order_id = ?, pack = ?, guest_units_json = NULL WHERE order_item_id = ?');
  for (const l of p.lines) {
    const id = l.new_order_item_id ?? l.order_item_id;
    const packed = pack.has(l.order_item_id) || pack.has(id) ? 1 : 0;
    if (l.new_order_item_id === undefined) move.run(p.order_id, packed, id);
    else divideLine(tx, l.order_item_id, id, l.units, p.order_id, packed, renamed);
    if (l.price !== undefined) setPrice(tx, id, l.price);
  }
}

// 21 §4: n live pieces of one line (never one of the kitchen's) become a line of their own. Uncomped pieces go first, as
// in 04's partial void; what was removed or voided stays behind with its money. Nothing appears or is lost.
function divideLine(tx: Database.Database, from: string, to: string, n: number, order_id: string, pack: 0 | 1, renamed: ReadonlyMap<string, string>): void {
  const l = tx
    .prepare(
      `SELECT units, removed_units, voided_units, comped_units, comp_minor, refundable_minor, line_total_minor, quantity, parent_order_item_id, return_of
         FROM order_lines WHERE order_item_id = ?`,
    )
    .get(from) as
    | (Pick<LedgerRow, 'units' | 'removed_units' | 'voided_units' | 'comped_units' | 'comp_minor' | 'refundable_minor'> & {
        line_total_minor: number | null;
        quantity: number | null;
        parent_order_item_id: string | null;
        return_of: string | null;
      })
    | undefined;
  if (l === undefined) return;
  const live = l.units - l.removed_units - l.voided_units;
  if (n < 1 || n > live || n >= l.units) throw new Error(`OrderLinesMoved: ${n} of ${live} live pieces of ${from} cannot be divided`);
  const comped = Math.max(0, n - (live - l.comped_units));
  const out = l.removed_units + l.voided_units + l.comped_units;
  let money = 0n;
  for (let i = 0; i < n - comped; i += 1) money += shareOf(l.refundable_minor, l.units, out + i);
  const q = BigInt(l.refundable_minor) / BigInt(l.units);
  const compMoney = comped === 0 ? 0 : comped === l.comped_units ? l.comp_minor : Number(q * BigInt(comped));
  const moved = Number(money) + compMoney;
  // a line's columns are copied by name from the table itself, so that a column of a later step is not forgotten here
  const own: Record<string, unknown> = {
    order_item_id: to,
    order_id,
    pack,
    units: n,
    quantity: l.quantity === null ? null : n,
    line_total_minor: l.line_total_minor === null ? null : moved,
    refundable_minor: moved,
    removed_units: 0,
    removed_minor: 0,
    voided_units: 0,
    refund_minor: 0,
    comped_units: comped,
    comp_minor: compMoney,
    comp_voided_minor: 0,
    returned_units: 0,
    guest_units_json: null,
    parent_order_item_id: l.parent_order_item_id === null ? null : (renamed.get(l.parent_order_item_id) ?? l.parent_order_item_id),
    return_of: l.return_of === null ? null : (renamed.get(l.return_of) ?? l.return_of),
  };
  const columns = (tx.pragma('table_info(order_lines)') as Array<{ name: string }>).map((c) => c.name);
  tx.prepare(
    `INSERT INTO order_lines (${columns.join(', ')}) SELECT ${columns.map((c) => (c in own ? `@${c}` : c)).join(', ')} FROM order_lines WHERE order_item_id = @from_id`,
  ).run({ ...own, from_id: from });
  tx.prepare(
    `UPDATE order_lines SET units = units - ?, quantity = quantity - ?, line_total_minor = line_total_minor - ?, refundable_minor = refundable_minor - ?,
            comped_units = comped_units - ?, comp_minor = comp_minor - ?,
            guest_units_json = CASE WHEN json_array_length(guest_units_json) = 1 THEN json_set(guest_units_json, '$[0].units', CAST(units - ? AS INTEGER)) END
      WHERE order_item_id = ?`, // 02q §3.8: whose pieces went is known only where one guest took them all
  ).run(n, n, moved, moved, comped, compMoney, n, from);
}

// 21 R-6, §4: the target's price. `line_total_minor` is for all the row's units; pieces that left billing before (removed,
// voided, comped) are put at the new share too: §3.4 knows one share per line, so the live uncomped pieces cost the new
// price and a later Remove leaves nothing. A piece that was comped when it was voided stays one (never a refund, O21).
function setPrice(tx: Database.Database, id: string, price: NonNullable<OrderLinesMovedPayload['lines'][number]['price']>): void {
  const l = tx
    .prepare('SELECT units, removed_units, voided_units, comped_units, comp_voided_minor, refundable_minor, line_kind, return_of FROM order_lines WHERE order_item_id = ?')
    .get(id) as
    | (Pick<LedgerLine, 'units' | 'removed_units' | 'voided_units' | 'comped_units' | 'comp_voided_minor' | 'refundable_minor'> & { line_kind: ItemAddedPayload['line_kind']; return_of: string | null })
    | undefined;
  if (l === undefined) return;
  const refundable = refundableMinor({ ...price, line_kind: l.line_kind, return_of: l.return_of ?? undefined });
  const share = Math.floor(refundable / Math.max(1, l.units));
  const oldShare = Math.floor(l.refundable_minor / Math.max(1, l.units));
  const compVoided = oldShare === 0 ? 0 : Math.min(l.voided_units, Math.floor(l.comp_voided_minor / oldShare));
  // with no piece left to pay, the last share's remainder goes out with them
  const rest = l.removed_units + l.voided_units + l.comped_units === l.units ? refundable - share * l.units : 0;
  const comp = l.comped_units * share + (l.comped_units > 0 ? rest : 0);
  const refund = (l.voided_units - compVoided) * share + (l.comped_units === 0 && l.voided_units > compVoided ? rest : 0);
  const voidedComp = compVoided * share + (l.comped_units === 0 && compVoided > 0 && l.voided_units === compVoided ? rest : 0);
  const removed = l.removed_units * share + (l.comped_units === 0 && l.voided_units === 0 ? rest : 0);
  tx.prepare(
    `UPDATE order_lines SET price_minor = ?, extra_price_minor = ?, allocated_price_minor = ?, option_prices_json = ?, line_total_minor = ?,
            refundable_minor = ?, unit_price_minor = ?, removed_minor = ?, refund_minor = ?, comp_minor = ?, comp_voided_minor = ? WHERE order_item_id = ?`,
  ).run(
    price.price_minor,
    price.extra_price_minor,
    price.allocated_price_minor,
    optionPrices(price.options),
    price.line_total_minor,
    refundable,
    unitPriceMinor(price.line_total_minor, l.units),
    removed,
    refund,
    comp,
    voidedComp,
    id,
  );
}

const optionPrices = (options: ReadonlyArray<{ option_id: string; price_minor: number; charge_minor: number }>): string | null =>
  options.length === 0 ? null : JSON.stringify(options.map((o) => ({ option_id: o.option_id, price_minor: o.price_minor, charge_minor: o.charge_minor })));

// ⚠️ Changed by 05 (row Q-6), 02b v1.0.16 §3.1, §5: takeaway 'takeaway:' + root (an addition takes the bill_key of the
// order it adds to, which already names its root), parking table_key + ':' + business_date (the normalised plate),
// dine-in NULL (05 bills it through seating_orders). Reads only `orders` (T19). SubmitOrder checks the target's row
// first, and the target's OrderPlaced has a lower seq, so the row is always there; if it were not, NULL (no guessed key,
// and no throw that would stop a refold at boot).
function billKey(tx: Database.Database, p: OrderPlacedPayload): string | null {
  if (p.order_type === 'parking') return `${p.table_key}:${p.business_date!}`;
  // ⚠️ 12 v1.4 §2 (02b row Q-1 (c)): a delivery order's table_key is 'delivery:' + root (an addition carries its root's)
  if (p.order_type === 'delivery') return p.table_key;
  if (p.order_type !== 'takeaway') return null;
  if (p.adds_to_order_id === undefined) return `takeaway:${p.order_id}`;
  const row = tx.prepare('SELECT bill_key FROM orders WHERE order_id = ?').get(p.adds_to_order_id) as { bill_key: string | null } | undefined;
  return row?.bill_key ?? null;
}

// §5 `order_lines` row from the ItemAdded copy (01c §4.3 + C-1); zone-served line → zone count − (§3.10).
// ⚠️ Changed by 08c (02b row O-3): `seq` = this ItemAdded's seq, kept as added_seq by the same INSERT (the first copy wins).
function applyAdded(tx: Database.Database, p: ItemAddedPayload, at: number, seq: number): void {
  const units = lineUnits(tx, p);
  const zoneServed = p.served_from_zone_id !== null;
  // §3.3 food line: engine line (station, not a deal; 03a isEngineLine) ∧ not zone-served ∧ ¬is_ready_item.
  const isFood = p.station_id !== null && p.line_kind !== 'deal' && !zoneServed && !p.is_ready_item;
  // A repeated ItemAdded of a known id changes nothing (as the engine's fold, 03a AD-8): the first copy stays.
  const inserted = tx.prepare(
    `INSERT INTO order_lines (order_item_id, order_id, parent_order_item_id, line_kind, item_id, deal_id, name, sale_unit,
                              quantity, units, line_total_minor, refundable_minor, return_of, served_from_zone_id, added_at,
                              is_food, kitchen_note, options_json, station_id, option_quantity, tax_profile_id, unit_price_minor, part_of,
                              option_id, deal_part_id, option_refs_json, added_seq, wanted_g, suggested_from, guest_units_json,
                              added_order_id, added_order_item_id, price_minor, extra_price_minor, allocated_price_minor, option_prices_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?, ?)
     ON CONFLICT (order_item_id) DO NOTHING`,
  ).run(
    p.order_item_id,
    p.order_id,
    p.parent_order_item_id,
    p.line_kind,
    p.item_id,
    p.deal_id,
    p.name,
    p.sale_unit,
    p.quantity,
    units,
    p.line_total_minor,
    refundableMinor(p),
    p.return_of ?? null, // §3.8, AD-15: the returned line of a return line (fix and remake); absent on every other line
    p.served_from_zone_id,
    at,
    isFood ? 1 : 0,
    p.kitchen_note,
    // ⚠️ Changed by v1.0.7 (owner 2026-11-11, B3-2): the plain options as [{ name, quantity }], NULL for none.
    p.options.length === 0 ? null : JSON.stringify(p.options.map((o) => ({ name: o.name, quantity: o.quantity }))),
    // ⚠️ Changed by v1.0.12 (04 Q-14): the line's ItemAdded.station_id (NULL for a deal header; a routed line keeps its route).
    p.station_id,
    // ⚠️ Changed by v1.0.13 (owner 2026-11-12, 04 Q-19): the §3.4 cascade's null-quantity child rule reads it.
    p.option_quantity,
    // ⚠️ Changed by 05 (row Q-1): the item's tax profile (the event field keeps its name); NULL = untaxed.
    p.tax_class_id,
    // ⚠️ Changed by 05 (R-7, R-17): per line kind from its own line_total_minor and units; NULL while a weight is pending.
    unitPriceMinor(p.line_total_minor, units),
    // ⚠️ Changed by v1.0.20 (STAB-5): the first part of a split line (§3.2 step 4a); NULL = not split.
    p.part_of ?? null,
    // ⚠️ Changed by v1.0.25 (02b-TK R1, G-4), §5: the line's refs (customer-orders); options as [{ option_id, quantity }]
    p.option_id,
    p.deal_part_id,
    p.options.length === 0 ? null : JSON.stringify(p.options.map((o) => ({ option_id: o.option_id, quantity: o.quantity }))),
    // ⚠️ Changed by 08c (02b row O-3, 08 C17): the seq of the ItemAdded copy this row keeps
    seq,
    // 02q §5.1
    p.wanted_g ?? null,
    p.suggested_from ?? null,
    p.guest_units === undefined ? null : JSON.stringify(p.guest_units),
    // 21 §4: where this ItemAdded stands, for good; and the price in force
    p.order_id,
    p.order_item_id,
    p.price_minor,
    p.extra_price_minor,
    p.allocated_price_minor,
    optionPrices(p.options),
  );
  if (inserted.changes === 1 && zoneServed && p.item_id !== null) {
    tx.prepare('UPDATE zone_stock SET on_hand = on_hand - ? WHERE zone_id = ? AND item_id = ?').run(units, p.served_from_zone_id, p.item_id);
  }
}

// §3.4 Units: quantity for piece lines (deal and option_child lines included); 1 for g / ml and while a weight is
// pending (03a :246); a g / ml deal_part has the deal quantity (01c :309), read from its own deal line here.
function lineUnits(tx: Database.Database, p: ItemAddedPayload): number {
  if (p.line_kind === 'deal_part' && p.sale_unit !== 'piece') {
    const parent = tx.prepare('SELECT units FROM order_lines WHERE order_item_id = ?').get(p.parent_order_item_id) as { units: number } | undefined;
    return parent?.units ?? 1;
  }
  if (p.sale_unit !== 'piece' || p.quantity === null) return 1;
  return p.quantity;
}

// ⚠️ Changed by 05 (R-7, R-17), 02b v1.0.16 §5: round_half_up(line_total_minor ÷ units) in integers,
// floor((2 × t + u) ÷ (2 × u)) (BigInt, as shareOf). NULL while a weight is pending (no total); a deal_part (total 0) = 0;
// item, deal and option_child lines from their own total and units. Totals are never negative (01c §3.4.4).
function unitPriceMinor(line_total_minor: number | null, units: number): number | null {
  // units < 1 never reaches the fold (the command schema has quantity ≥ 1); NULL rather than a BigInt RangeError, so a
  // seq-0 refold can never stop the hub at boot.
  if (line_total_minor === null || units < 1) return null;
  const t = BigInt(line_total_minor);
  const u = BigInt(units);
  return Number((2n * t + u) / (2n * u));
}

// §3.4 Refundable amount: line_total_minor for item / option_child (0 while a weight is pending, LineWeightSet sets
// it); a deal_part's allocated_price_minor + its option charges; 0 for a deal line and for a return line (§3.8).
function refundableMinor(
  p: Pick<ItemAddedPayload, 'line_kind' | 'allocated_price_minor' | 'line_total_minor' | 'return_of'> & { options: ReadonlyArray<{ charge_minor: number }> },
): number {
  if (p.line_kind === 'deal' || p.return_of !== undefined) return 0;
  if (p.line_kind === 'deal_part') return (p.allocated_price_minor ?? 0) + p.options.reduce((sum, o) => sum + o.charge_minor, 0);
  return p.line_total_minor ?? 0;
}

interface LedgerRow {
  units: number;
  removed_units: number;
  voided_units: number;
  comped_units: number;
  comp_minor: number;
  refundable_minor: number;
  served_from_zone_id: string | null;
  item_id: string | null;
}

function ledgerRow(tx: Database.Database, orderItemId: string): LedgerRow | undefined {
  return tx
    .prepare(
      `SELECT units, removed_units, voided_units, comped_units, comp_minor, refundable_minor, served_from_zone_id, item_id
       FROM order_lines WHERE order_item_id = ?`,
    )
    .get(orderItemId) as LedgerRow | undefined;
}

// §3.4 Ledger. shares = allocateDealMinor(refundable_minor, [1 × units]): every share q = floor(refundable / units)
// except the last, q + r (BigInt-safe). Units leave billing in order; the k-th takes shares[k]. The comped
// take-back of one unit = comp_minor − q × (comped_units − 1). Private here: 02b's exported `lineShares`
// (orders/ledger.ts, §3.4) is the shared form of the same rule.
function shareOf(refundable: number, units: number, k: number): bigint {
  const total = BigInt(refundable);
  const n = BigInt(units);
  const q = total / n;
  return BigInt(k) === n - 1n ? total - q * (n - 1n) : q;
}

// ItemRemoved { order_item_id, units? }: absent units = all live units. Remove takes uncomped live units first
// (shares k …); then each comped unit leaves comped_units for removed_units and its take-back moves comp → removed.
// A zone-served line's units go back to the zone count, always (§3.10; the undo window is the command's check).
function applyRemoved(tx: Database.Database, p: ItemRemovedPayload): void {
  const line = ledgerRow(tx, p.order_item_id);
  if (line === undefined) return;
  const live = line.units - line.removed_units - line.voided_units;
  const n = Math.min(p.units ?? live, live);
  if (n <= 0) return;
  const uncomped = Math.min(n, live - line.comped_units);
  const k = line.comped_units + line.removed_units + line.voided_units;
  let removedMinor = 0n;
  for (let i = 0; i < uncomped; i += 1) removedMinor += shareOf(line.refundable_minor, line.units, k + i);
  let comped = line.comped_units;
  let compMinor = BigInt(line.comp_minor);
  const q = BigInt(line.refundable_minor) / BigInt(line.units);
  for (let i = uncomped; i < n; i += 1) {
    const takeBack = compMinor - q * BigInt(comped - 1);
    compMinor -= takeBack;
    removedMinor += takeBack;
    comped -= 1;
  }
  tx.prepare(
    `UPDATE order_lines SET removed_units = removed_units + ?, removed_minor = removed_minor + ?, comped_units = ?, comp_minor = ?
     WHERE order_item_id = ?`,
  ).run(n, Number(removedMinor), comped, Number(compMinor), p.order_item_id);
  if (line.served_from_zone_id !== null && line.item_id !== null) zoneAdd(tx, line.served_from_zone_id, line.item_id, n);
}

// ItemVoided (04): its own money (refund_minor, comp_voided_minor; absent → 0). Void takes uncomped live units first,
// so comped_units drops by max(0, units − (live − comped)) and that money leaves comp_minor for comp_voided_minor (O21).
// Voids never change a zone count (§3.10).
function applyVoided(tx: Database.Database, p: ItemVoidedPayload): void {
  const line = ledgerRow(tx, p.order_item_id);
  if (line === undefined) return;
  const live = line.units - line.removed_units - line.voided_units;
  const n = Math.min(p.units, live);
  if (n <= 0) return;
  const compedOut = Math.max(0, n - (live - line.comped_units));
  const compVoided = p.comp_voided_minor ?? 0;
  tx.prepare(
    `UPDATE order_lines SET voided_units = voided_units + ?, refund_minor = refund_minor + ?, comped_units = comped_units - ?,
       comp_minor = comp_minor - ?, comp_voided_minor = comp_voided_minor + ?
     WHERE order_item_id = ?`,
  ).run(n, p.refund_minor ?? 0, compedOut, compVoided, compVoided, p.order_item_id);
}

// §3.3 Day close: day_closed_at on every open order (any earlier date) that is cancelled, billed (dine-in: DC-2), or whose lines are
// all served, removed or voided. A deal line is never served itself (§3.4 Deal headers): only its parts count.
// ⚠️ Changed by 05 (row Q-5): a carried order (carried_over = 1) is skipped and its flag cleared in the same fold, so it
// keeps day_closed_at = NULL for this close only.
// ⚠️ Changed by owner ruling DC-2 (2026-11-27, 02b §3.3): billed closes only a dine-in order; a billed (paid) takeaway or
// parking order with a live unserved line stays open across the close (it leaves when handed over, cancelled or
// abandoned) and is shown next day with its date beside its token.
function applyDayClosed(tx: Database.Database, at: number): void {
  tx.prepare(
    `UPDATE orders SET day_closed_at = ?
     WHERE day_closed_at IS NULL AND carried_over = 0
       AND (cancelled_at IS NOT NULL OR (billed_at IS NOT NULL AND order_type = 'dine_in')
            OR NOT EXISTS (SELECT 1 FROM order_lines l
                           WHERE l.order_id = orders.order_id AND l.line_kind <> 'deal' AND l.served_at IS NULL
                             AND l.units - l.removed_units - l.voided_units > 0))`,
  ).run(at);
  tx.prepare('UPDATE orders SET carried_over = 0 WHERE carried_over = 1').run();
}

function zoneAdd(tx: Database.Database, zoneId: string, itemId: string, quantity: number): void {
  tx.prepare(
    `INSERT INTO zone_stock (zone_id, item_id, on_hand) VALUES (?, ?, ?)
     ON CONFLICT (zone_id, item_id) DO UPDATE SET on_hand = on_hand + excluded.on_hand`,
  ).run(zoneId, itemId, quantity);
}

// ⚠️ 02b v1.0.25 §6.19 (D2): both approval columns back to null for these orders (one statement).
function clearApprovals(tx: Database.Database, order_ids: readonly string[]): void {
  if (order_ids.length === 0) return;
  tx.prepare(
    'UPDATE orders SET unpaid_handover_approved_at = NULL, unpaid_handover_approved_due_minor = NULL WHERE order_id IN (SELECT value FROM json_each(?)) AND unpaid_handover_approved_at IS NOT NULL',
  ).run(JSON.stringify(order_ids));
}
