import { GUEST_ACTOR_ID } from '@pos/domain';
import type Database from 'better-sqlite3';
import { orderLines } from '../orders/exports.js';
import type { VisitRow } from './visits.js';

// 02q §6.2: what the party has ordered, by the staff or by a phone. 3 statements.

export interface GuestRoundView {
  order_id: string;
  source: 'qr' | 'staff';
  /** the member who pressed Send; null = the staff */
  member_id: string | null;
  placed_at: number;
  lines: Array<{ name: string; quantity: number; wanted_g: number | null }>;
}

/** V-8: a seating may have had other parties; an order on another party's bill only is theirs. */
const ROUNDS = `
SELECT o.order_id, o.placed_by, o.guest_member_id, o.placed_at FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
 WHERE so.seating_id = @seating_id AND o.cancelled_at IS NULL
   AND (NOT EXISTS (SELECT 1 FROM bill_orders x JOIN qr_bills q ON q.bill_id = x.bill_id WHERE x.order_id = o.order_id)
        OR EXISTS (SELECT 1 FROM bill_orders x JOIN qr_bills q ON q.bill_id = x.bill_id WHERE x.order_id = o.order_id AND q.seating_id = @seating_id AND q.party_no = @party_no))
 ORDER BY o.placed_at, o.order_id`;

export function roundsOf(db: Database.Database, visit: Pick<VisitRow, 'seating_id' | 'party_no'>): GuestRoundView[] {
  if (visit.seating_id === null) return [];
  const orders = db.prepare(ROUNDS).all({ seating_id: visit.seating_id, party_no: visit.party_no }) as Array<{ order_id: string; placed_by: string; guest_member_id: string | null; placed_at: number }>;
  if (orders.length === 0) return [];
  const byOrder = orderLines(db, orders.map((o) => o.order_id));
  // a weighed dish reads as the guests asked for it: "1 kg"
  const wanted = new Map(
    (db.prepare('SELECT order_item_id, wanted_g FROM order_lines WHERE wanted_g IS NOT NULL AND order_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(orders.map((o) => o.order_id))) as Array<{ order_item_id: string; wanted_g: number }>).map((r) => [r.order_item_id, r.wanted_g]),
  );
  return orders.map((o) => {
    // a deal shows as the deal; the parts of a split line are one line again
    const lines = new Map<string, GuestRoundView['lines'][number]>();
    for (const l of byOrder.get(o.order_id) ?? []) {
      if (l.line_kind === 'deal_part' || l.live_units === 0 || l.return_of !== null) continue;
      const key = l.part_of ?? l.order_item_id;
      const line = lines.get(key) ?? { name: l.name, quantity: 0, wanted_g: wanted.get(l.order_item_id) ?? null };
      line.quantity += l.live_units;
      lines.set(key, line);
    }
    return { order_id: o.order_id, source: o.placed_by === GUEST_ACTOR_ID ? 'qr' : 'staff', member_id: o.guest_member_id, placed_at: o.placed_at, lines: [...lines.values()] };
  });
}
