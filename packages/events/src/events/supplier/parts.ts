import { z } from 'zod';

// 14 v0.3 §5: pieces shared by the supplier events (stream 'supplier', stream_id = supplier_id). Ids and amounts only: no
// name but `SupplierAdded`'s, no phone, no free text (notes, a bill's words and a bank reference are `supplier_texts`).
export const SupplierId = z.string().min(1).max(64);
export const SupplierEntryId = z.string().min(1).max(64);
export const SupplierName = z.string().trim().min(1).max(60);
export const SupplierDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** 1 … 10¹² minor units, as 05's petty cash. */
export const SupplierMinor = z.number().int().min(1).max(1_000_000_000_000);
/** P-20: what was chosen at the door. */
export const SupplierSettleChoice = z.enum(['later', 'counter', 'owner', 'petty_cash']);
export const SupplierPaySource = z.enum(['counter', 'owner', 'bank']);
export const SupplierReduceReason = z.enum(['sent_back', 'let_off']);
