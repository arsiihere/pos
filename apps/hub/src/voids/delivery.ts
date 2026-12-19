// ⚠️ Changed by 12 v1.4 (04 v1.0.12 row V-1; 12 CH-4, CH-5): the delivery rules of VoidItems and its approved apply.
// - Freeze (CH-5): while the key is OUT or DELIVERED (unpaid — a billed order is refused before), a void on any order
//   of the key → `409 DELIVERY_BILL_FROZEN { order_id, state }`, on the direct path, at raise and at apply (the request
//   stays open; its requester withdraws it). CAME_BACK lifts it. 1 statement, only for a delivery order.
// - Disposition `none` is the charge line's (no food, no stock): the charge line takes only `none`, and `none` is
//   refused on any other line → `400 VALIDATION_FAILED { path: lines.N.disposition }`. Memory (the snapshot's item).
import { CHARGE_LINE_DISPOSITION, DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { ReadOrderHead, ReadOrderLine } from '../orders/exports.js';
import { branchConfig } from '../sync/branch-config-holder.js';

const KEY_STATE = 'SELECT k.state FROM orders o JOIN delivery_keys k ON k.bill_key = o.table_key WHERE o.order_id = ?';
const FROZEN = new Set(['out', 'delivered']);

/** CH-5: the void freeze of a delivery key. 0 statements for another order type, else 1. */
export function requireDeliveryNotFrozen(db: Database.Database, order: Pick<ReadOrderHead, 'order_id' | 'order_type'>): void {
  if (order.order_type !== 'delivery') return;
  const state = db.prepare(KEY_STATE).pluck().get(order.order_id) as string | undefined;
  if (state !== undefined && FROZEN.has(state)) throw new DomainError('DELIVERY_BILL_FROZEN', { order_id: order.order_id, state });
}

/** V-1: `none` ⇔ the charge line. 0 statements. */
export function checkChargeDispositions(lines: readonly ReadOrderLine[], entries: ReadonlyArray<{ order_item_id: string; disposition: string }>): void {
  const charge = branchConfig()?.delivery?.charge_item?.item_id ?? null;
  const itemOf = new Map(lines.map((l) => [l.order_item_id, l.item_id]));
  const issues: Array<{ path: string; message: string }> = [];
  entries.forEach((e, i) => {
    const isCharge = charge !== null && itemOf.get(e.order_item_id) === charge;
    if (isCharge && e.disposition !== CHARGE_LINE_DISPOSITION) issues.push({ path: `lines.${i}.disposition`, message: "the delivery charge line takes disposition 'none'" });
    if (!isCharge && e.disposition === CHARGE_LINE_DISPOSITION) issues.push({ path: `lines.${i}.disposition`, message: "'none' is for the delivery charge line only" });
  });
  if (issues.length > 0) throw new DomainError('VALIDATION_FAILED', { issues });
}
