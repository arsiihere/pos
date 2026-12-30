import { z } from 'zod';
import { SupplierDate, SupplierEntryId, SupplierId, SupplierMinor, SupplierPaySource, SupplierReduceReason, TypedSupplierName } from '../events/supplier/parts.js';
import { SupplierClaimed } from '../events/supplier/SupplierBalanceAgreed.v1.js';

// 14 v0.3 §3, §6: the supplier commands and queries, shared by the hub and apps/client (zod only). Command payloads are
// `.strict()`. Amounts are integers in minor units; `debt_minor` below 0 lowers the debt, a balance below 0 is an advance.

const Note = z.string().trim().min(1).max(200);
const Words = z.string().trim().min(1).max(60);
const SeenSeq = z.number().int().min(0);
const BillIds = z.array(SupplierEntryId).max(20).refine((ids) => new Set(ids).size === ids.length, 'one entry per bill');

export const AddSupplierPayload = z.object({ name: TypedSupplierName }).strict();
export type AddSupplierPayload = z.infer<typeof AddSupplierPayload>;

/** P-13 */
export const EnterOpeningBalancePayload = z
  .object({
    supplier_id: SupplierId,
    bills: z.array(z.object({ date: SupplierDate, amount_minor: SupplierMinor }).strict()).max(30),
    advance_minor: SupplierMinor.optional(),
    note: Note.optional(),
  })
  .strict()
  .refine((p) => p.bills.length > 0 || p.advance_minor !== undefined, { path: ['bills'], message: 'a bill or an advance' });
export type EnterOpeningBalancePayload = z.infer<typeof EnterOpeningBalancePayload>;

/** P-15 */
export const AddSupplierBillPayload = z
  .object({ supplier_id: SupplierId, date: SupplierDate, amount_minor: SupplierMinor, what: Words, confirm_same: z.boolean().optional() })
  .strict();
export type AddSupplierBillPayload = z.infer<typeof AddSupplierBillPayload>;

/** P-16 */
export const ReduceSupplierBillPayload = z
  .object({ bill_id: SupplierEntryId, amount_minor: SupplierMinor, reason: SupplierReduceReason, date: SupplierDate, note: Note })
  .strict();
export type ReduceSupplierBillPayload = z.infer<typeof ReduceSupplierBillPayload>;

/** P-17: `settle` when the delivery had no supplier; ⚠️ 15 v0.3 O-34: and `later` with the supplier it has, when it was not paid from petty cash after all */
export const ChangeDeliverySupplierPayload = z
  .object({ receipt_event_id: SupplierEntryId, supplier_id: SupplierId, note: Note, settle: z.enum(['later', 'petty_cash']).optional(), confirm_same: z.boolean().optional() })
  .strict();
export type ChangeDeliverySupplierPayload = z.infer<typeof ChangeDeliverySupplierPayload>;

/** P-21 */
export const MarkSupplierBillPayload = z.object({ bill_id: SupplierEntryId, to_pay: z.boolean() }).strict();
export type MarkSupplierBillPayload = z.infer<typeof MarkSupplierBillPayload>;

/** P-22 */
export const PaySupplierFromCounterPayload = z
  .object({ supplier_id: SupplierId, amount_minor: SupplierMinor, bill_ids: BillIds.optional(), seen_seq: SeenSeq, confirm_advance: z.boolean().optional(), note: Note.optional() })
  .strict();
export type PaySupplierFromCounterPayload = z.infer<typeof PaySupplierFromCounterPayload>;

/** P-26, P-29 */
export const RecordSupplierPaymentPayload = z
  .object({
    supplier_id: SupplierId,
    direction: z.enum(['paid', 'back']).default('paid'),
    source: SupplierPaySource.exclude(['counter']),
    amount_minor: SupplierMinor,
    paid_on: SupplierDate,
    bill_ids: BillIds.optional(),
    reference: z.string().trim().min(1).max(40).optional(),
    seen_seq: SeenSeq,
    confirm_advance: z.boolean().optional(),
    note: Note.optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if ((p.source === 'bank') !== (p.reference !== undefined)) issue('reference', 'a bank payment has a reference, and only that');
    if (p.source === 'owner' && p.note === undefined) issue('note', 'required');
    if (p.direction === 'back' && p.bill_ids !== undefined) issue('bill_ids', 'money back names no bill');
  });
export type RecordSupplierPaymentPayload = z.infer<typeof RecordSupplierPaymentPayload>;
export type RecordSupplierPaymentRequest = z.input<typeof RecordSupplierPaymentPayload>;

/** P-29, into the counter */
export const TakeSupplierMoneyBackPayload = z.object({ supplier_id: SupplierId, amount_minor: SupplierMinor, seen_seq: SeenSeq, note: Note.optional() }).strict();
export type TakeSupplierMoneyBackPayload = z.infer<typeof TakeSupplierMoneyBackPayload>;

