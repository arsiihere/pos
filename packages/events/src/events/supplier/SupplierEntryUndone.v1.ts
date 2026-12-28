import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierEntryId, SupplierId } from './parts.js';

// 14 v0.3 P-30: an entry taken back. `shift_id` = the open shift whose drawer was put right with it; null = only the supplier's page changed.
export const SupplierEntryUndonePayload = z.object({
  entry_id: SupplierEntryId,
  supplier_id: SupplierId,
  undone_entry_id: SupplierEntryId,
  shift_id: z.string().min(1).nullable(),
}).strict();
export type SupplierEntryUndonePayload = z.infer<typeof SupplierEntryUndonePayload>;

export const SupplierEntryUndone = defineEvent({ eventType: 'SupplierEntryUndone', version: 1, payload: SupplierEntryUndonePayload });
