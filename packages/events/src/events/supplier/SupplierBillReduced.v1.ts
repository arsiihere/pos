import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor, SupplierReduceReason } from './parts.js';

// 14 v0.3 P-16: a bill is lowered; money only, no stock moves.
export const SupplierBillReducedPayload = z.object({
  entry_id: SupplierEntryId,
  supplier_id: SupplierId,
  bill_id: SupplierEntryId,
  amount_minor: SupplierMinor,
  reason: SupplierReduceReason,
  date: SupplierDate,
}).strict();
export type SupplierBillReducedPayload = z.infer<typeof SupplierBillReducedPayload>;

export const SupplierBillReduced = defineEvent({ eventType: 'SupplierBillReduced', version: 1, payload: SupplierBillReducedPayload });
