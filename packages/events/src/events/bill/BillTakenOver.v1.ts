import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter): `TakeOverBill` moved a live bill hold to
// the caller's device. The hold itself is hub state (`bill_holds`), never events; this is the money-trail fact (audit
// action `bill_taken_over`): the device and staff that held it, and who took it over (`by_staff_id`; the envelope's
// device is the new holder). Ids only.
export const BillTakenOverPayload = z
  .object({
    bill_id: z.string(),
    from_device_id: z.string(),
    from_staff_id: z.string(),
    by_staff_id: z.string(),
  })
  .strict();
export type BillTakenOverPayload = z.infer<typeof BillTakenOverPayload>;

export const BillTakenOver = defineEvent({ eventType: 'BillTakenOver', version: 1, payload: BillTakenOverPayload });
