import { describe, expect, it } from 'vitest';
import type { BoardDelivery, BoardRider } from '../shared/board-types';
import { backForMin, buildBoard, findDeliveries, firstName, readyBehindMin, readyInMin, sendRiders, withLate } from './board-model';

// ⚠️ 12 v1.5 §8 Board (§11 task 11b; DR-1, DR-2, DR-5, DR-15, 12-Q45; tests 75, 79): the board's v1.5 parts — riders
// from the day's attendance (free / out / not in), lanes with the trip's stops in dispatch order and back-by, Send only
// for a rider marked in and free, find by phone / name / area / D-number, "Back for n min", "ready in n min".

const MIN = 60_000;
const NOW = 1_000 * MIN;
const d = (o: Partial<BoardDelivery> & { order_id: string }): BoardDelivery => ({
  bill_key: `delivery:${o.order_id}`,
  token_label: o.order_id,
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 100_000,
  promised_at: NOW + 20 * MIN,
  late: false,
  ready: { points_ready: 1, points: 1 },
  ...o,
});
const owais = { staff_id: 'S_O', name: 'Owais' };
const stop = (order_id: string, state = 'out') => ({ order_id, token_label: order_id, area_name: 'Lake View', promised_at: NOW, state });
const riders: BoardRider[] = [
  { staff_id: 'S_O', name: 'Owais', state: 'out', in_since: NOW - 90 * MIN, out_deliveries: 2, out_since: NOW - 25 * MIN, trip: { trip_id: 'T1', dispatched_at: NOW - 25 * MIN, stops: [stop('D13'), stop('D10', 'delivered')], back_by: NOW + 16 * MIN }, to_hand_in_minor: 284_000 },
  { staff_id: 'S_N', name: 'Naveed', state: 'out', in_since: NOW - 120 * MIN, out_deliveries: 1, out_since: NOW - 60 * MIN, trip: { trip_id: 'T2', dispatched_at: NOW - 60 * MIN, stops: [stop('D8')], back_by: NOW - 14 * MIN }, to_hand_in_minor: 50_000 },
  { staff_id: 'S_A', name: 'Asad', state: 'free', in_since: NOW - 18 * MIN, out_deliveries: 0, to_hand_in_minor: 0 },
  { staff_id: 'S_K', name: 'Kashif', state: 'not_in', out_deliveries: 0, to_hand_in_minor: 0 },
];
const deliveries = [
  d({ order_id: 'D10', state: 'delivered', rider: owais, trip_id: 'T1' }),
  d({ order_id: 'D13', state: 'out', rider: owais, trip_id: 'T1' }),
  d({ order_id: 'D8', state: 'out', rider: { staff_id: 'S_N', name: 'Naveed' }, trip_id: 'T2' }),
  d({ order_id: 'D16', customer_name: 'Rania Khan', phone: '03001234567', items_count: 4 }),
];

