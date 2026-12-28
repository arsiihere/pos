import { describe, expect, it } from 'vitest';
import { PosCommandSchema, PosEventSchema, StreamTypeSchema } from './envelope';

const validEvent = {
  event_id: '01JBF3Q8ZK4M2N6P7R9S0T1V2W',
  tenant_id: 't',
  branch_id: 'b',
  stream_type: 'order',
  stream_id: 's',
  event_type: 'OrderPlaced',
  schema_version: 1,
  payload: {},
  occurred_at: 1,
  recorded_at: 2,
  actor_id: null,
  device_id: 'd',
  seq: 1,
};

const validCommand = {
  command_id: 'c',
  tenant_id: 't',
  branch_id: 'b',
  command_type: 'SubmitOrder',
  payload: {},
  occurred_at: 1,
  actor_id: null,
  device_id: 'd',
};

describe('envelope', () => {
  it('[F §4.1] PosEventSchema rejects an unknown stream_type', () => {
    expect(PosEventSchema.safeParse({ ...validEvent, stream_type: 'device' }).success).toBe(false);
  });

  it('[F §4.1, 05 row F-1] bill stream parses: stream_type bill, stream id = bill_id', () => {
    const parsed = PosEventSchema.safeParse({ ...validEvent, stream_type: 'bill', stream_id: 'B1', event_type: 'BillOpened' });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.stream_type).toBe('bill');
    expect(StreamTypeSchema.options).toContain('bill');
  });

  it('[08d P0.2] inventory stream parses (F-1, 08 D S1): stream_type inventory, Zod only; the list is the old one plus inventory', () => {
    for (const stream_id of ['grn:G1', 'xfer:T1', 'waste:W1', 'sheet:BD1']) {
      const parsed = PosEventSchema.safeParse({ ...validEvent, stream_type: 'inventory', stream_id, event_type: 'GoodsReceived' });
      expect(parsed.success, stream_id).toBe(true);
      expect(parsed.success && parsed.data.stream_type).toBe('inventory');
    }
    expect(StreamTypeSchema.options).toEqual(['order', 'table', 'station', 'stock', 'shift', 'audit', 'hub', 'staff', 'bill', 'inventory', 'customer', 'delivery', 'supplier', 'purchase']); // ⚠️ 12 v1.3 F-1: + delivery; 14 v0.3 F-1: + supplier; 15 v0.2 F-1: + purchase
  });

  it('[13 v1.0 row F-1, Foundation v1.22] customer stream parses: stream_type customer, stream id = customer_id; Zod only', () => {
    const parsed = PosEventSchema.safeParse({ ...validEvent, stream_type: 'customer', stream_id: 'C1', event_type: 'CustomerCreated' });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.stream_type).toBe('customer');
    expect(StreamTypeSchema.options).toContain('customer');
    expect(StreamTypeSchema.options.at(-1)).toBe('purchase'); // ⚠️ 15 v0.2 F-1: purchase is now last (was supplier, 14 v0.3 F-1)
  });

  it('[F §4.1] PosCommandSchema requires command_id and device_id', () => {
    const withoutCommand: Record<string, unknown> = { ...validCommand };
    delete withoutCommand.command_id;
    const withoutDevice: Record<string, unknown> = { ...validCommand };
    delete withoutDevice.device_id;
    expect(PosCommandSchema.safeParse(withoutCommand).success).toBe(false);
    expect(PosCommandSchema.safeParse(withoutDevice).success).toBe(false);
  });
});
