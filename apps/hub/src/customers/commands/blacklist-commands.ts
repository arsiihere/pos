import { DomainError } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CommandCtx, CommandDef } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { writeCustomerTexts, type CustomerTextWrite } from '../texts.js';
import { customerOrThrow, draft, Ulid } from './phone-commands.js';

// ⚠️ 13 v1.1 §3.6 (B-1 – B-4), §6.1 #9 – #10, §3.3 export `blacklistDrafts` (§11 task 7). `blacklist-customer` is
// listed-only (05a L-1): the directory refuses it on an `everyone` device. Notes live only in `customer_texts`
// (`entry_note`, `lift_note`); events carry `has_note`. Audit rows come from `audit-map.ts`.

export const BLACKLIST_REASONS = ['refused', 'not_found', 'wrong_address', 'fake_order', 'other'] as const;
export type BlacklistReason = (typeof BLACKLIST_REASONS)[number];
const Note = z.string().trim().min(1).max(200);

const BlacklistPayload = z
  .object({ customer_id: Ulid, entry_id: Ulid, reason: z.enum(BLACKLIST_REASONS), note: Note.optional(), order_id: z.string().min(1).max(64).optional() })
  .strict()
  .refine((p) => p.reason !== 'other' || p.note !== undefined, { path: ['note'], message: "a note is required when the reason is 'other'" });

export interface BlacklistInput {
  customer_id: string;
  entry_id: string;
  reason: BlacklistReason;
  note: string | null;
  order_id: string | null;
  /** ⚠️ 12 v1.5 (13 v1.2 DR-16): the request whose answer applies the entry (01d apply rule) */
  alert_id?: string;
}

/**
 * §3.3 `blacklistDrafts`: ≤ 2 statements. B-1: `other` needs a note; same `entry_id` on this customer → `changed:
 * false`, on another → 409; `order_id` not linked to this customer → 422; an open entry for this order → `changed:
 * false` (B-3). The caller has checked `blacklist-customer` and writes `texts`.
 */
export function blacklistDrafts(ctx: CommandCtx, b: BlacklistInput): { drafts: EventDraft[]; texts: CustomerTextWrite[]; changed: boolean } {
  // ⚠️ 13 v1.2 B-1 (12 v1.5 step-8 review F-1): a 12 blacklist_request answer (alert_id + order_id) keeps its `other`
  // note on the delivery (owner 12-Q48), so only a direct #9 needs the note here
  if (b.reason === 'other' && b.note === null && (b.alert_id === undefined || b.order_id === null)) throw new DomainError('VALIDATION_FAILED', { path: 'note' });
  const none = { drafts: [], texts: [], changed: false };
  const owner = ctx.tx.db.prepare('SELECT customer_id FROM customer_blacklist WHERE entry_id = ?').pluck().get(b.entry_id) as string | undefined;
  if (owner === b.customer_id) return none;
  if (owner !== undefined) throw new DomainError('CUSTOMER_BLACKLIST_ENTRY_EXISTS', { entry_id: b.entry_id });
  if (b.order_id !== null) {
    const o = ctx.tx.db
      .prepare(
        `SELECT (SELECT customer_id FROM customer_orders WHERE order_id = ?) AS linked,
                EXISTS (SELECT 1 FROM customer_blacklist WHERE customer_id = ? AND order_id = ? AND lifted_at IS NULL) AS open`,
      )
      .get(b.order_id, b.customer_id, b.order_id) as { linked: string | null; open: number };
    if (o.linked !== b.customer_id) throw new DomainError('CUSTOMER_ORDER_MISMATCH', { order_id: b.order_id });
    if (o.open === 1) return none;
  }
  const drafts = [draft(ctx, b.customer_id, 'CustomerBlacklisted', { customer_id: b.customer_id, entry_id: b.entry_id, reason: b.reason, has_note: b.note !== null, order_id: b.order_id, ...(b.alert_id === undefined ? {} : { alert_id: b.alert_id }) })];
  const texts: CustomerTextWrite[] = b.note === null ? [] : [{ subject_id: b.entry_id, field: 'entry_note', text: b.note }];
  return { drafts, texts, changed: true };
}

// #9 BlacklistCustomer --------------------------------------------------------------------------------------------
export const blacklistCustomerCommand = defineCommand({
  commandType: 'BlacklistCustomer',
  payloadSchema: BlacklistPayload,
  sessionKind: 'device',
  permission: 'blacklist-customer',
  hashOmit: ['note'],
  handle(ctx, p) {
    const c = customerOrThrow(ctx, p.customer_id);
    const r = blacklistDrafts(ctx, { customer_id: p.customer_id, entry_id: p.entry_id, reason: p.reason, note: p.note ?? null, order_id: p.order_id ?? null });
    writeCustomerTexts(ctx, r.texts);
    return { events: r.drafts, result: { changed: r.changed, open_entries: c.blacklist_open + (r.changed ? 1 : 0) } };
  },
});

// #10 LiftCustomerBlacklist ---------------------------------------------------------------------------------------
export const liftCustomerBlacklistCommand = defineCommand({
  commandType: 'LiftCustomerBlacklist',
  payloadSchema: z.object({ customer_id: Ulid, lift_id: Ulid, note: Note }).strict(),
  sessionKind: 'device',
  permission: 'blacklist-customer',
  hashOmit: ['note'],
  handle(ctx, p) {
    // 1 statement: the customer, its open entries, and any entry already lifted by this `lift_id`
    const rows = ctx.tx.db
      .prepare(
        `SELECT c.archived_at, b.entry_id, b.lift_id
           FROM customers c
           LEFT JOIN customer_blacklist b ON b.customer_id = c.customer_id AND (b.lifted_at IS NULL OR b.lift_id = ?)
          WHERE c.customer_id = ?
          ORDER BY b.at, b.entry_id`,
      )
      .all(p.lift_id, p.customer_id) as Array<{ archived_at: number | null; entry_id: string | null; lift_id: string | null }>;
    if (rows.length === 0) throw new DomainError('CUSTOMER_NOT_FOUND', { customer_id: p.customer_id });
    if (rows[0]!.archived_at !== null) throw new DomainError('CUSTOMER_ARCHIVED', { customer_id: p.customer_id });
    const open = rows.filter((r) => r.entry_id !== null && r.lift_id === null).map((r) => r.entry_id!);
    if (rows.some((r) => r.lift_id === p.lift_id) || open.length === 0) return { events: [], result: { changed: false, lifted: 0 } };
    writeCustomerTexts(ctx, [{ subject_id: p.lift_id, field: 'lift_note', text: p.note }]);
    const events = [draft(ctx, p.customer_id, 'CustomerBlacklistLifted', { customer_id: p.customer_id, lift_id: p.lift_id, entry_ids: open, has_note: true })];
    return { events, result: { changed: true, lifted: open.length } };
  },
});

export const blacklistCommands: CommandDef[] = [blacklistCustomerCommand, liftCustomerBlacklistCommand] as unknown as CommandDef[];

export function registerCustomerBlacklistCommands(app: FastifyInstance): void {
  const registry = commandRegistry(app);
  for (const def of blacklistCommands) registry.register(def);
}
