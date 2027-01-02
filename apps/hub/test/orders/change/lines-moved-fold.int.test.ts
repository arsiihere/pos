import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, type TestHub } from '../../helpers/test-hub';
import { appendOrder, FX, openDay, openSeating, setZoneStock } from '../fixtures';
import { lineRow, movedEv, type MovedLine, orderRow, put as putOn } from './moves';

// 21 §4 (02b v1.0.79 CO-1 to CO-3): what the `orders` fold writes when dishes go to a new order.
let hub: TestHub;
afterEach(async () => {
  await hub.close();
});

const put = (stream_id: string, event_type: string, payload: object) => putOn(hub, stream_id, event_type, payload);
const moved = (from: string, to: string, ...rest: Parameters<typeof movedEv> extends [unknown, unknown, unknown, ...infer R] ? R : never) => movedEv(hub, from, to, ...rest);
const order = (id: string) => orderRow(hub, id);
const line = (id: string) => lineRow(hub, id);
const left = (id: string): number => {
  const l = line(id) as Record<string, number>;
  return l.refundable_minor! - l.comp_minor! - l.comp_voided_minor! - l.removed_minor! - l.refund_minor!;
};
async function table(lines: Parameters<typeof appendOrder>[1]['lines'], stock = false): Promise<string> {
  hub = await createTestHub();
  openDay(hub, { stock: { [FX.stock]: 100_000 } });
  openSeating(hub, { table_id: FX.zoneTable, seating_id: 'S1' });
  if (stock) setZoneStock(hub, FX.zone, FX.zoneItem, 20);
  return appendOrder(hub, { order_type: 'dine_in', seating_id: 'S1', lines }).order_id;
}

describe('[21 §4] orders: the new round', () => {
  it('a new order at the target: placed now, first placed then, by who took it, its ready time as it was', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.piece }]);
    const before = order(from);
    const at = put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'A' }], { pack: ['A'] }));
    expect(order('X')).toMatchObject({
      order_type: 'takeaway', table_key: 'takeaway:X', bill_key: 'takeaway:X', token: 9, placed_by: before.placed_by, placed_at: at,
      first_placed_at: before.placed_at, ready_at_ms: before.ready_at_ms, held: 0, cancelled_at: null, moved_to_order_id: null, moved_from_order_id: from, guest_member_id: null,
    });
    expect(line('A')).toMatchObject({ order_id: 'X', added_order_id: from, added_order_item_id: 'A', pack: 1 });
    expect(line('B')).toMatchObject({ order_id: from, added_order_id: from, pack: 0 });
    expect(order(from)).toEqual(before);
    // once more: where it was added never changes
    put('Y', 'OrderLinesMoved', moved('X', 'Y', [{ order_item_id: 'A' }], { order: { token: 10 } }));
    expect(line('A')).toMatchObject({ order_id: 'Y', added_order_id: from, added_order_item_id: 'A', pack: 0 });
    expect(order('Y')).toMatchObject({ first_placed_at: before.placed_at });
  });

  it('a table gets no bill key of its own; a car has its number; a round on hold has no ready time', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'A' }], { order: { order_type: 'dine_in', table_key: 'dine_in:S2', bill_key: 'dine_in:S2', token: null } }));
    expect(order('X')).toMatchObject({ bill_key: null, token: null });
    const car = moved(from, 'Y', [{ order_item_id: 'B' }], { order: { order_type: 'parking', table_key: 'parking:LEB77', bill_key: 'parking:LEB77:D', token: null, held: true, parking: { car_number: 'LEB77', car_type: 'mini' } } });
    put('Y', 'OrderLinesMoved', { ...car, groups: car.groups.map((g) => ({ ...g, promise_ms: null })) });
    expect(order('Y')).toMatchObject({ car_number: 'LEB77', car_type: 'mini', bill_key: 'parking:LEB77:D', held: 1, ready_at_ms: null });
  });

  it('its ready time is the later of what is planned again and what keeps its place; all planned again, the plan’s', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.piece }]);
    const was = order(from).ready_at_ms as number;
    const go = (src: string, to: string, token: number, replan: string[], promise_ms: number) => {
      const p = moved(src, to, [{ order_item_id: 'A' }, { order_item_id: 'B' }], { replan, order: { token } });
      const groups = ['A', 'B'].map((id, n) => {
        const g = p.groups.find((x) => x.order_item_ids.includes(id))!;
        return { ...g, group_id: `${to}:${n}`, order_item_ids: [id], promise_ms: replan.includes(id) ? promise_ms : g.promise_ms };
      });
      put(to, 'OrderLinesMoved', { ...p, groups });
      return order(to).ready_at_ms;
    };
    expect(go(from, 'X', 9, ['B'], was + 9_000_000)).toBe(was + 9_000_000);
    expect(go('X', 'Y', 10, ['B'], was - 60_000)).toBe(was + 9_000_000);
    expect(go('Y', 'Z', 11, ['A', 'B'], was - 60_000)).toBe(was - 60_000);
  });

  it('whose pieces went is not said, unless one guest took them all', async () => {
    const from = await table([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true }, { order_item_id: 'D', item_id: FX.zoneItem, quantity: 4, from_zone: true }, { order_item_id: 'E', item_id: FX.naan }], true);
    const set = hub.deps.db.prepare('UPDATE order_lines SET guest_units_json = ? WHERE order_item_id = ?');
    set.run('[{"member_id":"M1","units":3},{"member_id":"M2","units":2}]', 'C');
    set.run('[{"member_id":"M1","units":4}]', 'D');
    set.run('[{"member_id":"M1","units":1}]', 'E');
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'C', from_units: 5, units: 3, new_order_item_id: 'C2' }, { order_item_id: 'D', from_units: 4, units: 1, new_order_item_id: 'D2' }, { order_item_id: 'E' }]));
    expect(['C', 'C2', 'D', 'D2', 'E'].map((id) => line(id).guest_units_json)).toEqual([null, null, '[{"member_id":"M1","units":3}]', null, null]);
  });

  it('OrderEmptied: no longer live, and it says where it went', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }]);
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'A' }]));
    const at = put(from, 'OrderEmptied', { order_id: from, moved_to_order_id: 'X', change_id: 'C-X' });
    expect(order(from)).toMatchObject({ cancelled_at: at, moved_to_order_id: 'X' });
  });

  it('LinesPackSet sets the mark and takes it away', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    put(from, 'LinesPackSet', { order_id: from, order_item_ids: ['A', 'B'], pack: true });
    put(from, 'LinesPackSet', { order_id: from, order_item_ids: ['B'], pack: false });
    expect([line('A').pack, line('B').pack]).toEqual([1, 0]);
  });

  it('served_as is the type it was served in, and stays', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }]);
    expect(line('A').served_as).toBeNull();
    put(from, 'ItemServed', { order_item_ids: ['A'], source: 'tap' });
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'A' }]));
    put('X', 'ItemServed', { order_item_ids: ['A'], source: 'tap' });
    expect(line('A')).toMatchObject({ served_as: 'dine_in', order_id: 'X' });
  });
});

