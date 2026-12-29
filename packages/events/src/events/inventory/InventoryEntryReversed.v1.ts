import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { InventoryBusinessDate, InventoryId } from './parts.js';

// 08 v1.4 Part D §5.3, S19: appended to the REVERSED event's stream. ⚠️ Changed by 08d v1.0.1 (Dp-2): no
// replacement_event_id (event ids are minted at append); the replacement's own replaces_event_id is the link.
// .strict(): a payload carrying replacement_event_id is refused (test 33).
export const InventoryEntryReversedPayload = z
  .object({
    reversed_event_id: InventoryId,
    reversed_event_type: z.enum(['GoodsReceived', 'StockTransferReceived', 'WasteRecorded']),
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    note: z.string().min(1).max(200),
    replaced: z.literal(true).optional(), // ⚠️ 14 v0.3 I-1 (P-10): a correction; its replacement makes the one line
  })
  .strict();
export type InventoryEntryReversedPayload = z.infer<typeof InventoryEntryReversedPayload>;

export const InventoryEntryReversed = defineEvent({ eventType: 'InventoryEntryReversed', version: 1, payload: InventoryEntryReversedPayload });
