import {
  BILL_REOPEN_REASONS_READ,
  CHARGE_REMOVE_REASONS,
  COMP_REMOVE_REASONS,
  DISCOUNT_KINDS,
  PETTY_KINDS,
  RETURN_REASONS,
  VOID_DISPOSITIONS,
} from '@pos/domain';
import { AlertDetailsBase } from '@pos/events';
import { z } from 'zod';

// 05 §3.14 (task 9): the kinds' names, `values` and `details`. Values carry ids, codes, amounts and `note_id` /
// `has_note` only — never text (H3-5, H4-4: the texts are in `bill_texts`, written at raise; `apply` reads none).
// Details use AlertDetailsBase's existing keys only (H2-6). Fields the spec does not list in a kind's values are
// marked "inferred" (task 9 Readings); the raising command tasks follow them.

/** §3.14: the request kinds (⚠️ 05 v1.0.40: + `remove_payment`). */
export const BILL_REQUEST_KINDS = [
  'discount',
  'remove_service_charge',
  'reopen_bill',
  'remove_comp',
  'close_without_buyer_id',
  'petty_cash',
  'shift_variance',
  // ⚠️ 05 v1.0.40 DG-3 (owner 2026-11-29 DESK-QA, D-1): every settle of an advance asks a manager
  'petty_settle',
  // ⚠️ 05 v1.0.40 DG-5 (owner 2026-11-29 DESK-QA, D-2)
  'remove_payment',
  // ⚠️ 05 v1.0.41 DB-12 (R10, R2-3), 01d v1.3.13 DN-5: a return / refund from a closed bill
  'return_items',
  // ⚠️ Changed by 05 v1.0.103 (row FB-13 (1), owner 2026-12-20): "Final bill" over a "Final with {AUTHORITY}" default by
  // a cashier whose close-bill-system-only grant is requires_approval
  'close_system_only',
  // ⚠️ Changed by 05 v1.0.103 (row FB-13 (2)): "Send to {AUTHORITY}" by a person whose fiscalize-invoice-later grant is requires_approval
  'fiscalize_later',
] as const;
export type BillRequestKind = (typeof BILL_REQUEST_KINDS)[number];

/**
 * ⚠️ 05 v1.0.35 §6.12, §6.25 (run 3 R3-M-4; 02b TK-15 (2)): 02b's `hand_over_unpaid` request (02b §6.12a, subject the
 * named order). 02b registers the kind; 05 only closes it `obsolete` at the bill's last close and at day close.
 */
export const HAND_OVER_UNPAID_KIND = 'hand_over_unpaid';

/** §4.2 export `BILL_KINDS`: the seven kind names of §3.14 + `fiscal_outbox_stuck` (§3.15). */
export const BILL_KINDS = [...BILL_REQUEST_KINDS, 'fiscal_outbox_stuck'] as const;
export type BillKind = (typeof BILL_KINDS)[number];

const Id = z.string().min(1);
const NoteId = Id.nullable();

/** §6.6 / H4-4: the request's payload fields (bill_ref resolved to bill_id); `amount_minor` is computed by `apply`. */
export const DiscountValues = z.object({
  bill_id: Id,
  kind: z.enum(DISCOUNT_KINDS),
  value: z.number().int().positive(),
  reason_code: z.string().min(1),
  note_id: NoteId,
  has_note: z.boolean(),
});
export type DiscountValues = z.infer<typeof DiscountValues>;

/** §6.8 / H4-4. */
export const RemoveServiceChargeValues = z.object({
  bill_id: Id,
  reason_code: z.enum(CHARGE_REMOVE_REASONS),
  note_id: NoteId,
  has_note: z.boolean(),
});
export type RemoveServiceChargeValues = z.infer<typeof RemoveServiceChargeValues>;

/**
 * §6.13 `{ bill_id, invoice_ids, credit_invoice_ids, reason_code, note_id, has_note }` (H2-17, H4-4; ⚠️ 05 v1.0.9 R-47:
 * `reason_code`, copied to `BillReopened`; ⚠️ 05 v1.0.15 R-66 / G-62: `credit_invoice_ids`, ULIDs minted at raise, one
 * per `invoice_ids` entry in the same order — `apply` mints nothing, 01d AD-91).
 */
