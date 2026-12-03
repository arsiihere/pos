import { DomainError } from '@pos/domain';
import type { AlertDisplay, AlertTarget, EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/index.js';
import { alertTxCache } from '../../alerts/targets.js';
import type { CommandCtx } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { tableLabel } from '../../kds/details.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { callWaiterKind } from '../call-waiter-kind.js';
import { checkTakeOrderScope, currentSeating } from './bill-clean.js';

// 02a §3.13, §6.14 CallWaiter: kind `call_waiter` to `W ∪ {holder}` minus the caller (skip_requester, D-3).
// Not queueable (§8 Offline, P-1f): the route ignores X-Queued-At (ctx.queuedAt null). No lock (D39).

export const CallWaiterPayload = z.object({
  table_id: z.string().min(1),
  seating_id: z.string().min(1),
  chip: z.enum(['water', 'clear', 'come', 'other']).optional(),
});
type CallWaiterPayload = z.infer<typeof CallWaiterPayload>;

type CallWaiterResult = { alert_id: string; repeated: true } | { alert_id: string; repeated: false; recipients: number };

/** §3.12 lock-safe label: the primary table's config name; its id when archived (absent from the config, §3.14). */
function tableCode(table_id: string): string {
  for (const floor of branchConfig()?.floors ?? []) {
    const table = floor.tables.find((t) => t.table_id === table_id);
    if (table !== undefined) return table.name;
  }
  return table_id;
}

// §6 Common rules: seating checks; NEEDS_CLEANING → 409 (§9); scope last (C8); then the raise.
function callWaiter(ctx: CommandCtx, payload: CallWaiterPayload): { events: EventDraft[]; result: CallWaiterResult } {
  const seating = currentSeating(ctx, payload);
  if (seating.state === 'NEEDS_CLEANING') throw new DomainError('TABLE_NEEDS_CLEANING', { table_id: payload.table_id });
  checkTakeOrderScope(ctx, payload.table_id, seating.holder_staff_id);

  // 02a v1.1.6 §6.14 (Q-12): the caller's display name (in-memory directory, 0 statements; lock-safe, 01d §3.12).
  // The chip stays in `values` only, never in the display.
  const display: AlertDisplay = {
    kind_label_key: callWaiterKind.labels.lock,
    table_code: tableCode(seating.primary_table_id),
    requester_name: ctx.actor.staffId === null ? null : (ctx.directory.get(ctx.actor.staffId)?.display_name ?? null),
  };
  // ⚠️ 02a v1.1.13 TQ1-4 (D1-11): + table_label, the seating's tables primary first ("T7 + T1"; memory)
  const label = [seating.primary_table_id, ...seating.table_ids.filter((t) => t !== seating.primary_table_id)].map((t) => tableLabel(tableCode(t))).join(' + ');
  const dedupe_key = `call_waiter:${seating.seating_id}`;
  const raiseTo = (target: AlertTarget) =>
    alerts.raise(ctx, {
      kind: callWaiterKind.kind,
      subject: { stream_type: 'table', stream_id: seating.primary_table_id },
      target,
      values: {
        table_id: payload.table_id,
        seating_id: seating.seating_id,
        ...(payload.chip === undefined ? {} : { chip: payload.chip }),
        table_label: label,
      },
      display,
      dedupe_key,
      requester_staff_id: ctx.actor.staffId,
    });
  // §3.13: n = the step-0 recipients of the AttemptSent draft raise returns (0 → "Nobody else is working")
  const stepOf = (r: ReturnType<typeof raiseTo>): { recipients: unknown[]; routes: Array<{ staff_id?: string | null }> } => {
    const sent = r.events.find((e) => e.event_type === 'AttemptSent');
    const p = sent?.payload as { recipients?: unknown; routes?: unknown } | undefined;
    // a fresh raise always drafts step 0 as AttemptSent (the kind has no escalation step); anything else is a bug (500)
    if (!Array.isArray(p?.recipients)) throw new Error(`CallWaiter: raise returned no step-0 AttemptSent draft for alert ${r.alert_id}`);
    return { recipients: p.recipients, routes: Array.isArray(p.routes) ? (p.routes as Array<{ staff_id?: string | null }>) : [] };
  };
  const team = { kind: 'table_team', table_id: payload.table_id, depth: 'direct' } as const;
  let raised = raiseTo(team);
  if (raised.deduped) return { events: [], result: { alert_id: raised.alert_id, repeated: true } };
  let recipients = stepOf(raised).recipients.length;
  // ⚠️ 02a v1.1.13 TQ1-5 (D1-41): nobody of the table's team → any PRESENT take-order holder (any team: a staff member
  // the step reaches, i.e. with a route), then the managers present. raise writes nothing (01d §4.2): the dropped
  // raise's drafts are not appended and its key leaves the transaction's map (it names drafts raise returned in this
  // transaction, 01d §4.2). Nobody present at all → the table-team raise as before (recipients 0, "Nobody else is working").
  if (recipients === 0) {
    const drop = (): void => void alertTxCache(ctx.tx).keys.delete(`${callWaiterKind.kind}\u0000${dedupe_key}`);
    let found = false;
    for (const next of [{ kind: 'permission', permission: 'take-order' }, { kind: 'managers' }] as const) {
      drop();
      raised = raiseTo(next);
      const reached = new Set(stepOf(raised).routes.map((r) => r.staff_id).filter((id): id is string => typeof id === 'string'));
      if (reached.size > 0) {
        recipients = reached.size;
        found = true;
        break;
      }
    }
    if (!found) {
      drop();
      raised = raiseTo(team);
      recipients = 0;
    }
  }
  return { events: raised.events, result: { alert_id: raised.alert_id, repeated: false, recipients } };
}

export const callWaiterCommand = defineCommand({
  commandType: 'CallWaiter',
  payloadSchema: CallWaiterPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle: (ctx, payload) => callWaiter(ctx, payload),
});

export function registerCallWaiter(app: FastifyInstance): void {
  commandRegistry(app).register(callWaiterCommand);
}
