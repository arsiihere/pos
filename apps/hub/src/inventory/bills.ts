// 08 v1.4.8 Part D §3.6: what ReceiveGoods, PriceReceipt, a receipt's correction and the queries share about a
// delivery's bill: the last deliveries (E5-11), the wrong-rate question (E5-4), the bill against the items (E5-3) and
// the day whose count already held the goods (E5-12).
import { billCheck, displayPer, DomainError, effectiveMenuPrice, farFromRate, type Rate, type Unit } from '@pos/domain';
import type { LastDeliveryWire } from '@pos/events';
import type Database from 'better-sqlite3';
import type { CostAt } from './cost.js';
import { COUNTED_PLACE } from './item-steps.js';
import type { InventoryContext } from './items.js';

/** Per item and unit its two latest priced receipt lines, not reversed: two, so a receipt never answers for itself. */
const LAST_DELIVERIES = `SELECT * FROM (
  SELECT event_id, stock_item_id, stock_unit, price_total_minor, COALESCE(charged_qty, qty_stock_units) AS qty_stock_units, business_date,
         ROW_NUMBER() OVER (PARTITION BY stock_item_id, stock_unit ORDER BY day_seq DESC, order_seq DESC, seq DESC, line_no DESC) AS n
    FROM inventory_moves
   WHERE stock_item_id IN (SELECT value FROM json_each(?)) AND move = 'received' AND reversed = 0 AND price_total_minor IS NOT NULL)
 WHERE n <= 2 ORDER BY n`;

/** `qty_stock_units` = what the amount was asked for (⚠️ 15 v0.3 O-27, I-4: bad goods they charged for are in it). */
export interface LastDelivery {
  event_id: string;
  stock_item_id: string;
  stock_unit: Unit;
  price_total_minor: number;
  qty_stock_units: number;
  business_date: string;
}
/** The latest priced delivery of an item in a unit, never `without`, the receipt being asked about. */
export type LastDeliveries = (stock_item_id: string, stock_unit: string, without?: string) => LastDelivery | undefined;

/** E5-11. 1 statement. */
export function lastDeliveries(db: Database.Database, ids: readonly string[]): LastDeliveries {
  const rows = db.prepare(LAST_DELIVERIES).all(JSON.stringify(ids)) as LastDelivery[];
  return (id, unit, without) => rows.find((r) => r.stock_item_id === id && r.stock_unit === unit && r.event_id !== without);
}

const rateOf = (d: LastDelivery): Rate => ({ amount: BigInt(d.price_total_minor), qty: BigInt(d.qty_stock_units) });

function displayRate(r: Rate, stock_unit: Unit): LastDeliveryWire['display_per'] {
  const { unit, minor } = displayPer({ num: r.amount, den: r.qty }, stock_unit);
  return { unit, minor };
}

export function lastDeliveryWire(d: LastDelivery | undefined): LastDeliveryWire | null {
  if (d === undefined) return null;
  return {
    display_per: displayRate(rateOf(d), d.stock_unit),
    business_date: d.business_date,
    price_total_minor: String(d.price_total_minor),
    qty_stock_units: d.qty_stock_units,
  };
}

export interface PricedLine {
  line_no: number;
  stock_item_id: string;
  stock_unit: Unit;
  qty_stock_units: number;
  amount: bigint | null;
  confirm_large_price?: boolean | undefined;
}

/** E5-4: an amount far from the last delivery and from the set price, from every one of them that exists, is asked. */
export function guardLargePrice(inv: InventoryContext, lines: readonly PricedLine[], last: LastDeliveries, at: CostAt, without?: string): void {
  for (const l of lines) {
    // a line kept in a unit the item has left has nothing to be compared with
    if (l.amount === null || l.confirm_large_price === true || inv.inputs.items.get(l.stock_item_id)?.stock_unit !== l.stock_unit) continue;
    const rate: Rate = { amount: l.amount, qty: BigInt(l.qty_stock_units) };
    const delivery = last(l.stock_item_id, l.stock_unit, without);
    const set = effectiveMenuPrice(inv.inputs.prices.get(l.stock_item_id) ?? [], at.branch_id, at.now_ms, l.stock_unit);
    const references = [
      ...(delivery === undefined ? [] : [{ kind: 'last_delivery' as const, rate: rateOf(delivery), business_date: delivery.business_date }]),
      ...(set === null ? [] : [{ kind: 'set_price' as const, rate: { amount: set.price_minor * set.stock_qty_den, qty: set.stock_qty_num } }]),
    ];
    const first = references[0];
    if (first === undefined || !references.every((r) => farFromRate(rate, r.rate))) continue;
    const { rate: reference, ...rest } = first;
    throw new DomainError('INVENTORY_LARGE_PRICE', {
      line_no: l.line_no,
      stock_item_id: l.stock_item_id,
      display_per: displayRate(rate, l.stock_unit),
      reference: { ...rest, display_per: displayRate(reference, l.stock_unit) },
    });
  }
}

/** E5-3: a different bill is asked once; a rounding that cannot be one is refused at `path`. */
export function guardBill(b: { bill_total: bigint | null; rounded: boolean; amounts: readonly (bigint | null)[] }, confirm: boolean | undefined, path = 'rounded'): void {
  const { state, items_total, unpriced } = billCheck(b);
  if (state === 'not_rounded') throw new DomainError('VALIDATION_FAILED', { issues: [{ path, message: 'not a rounding of this bill' }] });
  if (state !== 'different' || confirm === true) return;
  throw new DomainError('INVENTORY_BILL_MISMATCH', { bill_total_minor: String(b.bill_total), items_total_minor: items_total.toString(), unpriced });
}

const COUNTED_LINES = `SELECT j.value AS stock_item_id, ${COUNTED_PLACE('@day', 'j.value')} AS order_seq,
       EXISTS (SELECT 1 FROM inventory_counts c WHERE c.business_day_id = @day AND c.stock_item_id = j.value AND c.qty_stock_units IS NOT NULL) AS counted
  FROM json_each(@ids) j`;

/**
 * E5-12: where goods that were in that day's count stand in the fold (`null` = no count: their own `seq`). An item that
 * is counted daily and was not counted that day is refused: it is received today. 1 statement.
 */
export function countedPlaces(db: Database.Database, inv: InventoryContext, business_day_id: string, ids: readonly string[]): Map<string, number | null> {
  const rows = db.prepare(COUNTED_LINES).all({ day: business_day_id, ids: JSON.stringify(ids) }) as { stock_item_id: string; order_seq: number | null; counted: number }[];
  const missing = rows.filter((r) => r.counted === 0 && inv.sets.a_items.has(r.stock_item_id)).map((r) => r.stock_item_id);
  if (missing.length > 0) throw new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id, reason: 'item_not_counted', stock_item_ids: missing });
  return new Map(rows.map((r) => [r.stock_item_id, r.order_seq]));
}
