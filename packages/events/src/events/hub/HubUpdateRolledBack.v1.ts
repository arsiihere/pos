import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 10 v0.19 §5 (Foundation v1.21 E-1): P2 self-update rolled back, declared only; nothing writes it in Part P.
// Stream `hub`, stream id = the branch id.
export const HubUpdateRolledBackPayload = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

export const HubUpdateRolledBack = defineEvent({
  eventType: 'HubUpdateRolledBack',
  version: 1,
  payload: HubUpdateRolledBackPayload,
});
