import { describe, expect, it } from 'vitest';
import { parseEvent } from '../../index.js';

const payload = {
  order_id: 'N1',
  from_order_id: 'O1',
  change_id: 'C1',
  order: {
    first_placed_by: 'S1', order_type: 'takeaway', table_key: 'takeaway:N1', bill_key: 'takeaway:N1', adds_to_order_id: null, token: 12,
    business_date: '2027-01-02', held: false, pickup_at_ms: null, first_placed_at_ms: 1,
  },
  lines: [
    { order_item_id: 'L1', from_units: 1, units: 1, stage: 'cooking', point_id: 'P1', price: { price_minor: 100, extra_price_minor: 0, allocated_price_minor: null, options: [], line_total_minor: 100 } },
    { order_item_id: 'L2', from_units: 3, units: 2, new_order_item_id: 'L9', stage: 'served', point_id: null },
  ],
  groups: [{ group_id: 'N1:0', from_group_id: 'O1:0', target_land_ms: 5, promise_ms: 6, order_item_ids: ['L1'] }],
  replan: [],
  pack: ['L1'],
  fall_minor: 0,
  ok_alert_id: null,
  guest_has_not: [],
};
const event = (p: unknown) => ({
  event_id: 'E1', tenant_id: 'TN', branch_id: 'B1', stream_type: 'order', stream_id: 'N1', event_type: 'OrderLinesMoved', schema_version: 1,
  occurred_at: 1, recorded_at: 1, actor_id: 'S1', device_id: 'D1', seq: 1, payload: p,
});

describe('[21 §4] OrderLinesMoved v1', () => {
  it('reads back as written', () => {
    expect(parseEvent(JSON.parse(JSON.stringify(event(payload))))).toEqual(event(payload));
  });

  it('holds no name, phone or address: an unknown field is refused', () => {
    expect(() => parseEvent(event({ ...payload, customer_name: 'x' }))).toThrow();
    expect(() => parseEvent(event({ ...payload, order: { ...payload.order, phone: 'x' } }))).toThrow();
  });

  it('refuses itself as target, a group of another order, a line twice and a plan for a line that stays', () => {
    expect(() => parseEvent(event({ ...payload, from_order_id: 'N1' }))).toThrow();
    expect(() => parseEvent(event({ ...payload, groups: [{ ...payload.groups[0], group_id: 'O1:0' }] }))).toThrow();
    expect(() => parseEvent(event({ ...payload, lines: [payload.lines[0], payload.lines[0]] }))).toThrow();
    expect(() => parseEvent(event({ ...payload, replan: ['L7'] }))).toThrow();
  });
});