/** P-30 */
export const UndoSupplierEntryPayload = z
  .object({
    entry_id: SupplierEntryId,
    note: Note,
    correct: z.object({ supplier_id: SupplierId, amount_minor: SupplierMinor, seen_seq: SeenSeq, confirm_advance: z.boolean().optional() }).strict().optional(),
  })
  .strict();
export type UndoSupplierEntryPayload = z.infer<typeof UndoSupplierEntryPayload>;

/** P-36 (7B) */
export const AgreeSupplierBalancePayload = z.object({ supplier_id: SupplierId, up_to: SupplierDate, claimed_minor: SupplierClaimed, seen_seq: SeenSeq }).strict();
export type AgreeSupplierBalancePayload = z.infer<typeof AgreeSupplierBalancePayload>;

/** Every money command: the entry, and the request when it waits for an approval (P-24). */
export const SupplierEntryResult = z.object({
  entry_id: z.string(),
  seen_seq: z.number().int().optional(),
  pending: z.object({ alert_id: z.string(), sent_to: z.array(z.string()) }).optional(),
});
export type SupplierEntryResult = z.infer<typeof SupplierEntryResult>;

// ------------------------------------------------------------------------------------------------ queries (§6)

const Cadence = z.enum(['daily', 'weekly', 'monthly']).nullable();
export const SupplierWire = z.object({ supplier_id: z.string(), name: z.string(), cadence: Cadence, late_after_days: z.number().int().nullable(), active: z.boolean() });
export type SupplierWire = z.infer<typeof SupplierWire>;
export const SuppliersResponse = z.object({ suppliers: z.array(SupplierWire) });
export type SuppliersResponse = z.infer<typeof SuppliersResponse>;

const Waiting = z.object({ alert_id: z.string(), amount_minor: z.number().int(), direction: z.enum(['out', 'in']), /** only they may withdraw it (01d) */ requester_staff_id: z.string().nullable(), requester_name: z.string().nullable() });
/** P-24: the last request that was not approved, while it is kept */
const LastRefused = z.object({ why: z.enum(['declined', 'withdrawn', 'shift_closed', 'changed']), by_name: z.string().nullable(), amount_minor: z.number().int(), at: z.number() }).nullable();
export type LastRefused = z.infer<typeof LastRefused>;
/** P-23: what a counter payment may still be without an approval: `limit_minor` − `used_minor`. */
const CounterLimit = { used_minor: z.number().int(), limit_minor: z.number().int() };

export const SupplierOwed = SupplierWire.extend({
  /** the sum of the lines; below 0 = they have money of ours */
  balance_minor: z.number().int(),
  open_bills: z.number().int(),
  late_bills: z.number().int(),
  late_minor: z.number().int(),
  to_follow: z.number().int(),
  oldest_open: z.string().nullable(),
  waiting: Waiting.nullable(),
});
export type SupplierOwed = z.infer<typeof SupplierOwed>;
/** P-18: a delivery without a supplier. */
export const NoSupplierDelivery = z.object({ receipt_event_id: z.string(), date: z.string(), amount_minor: z.number().int().nullable(), goods: z.array(z.string()), /** the supplier's name as it was typed at the door */ typed: z.string().nullable(), by_name: z.string().nullable(), recorded_at: z.number() });
export const SuppliersOwedResponse = z.object({
  today: z.string(),
  total_owed_minor: z.number().int(),
  total_advance_minor: z.number().int(),
  to_follow: z.number().int(),
  suppliers: z.array(SupplierOwed),
  no_supplier: z.array(NoSupplierDelivery),
});
export type SuppliersOwedResponse = z.infer<typeof SuppliersOwedResponse>;

export const SupplierBillWire = z.object({
  bill_id: z.string().nullable(), // null = "Money back" that is owed again (P-11)
  kind: z.enum(['delivery', 'bill', 'opening', 'money_back']),
  date: z.string(),
  /** what it amounts to after its reductions and what was joined to petty cash; null = to follow */
  amount_minor: z.number().int().nullable(),
  open_minor: z.number().int(),
  state: z.enum(['to_follow', 'open', 'part_paid', 'paid']),
  late: z.boolean(),
  settle: z.enum(['later', 'counter', 'owner', 'petty_cash']),
  to_pay: z.boolean(),
  what: z.string().nullable(),
  receipt_event_id: z.string().nullable(),
  /** P-16: a correction already lowered it (from → to), what was taken off, and whether 08 can still correct it */
  first_amount_minor: z.number().int().nullable(),
  reduced_minor: z.number().int(),
  sent_back_minor: z.number().int(),
  /** ⚠️ 15 v0.3 O-32: joined to petty cash, and how much more than the bill amounts to (after a correction) */
  petty_minor: z.number().int(),
  petty_over_minor: z.number().int(),
  day_has_sheet: z.boolean(),
  /** ⚠️ 15 v0.3 O-28: sent back at the door; the amount is already without it, unless it was charged */
  refused: z.array(z.object({ name: z.string(), stock_unit: z.string(), qty: z.number().int(), charged: z.boolean() })),
});
export type SupplierBillWire = z.infer<typeof SupplierBillWire>;

