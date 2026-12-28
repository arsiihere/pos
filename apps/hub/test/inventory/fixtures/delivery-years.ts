// 08 v1.4.9 §10.2 test 84: years of delivery lines, written straight into the fold's two tables (three years through the
// commands would take hours; the reader sees only these rows). No timing here: safe in any test.
import type Database from 'better-sqlite3';

/** `days` × `perDay` priced lines over `items`, six to a receipt, the newest last. `supplier` names the nth receipt's. */
export function seedDeliveryLines(db: Database.Database, o: { items: readonly string[]; days: number; perDay: number; supplier: (receipt: number) => string }): number {
  const receipt = db.prepare(`INSERT INTO inventory_receipts (event_id, business_day_id, business_date, day_seq, seq, actor_id, recorded_at, supplier, already_counted, rounded) VALUES (?, ?, ?, ?, ?, 'S', 0, ?, 0, 0)`);
  const move = db.prepare(`INSERT INTO inventory_moves (event_id, line_no, business_day_id, day_seq, stock_item_id, move, stock_unit, qty_stock_units, price_total_minor, actor_id, seq, order_seq, business_date) VALUES (?, ?, ?, ?, ?, 'received', 'g', 1000, ?, 'S', ?, ?, ?)`);
  let n = 0;
  db.transaction(() => {
    for (let d = 0; d < o.days; d += 1) {
      const date = new Date(Date.UTC(2023, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
      for (let i = 0; i < o.perDay; i += 1, n += 1) {
        const r = Math.floor(n / 6);
        // below every real event's seq and day, so that a real delivery stays the newest
        const seq = r - 10_000_000;
        if (n % 6 === 0) receipt.run(`SEED_${r}`, `SEED_D${d}`, date, d - 10_000_000, seq, o.supplier(r));
        move.run(`SEED_${r}`, (n % 6) + 1, `SEED_D${d}`, d - 10_000_000, o.items[n % o.items.length]!, 70_000 + n, seq, seq, date);
      }
    }
  })();
  return n;
}
