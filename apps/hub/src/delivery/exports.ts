import type { CommandCtx } from '../commands/registry.js';

// ⚠️ 12 v1.3 §4 (contracts exposed), §11 task 6. More exports (deliveryStateOf, the BL-0 reads) land with their tasks.

/**
 * C-1 / 13 L-5 (D4-m16, D5-m6): on a 13 ArchiveCustomer, delete the `address_text` / `landmark` rows of that customer's
 * delivery roots from `delivery_texts`. 1 statement; inside the caller's transaction.
 */
export function eraseCustomerDeliveryTexts(ctx: Pick<CommandCtx, 'tx'>, customer_id: string): number {
  return ctx.tx.db
    .prepare(
      `DELETE FROM delivery_texts WHERE field IN ('address_text', 'landmark')
          AND subject_id IN (SELECT root_order_id FROM delivery_keys WHERE customer_id = ?)`,
    )
    .run(customer_id).changes;
}
