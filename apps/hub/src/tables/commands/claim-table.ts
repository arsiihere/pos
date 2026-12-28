import { DomainError, UNCLAIMED_HOLDER } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { claimDraft, mayClaim } from '../claim.js';
import { seatingOf } from '../reads.js';

// 02q §3.5 H-2, §6.4 ClaimTable: "I'll take it" on a table that a guest's order opened. The first one wins. 1 statement.
export const ClaimTablePayload = z.object({ table_id: z.string().min(1), seating_id: z.string().min(1) }).strict();
type ClaimTablePayload = z.infer<typeof ClaimTablePayload>;

function claimTable(ctx: CommandCtx, { table_id, seating_id }: ClaimTablePayload): { events: EventDraft[]; result: { holder_staff_id: string } } {
  const seating = seatingOf(ctx.tx.db, table_id);
  if (seating === null || seating.seating_id !== seating_id) throw new DomainError('TABLE_SEATING_CHANGED', { table_id, seating_id });
  if (seating.holder_staff_id !== UNCLAIMED_HOLDER) {
    const staff_id = seating.holder_staff_id;
    throw new DomainError('TABLE_ALREADY_CLAIMED', { table_id, staff_id, name: ctx.directory.get(staff_id)?.display_name ?? null });
  }
  const actor = ctx.actor.staffId;
  if (actor === null || !mayClaim(ctx.directory, actor, seating.primary_table_id)) {
    throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', table_ids: [table_id] });
  }
  return { events: [claimDraft(ctx, seating, actor)], result: { holder_staff_id: actor } };
}

export function registerClaimTable(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'ClaimTable',
      payloadSchema: ClaimTablePayload,
      sessionKind: 'device',
      permission: 'take-order',
      handle: (ctx, payload) => claimTable(ctx, payload),
    }),
  );
}
