import { z } from 'zod';
import {
  DISCOUNT_CODE_PATTERN,
  ID_KEY_PATTERN,
  OWNER_EVIDENCE_MAX,
  OWNER_HOURS_MAX,
  OWNER_REF_PATTERN,
  OWNER_SHORTAGE_REASONS,
  OWNER_STOCK_WHY,
  REASON_CODE_PATTERN,
  SHORTAGE_TOP_MAX,
  SUPPLIER_SHOWN_MAX,
  type OwnerLeakKind,
} from '@pos/domain';
import { OwnerDayFormsSchema } from '../forms/owner-day.js';

// 07 v0.9.2 §5.3: OwnerDaySchemaV1, .strict() at every level. The domain type `OwnerDay` (@pos/domain) is tied to it by
// a type test. §3.6: every record key is an IdKey (a discount code follows the config rule); names are array values or
// record values, never keys (C-2); an own `__proto__` key is refused (T4). `generation`, `built_seq` and `as_of` travel in
// the push envelope, not here (so the hash covers figures only).

const IdKey = z.string().regex(ID_KEY_PATTERN);
const ReasonCode = z.string().regex(REASON_CODE_PATTERN);
const DiscountCode = z.string().regex(DISCOUNT_CODE_PATTERN);
/** T4: Zod drops an own `__proto__` key from a record without an issue; refuse it instead. */
const record = <V extends z.ZodType>(key: z.ZodType<string>, value: V) =>
  z.preprocess((v, ctx) => {
    if (typeof v === 'object' && v !== null && Object.hasOwn(v, '__proto__')) ctx.addIssue({ code: 'custom', message: '__proto__ is not a key', input: v });
    return v;
  }, z.record(key, value));
const Int = z.number().int();
const Count = z.number().int().nonnegative();
const At = z.number().int();
const BusinessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();

const SalesBills = obj({ sales_minor: Int, bills: Count });

const leakShape = (reason: z.ZodType<string>) => ({
  value_minor: Int,
  count: Count,
  by_requester: record(IdKey, Int),
  by_approver: record(IdKey, Int),
  by_reason: record(reason, Int),
  unattributed_minor: Int,
});
const leak = (reason: z.ZodType<string>) => obj(leakShape(reason));
/** A2: void only, over all voids (not only the newest 50). */
const voidLeak = obj({ ...leakShape(ReasonCode), after_print_count: Count.optional(), after_print_minor: Int.optional() });

const Ref = z.string().regex(OWNER_REF_PATTERN);
const evidenceShape = (reason: z.ZodType<string>) => ({
  at: At,
  ref: Ref,
  label: z.string(),
  value_minor: Int,
  requester_id: IdKey.nullable(),
  approver_id: IdKey.nullable(),
  reason_code: reason.nullable(),
});
const evidence = (reason: z.ZodType<string>) => z.array(obj(evidenceShape(reason))).max(OWNER_EVIDENCE_MAX);
/** A2: a void row says whether the line was on a printed check. */
const voidEvidence = z.array(obj({ ...evidenceShape(ReasonCode), after_print: z.boolean().optional() })).max(OWNER_EVIDENCE_MAX);

/** §3.4: each kind's reason codes; only discounts use the config's own code rule; void has its own A2 fields. */
const perKind = <T extends z.ZodType, V extends z.ZodType>(f: (reason: z.ZodType<string>) => T, forVoid: V) =>
  obj({
    discount: f(DiscountCode),
    comp: f(ReasonCode),
    reopen: f(ReasonCode),
    return: f(ReasonCode),
    void: forVoid,
    unpaid_handover: f(ReasonCode),
    cash_short: f(ReasonCode),
    not_received: f(ReasonCode),
    waste: f(ReasonCode),
  } satisfies Record<OwnerLeakKind, z.ZodType>);

const Names = record(IdKey, z.string());

/** G-5: Food cost's rows; an item (or option child) or a deal, never both. */
// v0.9.6 Q07-1: Food cost's own per-row status (08 ItemStatus); the owner view shows a margin only for 'costed'
const itemFigures = { units: Count, sales_minor: Int, cost_minor: Int, uncosted_units: Count, status: z.enum(['costed', 'partial', 'no_recipe']) };
// v0.9.5 (Q07-23): a weighed item (config requires_weighing) says so; the screen shows its units as orders. kg deferred.
const ItemRow = obj({ item_id: IdKey, line_kind: z.enum(['item', 'option_child']), category_id: IdKey.nullable(), ...itemFigures, weighed: z.literal(true).optional() });
const DealRow = obj({ deal_id: IdKey, line_kind: z.literal('deal'), category_id: z.null(), ...itemFigures });

