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
