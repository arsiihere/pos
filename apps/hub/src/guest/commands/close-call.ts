import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/index.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { guestCallKind } from '../kinds.js';

/** 02q §6.4 `CloseGuestCall` (B-1): "Done". Said by somebody else already, or over: `{ done: false }`. */
export function registerCloseGuestCall(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'CloseGuestCall',
      payloadSchema: z.object({ alert_id: z.string().min(1).max(64) }).strict(),
      sessionKind: 'device',
      permission: 'take-order',
      handle(ctx, { alert_id }) {
        const state = ctx.tx.db.prepare('SELECT state FROM alerts WHERE alert_id = ? AND kind = ?').pluck().get(alert_id, guestCallKind.kind) as string | undefined;
        if (state === undefined) throw new DomainError('ALERT_NOT_FOUND', { alert_id });
        return state === 'open' ? { events: alerts.close(ctx, alert_id, 'done'), result: { done: true } } : { events: [], result: { done: false } };
      },
    }),
  );
}
