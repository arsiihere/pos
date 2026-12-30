import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 02q §3.11 B-3, §5.2 (table stream): the payment mode a guest chose with "Ask for the bill". Records no payment.
export const GuestBillAskedPayload = z
  .object({
    table_id: z.string(),
    seating_id: z.string(),
    visit_id: z.string(),
    mode_id: z.string(),
  })
  .strict();
export type GuestBillAskedPayload = z.infer<typeof GuestBillAskedPayload>;

export const GuestBillAsked = defineEvent({ eventType: 'GuestBillAsked', version: 1, payload: GuestBillAskedPayload });
