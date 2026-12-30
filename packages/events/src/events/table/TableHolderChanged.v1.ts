import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 02a §6.19 (table stream, T7: no session ids).
export const TableHolderChangedPayload = z
  .object({
    table_id: z.string(),
    seating_id: z.string(),
    from_staff_id: z.string(),
    to_staff_id: z.string(),
    // 02q H-2: 'claimed' = someone took a table a guest's order had opened (from_staff_id 'unclaimed')
    reason: z.enum(['take_over', 'handover', 'force_move', 'claimed']),
    by_staff_id: z.string(),
    alert_id: z.string().optional(),
    note: z.string().optional(),
  })
  .strict();
export type TableHolderChangedPayload = z.infer<typeof TableHolderChangedPayload>;

export const TableHolderChanged = defineEvent({ eventType: 'TableHolderChanged', version: 1, payload: TableHolderChangedPayload });
