import { describe, expect, it } from 'vitest';
import { ItemRemovedPayload, LinePriceSetPayload, LinesPackSetPayload, OrderEmptiedPayload } from '../../index.js';

// 21 §4: the other events of a change, and the two optional additions to events that exist.
describe('[21 §4] OrderEmptied, LinesPackSet', () => {
  it('OrderEmptied names where the order went, and nothing else may stand in it', () => {
    const p = { order_id: 'O1', moved_to_order_id: 'O2', change_id: 'C1' };
    expect(OrderEmptiedPayload.parse(p)).toEqual(p);
    expect(OrderEmptiedPayload.safeParse({ ...p, phone: '1' }).success).toBe(false);
    expect(OrderEmptiedPayload.safeParse({ ...p, moved_to_order_id: 'O1' }).success).toBe(false);
  });

  it('LinesPackSet says it for at least one dish, each once', () => {
    const p = { order_id: 'O1', order_item_ids: ['A', 'B'], pack: true };
    expect(LinesPackSetPayload.parse(p)).toEqual(p);
    expect(LinesPackSetPayload.safeParse({ ...p, order_item_ids: [] }).success).toBe(false);
    expect(LinesPackSetPayload.safeParse({ ...p, order_item_ids: ['A', 'A'] }).success).toBe(false);
    expect(LinesPackSetPayload.safeParse({ ...p, customer_name: 'x' }).success).toBe(false);
  });
});

describe('[21 §4] the charge line of a delivery that changes its type', () => {
  it('ItemRemoved takes the cause order_change, and is without it what it was', () => {
    expect(ItemRemovedPayload.parse({ order_item_id: 'A', cause: 'order_change' })).toEqual({ order_item_id: 'A', cause: 'order_change' });
    expect(ItemRemovedPayload.parse({ order_item_id: 'A' })).toEqual({ order_item_id: 'A' });
    expect(ItemRemovedPayload.safeParse({ order_item_id: 'A', cause: 'other' }).success).toBe(false);
  });
  it('LinePriceSet takes the reason order_change', () => {
    const p = { order_item_id: 'A', price_minor: 0, reason: 'order_change', note_id: null };
    expect(LinePriceSetPayload.parse(p)).toEqual(p);
  });
});
