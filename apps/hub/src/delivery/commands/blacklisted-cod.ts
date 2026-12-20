// ⚠️ 12 v1.4 §6.1 #7 `RequestBlacklistedCod`, §6.2 (§11 task 8c, test 24): the counter asks a manager for one cash-on-
// delivery order for a blacklisted customer. `take-order`. Unknown customer → 404 CUSTOMER_NOT_FOUND; not blacklisted
// → `{ needed: false }`; an open request for this customer and requester (dedupe `blacklisted_cod:<customer>:<staff>`)
// → 409 DELIVERY_PERMIT_PENDING. Else 01d raises `blacklisted_cod` (subject customer, answered by `blacklist-customer`
// holders on listed devices, row D-1): values `{ customer_id, requester_id }`, details = masked name, open entries,
// newest reason code — no phone, no full name. The approval (`BlacklistedCodApproved`) is the one-use permit the
// delivery submit consumes (§3.3 "blacklist"). Statements: blacklist 1, name 1 + 01d's raise.
import { DomainError, maskName } from '@pos/domain';
import type { AlertDetails, AlertDisplay, EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { blacklistState } from '../../customers/exports.js';
import type { BlacklistedCodDetails, BlacklistedCodValues } from '../kinds.js';

export const RequestBlacklistedCodPayload = z.object({ customer_id: z.string().min(1).max(64) }).strict();

type Result = { needed: false } | { pending: { alert_id: string; sent_to: string[] } };

/** The display names of the step-0 answerers, from the raise's own AttemptSent (0 statements; 05's petty-cash shape). */
function sentTo(ctx: CommandCtx, events: readonly EventDraft[]): string[] {
  const names: string[] = [];
  for (const e of events) {
    if (e.event_type !== 'AttemptSent') continue;
    for (const r of (e.payload as { recipients: Array<{ staff_id: string | null; set: string }> }).recipients) {
      if (r.set !== 'answerer' || r.staff_id === null) continue;
      const name = ctx.directory.get(r.staff_id)?.display_name;
      if (name !== undefined && !names.includes(name)) names.push(name);
    }
  }
  return names;
}

export const RequestBlacklistedCod = defineCommand({
  commandType: 'RequestBlacklistedCod',
  payloadSchema: RequestBlacklistedCodPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle(ctx, p): { events: EventDraft[]; result: Result } {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-order', grant: 'not_granted' });
    const name = ctx.tx.db.prepare('SELECT name FROM customers WHERE customer_id = ? AND archived_at IS NULL').get(p.customer_id) as { name: string | null } | undefined; // 1
    if (name === undefined) throw new DomainError('CUSTOMER_NOT_FOUND', { customer_id: p.customer_id });
    const bl = blacklistState(ctx, p.customer_id); // 1
    if (!bl.blacklisted) return { events: [], result: { needed: false } };
    const values: BlacklistedCodValues = { customer_id: p.customer_id, requester_id: staff_id };
    const details: BlacklistedCodDetails = {
      ...(name.name === null ? {} : { identifier: maskName(name.name)! }),
      quantity: bl.open_entries,
      ...(bl.entries[0] === undefined ? {} : { reason: bl.entries[0].reason }),
      // ⚠️ 12 v1.5 DR-13 (01d v1.3.45, AlertRaised v11): the newest 2 open entries, newest first (0 extra statements)
      entries: bl.entries.slice(0, 2).map((e) => ({ reason: e.reason, at: e.at })),
    };
    const display: AlertDisplay = { kind_label_key: 'alert.blacklisted_cod.lock', table_code: null, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
    const raised = alerts.raise(ctx, {
      kind: 'blacklisted_cod',
      subject: { stream_type: 'customer', stream_id: p.customer_id },
      target: { kind: 'answerers' },
      values,
      details: details as AlertDetails,
      display,
      dedupe_key: `blacklisted_cod:${p.customer_id}:${staff_id}`,
      requester_staff_id: staff_id,
      request: {},
    });
    if (raised.deduped) throw new DomainError('DELIVERY_PERMIT_PENDING', { alert_id: raised.alert_id });
    return { events: raised.events, result: { pending: { alert_id: raised.alert_id, sent_to: sentTo(ctx, raised.events) } } };
  },
});

export function registerBlacklistedCodCommand(app: FastifyInstance): void {
  commandRegistry(app).register(RequestBlacklistedCod);
}
