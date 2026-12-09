import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7, lead ruling 9 Dec): a light "ordering" presence on a FREE table — a waiter has the
// order screen open there before the first send (nothing to do with seats: DN-6, guests are set at the first send).
// Appended by MarkTableOrdering { on: true } on open and on each heartbeat (the lock's Touch period); the envelope's
// device_id is the waiter's device. Table stream, T7: no session ids.
export const TableOrderingStartedPayload = z
  .object({
    table_id: z.string(),
    staff_id: z.string(),
  })
  .strict();
export type TableOrderingStartedPayload = z.infer<typeof TableOrderingStartedPayload>;

export const TableOrderingStarted = defineEvent({ eventType: 'TableOrderingStarted', version: 1, payload: TableOrderingStartedPayload });
