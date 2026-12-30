// 12r v0.11 §4.3 row D-2 (12 v1.11 DR-2; QA R-02): what a rider should bring for one OUT / DELIVERED order as the settle opens.
// One rule for Q1 `to_hand_in_minor` and Q2 `should_bring_minor`; the change money comes on top.
import type Database from 'better-sqlite3';

export interface BringOrder {
  root_order_id: string;
  rider_staff_id: string | null;
  trip_id: string | null;
  rider_said: 'cash' | 'already_paid' | null;
}
/** `o` = an open door payment of the order, any trip's; `x` = free extra cash (DP-16) this rider handed in for it */
export interface BringDoor {
  part: string;
  root_order_id: string;
  rider_staff_id: string;
  trip_id: string | null;
  shown_minor: number;
}

/** free extra cash he already handed in for this order; another rider's is not his */
export const extraOf = (k: BringOrder, doors: readonly BringDoor[]): number =>
  doors.filter((x) => x.part === 'x' && x.root_order_id === k.root_order_id && x.rider_staff_id === k.rider_staff_id).reduce((a, x) => a + x.shown_minor, 0);

/**
 * ⚠️ 12r v0.10 DP-5: the settle opens with these at Rs 0 until she answers (the client's settle-model.ts `asksOf`): an open door
 * payment, but not an earlier trip's when this rider said cash; or he said "already paid" and none is recorded. `cash_due_minor` 0 = paid.
 */
export function shouldBring(k: BringOrder, cash_due_minor: number, doors: readonly BringDoor[]): number {
  const mine = doors.filter((x) => x.part === 'o' && x.root_order_id === k.root_order_id);
  const asks = mine.length === 0 ? k.rider_said === 'already_paid' : mine.some((x) => x.trip_id === k.trip_id || k.rider_said !== 'cash');
  return asks ? 0 : cash_due_minor - Math.min(cash_due_minor, extraOf(k, doors));
}

const BRING_DOORS = `
SELECT 'o' AS part, d.root_order_id, d.rider_staff_id, d.trip_id, d.shown_minor
  FROM delivery_door_payments d WHERE d.bill_key IN (SELECT 'delivery:' || value FROM json_each(@orders)) AND d.state IN ('live', 'unmatched')
UNION ALL
SELECT 'x', x.root_order_id, x.rider_staff_id, NULL, x.amount_minor - x.used_minor
  FROM delivery_extra_cash x WHERE x.used_minor < x.amount_minor AND x.root_order_id IN (SELECT value FROM json_each(@orders))`;

/** Q1's own read of what `shouldBring` needs. 1 statement; Q2 has it in its door payments read. */
export const bringDoors = (db: Database.Database, root_order_ids: readonly string[]): BringDoor[] => db.prepare(BRING_DOORS).all({ orders: JSON.stringify(root_order_ids) }) as BringDoor[];