export const ReopenBillValues = z
  .object({
    bill_id: Id,
    invoice_ids: z.array(Id).min(1),
    credit_invoice_ids: z.array(Id).min(1),
    reason_code: z.enum(BILL_REOPEN_REASONS_READ), // ⚠️ 05 v1.0.50 S5: an old open request's payment_not_received stays readable
    note_id: NoteId,
    has_note: z.boolean(),
  })
  .refine((v) => v.credit_invoice_ids.length === v.invoice_ids.length && new Set(v.credit_invoice_ids).size === v.credit_invoice_ids.length, {
    message: 'one distinct credit_invoice_id per invoice_ids entry (R-66)',
    path: ['credit_invoice_ids'],
  });
export type ReopenBillValues = z.infer<typeof ReopenBillValues>;

/** §6.14 / H4-4: `units` resolved at raise (inferred: required); `order_id` (inferred: the request's subject). */
export const RemoveCompValues = z.object({
  order_id: Id,
  order_item_id: Id,
  units: z.number().int().min(1),
  reason_code: z.enum(COMP_REMOVE_REASONS),
  note_id: NoteId,
  has_note: z.boolean(),
});
export type RemoveCompValues = z.infer<typeof RemoveCompValues>;

/** §6.11 / H4-4. */
export const CloseWithoutBuyerIdValues = z.object({
  bill_id: Id,
  note_id: NoteId,
  has_note: z.boolean(),
});
export type CloseWithoutBuyerIdValues = z.infer<typeof CloseWithoutBuyerIdValues>;

/**
 * ⚠️ 05 v1.0.103 FB-13 (1): `close_system_only` values — a desk close `{ bill_id, split_no, expected_total_minor }`, or a
 * rider settle `{ settlement_id, rider_staff_id, order_ids }`. Ids and amounts only. The permit is this approved
 * request: the next CloseSplit / SettleRider of the same requester with the same values uses it once.
 */
export const CloseSystemOnlyValues = z
  .object({
    bill_id: Id.optional(),
    split_no: z.number().int().min(1).max(20).optional(),
    expected_total_minor: z.number().int().min(0).optional(),
    settlement_id: Id.optional(),
    rider_staff_id: Id.optional(),
    order_ids: z.array(Id).min(1).max(30).optional(),
  })
  .strict(); // one object (01d needs a shape): the desk close's three keys or the settle's three, never both (the raisers)
export type CloseSystemOnlyValues = z.infer<typeof CloseSystemOnlyValues>;
/** FB-13: the bill (identifier), its order type (reason), its total (amount); a settle: rider (identifier), keys (quantity), total (amount). */
export const CloseSystemOnlyDetails = AlertDetailsBase.pick({ identifier: true, reason: true, amount: true, quantity: true });
export type CloseSystemOnlyDetails = z.infer<typeof CloseSystemOnlyDetails>;

/** ⚠️ 05 v1.0.103 FB-13 (2): `fiscalize_later` values `{ invoice_id }`. */
export const FiscalizeLaterValues = z.object({ invoice_id: Id }).strict();
export type FiscalizeLaterValues = z.infer<typeof FiscalizeLaterValues>;
/** FB-13 (2): the invoice ref (identifier), its gross (amount), its issue day (reason, YYYY-MM-DD). */
export const FiscalizeLaterDetails = AlertDetailsBase.pick({ identifier: true, amount: true, reason: true });
export type FiscalizeLaterDetails = z.infer<typeof FiscalizeLaterDetails>;

/**
 * §6.20 / H3-5: the entry without text (`entry_id`, amount, ids, `has_note` / `has_paid_to`); `kind` (inferred: picks
 * the event). ⚠️ 05 v1.0.9 (R-48): no `note_id` — petty texts are keyed by `entry_id`, and the petty events carry none.
 * `advance_staff_id` is set on an advance only, as the petty events refine it.
 */
