import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierDate, SupplierEntryId, SupplierId } from './parts.js';

// 14 v0.3 P-36 (7B): both sides say the same at the end of this day; below 0 = the supplier has money of ours.
export const SupplierClaimed = z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000);
export const SupplierBalanceAgreedPayload = z.object({ entry_id: SupplierEntryId, supplier_id: SupplierId, up_to: SupplierDate, claimed_minor: SupplierClaimed }).strict();
export type SupplierBalanceAgreedPayload = z.infer<typeof SupplierBalanceAgreedPayload>;

export const SupplierBalanceAgreed = defineEvent({ eventType: 'SupplierBalanceAgreed', version: 1, payload: SupplierBalanceAgreedPayload });
