import { AlertDetailsBase } from '@pos/events';
import { z } from 'zod';
import type { StaffDirectory } from '../auth/staff-directory.js';
import { defineAlertKind } from '../alerts/kinds.js';
import { mayClaim } from '../tables/claim.js';

// 02q §6.5. At module top level, as every kind: they exist before boot replays the `alerts` projection (01d P-8). The
// card and the lock text name the table, never a guest.

export const guestOrderKind = defineAlertKind({
  kind: 'guest_order',
  family: 'action',
  subject: 'order',
  steps: [{ at: { ms: 0 }, to: [{ target: 'raised_target', set: 'recipient' }] }],
  closes_on: { after_ms: 600_000 },
  values_schema: z.object({ order_id: z.string().min(1), table_id: z.string().min(1), seating_id: z.string().min(1), table_label: z.string() }),
  /** `quantity` = its items; `reason` = the allergy notes (R2-7) */
  details_schema: AlertDetailsBase.pick({ quantity: true, reason: true }).strict(),
  lead_fallback: true,
  for_card: true, // B-16 (QA P4-5): the manager in an order taker's place reads the word, the dishes, the allergy
  expires_at_day_close: true,
  silent: false,
  labels: { card: 'alert.guest_order.card', lock: 'alert.guest_order.lock' },
  link: (v) => ({ type: 'table', table_id: v.table_id, seating_id: v.seating_id }),
  request: null,
});

/** B-3a: a guest's "Bill please" of this seating; it ends when the bill is paid. */
export const isBillAsk = (a: { kind: string; values: Record<string, unknown> }, seating_id: string | undefined): boolean =>
  a.kind === 'guest_call' && a.values['reason'] === 'bill' && seating_id !== undefined && a.values['seating_id'] === seating_id;

export const guestCallKind = defineAlertKind({
  kind: 'guest_call',
  family: 'action',
  subject: 'table',
  steps: [{ at: { ms: 0 }, to: [{ target: 'raised_target', set: 'recipient' }] }],
  closes_on: { after_ms: 900_000 },
  values_schema: z.object({
    visit_id: z.string().min(1),
    table_id: z.string().min(1),
    /** null = nobody sits there yet */
    seating_id: z.string().min(1).nullable(),
    reason: z.enum(['shortcut', 'bill', 'dirty', 'not_sent']),
    shortcut_id: z.string().min(1).optional(),
    mode_id: z.string().min(1).optional(),
    /** B-3c: the first tap, when the call rings anew at another table or person */
    first_at: z.number().int().optional(),
    table_label: z.string(),
    /** 'floor': raised to all who may take orders; only those who may claim this table get it */
    reach: z.literal('floor').optional(),
  }),
  /** `lines` = what did not go; `reason` = the owner's word for the shortcut, or the payment mode's name */
  details_schema: AlertDetailsBase.pick({ lines: true, reason: true }).strict(),
  lead_fallback: true,
  for_card: true, // B-16 (QA P4-5): the manager in an order taker's place reads the word, the dishes, the allergy
  expires_at_day_close: true,
  silent: false,
  labels: { card: 'alert.guest_call.card', lock: 'alert.guest_call.lock', lock_variants: ['alert.guest_call.lock_shortcut', 'alert.guest_call.lock_bill', 'alert.guest_call.lock_dirty'] },
  link: (v) => (v.seating_id === null ? null : { type: 'table', table_id: v.table_id, seating_id: v.seating_id }),
  request: null,
  excludesStaff: (v, staff_id: string, directory: StaffDirectory) => v.reach === 'floor' && !mayClaim(directory, staff_id, v.table_id),
});
