import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierEntryId, SupplierId } from './parts.js';

// 14 v0.3 P-21: a bill stands on the Cash desk, or no longer.
export const SupplierBillMarkedPayload = z.object({ supplier_id: SupplierId, bill_id: SupplierEntryId, to_pay: z.boolean() }).strict();
export type SupplierBillMarkedPayload = z.infer<typeof SupplierBillMarkedPayload>;

export const SupplierBillMarked = defineEvent({ eventType: 'SupplierBillMarked', version: 1, payload: SupplierBillMarkedPayload });
