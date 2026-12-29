import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor } from './parts.js';

// 14 v0.3 P-15: a typed bill; its entry id is the bill's id.
export const SupplierBillAddedPayload = z.object({ entry_id: SupplierEntryId, supplier_id: SupplierId, date: SupplierDate, amount_minor: SupplierMinor }).strict();
export type SupplierBillAddedPayload = z.infer<typeof SupplierBillAddedPayload>;

export const SupplierBillAdded = defineEvent({ eventType: 'SupplierBillAdded', version: 1, payload: SupplierBillAddedPayload });
