// ⚠️ 12 v1.6 (QA) bugs 12, 13 (12 CH-2, CH-4, D-5): the delivery charge line leaves an order only with its food.
// - The charge line ALONE (food still live on the order) is never removed or voided: the charge changes only through
//   #6 SetDeliveryCharge (a manager, with a reason) → `409 DELIVERY_CHARGE_LOCKED { order_id }`. A cashier's Cancel
//   took it off with no reason and no approval (QA bug 12).
// - The last food line leaving takes the charge line with it (D-5: a cancel removes / voids every line, the charge
//   line included), so the order is cancelled and never stays open with 0 items collecting the charge (QA bug 13).
// Memory only (the snapshot's `delivery.charge_item`), 0 statements.
import { DomainError } from '@pos/domain';
import { branchConfig } from '../sync/branch-config-holder.js';

interface ChargeLineView {
  order_item_id: string;
  item_id: string | null;
  live_units: number;
}

/** The delivery charge item of the snapshot, null without delivery. */
export const chargeItemId = (): string | null => branchConfig()?.delivery?.charge_item?.item_id ?? null;

/** The order's live charge line, null when there is none (another order type, an addition, already gone). */
export function liveChargeLine<L extends ChargeLineView>(lines: Iterable<L>): L | null {
  const charge = chargeItemId();
  if (charge === null) return null;
  for (const l of lines) if (l.item_id === charge && l.live_units > 0) return l;
  return null;
}

/** A live line other than the charge line (food, a deal, an option) is left. */
export function liveFoodLeft(lines: Iterable<ChargeLineView>): boolean {
  const charge = chargeItemId();
  for (const l of lines) if (l.live_units > 0 && (charge === null || l.item_id !== charge)) return true;
  return false;
}

/** CH-2: the charge line asked to leave while food stays → 409 DELIVERY_CHARGE_LOCKED. */
export function refuseChargeAlone(order_id: string): never {
  throw new DomainError('DELIVERY_CHARGE_LOCKED', { order_id });
}