export const PettyCashValues = z.object({
  entry_id: Id,
  kind: z.enum(PETTY_KINDS),
  shift_id: Id,
  amount_minor: z.number().int().positive(),
  // ⚠️ 05 v1.0.41 DB-9: null on a drop (no category); set on every other kind
  category_id: Id.nullable(),
  has_paid_to: z.boolean(),
  advance_staff_id: Id.nullable(),
  has_note: z.boolean(),
  // ⚠️ 05 v1.0.41 DB-9: a drop's safe-bag number (≤ 20) or null; absent on every other kind
  bag_no: z.string().max(20).nullable().optional(),
  // ⚠️ 14 v0.3 P-24 (row M-1): a supplier's payment ('out') or money back ('in'); ids and amounts only
  supplier_id: Id.optional(),
  bill_ids: z.array(Id).max(20).optional(),
  confirm_advance: z.boolean().optional(),
  /** what the picked bills were to get when it was asked: they must still have that much open */
  picked_minor: z.number().int().min(0).optional(),
})
  .refine((v) => (v.kind === 'advance') === (v.advance_staff_id !== null), { message: 'advance_staff_id is set on an advance only', path: ['advance_staff_id'] })
  .refine((v) => (v.kind === 'drop') === (v.category_id === null), { message: 'category_id is null on a drop only', path: ['category_id'] })
  .refine((v) => v.kind === 'drop' || v.bag_no === undefined, { message: 'bag_no is on a drop only', path: ['bag_no'] });
export type PettyCashValues = z.infer<typeof PettyCashValues>;

/**
 * ⚠️ 05 v1.0.40 DG-3: the settle as the command took it, without text (the note in `bill_texts` under `note_id` at
 * raise, H4-4); `shift_id` = the settle's money shift, where the returned cash lands.
 */
export const PettySettleValues = z.object({
  entry_id: Id,
  shift_id: Id,
  spent_minor: z.number().int().min(0),
  returned_minor: z.number().int().min(0),
  has_note: z.boolean(),
  note_id: NoteId,
});
export type PettySettleValues = z.infer<typeof PettySettleValues>;

/**
 * ⚠️ 05 v1.0.40 DG-5 (D-2): `RemovePayment` beyond the 2-minute cash undo; the note (if any) is in `bill_texts` under
 * the `payment_id` (written at raise, as the direct path does).
 */
export const RemovePaymentValues = z.object({
  payment_id: Id,
  bill_id: Id,
  split_no: z.number().int().min(1),
  reason_code: z.enum(['wrong_mode', 'wrong_amount', 'customer_changed', 'other']),
  has_note: z.boolean(),
});
export type RemovePaymentValues = z.infer<typeof RemovePaymentValues>;

/**
 * ⚠️ 05 v1.0.41 DB-12: `{ invoice_id, bill_id, lines, reason_code, has_note, note_id, credit_minor }` + `return_id` and
 * `credit_invoice_id`, ULIDs minted at raise (inferred, R-66 precedent: `apply` mints nothing, 01d AD-91). `lines` are
 * resolved at raise ('all' → every line with units left); `credit_minor` is the credit as computed at raise (the
 * approve recomputes it).
 */
export const ReturnItemsValues = z.object({
  return_id: Id,
  credit_invoice_id: Id,
  invoice_id: Id,
  bill_id: Id,
  lines: z.array(z.object({ order_item_id: Id, units: z.number().int().min(1) })).min(1),
  reason_code: z.enum(RETURN_REASONS),
  has_note: z.boolean(),
  note_id: NoteId,
  credit_minor: z.number().int().min(0),
  /** ⚠️ 05 v1.0.86 QA23-7 (additive): a Whole bill ask (`wholeBillAsk`); absent = an item return (and every older ask) */
  whole_bill: z.literal(true).optional(),
  /** ⚠️ 12 v1.5 (05 row BL-3, 12 D-6): the request-level disposition of the return-voids (04's set; absent = `wastage`) */
  disposition: z.enum(VOID_DISPOSITIONS).optional(),
});
export type ReturnItemsValues = z.infer<typeof ReturnItemsValues>;

/** §3.14 / H8-9: the counted shift; `note_id` / `has_note` = CountShift's. */
export const ShiftVarianceValues = z.object({
  shift_id: Id,
  note_id: NoteId,
  has_note: z.boolean(),
  // ⚠️ 05 v1.0.57 P8 (R6-10): an After close line's sign-off (a payment marked Not received after the shift closed)
  payment_id: Id.optional(),
  after_close: z.literal(true).optional(),
});
export type ShiftVarianceValues = z.infer<typeof ShiftVarianceValues>;

