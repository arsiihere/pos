// ⚠️ Changed by 12 v1.4 (04 v1.0.12 row V-1; 12 CH-4, CH-5): the delivery rules of VoidItems and its approved apply.
// - Freeze (CH-5): while the key is OUT or DELIVERED (unpaid — a billed order is refused before), a void on any order
//   of the key → `409 DELIVERY_BILL_FROZEN { order_id, state }`, on the direct path, at raise and at apply (the request
//   stays open; its requester withdraws it). CAME_BACK lifts it (⚠️ 12r v0.9 RC-8: a rider's own, once its bag is checked). 1 statement, only for a delivery order.
// - Disposition `none` is the charge line's (no food, no stock): the charge line takes only `none`, and `none` is
//   refused on any other line → `400 VALIDATION_FAILED { path: lines.N.disposition }`. Memory (the snapshot's item).
import { CHARGE_LINE_DISPOSITION, DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import { refuseWhileBagWaits } from '../billing/delivery-locks.js';
import type { ReadOrderHead, ReadOrderLine } from '../orders/exports.js';
import { liveChargeLine, liveFoodLeft, refuseChargeAlone } from '../orders/charge-line.js';
import { branchConfig } from '../sync/branch-config-holder.js';

const KEY_STATE = 'SELECT k.state, k.bag FROM orders o JOIN delivery_keys k ON k.bill_key = o.table_key WHERE o.order_id = ?';
const FROZEN = new Set(['out', 'delivered']);

/** CH-5: the void freeze of a delivery key. 0 statements for another order type, else 1. */
export function requireDeliveryNotFrozen(db: Database.Database, order: Pick<ReadOrderHead, 'order_id' | 'order_type'>): void {
  if (order.order_type !== 'delivery') return;
  const k = db.prepare(KEY_STATE).get(order.order_id) as { state: string; bag: string | null } | undefined;
  refuseWhileBagWaits(order.order_id, k);
  if (k !== undefined && FROZEN.has(k.state)) throw new DomainError('DELIVERY_BILL_FROZEN', { order_id: order.order_id, state: k.state });
}

/**
 * ⚠️ 12 v1.6 (QA) bugs 12, 13 (12 CH-2, CH-4, D-5; orders/charge-line.ts): after `planned`, the delivery charge line
 * (a) asked alone while food stays live → `409 DELIVERY_CHARGE_LOCKED` (food `held` by another open void request is
 * leaving too: a D-5 cancel's sibling requests); (b) left behind with no food → the entry that voids it (`none`), so
 * the order is cancelled, never open with 0 items collecting the charge (`tail`; null = nothing to add). 0 statements.
 */
export function chargeLineAfter(
  order: Pick<ReadOrderHead, 'order_id' | 'order_type'>,
  lines: readonly ReadOrderLine[],
  planned: ReadonlyArray<{ lines: ReadonlyArray<{ order_item_id: string; units: number }> }>,
  held: ReadonlySet<string> = new Set(),
): { order_item_id: string; units: number; disposition: typeof CHARGE_LINE_DISPOSITION } | null {
  if (order.order_type !== 'delivery') return null;
  const charge = liveChargeLine(lines);
  if (charge === null) return null;
  const out = new Map<string, number>();
  for (const e of planned) for (const l of e.lines) out.set(l.order_item_id, (out.get(l.order_item_id) ?? 0) + l.units);
  const left = lines.map((l) => ({ order_item_id: l.order_item_id, item_id: l.item_id, live_units: held.has(l.order_item_id) ? 0 : l.live_units - (out.get(l.order_item_id) ?? 0) }));
  const chargeLeft = charge.live_units - (out.get(charge.order_item_id) ?? 0);
  if (liveFoodLeft(left)) {
    if (out.has(charge.order_item_id)) refuseChargeAlone(order.order_id);
    return null;
  }
  return chargeLeft > 0 && !held.has(charge.order_item_id) ? { order_item_id: charge.order_item_id, units: chargeLeft, disposition: CHARGE_LINE_DISPOSITION } : null;
}

/** The lines open void requests of the order lock (their `touched_ids`), for `chargeLineAfter`. 0 statements. */
export function heldByOpenVoids(open: ReadonlyArray<{ alert_id: string; values: unknown }>, except: string | null = null): Set<string> {
  const ids = new Set<string>();
  for (const r of open) {
    if (r.alert_id === except) continue;
    const touched = (r.values as { touched_ids?: unknown }).touched_ids;
    if (Array.isArray(touched)) for (const id of touched) if (typeof id === 'string') ids.add(id);
  }
  return ids;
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