// ⚠️ 08 v1.4.9 E6-2: a delivery line; the supplier's name without a phone number (the hub cuts it)
const DeliveryLine = obj({
  receipt_event_id: IdKey,
  line_no: Count,
  business_date: BusinessDate,
  amount_minor: Count,
  qty_stock_units: z.number().int().positive(),
  billed_qty: z.number().int().positive().optional(), // ⚠️ 15 v0.3 O-27
  supplier: z.string().min(1).max(SUPPLIER_SHOWN_MAX * 2).nullable(), // characters, which may be two code units each
});

// ⚠️ 16 v0.2 K-7: the day's closed sheet, as the owner sees it
export const OwnerShortageSchema = obj({
  closed_at: At,
  items: Count,
  limits: obj({ pct_bp: Count, value_minor: Count }),
  value_minor: Count,
  count: Count,
  at_least: z.literal(true).optional(),
  top: z
    .array(
      obj({
        stock_item_id: IdKey,
        qty: Count,
        stock_unit: z.enum(['g', 'ml', 'piece']),
        value_minor: Count,
        at_least: z.literal(true).optional(),
        unpriced: z.literal(true).optional(),
        maybe_left_out: z.literal(true).optional(),
      }),
    )
    .max(SHORTAGE_TOP_MAX),
  unreliable: z.array(obj({ stock_item_id: IdKey, reason: z.enum(OWNER_SHORTAGE_REASONS) })),
  under: Count,
});

