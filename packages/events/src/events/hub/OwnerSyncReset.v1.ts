import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 07 v0.9.1 §5.2: the owner sync generation the cloud gave the hub (§6.2 reset). Actor: the admin; null for first_start.
// Folded only by `audit` (action owner_sync_reset, §1.4 R1).
export const OwnerSyncResetPayload = z
  .object({
    generation: z.number().int(),
    reason: z.enum(['first_start', 'admin']),
  })
  .strict();

export const OwnerSyncReset = defineEvent({
  eventType: 'OwnerSyncReset',
  version: 1,
  payload: OwnerSyncResetPayload,
});
