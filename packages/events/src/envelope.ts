import { z } from 'zod';

export const StreamTypeSchema = z.enum([
  'order',
  'table',
  'station',
  'stock',
  'shift',
  'audit',
  'hub',
  'staff',
  'bill', // 05 row F-1 (Foundation v1.14 §4.1): stream id = bill_id
  'inventory', // 08 Part D row F-1 (S1): grn:<grn_id>, xfer:<transfer_id>, waste:<waste_id>, sheet:<business_day_id>; Zod only, no DB CHECK; never replayed by the engine
  'customer', // ⚠️ Changed by 13 v1.0 (row F-1, Foundation v1.22 §4.1): stream id = customer_id; Zod only, no DB CHECK; replayed by 13's projection only
  // ⚠️ Changed by 12 v1.3 (row F-1, Foundation v1.22 §4.1): stream id = the root order_id, trip_id, settlement_id,
  // receivable_id or the permit's alert_id (12 §6.1); Zod only, no DB CHECK; replayed by 12's projection only
  'delivery',
  'supplier', // ⚠️ Changed by 14 v0.3 (row F-1, Foundation v1.23 §4.1): stream id = supplier_id; Zod only, no DB CHECK; replayed by 14's projection only
  'purchase', // ⚠️ Changed by 15 v0.2 (row F-1, Foundation v1.24 §4.1): stream id = order_id (8B: join_id); Zod only, no DB CHECK; replayed by 15's projection, the joins by 14's
]);

export const PosEventSchema = z.object({
  event_id: z.string(),
  tenant_id: z.string(),
  branch_id: z.string(),
  stream_type: StreamTypeSchema,
  stream_id: z.string(),
  event_type: z.string(),
  schema_version: z.number().int().positive(),
  payload: z.record(z.string(), z.unknown()),
  occurred_at: z.number().int(),
  recorded_at: z.number().int(),
  actor_id: z.string().nullable(),
  device_id: z.string(),
  seq: z.number().int(),
});

export type PosEvent = z.infer<typeof PosEventSchema>;

export const PosCommandSchema = z.object({
  command_id: z.string(),
  tenant_id: z.string(),
  branch_id: z.string(),
  command_type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  occurred_at: z.number().int(),
  actor_id: z.string().nullable(),
  device_id: z.string(),
});

export type PosCommand = z.infer<typeof PosCommandSchema>;

export type EventDraft = Omit<PosEvent, 'event_id' | 'seq' | 'recorded_at' | 'tenant_id' | 'branch_id'>;