export const OwnerDaySchemaV1 = obj({
  schema_version: z.literal(1),
  meta: obj({
    branch_id: IdKey,
    business_day_id: IdKey,
    business_date: BusinessDate,
    weekday: z.number().int().min(0).max(6),
    utc_offset_ms: z.number().int(), // A3
    open_seq: Count,
    opened_at: At,
    closed_at: At.nullable(),
    closed: z.boolean(),
    z_no: Count.nullable(),
    names: obj({
      staff: Names,
      items: Names,
      stock_items: Names,
      categories: Names,
      tables: Names,
      discount_reasons: record(DiscountCode, z.string()),
    }),
  }),
  sums: obj({
    money: obj({
      sales_minor: Int,
      sale_tax_minor: Int,
      sale_service_charge_minor: Int,
      credits_minor: Int,
      unrefunded_credits_minor: Int,
      bills: Count,
      bills_average_minor: Int,
      // Q07-40: the day report's tax lines 1:1 (05 ReportDocInput.sales.taxes), never merged by label
      taxes: z.array(obj({ payment_class: z.enum(['cash', 'digital']), tax_code: z.string(), tax_profile_id: z.string(), rate_bp: Count, label: z.string(), tax_minor: Int })),
      hours: z.array(SalesBills).max(OWNER_HOURS_MAX),
      h_over: SalesBills,
      // ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-2): + delivery (optional: a doc built before it has none = Rs 0), in place under
      // the pre-release clause as FB-O1 (deploy the cloud before hubs that write it)
      order_type: obj({ dine_in: SalesBills, takeaway: SalesBills, parking: SalesBills, delivery: SalesBills.optional() }),
      by_mode: z.array(obj({ mode_name: z.string(), net_minor: Int })), // C-2: an array; no change memo (N-8)
      takings: z.array(obj({ staff_id: IdKey, net_minor: Int })),
      // ⚠️ 07 v0.9.13 FB-O1 (05 v1.0.101 FB-3, FB-9): the day's Sent to {AUTHORITY} / System only split (gross, tax), and
      // earlier days' Final bills sent today; absent = a branch with no authority, or a doc built before it ("—")
      fiscal: obj({
        authority: z.string().min(1).max(16),
        sent_gross_minor: Int,
        sent_tax_minor: Int,
        system_only_gross_minor: Int,
        system_only_tax_minor: Int,
        sent_later_gross_minor: Int,
        sent_later_tax_minor: Int,
      }).optional(),
    }),
    items: z.array(z.union([ItemRow, DealRow])), // G-5
    // Q07-1, Q07-9 (owner 2026-12-13): Food cost's coverage + its revenue (the merge weight), and units not yet charged
    items_meta: obj({ coverage_bp: z.number().int().min(0).max(10_000), revenue_minor: Count, open_units: Count }).optional(),
    // 02q X-10a: only on a day a guest's phone sent an order; optional under the pre-release clause as FB-O1 (the cloud is
    // deployed before a hub that writes it)
    // X-10: and what the phones offered beside a dish
    qr: obj({ rounds: Count, sales_minor: Int, suggestions: z.array(obj({ from_item_id: IdKey, item_id: IdKey, shown: Count, units: Int, sales_minor: Int })).max(200).optional() }).optional(),
    leaks: perKind(leak, voidLeak),
    evidence: perKind(evidence, voidEvidence),
    cash: obj({
      shifts: z.array(
        obj({
          shift_id: IdKey,
          staff_id: IdKey,
          opened_at: At.nullable(),
          closed_at: At.nullable(),
          expected_minor: Int.nullable(),
          counted_minor: Int.nullable(),
          variance_minor: Int.nullable(),
          state: z.string().nullable(),
          reason_code: ReasonCode.nullable(),
          not_received_minor: Int,
        }),
      ),
    }),
    waste: obj({ by_reason: record(ReasonCode, Int), by_item: record(IdKey, Int), unvalued_count: Count.optional() }), // G-7
  }),
  live: obj({
    open_bills: z.array(obj({ kind: z.enum(['bill', 'no_bill']), ref: Ref, label: z.string(), opened_at: At, due_minor: Int })), // flagged at compose (C-9); A6
    flag_minutes: Count,
    to_verify: obj({ count: Count, value_minor: Int, oldest_at: At.nullable() }),
    fiscal: obj({ pending: Count, acked: Count, rejected: Count }).nullable(), // acked: G-11; null = no fiscal adapter (QA1)
  }).nullable(),
  // ⚠️ 08 v1.4.9 E6-2, E6-3: only in the newest session's document; optional under the pre-release clause as FB-O1 (the
  // cloud is deployed before a hub that writes it)
  deliveries: obj({
    unpriced_receipts: Count,
    items: z.array(obj({ stock_item_id: IdKey, stock_unit: z.enum(['g', 'ml', 'piece']), newest: DeliveryLine, before: DeliveryLine.nullable(), before_same_supplier: z.boolean() })),
  }).optional(),
  // ⚠️ 15 v0.3 O-37: the day's deliveries that stand, and those of them without an order before; absent = an older hub
  purchases: obj({ received: Count, without_order: Count }).optional(),
  // ⚠️ 15 v0.4 O-38: beside `deliveries`, only in the newest session's document; absent = an older hub, or not built
  buying: obj({
    to: BusinessDate,
    items: z.array(
      obj({
        stock_item_id: IdKey,
        stock_unit: z.enum(['g', 'ml', 'piece']),
        no_supplier: Count,
        suppliers: z.array(
          obj({
            supplier_id: IdKey,
            deliveries: Count,
            unpriced: Count,
            amount_minor: Count,
            came_qty: Count,
            good_qty: Count,
            bad_charged_qty: Count,
            back_minor: Count,
            let_off_minor: Count,
            bad_not_charged_qty: Count,
            last: obj({ business_date: BusinessDate, amount_minor: Count, qty: Count }).nullable(),
            orders: Count,
            short: Count,
            late: Count,
            no_answer: Count,
          }),
        ),
      }),
    ),
  }).optional(),
  stock: obj({
    at: At,
    dishes_left_out: Count,
    items: z.array(
      obj({
        stock_item_id: IdKey,
        stock_unit: z.enum(['g', 'ml', 'piece']),
        there: Count.nullable(),
        why: z.enum(OWNER_STOCK_WHY).optional(),
        counted: BusinessDate.nullable(),
        used: Count.nullable(),
        sale_days: Count,
        more_used: z.literal(true).optional(),
      }),
    ),
  }).optional(),
  // ⚠️ 16 v0.2 K-7: null = no closed sheet; absent = an older hub. No version bump: the cloud is deployed before a hub
  // that writes it.
  shortage: OwnerShortageSchema.nullable().optional(),
  // ⚠️ 17 v0.4 C-33: null = no form was used; absent = an older hub, or not built. No version bump, as `shortage`.
  forms: OwnerDayFormsSchema.nullable().optional(),
});
