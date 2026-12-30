// ⚠️ Changed by 12 v1.3 (05 v1.0.98 row BL-0 (c), (e)): the two pre-gate reads 02b's SubmitOrder needs at a delivery
// submit, in a leaf module (package imports and billing leaves only): `orders` importing `delivery-reads` at load would
// close an import cycle through the bill queries. `delivery-reads.ts` re-exports both.
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';
import { hubBilling, ruleInForce } from './defaults.js';
import { NONE_ADAPTER_KEY } from './fiscal/none.js';
import { canCredit } from './fiscal/outbox.js';
import { fiscalAdapterFor } from './fiscal/port.js';

// 1: an order of the key billed, or a live payment on the key's live bill (non-closed, non-absorbed)
const CHARGE_LOCKED = `SELECT
  EXISTS (SELECT 1 FROM orders o WHERE o.bill_key = @bill_key AND o.billed_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM bill_payments p JOIN bills b ON b.bill_id = p.bill_id
             WHERE b.scope = 'key' AND b.table_key = @bill_key AND b.state <> 'closed' AND b.absorbed_into IS NULL
               AND p.removed_at IS NULL)`;

/** BL-0 (c) (12 CH-2): the key's delivery charge can no longer be re-priced; 1 statement. */
export function deliveryChargeLocked(db: Database.Database, bill_key: string): boolean {
  return (db.prepare(CHARGE_LOCKED).pluck().get({ bill_key }) as number) === 1;
}

/**
 * BL-0 (e) (12 CH-5, D4-m8): can an invoice the branch issues now be credited — the snapshot `CloseSplit` freezes
 * today (the adapter's `capabilities.credit`, the rule in force's `credit_support`) through `canCredit`; a branch on the
 * `none` adapter credits locally → true. 1 statement (the billing day).
 */
export function branchCanCredit(db: Database.Database): boolean {
  const config = branchConfig();
  const day = db.prepare('SELECT business_date FROM billing_day WHERE k = 1').pluck().get() as string | undefined; // 1
  if (config === null || day === undefined || day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const billing = hubBilling(config);
  const adapter_key = billing.jurisdiction.adapter_key;
  if (adapter_key === NONE_ADAPTER_KEY) return true;
  const adapter = fiscalAdapterFor(adapter_key);
  const rule = ruleInForce(billing, day);
  if (adapter === null || rule === null) return false;
  return canCredit({ capabilities: { ordering: adapter.capabilities.ordering, credit: adapter.capabilities.credit }, credit_support: rule.credit_support });
}

/**
 * ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (a), 12 CH-1): the tenant's delivery charge item (the snapshot's
 * `delivery.charge_item`), null when the snapshot has none. In memory, 0 statements.
 */
export function deliveryChargeItemId(): string | null {
  return branchConfig()?.delivery?.charge_item?.item_id ?? null;
}

/** ⚠️ 05 v1.0.99 row BL-6 (12 annex A): a delivery key's identifier "DELIVERY D12" (another day: "+ date"), ≤ 40. */
export function deliveryLabel(token: number | null, date: string | null): string {
  return (date === null ? `DELIVERY D${token ?? 0}` : `DELIVERY D${token ?? 0} ${date}`).slice(0, 40);
}

/**
 * ⚠️ 12 v1.10 CH-5, second round (12r RC-8, QA R-55), the ONE rule: while a rider's Came back waits for the counter to say
 * where its bag is, nothing changes what the bill costs, at the ask and at the approval. Every command that can change a
 * delivery's bill comes here: `requireDeliveryNotFrozen` below for 05's, `requireBagChecked` for a command that has only
 * the order, and directly where the key is read already (04's voids, 02b's comp and additions, 12's charge and address).
 * `test/delivery/bag-freeze.int.test.ts` names them all, and fails on a command it does not know. 0 statements.
 */
export function refuseWhileBagWaits(order_id: string, k: { state: string | null; bag: string | null } | undefined): void {
  if (k?.state === 'came_back' && k.bag === 'waiting') throw new DomainError('DELIVERY_BILL_FROZEN', { order_id, state: 'came_back' });
}

const DELIVERY_KEY = 'SELECT root_order_id, state, pay_plan, bag FROM delivery_keys WHERE bill_key = ?';

/**
 * ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (b), 12 CH-5): refuse `409 DELIVERY_BILL_FROZEN { order_id, state }` on a
 * delivery key while it is OUT or DELIVERED (the rider holds the money). `cod_one_split` (SetSplits): an unpaid COD key
 * is one split until SETTLED, in every state. `desk_payment` (AddPayment): a branch that cannot credit takes no desk
 * payment on a delivery (COD at the door only, 12-Q15). ⚠️ Changed by 12r v0.9 RC-8: also while a rider's Came back waits
 * for the counter to look for its bag. Any other key: 0 statements; a delivery key: 1 (+ 1 credit check).
 */
export function requireDeliveryNotFrozen(db: Database.Database, bill_key: string | null, o: { cod_one_split?: boolean; desk_payment?: boolean } = {}): void {
  if (bill_key === null || !bill_key.startsWith('delivery:')) return;
  const k = db.prepare(DELIVERY_KEY).get(bill_key) as { root_order_id: string; state: string; pay_plan: string; bag: string | null } | undefined; // 1
  if (k === undefined) return;
  refuseWhileBagWaits(k.root_order_id, k);
  const frozen =
    k.state === 'out' ||
    k.state === 'delivered' ||
    (o.cod_one_split === true && k.pay_plan === 'cod' && k.state !== 'settled' && k.state !== 'cancelled') ||
    (o.desk_payment === true && !branchCanCredit(db)); // 1
  if (frozen) throw new DomainError('DELIVERY_BILL_FROZEN', { order_id: k.root_order_id, state: k.state });
}

const KEY_OF_ORDER = 'SELECT k.root_order_id, k.state, k.bag FROM orders o JOIN delivery_keys k ON k.bill_key = o.bill_key WHERE o.order_id = ?';

/**
 * 12r v0.9 RC-8 (row D-1): 02b's RemoveItems of an uncooked round and SetLineWeight take the same refusal while the bag is not checked, and
 * only then (its own stage checks answer for every other state). 1 statement; the caller asks it for a delivery order only.
 */
export function requireBagChecked(db: Database.Database, order_id: string): void {
  const k = db.prepare(KEY_OF_ORDER).get(order_id) as { root_order_id: string; state: string; bag: string | null } | undefined; // 1
  if (k !== undefined) refuseWhileBagWaits(k.root_order_id, k);
}
