import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierEntryId, SupplierId } from './parts.js';

// 14 v0.3 P-17: a delivery is given to a supplier or to another one. `settle` only when it had none.
export const DeliverySupplierChangedPayload = z.object({
  entry_id: SupplierEntryId,
  bill_id: SupplierEntryId,
  from_supplier_id: SupplierId.nullable(),
  supplier_id: SupplierId,
  settle: z.enum(['later', 'petty_cash']).nullable(),
}).strict();
export type DeliverySupplierChangedPayload = z.infer<typeof DeliverySupplierChangedPayload>;

export const DeliverySupplierChanged = defineEvent({ eventType: 'DeliverySupplierChanged', version: 1, payload: DeliverySupplierChangedPayload });
