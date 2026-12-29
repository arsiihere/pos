import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor, SupplierPaySource } from './parts.js';

// 14 v0.3 P-22, P-26: a payment. From the counter it carries its shift, and 05's PettyCashOut has the same entry_id; `corrects_entry_id` = one put right after its shift closed (P-30), on no drawer. `requester_staff_id` = who paid; the envelope's actor may be who approved.
export const SupplierPaidPayload = z.object({
  entry_id: SupplierEntryId,
  supplier_id: SupplierId,
  source: SupplierPaySource,
  amount_minor: SupplierMinor,
  date: SupplierDate,
  bill_ids: z.array(SupplierEntryId).max(20),
  shift_id: z.string().min(1).nullable(),
  requester_staff_id: z.string().min(1),
  approver_staff_id: z.string().min(1).nullable(),
  alert_id: z.string().min(1).nullable(),
  corrects_entry_id: SupplierEntryId.nullable(),
}).strict();
export type SupplierPaidPayload = z.infer<typeof SupplierPaidPayload>;

export const SupplierPaid = defineEvent({ eventType: 'SupplierPaid', version: 1, payload: SupplierPaidPayload });
