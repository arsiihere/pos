// 05 §6.20: the petty-cash event of an entry, and who a request went to. Used by petty-cash.ts and by the supplier
// payments of 14 (row M-1).
import { PETTY_KINDS } from '@pos/domain';
import {
  draftOf,
  PettyCashAdvanced,
  PettyCashAdvancedPayload,
  PettyCashDropped,
  PettyCashDroppedPayload,
  PettyCashIn,
  PettyCashInPayload,
  PettyCashOut,
  PettyCashOutPayload,
  type EventDraft,
} from '@pos/events';
import type { CommandCtx } from '../../commands/registry.js';

export interface PettyEntry {
  entry_id: string;
  kind: (typeof PETTY_KINDS)[number];
  shift_id: string;
  amount_minor: number;
  /** null on a drop (DB-9) */
  category_id: string | null;
  has_paid_to: boolean;
  advance_staff_id: string | null;
  has_note: boolean;
  /** DB-9: a drop's bag number or null; absent on every other kind */
  bag_no?: string | null | undefined;
  /** ⚠️ 14 v0.3 (row M-1): a supplier's payment or money back, and the entry it takes back (P-30) */
  supplier_id?: string | undefined;
  reverses_entry_id?: string | undefined;
}

/** The petty-cash event of `kind` on the shift's stream. */
export function pettyDraft(
  ctx: CommandCtx,
  e: PettyEntry,
  who: { requester: string; approver: string | null; alert_id: string | null },
): EventDraft {
  const payload = {
    entry_id: e.entry_id,
    shift_id: e.shift_id,
    amount_minor: e.amount_minor,
    category_id: e.category_id,
    has_paid_to: e.has_paid_to,
    advance_staff_id: e.advance_staff_id,
    has_note: e.has_note,
    requester_staff_id: who.requester,
    approver_staff_id: who.approver,
    alert_id: who.alert_id,
    ...(e.supplier_id === undefined ? {} : { supplier_id: e.supplier_id }),
    ...(e.reverses_entry_id === undefined ? {} : { reverses_entry_id: e.reverses_entry_id }),
  };
  const envelope = {
    stream_type: 'shift' as const,
    stream_id: e.shift_id,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
  if (e.kind === 'drop') {
    // ⚠️ 05 v1.0.41 DB-9
    return draftOf(PettyCashDropped, {
      ...envelope,
      payload: PettyCashDroppedPayload.parse({
        entry_id: e.entry_id,
        shift_id: e.shift_id,
        amount_minor: e.amount_minor,
        bag_no: e.bag_no ?? null,
        has_note: e.has_note,
        requester_staff_id: who.requester,
        approver_staff_id: who.approver,
        alert_id: who.alert_id,
      }),
    });
  }
  switch (e.kind) {
    case 'advance':
      return draftOf(PettyCashAdvanced, {
        ...envelope,
        payload: PettyCashAdvancedPayload.parse(payload),
      });
    case 'out':
      return draftOf(PettyCashOut, {
        ...envelope,
        payload: PettyCashOutPayload.parse(payload),
      });
    case 'in':
      return draftOf(PettyCashIn, {
        ...envelope,
        payload: PettyCashInPayload.parse(payload),
      });
  }
}

/** ⚠️ 05 v1.0.48 QB-7: the display names of a raise's step-0 answerer rows (its AttemptSent), in recipient order. */
export function sentTo(ctx: CommandCtx, events: readonly EventDraft[]): string[] {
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
