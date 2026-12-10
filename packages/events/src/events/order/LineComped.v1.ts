import { COMP_CATEGORIES, CONSUMER_KINDS } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 02b v1.0.2 §6.19 (stream order, id order_id); folded by 02a (P-1d), 02a SG-2.
export const LineCompedPayload = z
  .object({
    order_item_id: z.string(),
    units: z.number().int().min(1),
    value_minor: z.number().int(),
    reason_code: z.string(),
    note: z.string().nullable(),
    requester_staff_id: z.string(),
    alert_id: z.string().nullable(),
    approver_staff_id: z.string().nullable(),
    // ⚠️ Changed by 08c (02b row O-1 (1), 08 C§6.7, C9, C11): additive at v1, no version bump (R29); absent on an older
    // event reads as 'other' / no eater.
    comp_category: z.enum(COMP_CATEGORIES).optional(),
    consumed_by: z.string().nullable().optional(),
    consumed_by_kind: z.enum(CONSUMER_KINDS).nullable().optional(),
  })
  .strict();
export type LineCompedPayload = z.infer<typeof LineCompedPayload>;

export const LineComped = defineEvent({ eventType: 'LineComped', version: 1, payload: LineCompedPayload });
