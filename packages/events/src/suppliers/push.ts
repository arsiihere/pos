import { z } from 'zod';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierName, SupplierPaySource, SupplierReduceReason } from '../events/supplier/parts.js';

// 14 v0.3 P-32, P-34 (07 §7.2 row O-1): the suppliers' part of the owner push. In the envelope the entries are unknown and
// are checked apart: a bad batch is not confirmed, and the days are stored as always.

export const SUPPLIER_PUSH_MAX_LINES = 2_000;
export const SupplierPushPart = z.object({ added: z.array(z.unknown()), lines: z.array(z.unknown()), head: z.string().nullable() }).strict();

export const SupplierPushAdded = z.object({ supplier_id: SupplierId, name: SupplierName }).strict();
export type SupplierPushAdded = z.infer<typeof SupplierPushAdded>;

const Int = z.number().int();
/** One line as the hub keeps it; free text has no phone number in it, and a bank reference never leaves the hub. */
export const SupplierPushLine = z
  .object({
    line_id: z.string().regex(/^\d+:\d+$/),
    supplier_id: SupplierId,
    kind: z.enum(['opening', 'delivery', 'amount_written', 'amount_changed', 'bill', 'paid', 'reduced', 'money_back', 'advance_before', 'moved_out', 'moved_in', 'agreed', 'petty', 'undone']),
    debt_minor: Int,
    date: SupplierDate,
    recorded_at: Int,
    /** the business date it was written on */
    written_on: SupplierDate,
    actor_id: z.string().nullable(),
    source: SupplierPaySource.nullable(),
    entry_id: SupplierEntryId,
    undoes_entry_id: SupplierEntryId.nullable(),
    undoes_kind: z.string().nullable(),
    bill_id: SupplierEntryId.nullable(),
    bill_date: SupplierDate.nullable(),
    settle: z.enum(['later', 'counter', 'owner', 'petty_cash']).nullable(),
    amount_minor: Int.nullable(),
    picks: z.array(SupplierEntryId),
    reason: SupplierReduceReason.nullable(),
    approved: z.boolean(),
    corrects_entry_id: SupplierEntryId.nullable(),
    /** cash went into or out of a drawer with it */
    drawer: z.boolean(),
    note: z.string().max(200).nullable(),
    what: z.string().max(200).nullable(),
  })
  .strict();
export type SupplierPushLine = z.infer<typeof SupplierPushLine>;

/** null = the batch was not taken; `up_to` = the last line the cloud holds of it, null when it had none. */
export const SupplierAck = z.object({ up_to: z.string().nullable() }).strict().nullable();
export type SupplierAck = z.infer<typeof SupplierAck>;
