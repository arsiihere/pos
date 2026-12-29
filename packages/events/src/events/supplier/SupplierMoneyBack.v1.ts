import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor, SupplierPaySource } from './parts.js';

// 14 v0.3 P-29: the supplier gives money back. Into the counter it carries its shift, and 05's PettyCashIn has the same entry_id.
export const SupplierMoneyBackPayload = z.object({
  entry_id: SupplierEntryId,
  supplier_id: SupplierId,
  source: SupplierPaySource,
  amount_minor: SupplierMinor,
  date: SupplierDate,
  shift_id: z.string().min(1).nullable(),
  requester_staff_id: z.string().min(1),
  approver_staff_id: z.string().min(1).nullable(),
  alert_id: z.string().min(1).nullable(),
}).strict();
export type SupplierMoneyBackPayload = z.infer<typeof SupplierMoneyBackPayload>;

export const SupplierMoneyBack = defineEvent({ eventType: 'SupplierMoneyBack', version: 1, payload: SupplierMoneyBackPayload });