/** §3.15: no values (dedupe `fiscal_stuck:<branch_id>`; counts in details). */
export const FiscalOutboxStuckValues = z.object({});
export type FiscalOutboxStuckValues = z.infer<typeof FiscalOutboxStuckValues>;

/** §3.14 / H2-6: `amount` (minor), `reason` (the reason code), `identifier`. */
export const BillRequestDetails = AlertDetailsBase.pick({ amount: true, reason: true, identifier: true });
export type BillRequestDetails = z.infer<typeof BillRequestDetails>;

/** ⚠️ 05 v1.0.52 QA4-2 (R4-8): the `petty_cash` card; a drop adds `expected_minor` (the drawer's expected cash then). */
export const PettyCashDetails = AlertDetailsBase.pick({ amount: true, reason: true, identifier: true, expected_minor: true });
export type PettyCashDetails = z.infer<typeof PettyCashDetails>;

/**
 * ⚠️ 05 v1.0.41 DB-7 (owner R5; 01d v1.3.13 DN-4): the `discount` card adds `total` (the bill total before the discount
 * at the current class, minor) and `percent_bp` (round_half_up(discount × 10 000 / total); the asked percent for a
 * percent discount). `amount` stays the discount in minor.
 */
// ⚠️ 05 v1.0.46 DB-43 (01d v1.3.14 DN-7): + the requester's approved discounts today (minor, count)
export const DiscountRequestDetails = AlertDetailsBase.pick({ amount: true, reason: true, identifier: true, total: true, percent_bp: true, requester_discounts_today_minor: true, requester_discounts_today_count: true });
export type DiscountRequestDetails = z.infer<typeof DiscountRequestDetails>;

/** §3.14: `shift_variance` → `{ amount: variance_minor }`. */
// ⚠️ 05 v1.0.46 DB-44 (01d v1.3.14 DN-7): + counted / expected (the reason and note come later, ExplainDifference)
export const ShiftVarianceDetails = AlertDetailsBase.pick({ amount: true, counted_minor: true, expected_minor: true });
export type ShiftVarianceDetails = z.infer<typeof ShiftVarianceDetails>;

/**
 * ⚠️ 05 v1.0.47 QA-14 (F44): the `return_items` card adds `item` = what comes back ("1 × Soft drink", the lines as
 * returned, joined by ", ", ≤ 200).
 */
export const ReturnItemsDetails = AlertDetailsBase.pick({ amount: true, reason: true, identifier: true, item: true });
export type ReturnItemsDetails = z.infer<typeof ReturnItemsDetails>;

/** §3.15 / H2-6: `{ quantity: stuck count, minutes_late: oldest age in minutes }`. */
export const FiscalOutboxStuckDetails = AlertDetailsBase.pick({ quantity: true, minutes_late: true });
export type FiscalOutboxStuckDetails = z.infer<typeof FiscalOutboxStuckDetails>;

/** Values and details per request kind (the seam's types). */
export interface BillRequestKindTypes {
  discount: { values: DiscountValues; details: DiscountRequestDetails }; // ⚠️ 05 v1.0.41 DB-7
  remove_service_charge: { values: RemoveServiceChargeValues; details: BillRequestDetails };
  reopen_bill: { values: ReopenBillValues; details: BillRequestDetails };
  remove_comp: { values: RemoveCompValues; details: BillRequestDetails };
  close_without_buyer_id: { values: CloseWithoutBuyerIdValues; details: BillRequestDetails };
  petty_cash: { values: PettyCashValues; details: PettyCashDetails };
  shift_variance: { values: ShiftVarianceValues; details: ShiftVarianceDetails };
  petty_settle: { values: PettySettleValues; details: BillRequestDetails };
  remove_payment: { values: RemovePaymentValues; details: BillRequestDetails };
  return_items: { values: ReturnItemsValues; details: ReturnItemsDetails }; // ⚠️ 05 v1.0.47 QA-14
  close_system_only: { values: CloseSystemOnlyValues; details: CloseSystemOnlyDetails }; // ⚠️ 05 v1.0.103 FB-13
  fiscalize_later: { values: FiscalizeLaterValues; details: FiscalizeLaterDetails }; // ⚠️ 05 v1.0.103 FB-13 (2)
}
