import { phoneKey, type CustomerBlacklistState } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import type { CommandCtx } from '../commands/registry.js';
import { draft } from './commands/phone-commands.js';
import { contactVisibleToCaller } from './visibility.js';

// ⚠️ 13 v1.1 §3.3 (contracts exposed), §11 task 8: what 02b `SubmitOrder` and 12 may call. Every function runs inside
// the caller's command transaction (`ctx.tx`); read counts are the spec's.

export { addressDrafts, type AddressDrafts, type AddressInput } from './commands/address-commands.js';
export { blacklistDrafts, type BlacklistInput } from './commands/blacklist-commands.js';
export { writeCustomerTexts, type CustomerTextWrite } from './texts.js';
export { maskCard, type CustomerCard, type CustomerVisibility } from '@pos/domain';

export interface KnownCustomer {
  customer_id: string;
  name: string | null;
}

/** 1 read: the customer owning this phone's key, or null. */
export function customerOfPhone(ctx: Pick<CommandCtx, 'tx'>, phone: string): KnownCustomer | null {
  const row = ctx.tx.db
    .prepare('SELECT c.customer_id, c.name FROM customer_phones p JOIN customers c USING (customer_id) WHERE p.phone_key = ?')
    .get(phoneKey(phone)) as KnownCustomer | undefined;
  return row ?? null;
}

/**
 * §3.4 find-or-create at submit: 1 read, or 0 with `known` (absent = not looked up; `null` = looked up, none;
 * found = use it). New → `CustomerCreated { source: 'order' }`; found with no stored name and a typed name →
 * `CustomerNameSet { source: 'order' }` (a typed name never overwrites a stored one); always `OrderCustomerLinked`.
 * Silent: never refuses the order; a blacklisted customer is not refused here (12 G1-11).
 */
export function linkCustomerAtSubmit(
  ctx: CommandCtx,
  input: { order_id: string; phone: string; customer_name: string | null; known?: KnownCustomer | null },
): { customer_id: string; drafts: EventDraft[] } {
  const row = input.known === undefined ? customerOfPhone(ctx, input.phone) : input.known;
  const drafts: EventDraft[] = [];
  let customer_id: string;
  if (row === null) {
    customer_id = ctx.ids.next();
    drafts.push(draft(ctx, customer_id, 'CustomerCreated', { customer_id, name: input.customer_name, phone: input.phone, source: 'order', order_id: input.order_id }));
  } else {
    customer_id = row.customer_id;
    if (row.name === null && input.customer_name !== null) drafts.push(draft(ctx, customer_id, 'CustomerNameSet', { customer_id, name: input.customer_name, source: 'order' }));
  }
  drafts.push(draft(ctx, customer_id, 'OrderCustomerLinked', { customer_id, order_id: input.order_id }));
  return { customer_id, drafts };
}

/** V-3 / 12 G1-11, 1 read: blacklisted, open entries, the newest open entry's time, and the newest 5 open `{ reason, at }`. */
export function blacklistState(ctx: Pick<CommandCtx, 'tx'>, customer_id: string): CustomerBlacklistState {
  return blacklistStateOf(ctx.tx.db, customer_id);
}

/** `blacklistState` on a plain connection (13's queries read on the read connection). */
export function blacklistStateOf(db: Database.Database, customer_id: string): CustomerBlacklistState {
  const rows = db
    .prepare(
      `SELECT reason, at, COUNT(*) OVER () AS open_entries FROM customer_blacklist
        WHERE customer_id = ? AND lifted_at IS NULL ORDER BY at DESC, entry_id DESC LIMIT 5`,
    )
    .all(customer_id) as Array<{ reason: string; at: number; open_entries: number }>;
  return {
    blacklisted: rows.length > 0,
    open_entries: rows[0]?.open_entries ?? 0,
    last_at: rows[0]?.at ?? null,
    entries: rows.map((r) => ({ reason: r.reason, at: r.at })),
  };
}

/**
 * ⚠️ 12 v1.5 R-8 (step-8 review F-4): `blacklistState` as one batch read — which of these customers have an open
 * entry. 1 statement for any number of ids (12's DispatchTrip, came-back COD keys).
 */
export function blacklistedAmong(ctx: Pick<CommandCtx, 'tx'>, customer_ids: readonly string[]): Set<string> {
  if (customer_ids.length === 0) return new Set();
  const rows = ctx.tx.db
    .prepare('SELECT DISTINCT customer_id FROM customer_blacklist WHERE lifted_at IS NULL AND customer_id IN (SELECT value FROM json_each(?))')
    .pluck()
    .all(JSON.stringify([...new Set(customer_ids)])) as string[];
  return new Set(rows);
}

export interface SavedAddress {
  address_id: string;
  customer_id: string;
  label: 'home' | 'office' | 'other';
  area_id: string | null;
  area_name: string | null;
  address_text: string;
  landmark: string | null;
  last_used_at: number;
}

/** 1 read: this customer's saved address with its text from `customer_texts` (for 12 to copy onto the order), or null. */
export function savedAddress(ctx: Pick<CommandCtx, 'tx'>, customer_id: string, address_id: string): SavedAddress | null {
  const row = ctx.tx.db
    .prepare(
      `SELECT a.address_id, a.customer_id, a.label, a.area_id, a.area_name, a.last_used_at,
              (SELECT text FROM customer_texts WHERE subject_id = a.address_id AND field = 'address_text') AS address_text,
              (SELECT text FROM customer_texts WHERE subject_id = a.address_id AND field = 'landmark') AS landmark
         FROM customer_addresses a WHERE a.address_id = ? AND a.customer_id = ?`,
    )
    .get(address_id, customer_id) as (Omit<SavedAddress, 'address_text'> & { address_text: string | null }) | undefined;
  if (row === undefined) return null;
  return { ...row, address_text: row.address_text ?? '' };
}

/** V-1 at `branch` (0 reads). Below `branch` the typed-phone rule never makes saved addresses visible (§3.3). */
export function contactVisible(ctx: Pick<CommandCtx, 'directory' | 'actor'>): boolean {
  return contactVisibleToCaller(ctx);
}

/** A-4, 0 reads: 12's dispatch moves the address to the top of the list. */
export function addressUsedDrafts(ctx: CommandCtx, customer_id: string, address_id: string, order_id: string): EventDraft[] {
  return [draft(ctx, customer_id, 'CustomerAddressUsed', { customer_id, address_id, order_id })];
}
