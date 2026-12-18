import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 10 v0.19 §5 (Foundation v1.21 E-1): P2 self-update, declared only; nothing writes it in Part P.
// Stream `hub`, stream id = the branch id.
export const HubUpdatedPayload = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    build: z.string().min(1),
  })
  .strict();

export const HubUpdated = defineEvent({
  eventType: 'HubUpdated',
  version: 1,
  payload: HubUpdatedPayload,
});
