import { PAYMENT_CLASSES, type ReportDocInput } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, Minor, NonNegativeMinor, RateBp } from '../bill/parts.js';

// 05 §6.25, §6.26, §6.29 (stream hub, id branch_id), B26, H16-5, G-9: written by 05's day-close appender. `report` is
// `buildReport`'s §6.26 content as 4a's `ReportDocInput` (kind 'z'): staff by id only (names resolved at render from
// `staff_names`), `mode_name` per takings row and `category_name` per petty row embedded so a Z prints without a lookup.
// Reading: the report's shape is 4a's `ReportDocInput` (G-9: "ReportDocInput matches 6.26"), checked by `satisfies`.
const obj = <S extends z.ZodRawShape>(shape: S) => z.object(shape).strict();
const Count = z.number().int().nonnegative();
/** ⚠️ 05 v1.0.101 FB-3: one by_fiscal line (net of credits, so signed). */
const FiscalKind = z.object({ invoice_count: z.number().int().nonnegative(), gross_minor: z.number().int(), tax_minor: z.number().int() }).strict();
const ByReason = z.array(obj({ reason_code: z.string(), count: Count, value_minor: Minor }));

export const ZReportSchema = obj({
  kind: z.literal('z'),
  z_no: z.number().int().positive(),
  business_date: BusinessDate,
  issued_at: z.number().int(),
  currency_code: z.string().regex(/^[A-Z]{3}$/),
  sales: obj({
    invoice_count: Count,
    gross_minor: Minor,
    discounts: obj({
      count: Count,
      value_minor: Minor,
      by_reason: ByReason,
      entries: z.array(
        obj({
          requester_staff_id: z.string(),
          approver_staff_id: z.string().nullable(),
          method: z.string(),
          value_minor: Minor,
          // ⚠️ 07 v0.9.1 §4.3 (05 patch, owner Y-4; R29 additive): the reason, the bill, when it was decided
          reason_code: z.string().optional(),
          bill_id: z.string().optional(),
          at: z.number().int().optional(),
        }),
      ),
    }),
    service_charge_minor: Minor,
    net_minor: Minor,
    // ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2; R29 additive, no version): the delivery charges, out of
    // gross / net, their own line. Absent on an older Z (its net held them) or a day with none.
    delivery_charge_minor: NonNegativeMinor.optional(),
    taxes: z.array(
      obj({
        tax_code: z.string(),
        label: z.string(),
        tax_profile_id: z.string(),
        payment_class: z.enum(PAYMENT_CLASSES),
        rate_bp: RateBp,
        tax_minor: Minor,
      }),
    ),
    rounding_minor: Minor,
    total_minor: Minor,
    // ⚠️ Changed by 05 v1.0.101 (row FB-3; R29 additive, 07 v0.9.1 §4.3 added-keys rule): Sent to {authority} /
    // System only (gross tax included, credits netted against their kind, so a kind may go negative); `sent_later`
    // = invoices of earlier days sent to the authority on this day (FB-10). Absent on an older Z or with no authority.
    by_fiscal: obj({
      authority: z.string().min(1),
      sent: FiscalKind,
      system_only: FiscalKind,
      sent_later: FiscalKind.optional(),
    }).optional(),
  }),
  credits: obj({ count: Count, value_minor: Minor, by_reason: ByReason }),
  net_after_credits_minor: Minor,
  payments_by_mode: z.array(obj({ mode_name: z.string(), in_minor: Minor, out_minor: Minor, change_minor: Minor })),
  comps: obj({ value_minor: Minor, voided_minor: Minor, removals: obj({ count: Count, value_minor: Minor }) }),
  voids: z.array(obj({ disposition: z.string().nullable(), count: Count, value_minor: Minor })),
  // ⚠️ 05 v1.0.73 QA15-17: the day's held rounds removed at pay (HeldLinesRemoved, audit `held_removed`, 05 v1.0.72 QA14-12) under Comps, voids, reopens; absent when none (R29 additive)
  held_removed: obj({ count: Count, value_minor: Minor }).optional(),
  reopens: obj({
    count: Count,
    value_minor: Minor,
    // ⚠️ 07 v0.9.1 §4.3 rows 3, 4 (05 patch, owner Y-4; R29 additive): when, why, how much and which bill
    entries: z.array(
      obj({
        requester_staff_id: z.string(),
        approver_staff_id: z.string().nullable(),
        at: z.number().int().optional(),
        reason_code: z.string().optional(),
        value_minor: Minor.optional(),
        bill_id: z.string().optional(),
      }),
    ),
  }),
  // ⚠️ 07 v0.9.1 §4.3 row 5 (05 patch, owner Y-4; R29 additive): the day's return credits (no reopen's) by reason
  returns_by_reason: z.record(z.string(), obj({ count: Count, value_minor: Minor })).optional(),
  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21; R29 additive, no version): the day's returns — count, Σ their credit
  // notes, by approving manager (ids only, H16-5)
  returns: obj({ count: Count, value_minor: Minor, approvers: z.array(obj({ approver_staff_id: z.string(), count: Count, value_minor: Minor })) }).optional(),
  petty_cash: z.array(obj({ category_name: z.string(), kind: z.string(), amount_minor: Minor })),
  // ⚠️ 05 v1.0.41 DB-9 (owner R7): the day's drops to the safe (R29 additive: absent on a Z issued before v1.0.41)
  cash_to_safe: obj({ count: Count, amount_minor: Minor }).optional(),
  // ⚠️ 14 v0.3 row M-2 (R29 additive): P-46, absent while nobody has a line
  suppliers: obj({
    counter_minor: Minor,
    counter_back_minor: Minor,
    owner_minor: Minor,
    bank_minor: Minor,
    owner_back_minor: Minor,
    put_right: z.array(obj({ from_minor: Minor, to_minor: Minor.nullable() })),
    owed_minor: Minor,
    advance_minor: Minor,
    to_follow: Count,
  }).optional(),
  open_advances: z.array(obj({ staff_id: z.string(), amount_minor: Minor, age_minutes: Count })),
  shifts: z.array(
    obj({
      shift_id: z.string().optional(), // ⚠️ 07 v0.9.1 §4.3 (05 patch, owner Y-4; R29 additive)
      staff_id: z.string(),
      float_minor: NonNegativeMinor,
      expected_minor: Minor.nullable(),
      counted_minor: Minor.nullable(),
      variance_minor: Minor.nullable(),
      // ⚠️ 05 v1.0.54 R5-39 (R29 additive): the shift's wallet not received, its own line (never in expected cash)
      not_received_minor: NonNegativeMinor.optional(),
      skipped: z.boolean(),
      signoff_state: z.string().nullable(),
      // ⚠️ 05 v1.0.57 P8 (R6-10, R29 additive): Not received marked after the shift closed — its own lines, its own sign-off
      // ⚠️ 05 v1.0.59 QA7-1 (R7-1, R29 additive): + the manager who marked it (the sign-off); `signoff_state` null from v1.0.59
      // ⚠️ Changed by 12r v0.10 (DP-12b, 05 v1.0.116 row B-1 (e)): a minus = taken off her after the close (every stored one is ≥ 0)
      after_close: z.array(obj({ mode_name: z.string(), amount_minor: Minor, signoff_state: z.string().nullable(), by_staff_id: z.string().optional() })).optional(),
      // ⚠️ 05 v1.0.62 QA9-20 (R9-20, R29 additive): the shift's open / close times (null = open)
      opened_at: z.number().int().optional(),
      closed_at: z.number().int().nullable().optional(),
      // ⚠️ 07 v0.9.1 §4.3 (05 patch, owner Y-4; R29 additive): the counter's reason code; never the note's text
      reason_code: z.string().optional(),
    }),
  ),
  variance_signoffs: z.array(
    obj({
      shift_date: BusinessDate,
      staff_id: z.string(),
      amount_minor: Minor,
      outcome: z.string(),
      approver_staff_id: z.string().nullable(),
      at: z.number().int(),
      // ⚠️ 05 v1.0.62 QA9-3 (R9-3, R29 additive): the counter's reason code (DIFF_REASONS); never the note's text (H3-5)
      reason_code: z.string().optional(),
    }),
  ),
  pending_signoffs: z.array(obj({ shift_date: BusinessDate, staff_id: z.string(), amount_minor: Minor, reason_code: z.string().optional() })),
  // ⚠️ 05 v1.0.71 QA13-20: + `out_minor` (the cash this taker paid out), additive
  takings_by_taker: z.array(obj({ staff_id: z.string(), amount_minor: Minor, out_minor: NonNegativeMinor.optional() })),
  full_refunds: obj({ count: Count, value_minor: Minor }),
  fiscal: obj({ pending: Count, acked: Count, rejected: Count, not_required: Count }),
  bills: obj({ count: Count, average_minor: Minor }),
  /** §6.26: open bills are listed on the X only, so a Z carries none (the shape is ReportDocInput's). */
  open_bills: z.array(obj({ identifier: z.string(), open_minutes: Count, flagged: z.boolean() })).max(0),
  carried_over: z.array(obj({ label: z.string(), carried_in: z.boolean() })),
  // ⚠️ 05 v1.0.68 QA11-6 (R11-6, R29 additive): the carried bills, count + money (absent: none, or issued before v1.0.68)
  brought_bills: obj({ count: Count, amount_minor: Minor }).optional(),
  carried_bills: obj({ count: Count, amount_minor: Minor }).optional(),
  brought_forward: z.array(obj({ mode_name: z.string(), staff_id: z.string(), amount_minor: Minor })),
  carried_forward: z.array(obj({ mode_name: z.string(), staff_id: z.string(), amount_minor: Minor })),
  // ⚠️ 05 v1.0.41 DB-4 (owner 2026-11-29 DESK-BUILD; R29 additive): the day's unverified + flagged static QR payments
  unverified: obj({
    count: Count,
    amount_minor: Minor,
    entries: z.array(
      obj({ payment_id: z.string(), mode_name: z.string(), amount_minor: Minor, taken_by_staff_id: z.string(), state: z.enum(['unverified', 'flagged']), from_business_date: z.string().optional(), from_z_no: z.number().int().positive().optional() }), // ⚠️ 05 v1.0.65 QA10-6 (R29 additive): an earlier day's payment still to verify; ⚠️ 05 v1.0.68 QA11-8: its DR number
    ),
  }).optional(),
  // ⚠️ 05 v1.0.41 DB-5 (R29 additive): per card machine, frozen at the close
  card_settlement: z
    .array(
      obj({
        machine_id: z.string(),
        name: z.string(),
        pos_total_minor: Minor,
        machine_total_minor: Minor.nullable(),
        difference_minor: Minor.nullable(),
        flagged: z.boolean(),
      }),
    )
    .optional(),
  // ⚠️ 05 v1.0.50 S1 (R29 additive): per card METHOD, frozen at the close (a Z issued before it has `card_settlement`
  // per machine instead, read as it was)
  card_methods: z
    .array(
      obj({
        mode_id: z.string(),
        name: z.string(),
        pos_total_minor: Minor,
        typed_total_minor: Minor.nullable(),
        difference_minor: Minor.nullable(),
        flagged: z.boolean(),
      }),
    )
    .optional(),
  // ⚠️ 05 v1.0.50 S5 (R29 additive): the day's wallet payments marked Not received (shortages on their shifts)
  not_received: obj({ count: Count, amount_minor: Minor, marked_by: z.array(z.string()).optional(), by_charge: z.array(obj({ charge: z.enum(['cashier', 'rider', 'restaurant']), count: Count, amount_minor: Minor })).optional() /* ⚠️ 12r v0.10 DP-12, R29 additive */ }).optional(), // ⚠️ 05 v1.0.68 QA11-5 (R29 additive)
  // ⚠️ 05 v1.0.102 DZ-2 (12 v1.6 §4.3 BL-4; R29 additive): RIDERS and DELIVERY OPEN, frozen at the close; absent = none
  delivery: obj({
    riders: z.array(
      obj({
        rider_staff_id: z.string(),
        floats_out_minor: NonNegativeMinor,
        floats_returned_minor: NonNegativeMinor,
        cod_collected_minor: Minor,
        short_loss_minor: NonNegativeMinor,
        short_owed_minor: NonNegativeMinor,
        owed_repaid_minor: NonNegativeMinor,
        owed_written_off_minor: NonNegativeMinor,
        extra_minor: NonNegativeMinor,
        trips: Count,
        delivered: Count,
        came_back: Count,
        avg_delivered_minutes: Count.nullable(),
        // ⚠️ 12r v0.10 (05 v1.0.116 B-1 (h), R29 additive)
        owed_covered_minor: NonNegativeMinor.optional(),
        owed_charged: obj({ count: Count, amount_minor: NonNegativeMinor }).optional(), // 12r QA R-74
        owed_lifted_minor: NonNegativeMinor.optional(),
        owed_returned_minor: NonNegativeMinor.optional(),
      }),
    ),
    open: obj({
      paid_out: obj({ count: Count, amount_minor: Minor }),
      refunds_owed: obj({ count: Count, amount_minor: Minor }),
      money_held: obj({ count: Count, amount_minor: Minor }),
      floats: z.array(obj({ rider_staff_id: z.string(), amount_minor: NonNegativeMinor, age_minutes: Count })),
      receivables: z.array(obj({ rider_staff_id: z.string(), amount_minor: NonNegativeMinor, from_business_date: BusinessDate })),
      // ⚠️ 12r v0.10 DP-11, §3.7a row 3 (R29 additive)
      door_open: obj({ count: Count, amount_minor: NonNegativeMinor }).optional(),
      door_not_checked: obj({ count: Count, amount_minor: NonNegativeMinor }).optional(),
    }),
    // ⚠️ 12r v0.10 §11.1 (05 v1.0.116 B-1 (f), R29 additive)
    door: obj({ returned: obj({ count: Count, amount_minor: NonNegativeMinor }), proved_later: z.array(obj({ mode_name: z.string(), amount_minor: NonNegativeMinor })) }).optional(),
  }).optional(),
}) satisfies z.ZodType<ReportDocInput>;

export const ZReportIssuedPayload = z
  .object({ business_date: BusinessDate, z_no: z.number().int().positive(), report: ZReportSchema })
  .strict()
  .refine((p) => p.report.business_date === p.business_date && p.report.z_no === p.z_no, {
    message: 'report.business_date / z_no equal the event’s',
    path: ['report'],
  });
export type ZReportIssuedPayload = z.infer<typeof ZReportIssuedPayload>;

export const ZReportIssued = defineEvent({ eventType: 'ZReportIssued', version: 1, payload: ZReportIssuedPayload });
