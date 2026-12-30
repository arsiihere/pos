import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierMinor } from '../supplier/parts.js';

// 15 v0.3 O-31 (stream 'purchase', stream_id = join_id): petty cash said to have paid deliveries. No money moves. The
// entry's spent amount and its day are here because 14's projection reads no `petty_cash` row (§5).
export const PettyCashJoinedPayload = z
  .object({
    join_id: SupplierEntryId,
    entry_id: z.string().min(1).max(64),
    /** the shift's business date; a settled advance: the day it was given */
    entry_date: SupplierDate,
    spent_minor: SupplierMinor,
    parts: z.array(z.object({ bill_id: SupplierEntryId, amount_minor: SupplierMinor }).strict()).max(20),
    /** "The rest is not goods": what was left at that moment; 0 = not said */
    rest_other_minor: z.number().int().min(0).max(1_000_000_000_000),
  })
  .strict();
export type PettyCashJoinedPayload = z.infer<typeof PettyCashJoinedPayload>;

export const PettyCashJoined = defineEvent({ eventType: 'PettyCashJoined', version: 1, payload: PettyCashJoinedPayload });
