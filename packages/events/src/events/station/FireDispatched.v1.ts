import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 03a §4.2 (station / station_id): due_at = the line's (load's) planned fire_ms at dispatch (v0.5 G4-1 #24);
// load_id = `station_id:earliest order_item_id` (§3.3), a name, not membership; 'missed' dropped (G4-1 #16).
export const FireDispatchedPayload = z.object({
  station_id: z.string(),
  order_item_ids: z.array(z.string()).min(1),
  load_id: z.string().nullable(),
  due_at: z.number().int(),
  reason: z.enum(['scheduled', 'early_fill', 'pulled']),
  // ⚠️ 05 v1.0.50 S6 (R29 additive): fired by the closing payment of a dine-in / parking bill — the ticket says PAID
  paid: z.literal(true).optional(),
  // ⚠️ 03b v1.0.35 KQ21-10 (QA21-10, R29 additive): with `paid`, fired by the pay prompt's Send now (02b DN-B61
  // `SendHeldOrder { at_pay: true }`) BEFORE the money is taken — a paid fire in every other way (the held round goes
  // now, held clears, the KDS lists it), but neither the line nor its ticket says PAID
  at_pay: z.literal(true).optional(),
});
export type FireDispatchedPayload = z.infer<typeof FireDispatchedPayload>;

export const FireDispatched = defineEvent({ eventType: 'FireDispatched', version: 1, payload: FireDispatchedPayload });