export const SupplierStatementQuery = z
  .object({ supplier_id: SupplierId, from: SupplierDate, to: SupplierDate })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'to is before from' });
export type SupplierStatementQuery = z.infer<typeof SupplierStatementQuery>;

export const SupplierLineWire = z.object({
  line_id: z.string(),
  entry_id: z.string(),
  kind: z.string(),
  date: z.string(),
  /** the row's own, an amount written later included (P-39) */
  debt_minor: z.number().int(),
  balance_minor: z.number().int(),
  /** the bill's amount after this line; null = to follow, or no bill */
  amount_minor: z.number().int().nullable(),
  bill_id: z.string().nullable(),
  bill_date: z.string().nullable(),
  settle: z.string().nullable(),
  source: SupplierPaySource.nullable(),
  reason: SupplierReduceReason.nullable(),
  what: z.string().nullable(),
  note: z.string().nullable(),
  reference: z.string().nullable(),
  by_name: z.string().nullable(),
  recorded_at: z.number(),
  /** the day it was written on, when it is not its own day (P-7) */
  written_on: z.string().nullable(),
  /** the amount of a delivery that came later */
  amount_written: z.object({ by_name: z.string().nullable(), written_on: z.string() }).nullable(),
  approved: z.boolean(),
  /** `undone`: what it takes back */
  undoes: z.object({ kind: z.string(), entry_id: z.string() }).nullable(),
  undone: z.boolean(),
  /** `moved_out`: whose page it is on now; only on the device */
  moved_to: z.string().nullish(),
  /** 15 v0.3 O-31: what was joined to petty cash of a bill that is "already paid" (its debt is 0), or is taken off it */
  joined_minor: z.number().int().nullish(),
  /** 14 P-41: `petty` and its undo: the petty cash, what was written with it, and the amount of the bill it is joined to */
  petty: z.object({ category_name: z.string().nullable(), person_name: z.string().nullable(), date: z.string(), words: z.string().nullable(), bill_minor: z.number().int().nullable() }).nullish(),
  /** `paid`, `advance_before`: the bills it paid */
  paid: z.array(z.object({ bill_id: z.string(), date: z.string(), amount_minor: z.number().int() })),
  /** the goods of the delivery the line is about */
  items: z.array(z.object({ name: z.string(), unit_name: z.string(), qty_num: z.number().int(), qty_den: z.number().int() })),
  receipt_event_id: z.string().nullable(),
  /** P-30: `drawer` = the open drawer is put right too; `page` = only this page; null = not by this person, or no more */
  can_undo: z.enum(['drawer', 'page']).nullable(),
  can_correct: z.boolean(),
  /** P-37: it is about a day both sides had agreed already */
  added_after: z.boolean(),
});
export type SupplierLineWire = z.infer<typeof SupplierLineWire>;

/** P-42: at most 100 rows on one paper */
export const STATEMENT_PRINT_MAX_ROWS = 100;
export const PrintSupplierStatementPayload = z
  .object({ supplier_id: SupplierId, from: SupplierDate, to: SupplierDate, lang: z.enum(['en', 'ur']) })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'to is before from' });
export type PrintSupplierStatementPayload = z.infer<typeof PrintSupplierStatementPayload>;

export const SupplierStatementResponse = z.object({
  supplier: SupplierWire,
  today: z.string(),
  from: z.string(),
  to: z.string(),
  before_minor: z.number().int(),
  after_minor: z.number().int(),
  /** now */
  balance_minor: z.number().int(),
  seen_seq: z.number().int(),
  opening_entered: z.boolean(),
  /** P-37: the last agreed day, how many entries came behind it, what they make together, and the oldest one's day */
  agreed: z.object({ up_to: SupplierDate, added: z.number().int(), added_minor: z.number().int(), added_from: SupplierDate.nullable() }).nullable(),
  rows: z.array(SupplierLineWire),
  bills: z.array(SupplierBillWire),
  waiting: Waiting.nullable(),
  last_refused: LastRefused,
  ...CounterLimit,
});
export type SupplierStatementResponse = z.infer<typeof SupplierStatementResponse>;

export const SupplierToPay = z.object({
  supplier_id: z.string(),
  name: z.string(),
  seen_seq: z.number().int(),
  /** the marked ones with something open; `advance_minor`: what money given before the bill already covers (P-11) */
  bills: z.array(z.object({ bill_id: z.string(), kind: z.enum(['delivery', 'bill', 'opening']), date: z.string(), amount_minor: z.number().int(), open_minor: z.number().int(), advance_minor: z.number().int() })),
  waiting: Waiting.nullable(),
  last_refused: LastRefused,
  used_minor: z.number().int(),
});
export const SuppliersToPayResponse = z.object({ today: z.string(), limit_minor: z.number().int(), suppliers: z.array(SupplierToPay) });
export type SuppliersToPayResponse = z.infer<typeof SuppliersToPayResponse>;