describe('[12 v1.5 DR-2, DR-15] riders from attendance', () => {
  it('a lane per rider in today (out first in Q1 order, then free); not-in riders only in the roster', () => {
    const b = buildBoard({ deliveries, riders }, { nowMs: NOW, travelMs: new Map() });
    expect(b.lanes.map((l) => [l.name, l.state])).toEqual([
      ['Owais', 'out'],
      ['Naveed', 'out'],
      ['Asad', 'free'],
    ]);
    expect(b.roster.map((r) => [r.name, r.state])).toEqual([
      ['Owais', 'out'],
      ['Naveed', 'out'],
      ['Asad', 'free'],
      ['Kashif', 'not_in'],
    ]);
  });

  it("a lane's stops follow the trip's dispatch order; back-by, behind, cash to hand in, in since", () => {
    const b = buildBoard({ deliveries, riders }, { nowMs: NOW, travelMs: new Map() });
    const o = b.lanes[0]!;
    expect(o.stops.map((s) => [s.token_label, s.done])).toEqual([
      ['D13', false],
      ['D10', true],
    ]);
    expect([o.back_by, o.behind_min, o.to_hand_in_minor, o.in_since]).toEqual([NOW + 16 * MIN, null, 284_000, NOW - 90 * MIN]);
    expect(b.lanes[1]!.behind_min).toBe(14);
    expect(b.lanes[2]!.stops).toEqual([]);
  });

  it('[12-Q45] Send only for a rider marked in and free', () => {
    const b = buildBoard({ deliveries, riders }, { nowMs: NOW, travelMs: new Map() });
    expect(sendRiders(b).map((l) => l.name)).toEqual(['Asad']);
  });

  it('a round-1 Q1 (riders without state) keeps one lane per rider out, none free to send', () => {
    const b = buildBoard({ deliveries: deliveries.slice(0, 2), riders: [{ staff_id: 'S_O', name: 'Owais', out_deliveries: 1, out_since: NOW - 25 * MIN }] }, { nowMs: NOW, travelMs: new Map() });
    expect(b.lanes.map((l) => [l.name, l.state])).toEqual([['Owais', 'out']]);
    expect(sendRiders(b)).toEqual([]);
  });

  it('paused areas from Q1 (DR-5), keyed by area id', () => {
    const b = buildBoard({ deliveries, riders, paused_areas: [{ area_id: 'A4', until_ms: NOW + 60 * MIN }] }, { nowMs: NOW, travelMs: new Map() });
    expect(b.paused.get('A4')).toBe(NOW + 60 * MIN);
  });
});

describe('[12 v1.5 DR-1, test 75] find, names, times', () => {
  it('find by phone digits, name, area or D-number; empty query finds nothing', () => {
    const all = [...deliveries, d({ order_id: 'D12', customer_name: 'Omar', phone: '0300-9999999', area_name: 'Lake View' })];
    expect(findDeliveries(all, '9999').map((x) => x.order_id)).toEqual(['D12']);
    expect(findDeliveries(all, 'rania').map((x) => x.order_id)).toEqual(['D16']);
    expect(findDeliveries(all, 'lake').map((x) => x.order_id)).toEqual(['D12']);
    expect(findDeliveries(all, 'd13').map((x) => x.order_id)).toEqual(['D13']);
    expect(findDeliveries(all, '  ')).toEqual([]);
  });

  it('12 delivery QA ui (bug 21): past the kitchen estimate, whole minutes behind; none before it or without one', () => {
    expect(readyBehindMin(d({ order_id: 'X', ready_eta_ms: NOW - 3 * MIN - 10_000 }), NOW)).toBe(3);
    expect(readyBehindMin(d({ order_id: 'X', ready_eta_ms: NOW - 10_000 }), NOW)).toBe(0);
    expect(readyBehindMin(d({ order_id: 'X', ready_eta_ms: NOW + MIN }), NOW)).toBeNull();
    expect(readyBehindMin(d({ order_id: 'X', ready_eta_ms: null }), NOW)).toBeNull();
  });

  it('first name, "back for n min" and "ready in n min"', () => {
    expect(firstName('Rania Khan')).toBe('Rania');
    expect(firstName(null)).toBeNull();
    expect(backForMin(d({ order_id: 'X', state: 'came_back', came_back_at: NOW - 12 * MIN - 5_000 }), NOW)).toBe(12);
    expect(backForMin(d({ order_id: 'X', state: 'waiting', came_back_at: NOW - MIN }), NOW)).toBeNull();
    expect(readyInMin(d({ order_id: 'X', ready: { points_ready: 0, points: 1 }, ready_eta_ms: NOW + 3 * MIN + 10_000 }), NOW)).toBe(4);
    expect(readyInMin(d({ order_id: 'X', ready_eta_ms: null }), NOW)).toBeNull();
  });
});

