import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 10 v0.19 §5, A24e (Foundation v1.21 E-1): the manager's Confirm, in one transaction with 05's
// `AdvanceInvoiceNumbers { reason: 'restore', floors }`; clears the hold (A24d). Stream `hub`, stream id = the
// branch id. `by` = the admin's actor id; `floors` per series; `jump` = max(10 000, 5 000 × days) (HA16-1).
export const RestoreConfirmedPayload = z
  .object({
    by: z.string().min(1),
    floors: z
      .object({
        sale: z.number().int().nonnegative(),
        credit: z.number().int().nonnegative(),
      })
      .strict(),
    jump: z.number().int().min(10_000),
  })
  .strict();
export type RestoreConfirmedPayload = z.infer<typeof RestoreConfirmedPayload>;

export const RestoreConfirmed = defineEvent({
  eventType: 'RestoreConfirmed',
  version: 1,
  payload: RestoreConfirmedPayload,
});