describe('[21 R-6] the price', () => {
  const at = (minor: number, units: number): MovedLine['price'] => ({ price_minor: minor, extra_price_minor: null, allocated_price_minor: null, options: [], line_total_minor: minor * units });

  it('only a line with a price of the target gets one', async () => {
    const from = await table([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'A', price: at(3_300, 1) }, { order_item_id: 'B' }]));
    expect(line('A')).toMatchObject({ price_minor: 3_300, line_total_minor: 3_300, refundable_minor: 3_300, unit_price_minor: 3_300 });
    expect(line('B')).toMatchObject({ price_minor: 3_000, line_total_minor: 3_000, refundable_minor: 3_000 });
  });

  it('pieces that left before are counted at the new share: removing the rest leaves nothing', async () => {
    const from = await table([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true }], true);
    put(from, 'ItemRemoved', { order_item_id: 'C', units: 2 });
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'C', price: at(16_500, 5) }]));
    expect(left('C')).toBe(3 * 16_500);
    put('X', 'ItemRemoved', { order_item_id: 'C' });
    expect(left('C')).toBe(0);
  });
});

describe('[21 §4] a part of one line', () => {
  it('3 of 5 cola go: pieces and money add up, what was removed or given free stays behind', async () => {
    const from = await table([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 6, from_zone: true }], true);
    put(from, 'ItemRemoved', { order_item_id: 'C', units: 1 });
    put(from, 'LineComped', { order_item_id: 'C', units: 1, value_minor: 15_000, reason_code: 'late', note: null, requester_staff_id: 'S', alert_id: null, approver_staff_id: null });
    const before = left('C');
    put('X', 'OrderLinesMoved', moved(from, 'X', [{ order_item_id: 'C', from_units: 6, units: 3, new_order_item_id: 'C2' }]));
    expect(line('C2')).toMatchObject({ order_id: 'X', added_order_id: from, added_order_item_id: 'C', units: 3, quantity: 3, line_total_minor: 45_000, removed_units: 0, comped_units: 0, served_as: 'dine_in' });
    expect(line('C2').added_seq).toBe(line('C').added_seq);
    expect(line('C')).toMatchObject({ order_id: from, units: 3, quantity: 3, line_total_minor: 45_000, removed_units: 1, comped_units: 1 });
    expect([left('C2'), left('C') + left('C2')]).toEqual([45_000, before]);
    put(from, 'ItemRemoved', { order_item_id: 'C' });
    expect(left('C')).toBe(0);
  });
});
