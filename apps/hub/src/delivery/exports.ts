import type Database from 'better-sqlite3';
import type { CommandCtx } from '../commands/registry.js';
import { deleteDoorPhotos } from './door-photos.js';

export { DOOR_PAYMENTS_DAYS } from './queries/door-payments.js'; // 12r §6.8 (QA R-42)

// ⚠️ 12 v1.3 §4 (contracts exposed), §11 task 6. More exports (deliveryStateOf, the BL-0 reads) land with their tasks.

const ROOTS = 'SELECT root_order_id FROM delivery_keys WHERE customer_id = @customer_id';
const DOOR_PAYMENTS = `SELECT d.door_payment_id FROM delivery_door_payments d JOIN delivery_keys k ON k.bill_key = d.bill_key WHERE k.customer_id = @customer_id`;

/**
 * C-1 / 13 L-5 (D4-m16, D5-m6): on a 13 ArchiveCustomer, delete the address, landmark and the order's notes of that
 * customer's delivery roots from `delivery_texts`. ⚠️ 12r v0.10 §6.8: + `note`, `bag_note`, and **every** came-back note,
 * its ids from the events: a re-send clears the id on the key. 1 statement; inside the caller's transaction.
 */
export function eraseCustomerDeliveryTexts(ctx: Pick<CommandCtx, 'tx'>, customer_id: string): number {
  return ctx.tx.db
    .prepare(
      `DELETE FROM delivery_texts
        WHERE (field IN ('address_text', 'landmark', 'note', 'bag_note') AND subject_id IN (${ROOTS}))
           OR (field = 'came_back_note' AND subject_id IN (
                SELECT json_extract(e.payload, '$.came_back_id') FROM events e
                 WHERE e.stream_type = 'delivery' AND e.event_type = 'DeliveryCameBack' AND e.stream_id IN (${ROOTS})))`,
    )
    .run({ customer_id }).changes;
}

/**
 * ⚠️ 12r v0.10 §6.8 (13 L-5): the numbers and pictures of that customer's door payments, and the numbers typed for a
 * return. The rows stay (money). The files go after the commit; one that cannot be deleted then goes with the nightly
 * sweep (door-photos.ts). 2 statements; inside the caller's transaction.
 */
export function eraseCustomerDoorPhotos(ctx: Pick<CommandCtx, 'tx' | 'config'>, customer_id: string): void {
  const ids = ctx.tx.db
    .prepare(`UPDATE door_payment_proofs SET reference = NULL, reference_key = NULL, photo_at = NULL, photo_due = NULL WHERE door_payment_id IN (${DOOR_PAYMENTS}) RETURNING door_payment_id`)
    .pluck()
    .all({ customer_id }) as string[];
  ctx.tx.db
    .prepare(`UPDATE door_return_requests SET reference = NULL, reference_key = NULL WHERE order_id IN (${ROOTS}) OR door_payment_id IN (${DOOR_PAYMENTS})`)
    .run({ customer_id });
  ctx.tx.onCommit(() => deleteDoorPhotos(ctx.config.data_dir, ids));
}

/** ⚠️ 12r v0.10 §6.8: the root order of a customer archived since. 1 statement. */
export function orderOfArchivedCustomer(db: Database.Database, order_id: string): boolean {
  return db.prepare('SELECT 1 FROM delivery_keys k JOIN customers c ON c.customer_id = k.customer_id WHERE k.root_order_id = ? AND c.archived_at IS NOT NULL').get(order_id) !== undefined;
}
