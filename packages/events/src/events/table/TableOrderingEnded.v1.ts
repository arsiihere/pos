import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7): the "ordering" presence ends — `left` (the waiter left the order screen:
// MarkTableOrdering { on: false }), `silent` (the hub's table_locks tick: no heartbeat within the lock TTL, or the
// device's staff session ended). A send or a seat ends it too, with no event of its own: TableOpened clears it.
export const TableOrderingEndedPayload = z
  .object({
    table_id: z.string(),
    staff_id: z.string(),
    reason: z.enum(['left', 'silent']),
  })
  .strict();
export type TableOrderingEndedPayload = z.infer<typeof TableOrderingEndedPayload>;

export const TableOrderingEnded = defineEvent({ eventType: 'TableOrderingEnded', version: 1, payload: TableOrderingEndedPayload });
