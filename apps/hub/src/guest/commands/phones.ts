import { DomainError } from '@pos/domain';
import type { GuestOrdersPausedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { seatingOf } from '../../tables/reads.js';
import { pausedAt } from '../visits.js';

const Id = z.string().min(1).max(64);

/** 02q §6.4: what an order taker may do about the phones at a table (V-11, V-12). */
export function registerPhoneCommands(app: FastifyInstance, o: { removed(visit_id: string): void }): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'RemoveGuestPhone',
      payloadSchema: z.object({ visit_id: Id, member_id: Id }).strict(),
      sessionKind: 'device',
      permission: 'take-order',
      handle(ctx, { visit_id, member_id }) {
        // its waiting order stays: the others at the table have seen it go
        const { changes } = ctx.tx.db.prepare('UPDATE qr_members SET removed_at = ? WHERE member_id = ? AND visit_id = ? AND removed_at IS NULL AND left_at IS NULL').run(ctx.clock.branchNow(), member_id, visit_id);
        if (changes > 0) ctx.tx.onCommit(() => o.removed(visit_id));
        return { events: [], result: { removed: changes > 0 } };
      },
    }),
  );
  commandRegistry(app).register(
    defineCommand({
      commandType: 'PauseGuestOrders',
      payloadSchema: z.object({ table_id: Id, paused: z.boolean() }).strict(),
      sessionKind: 'device',
      permission: 'take-order',
      handle(ctx, { table_id, paused }) {
        const { db } = ctx.tx;
        if (!(branchConfig()?.floors.some((f) => f.tables.some((t) => t.table_id === table_id)) ?? false)) throw new DomainError('TABLE_NOT_FOUND', { table_id });
        if (pausedAt(db, table_id) === paused) return { events: [], result: { paused } };
        const seating = seatingOf(db, table_id);
        const at = seating?.primary_table_id ?? table_id;
        const by_staff_id = ctx.actor.staffId!;
        if (paused) db.prepare('INSERT INTO qr_pauses (table_id, by_staff_id, paused_at) VALUES (?, ?, ?)').run(at, by_staff_id, ctx.clock.branchNow());
        // joined tables are paused when one of them is, so all of them are allowed together
        else db.prepare('DELETE FROM qr_pauses WHERE table_id IN (SELECT value FROM json_each(?))').run(JSON.stringify(seating?.table_ids ?? [table_id]));
        const payload: GuestOrdersPausedPayload = { table_id: at, paused, by_staff_id };
        return {
          events: [{ stream_type: 'table', stream_id: at, event_type: 'GuestOrdersPaused', schema_version: 1, payload, occurred_at: ctx.clock.branchNow(), actor_id: by_staff_id, device_id: ctx.actor.deviceId }],
          result: { paused },
        };
      },
    }),
  );
}
