import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { countShape } from './count.js';

// 05 §6.19, §6.29 (stream shift): a drawer handover count.
// ⚠️ 05 v1.0.40 DG-7 (owner 2026-11-29 DESK-QA, D-3): the handover names who takes over — `to_staff_id` and the
// receiver's new drawer shift `to_shift_id` (R29 additive, optional: absent on a pre-v1.0.40 handover, which kept the
// shift open). From v1.0.40 the giver's shift is counted and closed in the same transaction (ShiftCounted +
// ShiftClosed) and the receiver's ShiftOpened follows.
export const HandoverCountedPayload = z
  .object({ ...countShape, to_staff_id: z.string().optional(), to_shift_id: z.string().optional() })
  .strict()
  .refine((p) => p.variance_minor === p.counted_minor - p.expected_minor, { message: 'difference = counted − expected', path: ['variance_minor'] });
export type HandoverCountedPayload = z.infer<typeof HandoverCountedPayload>;

export const HandoverCounted = defineEvent({ eventType: 'HandoverCounted', version: 1, payload: HandoverCountedPayload });
