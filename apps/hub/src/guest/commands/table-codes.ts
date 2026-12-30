import { DomainError } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

// 02q §6.4 (Q-6): the random code on a table's card, stored as an event so that a restore brings it back.
// `EnsureTableQrCodes` makes the missing ones (the cards page asks before it prints); `SetTableQrCode` replaces one: the
// old card is dead at once (R12-4), phones already in stay. Admin, like every other command under manage-devices.

const CODE_LENGTH = 12;
const Id = z.string().min(1).max(64);

function codeDraft(ctx: CommandCtx, table_id: string): { code: string; draft: EventDraft } {
  const code = ctx.secrets.crockford(CODE_LENGTH);
  return {
    code,
    draft: {
      stream_type: 'table',
      stream_id: table_id,
      event_type: 'TableQrCodeSet',
      schema_version: 1,
      payload: { table_id, code, by_staff_id: ctx.actor.staffId },
      occurred_at: ctx.clock.branchNow(),
      actor_id: ctx.actor.staffId,
      device_id: ctx.actor.deviceId,
    },
  };
}

function requireTables(table_ids: readonly string[]): void {
  const known = new Set((branchConfig()?.floors ?? []).flatMap((f) => f.tables.map((t) => t.table_id)));
  const missing = table_ids.find((id) => !known.has(id));
  if (missing !== undefined) throw new DomainError('TABLE_NOT_FOUND', { table_id: missing });
}

export function registerTableCodeCommands(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'EnsureTableQrCodes',
      payloadSchema: z.object({ table_ids: z.array(Id).min(1).max(500) }).strict(),
      sessionKind: 'admin',
      permission: 'manage-devices',
      handle(ctx, { table_ids }) {
        requireTables(table_ids);
        const have = new Set(ctx.tx.db.prepare('SELECT table_id FROM table_qr_codes WHERE table_id IN (SELECT value FROM json_each(?))').pluck().all(JSON.stringify(table_ids)) as string[]);
        const made = [...new Set(table_ids)].filter((id) => !have.has(id));
        return { events: made.map((id) => codeDraft(ctx, id).draft), result: { made: made.length } };
      },
    }),
  );
  commandRegistry(app).register(
    defineCommand({
      commandType: 'SetTableQrCode',
      payloadSchema: z.object({ table_id: Id }).strict(),
      sessionKind: 'admin',
      permission: 'manage-devices',
      handle(ctx, { table_id }) {
        requireTables([table_id]);
        const { code, draft } = codeDraft(ctx, table_id);
        return { events: [draft], result: { code } };
      },
    }),
  );
}
