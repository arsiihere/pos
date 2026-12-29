import type {
  BillOpenedPayload,
  BlacklistedCodApprovedPayload,
  BlacklistedCodUsedPayload,
  DeliveryAddressSetPayload,
  DeliveryAreaPauseSetPayload,
  DeliveryBagCheckedPayload,
  DeliveryCameBackPayload,
  DeliveryDeliveredPayload,
  DeliveryDetailsSetPayload,
  DeliveryPayPlanSetPayload,
  InvoiceCreditedPayload,
  InvoiceIssuedPayload,
  ItemsReturnedPayload,
  OrderCancelledPayload,
  OrderPlacedPayload,
  OrdersBilledPayload,
  OrdersUnbilledPayload,
  PosEvent,
  RiderMarkedInPayload,
  RiderMarkedOutPayload,
  RiderSettledPayload,
  RiderShortApprovedPayload,
  RiderShortBookedPayload,
  RiderShortRepaidPayload,
  RiderShortWrittenOffPayload,
  TripDispatchedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';

// ⚠️ 12 v1.3 §3.2 (the state table), §5, §11 task 6: the `delivery` projection — rebuildable from events only, no FKs,
// never touches `delivery_texts` (hub state). It reads 02b's OrderPlaced / OrderCancelled / OrdersBilled /
// OrdersUnbilled, 05's BillOpened / InvoiceIssued / InvoiceCredited / ItemsReturned and 12's own events (D3-M1). Folds
// one event at a time (projections/registry.ts), so in a settle the inner close's OrdersBilled turns a DELIVERED key
// SETTLED `via 'desk'` and the RiderSettled after it turns it `via 'rider'` (D4-M4). Times from the envelope.

export const DELIVERY_EVENT_TYPES = [
  'OrderPlaced',
  'OrderCancelled',
  'OrdersBilled',
  'OrdersUnbilled',
  'BillOpened',
  'InvoiceIssued',
  'InvoiceCredited',
  'ItemsReturned',
  'DeliveryDetailsSet',
  'DeliveryAddressSet',
  'TripDispatched',
  'DeliveryDelivered',
  'DeliveryCameBack',
  'DeliveryBagChecked', // 12r v0.9 RC-8
  'RiderSettled',
  'RiderShortBooked',
  'RiderShortRepaid',
  'RiderShortWrittenOff',
  'BlacklistedCodApproved',
  'BlacklistedCodUsed',
  'RiderShortApproved',
  // ⚠️ 12 v1.5 DR-5, DR-7, DR-15 (RiderSlipReprinted changes no table)
  'DeliveryAreaPauseSet',
  'DeliveryPayPlanSet',
  'RiderMarkedIn',
  'RiderMarkedOut',
] as const;

/** The projection tables (every §5 table but `delivery_texts`). */
export const DELIVERY_TABLES = [
  'delivery_orders',
  'delivery_keys',
  'delivery_bills',
  'delivery_invoices',
  'delivery_trips',
  'rider_settlements',
  'rider_receivables',
  'rider_receivable_moves',
  'delivery_permits',
  'delivery_area_pauses', // ⚠️ 12 v1.5 DR-5
  'rider_attendance', // ⚠️ 12 v1.5 DR-15
  'delivery_trip_orders', // 12r v0.9 §5
] as const;

const DELIVERY_KEY = 'delivery:';

export function deliveryProjection(): Projection {
  return {
    name: 'delivery',
    eventTypes: [...DELIVERY_EVENT_TYPES],
    apply(tx, event) {
      applyDelivery(tx, event);
    },
    reset(tx) {
      for (const table of DELIVERY_TABLES) tx.prepare(`DELETE FROM ${table}`).run();
    },
  };
}

/** §5: registered after `orders`, `billing` and `customers` (lib/boot.ts). */
export function registerDeliveryProjection(projections: ProjectionRegistry): void {
  projections.register(deliveryProjection());
  projections.afterCatchUp((tx) => healFoodCounts(tx)); // ⚠️ 12 v1.6 (QA R3-24 follow-up)
}

// ⚠️ 12 v1.6 (QA 2026-12-21 21:02, R3-24 follow-up: the old D4 ghost): the open keys' live invoices recounted in FOOD units
// from 05's own rows (the invoice's doc_json lines, its returns' bill_return_lines; the key's charge line left out on both)
// — what the fold has counted since R3-24, so a row an older build counted (charge unit in) gets the same numbers a reset +
// replay gives — then §3.2's invoice rule on those keys (paid, ≥ 1 live invoice, every one with all its food back).
const RECOUNT = `UPDATE delivery_invoices SET
  units_total = (SELECT COALESCE(SUM(json_extract(l.value, '$.units')), 0) FROM invoices i, json_each(i.doc_json, '$.lines') l
                  WHERE i.invoice_id = delivery_invoices.invoice_id
                    AND json_extract(l.value, '$.order_item_id') IS NOT (SELECT k.charge_line_id FROM delivery_keys k WHERE k.bill_key = delivery_invoices.bill_key)),
  units_returned = (SELECT COALESCE(SUM(rl.units), 0) FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id
                     WHERE r.invoice_id = delivery_invoices.invoice_id
                       AND rl.order_item_id IS NOT (SELECT k.charge_line_id FROM delivery_keys k WHERE k.bill_key = delivery_invoices.bill_key))
 WHERE dead = 0
   AND bill_key IN (SELECT bill_key FROM delivery_keys WHERE state IN ('waiting', 'came_back'))
   AND EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = delivery_invoices.invoice_id)`;
const CANCEL_RETURNED = `UPDATE delivery_keys SET state = 'cancelled', settled_via = NULL
 WHERE state IN ('waiting', 'came_back')
   AND EXISTS (SELECT 1 FROM delivery_orders d WHERE d.bill_key = delivery_keys.bill_key AND d.cancelled = 0)
   AND NOT EXISTS (SELECT 1 FROM delivery_orders d WHERE d.bill_key = delivery_keys.bill_key AND d.cancelled = 0 AND d.billed = 0)
   AND EXISTS (SELECT 1 FROM delivery_invoices di WHERE di.bill_key = delivery_keys.bill_key AND di.dead = 0)
   AND NOT EXISTS (SELECT 1 FROM delivery_invoices di WHERE di.bill_key = delivery_keys.bill_key AND di.dead = 0 AND di.units_returned < di.units_total)`;

/** The after-catch-up heal (once per hub start, in the catch-up transaction). 2 statements; a no-op on current rows. */
export function healFoodCounts(tx: Database.Database): void {
  tx.prepare(RECOUNT).run();
  tx.prepare(CANCEL_RETURNED).run();
}

/** Paid (§3.1) = every non-cancelled order of the key billed, and at least one such order. */
function isPaid(tx: Database.Database, bill_key: string): boolean {
  const r = tx
    .prepare('SELECT SUM(cancelled = 0) AS live, SUM(cancelled = 0 AND billed = 0) AS unbilled FROM delivery_orders WHERE bill_key = ?')
    .get(bill_key) as { live: number | null; unbilled: number | null };
  return (r.live ?? 0) > 0 && (r.unbilled ?? 0) === 0;
}

function keyOf(tx: Database.Database, bill_key: string): { state: string; settled_via: string | null; settlement_id: string | null } | undefined {
  return tx.prepare('SELECT state, settled_via, settlement_id FROM delivery_keys WHERE bill_key = ?').get(bill_key) as
    | { state: string; settled_via: string | null; settlement_id: string | null }
    | undefined;
}

const setState = (tx: Database.Database, bill_key: string, state: string, settled_via: string | null = null) =>
  tx.prepare('UPDATE delivery_keys SET state = ?, settled_via = ? WHERE bill_key = ?').run(state, settled_via, bill_key);

/**
 * ⚠️ 12 v1.6 (QA 2026-12-21, R3-24): Σ the units of a JSON `[{ order_item_id, units }]` (the first `?`) leaving out the
 * key's charge line (`delivery_keys.charge_line_id` of the bill key `keyExpr`; no key → every line counts). A SQL scalar.
 */
const FOOD_UNITS = (keyExpr: string) => `(SELECT COALESCE(SUM(json_extract(j.value, '$.units')), 0) FROM json_each(?) j
  WHERE json_extract(j.value, '$.order_item_id') IS NOT (SELECT k.charge_line_id FROM delivery_keys k WHERE k.bill_key = ${keyExpr}))`;
const linesJson = (lines: ReadonlyArray<{ order_item_id: string; units: number }>) => JSON.stringify(lines.map((l) => ({ order_item_id: l.order_item_id, units: l.units })));

/** §3.2: WAITING / CAME_BACK and every order of the key cancelled → CANCELLED. */
function cancelIfAllCancelled(tx: Database.Database, bill_key: string): void {
  const key = keyOf(tx, bill_key);
  if (key === undefined || (key.state !== 'waiting' && key.state !== 'came_back')) return;
  const r = tx.prepare('SELECT COUNT(*) AS n, SUM(cancelled) AS c FROM delivery_orders WHERE bill_key = ?').get(bill_key) as { n: number; c: number | null };
  if (r.n > 0 && r.c === r.n) setState(tx, bill_key, 'cancelled');
}

/** §3.2 (H4-m3): WAITING / CAME_BACK, paid, and every live sale invoice fully returned (by food units, ⚠️ v1.6 R3-24) → CANCELLED. */
function cancelIfFullyReturned(tx: Database.Database, bill_key: string): void {
  const key = keyOf(tx, bill_key);
  if (key === undefined || (key.state !== 'waiting' && key.state !== 'came_back') || !isPaid(tx, bill_key)) return;
  const r = tx
    .prepare('SELECT COUNT(*) AS n, SUM(units_returned >= units_total) AS done FROM delivery_invoices WHERE bill_key = ? AND dead = 0')
    .get(bill_key) as { n: number; done: number | null };
  if (r.n > 0 && r.done === r.n) setState(tx, bill_key, 'cancelled');
}

function applyDelivery(tx: Database.Database, event: PosEvent): void {
  const at = event.recorded_at;
  switch (event.event_type) {
    case 'OrderPlaced': {
      const p = event.payload as OrderPlacedPayload;
      if (!p.table_key.startsWith(DELIVERY_KEY)) return;
      tx.prepare('INSERT INTO delivery_orders (order_id, bill_key, is_root) VALUES (?, ?, ?)').run(p.order_id, p.table_key, p.adds_to_order_id === undefined ? 1 : 0);
      return;
    }
    case 'OrderCancelled': {
      const p = event.payload as OrderCancelledPayload;
      const row = tx.prepare('UPDATE delivery_orders SET cancelled = 1 WHERE order_id = ? RETURNING bill_key').get(p.order_id) as { bill_key: string } | undefined;
      if (row !== undefined) cancelIfAllCancelled(tx, row.bill_key);
      return;
    }
    case 'OrdersBilled':
    case 'OrdersUnbilled': {
      const p = event.payload as OrdersBilledPayload | OrdersUnbilledPayload;
      const billed = event.event_type === 'OrdersBilled' ? 1 : 0;
      const keys = new Set<string>();
      for (const order_id of p.order_ids) {
        const row = tx.prepare('UPDATE delivery_orders SET billed = ? WHERE order_id = ? RETURNING bill_key').get(billed, order_id) as { bill_key: string } | undefined;
        if (row !== undefined) keys.add(row.bill_key);
      }
      // OrdersBilled on a DELIVERED key making it paid → SETTLED via desk (provisional); OrdersUnbilled: a SETTLED key stays
      if (billed === 1) for (const bill_key of keys) if (keyOf(tx, bill_key)?.state === 'delivered' && isPaid(tx, bill_key)) setState(tx, bill_key, 'settled', 'desk');
      return;
    }
    case 'BillOpened': {
      const p = event.payload as BillOpenedPayload;
      if (p.bill_key === null || !p.bill_key.startsWith(DELIVERY_KEY)) return;
      tx.prepare('INSERT OR IGNORE INTO delivery_bills (bill_id, bill_key) VALUES (?, ?)').run(p.bill_id, p.bill_key);
      return;
    }
    case 'InvoiceIssued': {
      const p = event.payload as InvoiceIssuedPayload;
      const bill = tx.prepare('SELECT bill_key FROM delivery_bills WHERE bill_id = ?').get(p.bill_id) as { bill_key: string } | undefined;
      if (bill === undefined) return;
      // ⚠️ 12 v1.6 (QA R3-24): the FOOD units only — the key's charge line is not counted, so a delivery whose food is all
      // returned is CANCELLED like a whole-bill refund (the charge line itself is untouched); same 1 statement
      tx.prepare(
        `INSERT OR IGNORE INTO delivery_invoices (invoice_id, bill_key, total_minor, units_total)
         SELECT ?, ?, ?, ${FOOD_UNITS('?')}`,
      ).run(p.invoice_id, bill.bill_key, p.total_minor, linesJson(p.lines), bill.bill_key);
      return;
    }
    case 'InvoiceCredited': {
      const p = event.payload as InvoiceCreditedPayload;
      // without return_id = a reopen: that invoice is dead; with return_id: ItemsReturned carries the credit
      if (p.return_id === undefined) tx.prepare('UPDATE delivery_invoices SET dead = 1 WHERE invoice_id = ?').run(p.ref_invoice_id);
      return;
    }
    case 'ItemsReturned': {
      const p = event.payload as ItemsReturnedPayload;
      // ⚠️ 12 v1.6 (QA R3-24): the food units returned (the charge line not counted, as units_total)
      const row = tx
        .prepare(`UPDATE delivery_invoices SET units_returned = units_returned + ${FOOD_UNITS('delivery_invoices.bill_key')}, returned_minor = returned_minor + ? WHERE invoice_id = ? RETURNING bill_key`)
        .get(linesJson(p.lines), p.credit_minor, p.invoice_id) as { bill_key: string } | undefined;
      if (row !== undefined) cancelIfFullyReturned(tx, row.bill_key);
      return;
    }
    case 'DeliveryDetailsSet': {
      const p = event.payload as DeliveryDetailsSetPayload;
      tx.prepare(
        `INSERT INTO delivery_keys (bill_key, root_order_id, customer_id, address_id, area_id, area_name, pay_plan, charge_line_id, promised_at, state, business_date, pays_with_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?)`,
      ).run(`${DELIVERY_KEY}${p.order_id}`, p.order_id, p.customer_id, p.address_id, p.area_id, p.area_name, p.pay_plan, p.charge_line_id, p.promised_at, p.business_date, p.pays_with_minor ?? null);
      return;
    }
    case 'DeliveryAddressSet': {
      const p = event.payload as DeliveryAddressSetPayload;
      tx.prepare('UPDATE delivery_keys SET area_id = ?, area_name = ?, address_id = ?, promised_at = ? WHERE root_order_id = ?').run(p.area_id, p.area_name, p.address_id, p.promised_at, p.order_id);
      return;
    }
    case 'TripDispatched': {
      const p = event.payload as TripDispatchedPayload;
      tx.prepare('INSERT INTO delivery_trips (trip_id, rider_staff_id, dispatched_at, float_minor, float_shift_id) VALUES (?, ?, ?, ?, ?)').run(p.trip_id, p.rider_staff_id, at, p.float_minor, p.shift_id ?? null);
      // ⚠️ 12r v0.9 §5: every trip of an order, in dispatch order (rowid); a re-send clears what the last trip said (RC-7, RC-8)
      tx.prepare('INSERT INTO delivery_trip_orders (trip_id, root_order_id) SELECT ?, value FROM json_each(?) ORDER BY key').run(p.trip_id, JSON.stringify(p.order_ids));
      for (const order_id of p.order_ids) {
        tx.prepare(
          `UPDATE delivery_keys SET state = 'out', trip_id = ?, rider_staff_id = ?, dispatched_at = ?, came_back_reason = NULL, came_back_id = NULL, came_back_at = NULL,
                  rider_said = NULL, bag = NULL
            WHERE root_order_id = ? AND state IN ('waiting', 'came_back')`,
        ).run(p.trip_id, p.rider_staff_id, at, order_id);
      }
      return;
    }
    case 'DeliveryDelivered': {
      const p = event.payload as DeliveryDeliveredPayload;
      const bill_key = `${DELIVERY_KEY}${p.order_id}`;
      const state = keyOf(tx, bill_key)?.state;
      // ⚠️ 12r v0.9 RC-9: a wrong Came back corrected on the same trip (its door payment, phase 3, goes live here)
      if (state !== 'out' && !(p.after_came_back === true && state === 'came_back')) return;
      tx.prepare('UPDATE delivery_keys SET delivered_at = ?, rider_said = ?, bag = NULL, came_back_reason = NULL, came_back_id = NULL, came_back_at = NULL WHERE bill_key = ?').run(p.delivered_at, p.rider_said ?? null, bill_key);
      if (isPaid(tx, bill_key)) setState(tx, bill_key, 'settled', 'prepaid');
      else setState(tx, bill_key, 'delivered');
      return;
    }
    case 'DeliveryCameBack': {
      const p = event.payload as DeliveryCameBackPayload;
      // ⚠️ 12r v0.9 RC-8: a rider's Came back waits for the counter to look; the desk's own (and every old event) is checked
      const bag = p.by === 'rider' ? 'waiting' : 'here';
      tx.prepare("UPDATE delivery_keys SET state = 'came_back', came_back_reason = ?, came_back_id = ?, came_back_at = ?, bag = ? WHERE root_order_id = ? AND state = 'out'").run(p.reason, p.came_back_id, p.came_back_at, bag, p.order_id);
      return;
    }
    case 'DeliveryBagChecked': {
      const p = event.payload as DeliveryBagCheckedPayload;
      tx.prepare("UPDATE delivery_keys SET bag = ? WHERE root_order_id = ? AND trip_id = ? AND state = 'came_back'").run(p.here ? 'here' : 'missing', p.order_id, p.trip_id);
      return;
    }
    case 'RiderSettled': {
      const p = event.payload as RiderSettledPayload;
      tx.prepare(
        `INSERT INTO rider_settlements (settlement_id, rider_staff_id, shift_id, at, business_date, should_minor, given_minor, float_minor, drawer_delta_minor,
                                        short_minor, extra_minor, short_reason_code, approval_alert_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(p.settlement_id, p.rider_staff_id, p.shift_id, at, p.business_date, p.should_minor, p.given_minor, p.float_minor, p.drawer_delta_minor, p.short_minor, p.extra_minor, p.short_reason_code, p.approval_alert_id);
      for (const order_id of p.order_ids) {
        tx.prepare(
          `UPDATE delivery_keys SET state = 'settled', settled_via = 'rider', settlement_id = ?
            WHERE root_order_id = ? AND (state = 'delivered' OR (state = 'settled' AND settled_via = 'desk' AND settlement_id IS NULL))`,
        ).run(p.settlement_id, order_id);
      }
      for (const trip_id of p.trip_ids) tx.prepare('UPDATE delivery_trips SET float_settlement_id = ? WHERE trip_id = ?').run(p.settlement_id, trip_id);
      if (p.approval_alert_id !== null) tx.prepare('UPDATE delivery_permits SET used_by = ? WHERE alert_id = ?').run(p.settlement_id, p.approval_alert_id);
      return;
    }
    case 'RiderShortBooked': {
      const p = event.payload as RiderShortBookedPayload;
      tx.prepare('INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, business_date) VALUES (?, ?, ?, ?, ?)').run(p.receivable_id, p.rider_staff_id, p.settlement_id, p.amount_minor, p.business_date);
      tx.prepare('UPDATE rider_settlements SET booked_as_owed = 1 WHERE settlement_id = ?').run(p.settlement_id);
      return;
    }
    case 'RiderShortRepaid': {
      const p = event.payload as RiderShortRepaidPayload;
      tx.prepare('UPDATE rider_receivables SET repaid_minor = repaid_minor + ? WHERE receivable_id = ?').run(p.amount_minor, p.receivable_id);
      tx.prepare("INSERT INTO rider_receivable_moves (move_id, receivable_id, kind, amount_minor, mode_id, shift_id, business_date) VALUES (?, ?, 'repaid', ?, ?, ?, ?)").run(
        p.repayment_id,
        p.receivable_id,
        p.amount_minor,
        p.mode_id,
        p.shift_id,
        p.business_date,
      );
      return;
    }
    case 'RiderShortWrittenOff': {
      const p = event.payload as RiderShortWrittenOffPayload;
      tx.prepare('UPDATE rider_receivables SET written_off_minor = written_off_minor + ? WHERE receivable_id = ?').run(p.amount_minor, p.receivable_id);
      tx.prepare("INSERT INTO rider_receivable_moves (move_id, receivable_id, kind, amount_minor, business_date) VALUES (?, ?, 'written_off', ?, ?)").run(p.write_off_id, p.receivable_id, p.amount_minor, p.business_date);
      return;
    }
    case 'BlacklistedCodApproved': {
      const p = event.payload as BlacklistedCodApprovedPayload;
      tx.prepare("INSERT INTO delivery_permits (alert_id, kind, subject_id, requester_id, business_date, values_json) VALUES (?, 'blacklisted_cod', ?, ?, ?, ?)").run(
        p.alert_id,
        p.customer_id,
        p.requester_id,
        p.business_date,
        JSON.stringify(p),
      );
      return;
    }
    case 'BlacklistedCodUsed': {
      const p = event.payload as BlacklistedCodUsedPayload;
      tx.prepare('UPDATE delivery_permits SET used_by = ? WHERE alert_id = ?').run(p.order_id, p.alert_id);
      return;
    }
    case 'RiderShortApproved': {
      const p = event.payload as RiderShortApprovedPayload;
      tx.prepare("INSERT INTO delivery_permits (alert_id, kind, subject_id, requester_id, business_date, values_json) VALUES (?, 'rider_short', ?, ?, ?, ?)").run(
        p.alert_id,
        p.rider_staff_id,
        p.requester_id,
        p.business_date,
        JSON.stringify(p),
      );
      return;
    }
    // ⚠️ 12 v1.5 DR-7: the switch to COD (and its tender)
    case 'DeliveryPayPlanSet': {
      const p = event.payload as DeliveryPayPlanSetPayload;
      tx.prepare('UPDATE delivery_keys SET pay_plan = ?, pays_with_minor = ? WHERE root_order_id = ?').run(p.pay_plan, p.pays_with_minor ?? null, p.order_id);
      return;
    }
    // ⚠️ 12 v1.5 DR-5: a pause until a time; null lifts it (deletes the row)
    case 'DeliveryAreaPauseSet': {
      const p = event.payload as DeliveryAreaPauseSetPayload;
      if (p.until_ms === null) tx.prepare('DELETE FROM delivery_area_pauses WHERE area_id = ?').run(p.area_id);
      else tx.prepare('INSERT INTO delivery_area_pauses (area_id, until_ms, set_by, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (area_id) DO UPDATE SET until_ms = excluded.until_ms, set_by = excluded.set_by, set_at = excluded.set_at').run(p.area_id, p.until_ms, event.actor_id ?? '', at);
      return;
    }
    // ⚠️ 12 v1.5 DR-15: in (again after out → a new in_since) / out
    case 'RiderMarkedIn': {
      const p = event.payload as RiderMarkedInPayload;
      tx.prepare('INSERT INTO rider_attendance (business_date, staff_id, in_since) VALUES (?, ?, ?) ON CONFLICT (business_date, staff_id) DO UPDATE SET in_since = excluded.in_since, out_at = NULL').run(p.business_date, p.rider_staff_id, at);
      return;
    }
    case 'RiderMarkedOut': {
      const p = event.payload as RiderMarkedOutPayload;
      tx.prepare('UPDATE rider_attendance SET out_at = ? WHERE business_date = ? AND staff_id = ?').run(at, p.business_date, p.rider_staff_id);
      return;
    }
  }
}
