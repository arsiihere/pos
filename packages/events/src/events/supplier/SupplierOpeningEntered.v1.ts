import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor } from './parts.js';

// 14 v0.3 P-13: what was owed, bill by bill, or money they already had of ours, when the page began. `date` = the entry's own day (P-14).
export const SupplierOpeningEnteredPayload = z.object({
  entry_id: SupplierEntryId,
  supplier_id: SupplierId,
  date: SupplierDate,
  bills: z.array(z.object({ bill_id: SupplierEntryId, date: SupplierDate, amount_minor: SupplierMinor }).strict()).max(30),
  advance_minor: SupplierMinor.nullable(),
}).strict();
export type SupplierOpeningEnteredPayload = z.infer<typeof SupplierOpeningEnteredPayload>;

export const SupplierOpeningEntered = defineEvent({ eventType: 'SupplierOpeningEntered', version: 1, payload: SupplierOpeningEnteredPayload });