// 12 delivery QA ui (owner QA round 2, bug 41; 12 v1.6 §8 Board, DR-2): a rider's DELIVERED keys stay on the board until
// the cash is settled, also after he left on his next trip. Only the open trip's stops go on the time axis; the earlier
// trip's delivered keys are kept apart (they were drawn after the trip's stops and pushed them left by 20 min).
describe('[12 v1.6 DR-2; QA bug 41] an earlier trip\'s delivered keys stay off the open trip', () => {
  it('the lane holds the open trip\'s stops; the earlier delivered key is in `earlier`', () => {
    const asad = { staff_id: 'S_A', name: 'Asad' };
    const rs: BoardRider[] = [
      { staff_id: 'S_A', name: 'Asad', state: 'out', out_deliveries: 2, out_since: NOW - 5 * MIN, trip: { trip_id: 'T9', dispatched_at: NOW - 5 * MIN, stops: [stop('D14'), stop('D15')], back_by: NOW + 30 * MIN } },
    ];
    const ds = [
      d({ order_id: 'D5', state: 'delivered', rider: asad, trip_id: 'T3', promised_at: NOW + 35 * MIN }),
      d({ order_id: 'D14', state: 'out', rider: asad, trip_id: 'T9', promised_at: NOW + 28 * MIN }),
      d({ order_id: 'D15', state: 'out', rider: asad, trip_id: 'T9', promised_at: NOW + 33 * MIN }),
    ];
    const lane = buildBoard({ deliveries: ds, riders: rs }, { nowMs: NOW, travelMs: new Map() }).lanes[0]!;
    expect(lane.stops.map((s) => s.token_label)).toEqual(['D14', 'D15']);
    expect(lane.earlier.map((s) => [s.token_label, s.done])).toEqual([['D5', true]]);
  });

  it('no open trip (a round-1 hub): every key stays in the lane', () => {
    const asad = { staff_id: 'S_A', name: 'Asad' };
    const ds = [d({ order_id: 'D5', state: 'delivered', rider: asad, trip_id: 'T3' }), d({ order_id: 'D14', state: 'out', rider: asad, trip_id: 'T9' })];
    const lane = buildBoard({ deliveries: ds, riders: [] }, { nowMs: NOW, travelMs: new Map() }).lanes[0]!;
    expect(lane.stops.map((s) => s.token_label).sort()).toEqual(['D14', 'D5']);
    expect(lane.earlier).toEqual([]);
  });
});

// 12 delivery QA ui (owner QA round 2, bug 31): the hub's `late` is computed when the board is read (Q1: WAITING or
// OUT and now > promise). On an open board the clock ticks, so a delivery whose promise passes turns late without a
// refresh, by the same rule.
describe('[12 v1.6 §8 Board; QA bug 31] lateness advances on an open board', () => {
  it('a waiting or out delivery past its promise is late by the tick; delivered / came back are not', () => {
    const ds = [
      d({ order_id: 'D4', promised_at: NOW - 2 * MIN, late: false }),
      d({ order_id: 'D6', state: 'out', rider: owais, promised_at: NOW - MIN, late: false }),
      d({ order_id: 'D7', state: 'delivered', rider: owais, promised_at: NOW - 9 * MIN, late: false }),
      d({ order_id: 'D9', promised_at: NOW + MIN, late: false }),
    ];
    const lateOf = withLate(ds, NOW);
    expect(lateOf.map((x) => [x.order_id, x.late])).toEqual([
      ['D4', true],
      ['D6', true],
      ['D7', false],
      ['D9', false],
    ]);
    const b = buildBoard({ deliveries: ds, riders: [] }, { nowMs: NOW, travelMs: new Map() });
    expect(b.counts.late).toBe(2);
    expect(b.kitchen.length + b.areas.flatMap((g) => g.bags).length).toBe(2);
    expect(b.areas.flatMap((g) => g.bags).find((x) => x.order_id === 'D4')!.late).toBe(true);
  });
});
