import { inAvailabilityWindows, localTimeOfDayMs } from '@pos/domain';
import type { BranchConfig, SnapshotTableQr } from '@pos/events';
import type Database from 'better-sqlite3';
import type { Why } from './menu.js';

// 02q §3.12 G-3, §3.15 PR-4: what stands out on the menu now: the owner's dishes of the day, and what most tables have
// ordered today.

const FEWEST = 10;

/** G-3: in the owner's order, in their hours, and to be had now */
export const specialsNow = (qr: SnapshotTableQr, why: ReadonlyMap<string, Why>, now: number, utc_offset_ms: number): string[] =>
  qr.highlights.filter((h) => !why.has(h.item_id) && inAvailabilityWindows(h.windows, localTimeOfDayMs(now, utc_offset_ms))).map((h) => h.item_id);

/** by the two partial indexes of the day (0048) */
export const SENT = `
SELECT l.item_id, SUM(l.units - l.removed_units - l.voided_units) AS n FROM orders o JOIN order_lines l ON l.order_id = o.order_id
 WHERE o.order_id IN (SELECT order_id FROM orders WHERE business_date = @day AND order_type <> 'delivery' UNION ALL SELECT order_id FROM orders WHERE business_date = @day AND order_type = 'delivery')
   AND o.cancelled_at IS NULL AND l.line_kind = 'item' AND l.return_of IS NULL AND l.item_id IN (SELECT value FROM json_each(@dishes))
 GROUP BY l.item_id`;

/** PR-4: the live units of the day per dish, all its sizes together, by the id of the size group or the item. 1 statement. */
export function unitsToday(db: Database.Database, config: BranchConfig, qr: SnapshotTableQr, business_date: string): Map<string, number> {
  const units = new Map<string, number>();
  const dish = new Map(config.items.filter((i) => qr.best_seller_category_ids.includes(i.category_id)).map((i) => [i.item_id, i.variant_group_id ?? i.item_id]));
  if (dish.size === 0) return units;
  for (const r of db.prepare(SENT).all({ day: business_date, dishes: JSON.stringify([...dish.keys()]) }) as Array<{ item_id: string; n: number }>) units.set(dish.get(r.item_id)!, (units.get(dish.get(r.item_id)!) ?? 0) + r.n);
  return units;
}

/** PR-4: the one with the most, from ten on; a tie has none, nor what cannot be had now */
export function mostOrdered(config: BranchConfig, units: ReadonlyMap<string, number>, why: ReadonlyMap<string, Why>): string | null {
  const most = Math.max(FEWEST, ...units.values());
  const first = [...units].filter(([, n]) => n === most).map(([id]) => id);
  return first.length === 1 && config.items.some((i) => (i.variant_group_id ?? i.item_id) === first[0] && !why.has(i.item_id)) ? first[0]! : null;
}
