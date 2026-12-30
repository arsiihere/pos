import type Database from 'better-sqlite3';

// 02q §8.2, H-5: what the staff's screens say about guests' orders. Read by 02a's table map and its refusals.

const LIVE_ITEMS = `(SELECT COALESCE(SUM(l.units - l.removed_units - l.voided_units), 0) FROM order_lines l
  WHERE l.order_id = o.order_id AND l.return_of IS NULL AND l.line_kind IN ('item', 'deal'))`;

export interface TileGuest {
  /** the last round a phone sent */
  last_round_at: number;
  last_round_items: number;
  /** all rounds from phones on the open bill */
  items: number;
  /** the name on the phone that sent it */
  name: string | null;
}

/** The open seatings' last round from a phone. 1 statement. */
export function tileGuests(db: Database.Database): Map<string, TileGuest> {
  const rows = db
    .prepare(
      `SELECT so.seating_id, MAX(o.placed_at) AS last_round_at, ${LIVE_ITEMS} AS last_round_items,
              (SELECT COALESCE(SUM(a.units - a.removed_units - a.voided_units), 0) FROM seating_orders x JOIN orders y ON y.order_id = x.order_id JOIN order_lines a ON a.order_id = y.order_id
                WHERE x.seating_id = so.seating_id AND y.guest_member_id IS NOT NULL AND y.cancelled_at IS NULL AND y.billed_at IS NULL AND a.return_of IS NULL AND a.line_kind IN ('item', 'deal')) AS items,
              (SELECT COALESCE(m.name, 'Guest ' || m.n) FROM qr_members m WHERE m.member_id = o.guest_member_id) AS name
         FROM seatings s JOIN seating_orders so ON so.seating_id = s.seating_id JOIN orders o ON o.order_id = so.order_id
        WHERE s.state <> 'CLOSED' AND o.guest_member_id IS NOT NULL AND o.cancelled_at IS NULL AND o.billed_at IS NULL
        GROUP BY so.seating_id`,
    )
    .all() as Array<TileGuest & { seating_id: string }>;
  return new Map(rows.map(({ seating_id, ...g }) => [seating_id, g]));
}

/** H-5: whose order has taken a table that a waiter was about to open; undefined = no guest's. 1 statement, on the refusal only. */
export function guestAt(db: Database.Database, seating_id: string): { seating_id: string; line_count: number; name: string | null } | undefined {
  const row = db
    .prepare(
      `SELECT SUM(${LIVE_ITEMS}) AS line_count,
              (SELECT COALESCE(m.name, 'Guest ' || m.n) FROM orders f JOIN seating_orders fs ON fs.order_id = f.order_id JOIN qr_members m ON m.member_id = f.guest_member_id
                WHERE fs.seating_id = @seating_id ORDER BY f.placed_at LIMIT 1) AS name
         FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
        WHERE so.seating_id = @seating_id AND o.guest_member_id IS NOT NULL AND o.cancelled_at IS NULL`,
    )
    .get({ seating_id }) as { line_count: number | null; name: string | null };
  return row.line_count === null ? undefined : { seating_id, line_count: row.line_count, name: row.name };
}
