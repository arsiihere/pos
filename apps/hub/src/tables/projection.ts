import type {
  BillClosedPayload,
  BillRequestedPayload,
  OrderFoodClearedPayload,
  OrderLinesMovedPayload,
  OrderPlacedPayload,
  PosEvent,
  SeatingReopenedPayload,
  SeatingSplitPayload,
  TableCleanedPayload,
  TableHolderChangedPayload,
  TableLockedPayload,
  TableLockTouchedPayload,
  TableMovedPayload,
  TableOpenedPayload,
  TableQrCodeSetPayload,
  TablesMergedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';
import type { SeatingRow } from './contracts.js';

// 02a §5 / T19: the one projection `tables`. It writes seatings, seating_tables, seating_orders and table_locks,
// so every fold sees all four tables as of that event, live and in catch-up. Times are the envelope recorded_at.
// Each event runs its own fold (state and lock rows), then the §3.3 activity refresh of its seating's lock.

// §6.19: the eleven `table` stream events (⚠️ 02a v1.1.8, 05 row T-3 (1): SeatingReopened).
const TABLE_EVENTS = [
  'TableOpened',
  'TableLocked',
  'TableLockTouched',
  'TableLockReleased',
  'TableHolderChanged',
  'TableMoved',
  'TablesMerged',
  'SeatingSplit',
  'BillRequested',
  'TableCleaned',
  'SeatingReopened',
  'TableQrCodeSet', // 02q §5.1
] as const;

// §5 (P-1, P-1c, P-1d): 02b's order events and 05's BillClosed. Not ItemServed (AD-4). ⚠️ 02a v1.1.8 (05 row T-3 (7)):
// and 05's BillClosedEmpty (05 §6.29), folded like BillClosed only when its seating_id is non-null.
const FOLDED_EVENTS = [
  'OrderPlaced',
  'OrderLinesAdded',
  'ItemRemoved',
  'OrderCancelled',
  'OrderFoodServed',
  'OrderFoodCleared',
  'LineWeightSet',
  'LinePriceSet', // ⚠️ 12 v1.4 (02b row Q-1 (f))
  'LineComped',
  'BillClosed',
  'BillClosedEmpty',
  'OrderLinesMoved', // 21 §4 (02a v1.1.40 CO-2): the new round of a target table
  'OrderEmptied', // 21 §4: as OrderCancelled; the seating stays (CO-1)
] as const;

export const TABLES_EVENT_TYPES: readonly string[] = [...TABLE_EVENTS, ...FOLDED_EVENTS];

type OpenState = Exclude<SeatingRow['state'], 'CLOSED'>;

/** The facts §3.1's state fold reads for one open seating. Live = `cancelled = 0`; food = `has_food = 1`. */
export interface FoldInput {
  bill_closed: 0 | 1;
  bill_requested_at: number | null;
  live_orders: number;
  live_food_orders: number;
  /** live food orders with served_any = 0 */
  unserved_food_orders: number;
}

/** §3.1 state fold with P-1d (02b v1.0): one function, run after every folded event of an open seating. */
export function foldState(seating: FoldInput): OpenState {
  if (seating.bill_closed === 1) return 'NEEDS_CLEANING';
  if (seating.live_orders === 0) return 'SEATED';
  if (seating.bill_requested_at !== null) return 'BILL_REQUESTED';
  if (seating.unserved_food_orders > 0 || seating.live_food_orders === 0) return 'ORDERED';
  return 'FOOD_ON_TABLE';
}

/** §10 #55: the one line for a `dine_in` OrderPlaced whose table_key names no open seating (live fold only). */
export interface UnknownSeatingLine {
  order_id: string;
  table_key: string;
}

interface LogSlot {
  log: ((line: UnknownSeatingLine) => void) | null;
  pending: UnknownSeatingLine[];
}

// As the alerts projection (projections/alerts.ts): boot replays projections before the server log exists,
// so live lines wait here until bindTablesProjectionLog binds a log.
const slots = new WeakMap<ProjectionRegistry, LogSlot>();

/** Binds the hub log for the #55 line; flushes lines written before. */
export function bindTablesProjectionLog(projections: ProjectionRegistry, log: (line: UnknownSeatingLine) => void): void {
  const slot = slots.get(projections);
  if (slot === undefined) return;
  slot.log = log;
  for (const line of slot.pending.splice(0)) log(line);
}

/** SG-5: the `tables` projection of one registry (its log slot is that registry's). */
export function tablesProjection(projections: ProjectionRegistry): Projection {
  const slot: LogSlot = { log: null, pending: [] };
  slots.set(projections, slot);
  const emit = (line: UnknownSeatingLine): void => {
    if (slot.log === null) slot.pending.push(line);
    else slot.log(line);
  };
  return {
    name: 'tables',
    eventTypes: [...TABLES_EVENT_TYPES],
    apply(tx, event, mode) {
      applyState(tx, event, mode === 'live' ? emit : () => undefined);
      refreshActivity(tx, event);
    },
    reset(tx) {
      tx.prepare('DELETE FROM seatings').run();
      tx.prepare('DELETE FROM seating_tables').run();
      tx.prepare('DELETE FROM seating_orders').run();
      tx.prepare('DELETE FROM table_locks').run();
      tx.prepare('DELETE FROM table_qr_codes').run();
    },
  };
}

// The event's own fold. Lock-only events (TableLocked, TableLockTouched, TableLockReleased) write only table_locks;
// the activity-only order events (ItemRemoved, LineWeightSet, LineComped) change no row here (refreshActivity).
function applyState(tx: Database.Database, event: PosEvent, log: (line: UnknownSeatingLine) => void): void {
  const at = event.recorded_at;
  switch (event.event_type) {
    case 'TableOpened': {
      const p = event.payload as TableOpenedPayload;
      tx.prepare(
        `INSERT INTO seatings (seating_id, primary_table_id, state, holder_staff_id, party_size, opened_at)
         VALUES (?, ?, 'SEATED', ?, ?, ?)`,
      ).run(p.seating_id, p.table_id, p.holder_staff_id, p.party_size, at);
      tx.prepare('INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)').run(p.table_id, p.seating_id, at);
      return;
    }
    case 'TableQrCodeSet': {
      // 02q §5.1 (Q-6): one code per table; a new one takes the old card's place
      const p = event.payload as TableQrCodeSetPayload;
      tx.prepare(
        `INSERT INTO table_qr_codes (table_id, code, set_at) VALUES (?, ?, ?)
         ON CONFLICT (table_id) DO UPDATE SET code = excluded.code, set_at = excluded.set_at`,
      ).run(p.table_id, p.code, at);
      return;
    }
    case 'TableLocked': {
      // §6.19 / T15: upsert by the primary table — a fresh row each time (device = envelope device_id).
      const p = event.payload as TableLockedPayload;
      tx.prepare(
        `INSERT INTO table_locks (table_id, seating_id, staff_id, device_id, locked_at, last_activity_at, last_touch_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT (table_id) DO UPDATE SET seating_id = excluded.seating_id, staff_id = excluded.staff_id,
           device_id = excluded.device_id, locked_at = excluded.locked_at, last_activity_at = excluded.last_activity_at,
           last_touch_at = NULL`,
      ).run(p.table_id, p.seating_id, p.staff_id, event.device_id, at, at);
      return;
    }
    case 'TableLockTouched': {
      const p = event.payload as TableLockTouchedPayload;
      tx.prepare('UPDATE table_locks SET last_touch_at = ? WHERE seating_id = ?').run(at, p.seating_id);
      return;
    }
    case 'TableLockReleased': {
      const p = event.payload as { seating_id: string };
      tx.prepare('DELETE FROM table_locks WHERE seating_id = ?').run(p.seating_id);
      return;
    }
    case 'TableHolderChanged': {
      const p = event.payload as TableHolderChangedPayload;
      tx.prepare(`UPDATE seatings SET holder_staff_id = ? WHERE seating_id = ? AND state <> 'CLOSED'`).run(p.to_staff_id, p.seating_id);
      return;
    }
    case 'TableMoved': {
      const p = event.payload as TableMovedPayload;
      tx.prepare(`UPDATE seatings SET primary_table_id = ? WHERE seating_id = ? AND state <> 'CLOSED'`).run(p.to_table_id, p.seating_id);
      tx.prepare('UPDATE seating_tables SET table_id = ? WHERE table_id = ? AND seating_id = ?').run(
        p.to_table_id,
        p.from_table_id,
        p.seating_id,
      );
      tx.prepare('UPDATE table_locks SET table_id = ? WHERE table_id = ? AND seating_id = ?').run(p.to_table_id, p.from_table_id, p.seating_id);
      return;
    }
    case 'TablesMerged':
      return applyMerged(tx, event.payload as TablesMergedPayload, at);
    case 'SeatingSplit':
      return applySplit(tx, event.payload as SeatingSplitPayload, at);
    case 'BillRequested': {
      const p = event.payload as BillRequestedPayload;
      // ⚠️ 02a v1.1.17 DN-31 (QA2 D2-2): the ask lives on the bill — a paid bill (bill_closed = 1) cannot be asked; the
      // next bill is asked by its own BillRequested
      tx.prepare(`UPDATE seatings SET bill_requested_at = ? WHERE seating_id = ? AND state <> 'CLOSED' AND bill_closed = 0`).run(at, p.seating_id);
      refold(tx, p.seating_id);
      return;
    }
    case 'BillClosed': {
      const p = event.payload as BillClosedPayload;
      return applyBillClosed(tx, p.seating_id);
    }
    case 'BillClosedEmpty': {
      // ⚠️ 02a v1.1.8 (05 row T-3 (7), H8-5): 05 §6.29 `{ bill_id, seating_id: string | null, … }` (05 owns the
      // schema) folds like BillClosed only when 05 set its seating_id; null → no table effect.
      const seatingId = (event.payload as Record<string, unknown>).seating_id;
      if (typeof seatingId === 'string') applyBillClosed(tx, seatingId);
      return;
    }
    case 'SeatingReopened': {
      // ⚠️ 02a v1.1.8 §3.1 (05 row T-3 (1)): bill_closed = 0 and the bill request cleared, only while not CLOSED; re-fold.
      const p = event.payload as SeatingReopenedPayload;
      tx.prepare(`UPDATE seatings SET bill_closed = 0, bill_requested_at = NULL WHERE seating_id = ? AND state <> 'CLOSED'`).run(
        p.seating_id,
      );
      refold(tx, p.seating_id);
      return;
    }
    case 'TableCleaned': {
      const p = event.payload as TableCleanedPayload;
      tx.prepare(
        `UPDATE seatings SET state = 'CLOSED', closed_at = ?, close_reason = ? WHERE seating_id = ? AND state <> 'CLOSED'`,
      ).run(at, p.reason, p.seating_id);
      tx.prepare('DELETE FROM seating_tables WHERE seating_id = ?').run(p.seating_id);
      tx.prepare('DELETE FROM table_locks WHERE seating_id = ?').run(p.seating_id);
      return;
    }
    case 'OrderPlaced':
      return applyPlaced(tx, event.payload as OrderPlacedPayload, log);
    case 'OrderLinesMoved': {
      // a round like an ordered one; the writer says with OrderFoodServed / OrderFoodCleared what of it is on the table
      const p = event.payload as OrderLinesMovedPayload;
      return applyPlaced(tx, { order_id: p.order_id, order_type: p.order.order_type, table_key: p.order.table_key }, log);
    }
    case 'OrderLinesAdded':
    case 'OrderCancelled':
    case 'OrderEmptied':
    case 'OrderFoodServed':
    case 'OrderFoodCleared':
      return applyOrderFold(tx, event);
    default:
      return;
  }
}

// §3.1 / P-1d: the order folds, through seating_orders as of this event; an order of no seating is not 02a's.
function applyOrderFold(tx: Database.Database, event: PosEvent): void {
  const orderId = (event.payload as { order_id: string }).order_id;
  const seatingId = orderSeating(tx, orderId);
  if (seatingId === null) return;
  switch (event.event_type) {
    case 'OrderLinesAdded': {
      tx.prepare('UPDATE seating_orders SET served_any = 0 WHERE order_id = ?').run(orderId);
      // ⚠️ 02a v1.1.14 DN-5 (built v1.1.15 DN-5d): a new round keeps the ask and its time (was: cleared)
      refold(tx, seatingId);
      return;
    }
    case 'OrderCancelled':
    case 'OrderEmptied': {
      tx.prepare('UPDATE seating_orders SET cancelled = 1 WHERE order_id = ?').run(orderId);
      // §3.1: OrderCancelled clears the bill request when no live order is left.
      tx.prepare(
        `UPDATE seatings SET bill_requested_at = NULL
         WHERE seating_id = ? AND state <> 'CLOSED'
           AND NOT EXISTS (SELECT 1 FROM seating_orders WHERE seating_id = ? AND cancelled = 0)`,
      ).run(seatingId, seatingId);
      refold(tx, seatingId);
      return;
    }
    case 'OrderFoodServed': {
      tx.prepare('UPDATE seating_orders SET served_any = 1, has_food = 1 WHERE order_id = ?').run(orderId);
      refold(tx, seatingId);
      return;
    }
    case 'OrderFoodCleared': {
      const p = event.payload as OrderFoodClearedPayload;
      if (p.food_served) tx.prepare('UPDATE seating_orders SET served_any = 1 WHERE order_id = ?').run(orderId);
      else tx.prepare('UPDATE seating_orders SET has_food = 0 WHERE order_id = ?').run(orderId);
      refold(tx, seatingId);
      return;
    }
    default:
      return;
  }
}

const DINE_IN_PREFIX = 'dine_in:';

// §5 / T21: only `dine_in`; the seating = table_key without its `dine_in:` prefix, if that is an open seating.
function applyPlaced(tx: Database.Database, p: Pick<OrderPlacedPayload, 'order_id' | 'order_type' | 'table_key' | 'has_food'>, log: (line: UnknownSeatingLine) => void): void {
  if (p.order_type !== 'dine_in') return;
  const seatingId = p.table_key.startsWith(DINE_IN_PREFIX) ? p.table_key.slice(DINE_IN_PREFIX.length) : null;
  const open =
    seatingId !== null &&
    tx.prepare(`SELECT 1 FROM seatings WHERE seating_id = ? AND state <> 'CLOSED'`).get(seatingId) !== undefined;
  if (!open || seatingId === null) {
    log({ order_id: p.order_id, table_key: p.table_key });
    return;
  }
  tx.prepare('INSERT INTO seating_orders (order_id, seating_id, has_food) VALUES (?, ?, ?)').run(
    p.order_id,
    seatingId,
    p.has_food === false ? 0 : 1,
  );
  // ⚠️ 02a v1.1.8 §3.1 (05 row T-3 (2), S-9 (b)): an order placed on a seating with bill_closed = 1 clears it.
  // ⚠️ 02a v1.1.14 DN-5 (built v1.1.15 DN-5d): the ask is kept — only bill_closed is cleared here (was: both)
  tx.prepare('UPDATE seatings SET bill_closed = 0 WHERE seating_id = ?').run(seatingId);
  refold(tx, seatingId);
}

// §3.1 BillClosed (and 05's BillClosedEmpty with a seating): sticky NEEDS_CLEANING, only while the seating is open.
// ⚠️ 02a v1.1.17 DN-31 (QA2 D2-2 / D2-17 / D2-12): Paid clears the ask (it was the paid bill's), so a paid / to-clean
// table never reads "Bill asked" and "Start a new bill" (OrderPlaced on bill_closed = 1) is never born asked.
function applyBillClosed(tx: Database.Database, seatingId: string): void {
  tx.prepare(`UPDATE seatings SET bill_closed = 1, bill_requested_at = NULL WHERE seating_id = ? AND state <> 'CLOSED'`).run(seatingId);
  refold(tx, seatingId);
}

// §3.11: join (FREE tables) or absorb (S2's orders and tables move to S, S2 closes `merged`). S's holder and primary stay.
// ⚠️ 02a v1.1.14 DN-5b (built v1.1.15 DN-5d): the merge keeps the ask — S's bill_requested_at = the earliest non-null of
// S's and S2's, read from S2's row before it closes (was: cleared when S2 brought a live order).
function applyMerged(tx: Database.Database, p: TablesMergedPayload, at: number): void {
  if (p.absorbed_seating_id !== null) {
    tx.prepare(
      `UPDATE seatings SET bill_requested_at = (
         SELECT MIN(x) FROM (SELECT bill_requested_at AS x FROM seatings WHERE seating_id IN (?, ?) AND bill_requested_at IS NOT NULL))
       WHERE seating_id = ? AND state <> 'CLOSED'`,
    ).run(p.into_seating_id, p.absorbed_seating_id, p.into_seating_id);
    // 02a v1.1.17 DN-37 (QA2 D2-22): the merged party = the sum of the non-null guests of S and S2 (null when both null).
    tx.prepare(
      `UPDATE seatings SET party_size = (
         SELECT SUM(party_size) FROM seatings WHERE seating_id IN (?, ?) AND party_size IS NOT NULL)
       WHERE seating_id = ? AND state <> 'CLOSED'`,
    ).run(p.into_seating_id, p.absorbed_seating_id, p.into_seating_id);
    tx.prepare('UPDATE seating_tables SET seating_id = ?, joined_at = ? WHERE seating_id = ?').run(
      p.into_seating_id,
      at,
      p.absorbed_seating_id,
    );
    tx.prepare(
      `UPDATE seatings SET state = 'CLOSED', closed_at = ?, close_reason = 'merged' WHERE seating_id = ? AND state <> 'CLOSED'`,
    ).run(at, p.absorbed_seating_id);
    tx.prepare('DELETE FROM table_locks WHERE seating_id = ?').run(p.absorbed_seating_id);
  }
  const join = tx.prepare(
    `INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)
     ON CONFLICT (table_id) DO UPDATE SET seating_id = excluded.seating_id, joined_at = excluded.joined_at`,
  );
  for (const tableId of p.table_ids) join.run(tableId, p.into_seating_id, at);
  if (p.order_ids.length > 0) {
    tx.prepare('UPDATE seating_orders SET seating_id = ? WHERE order_id IN (SELECT value FROM json_each(?)) AND seating_id = ?').run(
      p.into_seating_id,
      JSON.stringify(p.order_ids),
      p.absorbed_seating_id,
    );
  }
  refold(tx, p.into_seating_id);
}

// §3.12: a new seating on to_table_id with the listed whole orders of S (holder = S's), or detach (new_seating_id null).
// A from seating that is not open writes nothing.
function applySplit(tx: Database.Database, p: SeatingSplitPayload, at: number): void {
  if (tx.prepare(`SELECT 1 FROM seatings WHERE seating_id = ? AND state <> 'CLOSED'`).get(p.from_seating_id) === undefined) return;
  if (p.new_seating_id === null) {
    tx.prepare('DELETE FROM seating_tables WHERE table_id = ? AND seating_id = ?').run(p.to_table_id, p.from_seating_id);
    refold(tx, p.from_seating_id);
    return;
  }
  // ⚠️ 02a v1.1.13 TQ1-6 (D1-4): new_seating_id may name an open seating split off from S (more rounds moved back):
  // no new seating, its tables stay, a live order arrives so its bill request clears (as §3.11).
  const existing = tx.prepare(`SELECT 1 FROM seatings WHERE seating_id = ? AND state <> 'CLOSED'`).get(p.new_seating_id) !== undefined;
  if (existing) {
    tx.prepare('UPDATE seatings SET bill_requested_at = NULL WHERE seating_id = ?').run(p.new_seating_id);
  } else {
    tx.prepare(
      `INSERT INTO seatings (seating_id, primary_table_id, state, holder_staff_id, party_size, opened_at)
       SELECT ?, ?, 'SEATED', holder_staff_id, NULL, ? FROM seatings WHERE seating_id = ?`,
    ).run(p.new_seating_id, p.to_table_id, at, p.from_seating_id);
    tx.prepare(
      `INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)
       ON CONFLICT (table_id) DO UPDATE SET seating_id = excluded.seating_id, joined_at = excluded.joined_at`,
    ).run(p.to_table_id, p.new_seating_id, at);
  }
  tx.prepare('UPDATE seating_orders SET seating_id = ? WHERE order_id IN (SELECT value FROM json_each(?)) AND seating_id = ?').run(
    p.new_seating_id,
    JSON.stringify(p.order_ids),
    p.from_seating_id,
  );
  refold(tx, p.from_seating_id);
  refold(tx, p.new_seating_id);
}

function orderSeating(tx: Database.Database, orderId: string): string | null {
  const row = tx.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').get(orderId) as { seating_id: string } | undefined;
  return row?.seating_id ?? null;
}

// Runs foldState over one open seating (a CLOSED seating is never re-folded): one read, at most one write.
function refold(tx: Database.Database, seatingId: string): void {
  const row = tx
    .prepare(
      `SELECT s.state, s.bill_closed, s.bill_requested_at,
              COALESCE(SUM(o.cancelled = 0), 0) AS live_orders,
              COALESCE(SUM(o.cancelled = 0 AND o.has_food = 1), 0) AS live_food_orders,
              COALESCE(SUM(o.cancelled = 0 AND o.has_food = 1 AND o.served_any = 0), 0) AS unserved_food_orders
       FROM seatings s LEFT JOIN seating_orders o ON o.seating_id = s.seating_id
       WHERE s.seating_id = ? AND s.state <> 'CLOSED'
       GROUP BY s.seating_id`,
    )
    .get(seatingId) as (FoldInput & { state: OpenState }) | undefined;
  if (row === undefined) return;
  const next = foldState(row);
  if (next !== row.state) tx.prepare('UPDATE seatings SET state = ? WHERE seating_id = ?').run(next, seatingId);
}

// §3.3 / T7: after the event's own fold, `last_activity_at = recorded_at` on the lock of the event's seating when the
// envelope (actor_id, device_id) is the lock's (staff, device). One statement by table_locks_seating; no state change.
function refreshActivity(tx: Database.Database, event: PosEvent): void {
  if (event.actor_id === null) return;
  const seatingId = activitySeating(tx, event);
  if (seatingId !== null) touchLock(tx, event, seatingId);
  // 21 §4: on both tables somebody is at work
  const key = event.event_type === 'OrderLinesMoved' ? (event.payload as OrderLinesMovedPayload).order.table_key : '';
  if (key.startsWith(DINE_IN_PREFIX)) touchLock(tx, event, key.slice(DINE_IN_PREFIX.length));
}

function touchLock(tx: Database.Database, event: PosEvent, seatingId: string): void {
  tx.prepare('UPDATE table_locks SET last_activity_at = ? WHERE seating_id = ? AND staff_id = ? AND device_id = ?').run(
    event.recorded_at,
    seatingId,
    event.actor_id,
    event.device_id,
  );
}

// The seating whose lock an event refreshes: §6.19 events by their payload seating; OrderPlaced (dine_in) by its
// table_key (T21); later order events through seating_orders as of this event. Other folded events are no activity.
function activitySeating(tx: Database.Database, event: PosEvent): string | null {
  switch (event.event_type) {
    case 'TableOpened':
    case 'TableLocked':
    case 'TableLockTouched':
    case 'TableLockReleased':
    case 'TableHolderChanged':
    case 'TableMoved':
    case 'BillRequested':
    case 'TableCleaned':
    case 'SeatingReopened':
      return (event.payload as { seating_id: string }).seating_id;
    case 'TablesMerged':
      return (event.payload as TablesMergedPayload).into_seating_id;
    case 'SeatingSplit':
      return (event.payload as SeatingSplitPayload).from_seating_id;
    case 'OrderPlaced': {
      const p = event.payload as OrderPlacedPayload;
      if (p.order_type !== 'dine_in' || !p.table_key.startsWith(DINE_IN_PREFIX)) return null;
      return p.table_key.slice(DINE_IN_PREFIX.length);
    }
    case 'OrderLinesMoved': {
      // the source's; the target's in refreshActivity
      return orderSeating(tx, (event.payload as OrderLinesMovedPayload).from_order_id);
    }
    case 'OrderLinesAdded':
      return orderSeating(tx, (event.payload as { order_id: string }).order_id);
    // 02b §6.19: no order_id in these payloads — the order is the envelope stream_id (stream `order`).
    case 'ItemRemoved':
    case 'LineWeightSet':
    case 'LinePriceSet':
    case 'LineComped':
      return orderSeating(tx, event.stream_id);
    default:
      return null;
  }
}
