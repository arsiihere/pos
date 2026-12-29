import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierId, SupplierName } from './parts.js';

// 14 v0.3 P-2: a supplier made at the door; the owner completes it in the owner app.
export const SupplierAddedPayload = z.object({ supplier_id: SupplierId, name: SupplierName }).strict();
export type SupplierAddedPayload = z.infer<typeof SupplierAddedPayload>;

export const SupplierAdded = defineEvent({ eventType: 'SupplierAdded', version: 1, payload: SupplierAddedPayload });
