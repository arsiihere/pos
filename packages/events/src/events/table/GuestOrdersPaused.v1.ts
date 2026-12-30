import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 02q §3.2 V-12, §5.2 (table stream): staff stopped or allowed phone orders at one table (audit log).
export const GuestOrdersPausedPayload = z
  .object({
    table_id: z.string(),
    paused: z.boolean(),
    by_staff_id: z.string(),
  })
  .strict();
export type GuestOrdersPausedPayload = z.infer<typeof GuestOrdersPausedPayload>;

export const GuestOrdersPaused = defineEvent({ eventType: 'GuestOrdersPaused', version: 1, payload: GuestOrdersPausedPayload });
