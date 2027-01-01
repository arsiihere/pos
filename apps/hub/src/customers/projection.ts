import { phoneKey } from '@pos/domain';
import type {
  CustomerAddressRemovedPayload,
  CustomerAddressSavedPayload,
  CustomerAddressUsedPayload,
  CustomerBlacklistedPayload,
  CustomerBlacklistLiftedPayload,
  CustomerArchivedPayload,
  CustomerCreatedPayload,
  CustomerNameSetPayload,
  CustomerPhoneAddedPayload,
  CustomerPhoneRemovedPayload,
  CustomerPrimaryPhoneSetPayload,
  OrderCustomerLinkedPayload,
  PosEvent,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';

// ⚠️ 13 v1.1 §5, §11 task 3: the `customers` projection — rebuildable from the `customer` stream alone, reads no other
// projection, no foreign keys. It never touches `customer_texts` or `customer_backfill` (hub state, §5). Of the L
// events `CustomerArchived` is folded (12r v0.10 §6.8); tags, note and birthday get their folds with their tables (task 14). Times and the acting staff member come
// from the envelope (`recorded_at`, `actor_id`), the phone key from `phoneKey(phone)` (§6.0).
export const CUSTOMERS_EVENT_TYPES = [
  'CustomerCreated',
  'CustomerNameSet',
  'CustomerPhoneAdded',
  'CustomerPhoneRemoved',
  'CustomerPrimaryPhoneSet',
  'CustomerAddressSaved',
  'CustomerAddressRemoved',
  'CustomerAddressUsed',
  'CustomerBlacklisted',
  'CustomerBlacklistLifted',
  'OrderCustomerLinked',
  'CustomerArchived',
] as const;

export function customersProjection(): Projection {
  return {
    name: 'customers',
    eventTypes: [...CUSTOMERS_EVENT_TYPES],
    apply(tx, event) {
      applyCustomers(tx, event);
    },
    reset(tx) {
      for (const table of ['customers', 'customer_phones', 'customer_addresses', 'customer_blacklist', 'customer_orders']) {
        tx.prepare(`DELETE FROM ${table}`).run();
      }
    },
  };
}

/** §5: registered after `orders` (lib/boot.ts). */
export function registerCustomersProjection(projections: ProjectionRegistry): void {
  projections.register(customersProjection());
}

function applyCustomers(tx: Database.Database, event: PosEvent): void {
  const at = event.recorded_at;
  switch (event.event_type) {
    case 'CustomerCreated': {
      const p = event.payload as CustomerCreatedPayload;
      const key = phoneKey(p.phone);
      // blacklist_open counts entries folded before the customer row (a draft order slip, test 35; C2-M8)
      tx.prepare(
        `INSERT OR IGNORE INTO customers (customer_id, name, primary_phone_key, created_at, blacklist_open)
         VALUES (?, ?, ?, ?, (SELECT COUNT(*) FROM customer_blacklist WHERE customer_id = ? AND lifted_at IS NULL))`,
      ).run(p.customer_id, p.name, key, at, p.customer_id);
      tx.prepare('INSERT OR IGNORE INTO customer_phones (phone_key, customer_id, phone, added_at) VALUES (?, ?, ?, ?)').run(key, p.customer_id, p.phone, at);
      return;
    }
    case 'CustomerNameSet': {
      const p = event.payload as CustomerNameSetPayload;
      tx.prepare('UPDATE customers SET name = ? WHERE customer_id = ?').run(p.name, p.customer_id);
      return;
    }
    case 'CustomerPhoneAdded': {
      const p = event.payload as CustomerPhoneAddedPayload;
      tx.prepare('INSERT OR IGNORE INTO customer_phones (phone_key, customer_id, phone, added_at) VALUES (?, ?, ?, ?)').run(phoneKey(p.phone), p.customer_id, p.phone, at);
      return;
    }
    case 'CustomerPhoneRemoved': {
      const p = event.payload as CustomerPhoneRemovedPayload;
      tx.prepare('DELETE FROM customer_phones WHERE phone_key = ? AND customer_id = ?').run(phoneKey(p.phone), p.customer_id);
      return;
    }
    case 'CustomerPrimaryPhoneSet': {
      const p = event.payload as CustomerPrimaryPhoneSetPayload;
      tx.prepare('UPDATE customers SET primary_phone_key = ? WHERE customer_id = ?').run(phoneKey(p.phone), p.customer_id);
      return;
    }
    case 'CustomerAddressSaved': {
      const p = event.payload as CustomerAddressSavedPayload;
      // add and replace fold the same: the row as saved, `last_used_at` = when saved (A-4)
      tx.prepare(
        `INSERT INTO customer_addresses (address_id, customer_id, label, area_id, area_name, has_landmark, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (address_id) DO UPDATE SET label = excluded.label, area_id = excluded.area_id,
           area_name = excluded.area_name, has_landmark = excluded.has_landmark, last_used_at = excluded.last_used_at`,
      ).run(p.address_id, p.customer_id, p.label, p.area_id, p.area_name, p.has_landmark ? 1 : 0, at);
      return;
    }
    case 'CustomerAddressRemoved': {
      const p = event.payload as CustomerAddressRemovedPayload;
      tx.prepare('DELETE FROM customer_addresses WHERE address_id = ? AND customer_id = ?').run(p.address_id, p.customer_id);
      return;
    }
    case 'CustomerAddressUsed': {
      const p = event.payload as CustomerAddressUsedPayload;
      tx.prepare('UPDATE customer_addresses SET last_used_at = ? WHERE address_id = ? AND customer_id = ?').run(at, p.address_id, p.customer_id);
      return;
    }
    case 'CustomerBlacklisted': {
      const p = event.payload as CustomerBlacklistedPayload;
      const inserted = tx
        .prepare(
          `INSERT OR IGNORE INTO customer_blacklist (entry_id, customer_id, reason, has_note, order_id, by_staff_id, at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(p.entry_id, p.customer_id, p.reason, p.has_note ? 1 : 0, p.order_id, event.actor_id ?? null, at).changes;
      if (inserted > 0) tx.prepare('UPDATE customers SET blacklist_open = blacklist_open + 1 WHERE customer_id = ?').run(p.customer_id);
      return;
    }
    case 'CustomerBlacklistLifted': {
      const p = event.payload as CustomerBlacklistLiftedPayload;
      // §5: blacklist_open − changes() of this fold's entry update
      const lifted = tx
        .prepare(
          `UPDATE customer_blacklist SET lift_id = ?, lifted_at = ?, lifted_by = ?
             WHERE customer_id = ? AND lifted_at IS NULL AND entry_id IN (SELECT value FROM json_each(?))`,
        )
        .run(p.lift_id, at, event.actor_id ?? null, p.customer_id, JSON.stringify(p.entry_ids)).changes;
      if (lifted > 0) tx.prepare('UPDATE customers SET blacklist_open = MAX(blacklist_open - ?, 0) WHERE customer_id = ?').run(lifted, p.customer_id);
      return;
    }
    case 'OrderCustomerLinked': {
      const p = event.payload as OrderCustomerLinkedPayload;
      tx.prepare('INSERT OR IGNORE INTO customer_orders (order_id, customer_id, linked_at) VALUES (?, ?, ?)').run(p.order_id, p.customer_id, at);
      return;
    }
    case 'CustomerArchived': {
      // L-5: the contact goes, the phone keys are free again; the id, the blacklist entries and the order links stay
      const p = event.payload as CustomerArchivedPayload;
      tx.prepare('UPDATE customers SET name = NULL, primary_phone_key = NULL, archived_at = ? WHERE customer_id = ?').run(at, p.customer_id);
      tx.prepare('DELETE FROM customer_phones WHERE customer_id = ?').run(p.customer_id);
      tx.prepare('DELETE FROM customer_addresses WHERE customer_id = ?').run(p.customer_id);
      return;
    }
    default:
      return;
  }
}
