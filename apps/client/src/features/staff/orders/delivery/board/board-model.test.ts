import { describe, expect, it } from 'vitest';
import { buildBoard, lateMin, pickable, type BoardDelivery } from './board-model';

// 12 v1.4 §8 Delivery — Board (task 11), §6.3 Q1; frames Board, BoardRush, BoardEmpty (design hand-off 12, GAPS-board
// "exists" rows: sections, area groups, late, Paid / Not paid, cash to collect, 1 of 2 ready).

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
  ready: { points_ready: 0, points: 1 },
  ...o,
});

const travel = new Map([
  ['Garden Block', 15 * MIN],
  ['Lake View', 20 * MIN],
]);

describe('[12 v1.4 §8 Board] buildBoard', () => {
  it('kitchen = waiting and not every point ready, by promise; later today = promised past the later window', () => {
    const b = buildBoard({ deliveries: [d({ order_id: 'D2', promised_at: NOW + 30 * MIN }), d({ order_id: 'D1' }), d({ order_id: 'D9', promised_at: NOW + 6 * 60 * MIN })], riders: [] }, { nowMs: NOW, travelMs: travel });
    expect(b.kitchen.map((x) => x.order_id)).toEqual(['D1', 'D2']);
    expect(b.later.map((x) => x.order_id)).toEqual(['D9']);
    expect(b.counts).toEqual({ open: 3, late: 0 });
  });

  it('ready = waiting with every point ready, grouped by area (earliest promise first) with the ride time; came back first', () => {
    const ready = { points_ready: 1, points: 1 };
    const b = buildBoard(
      {
        deliveries: [
          d({ order_id: 'D16', ready, promised_at: NOW + 15 * MIN }),
          d({ order_id: 'D17', ready, area_name: 'Lake View', promised_at: NOW - 2 * MIN, late: true }),
          d({ order_id: 'D18', ready, promised_at: NOW + 20 * MIN }),
          d({ order_id: 'D11', state: 'came_back', area_name: 'Old Town', came_back_reason: 'wrong_address' }),
        ],
        riders: [],
      },
      { nowMs: NOW, travelMs: travel },
    );
    expect(b.cameBack.map((x) => x.order_id)).toEqual(['D11']);
    expect(b.areas.map((g) => [g.area_name, g.travel_ms, g.bags.map((x) => x.order_id)])).toEqual([
      ['Lake View', 20 * MIN, ['D17']],
      ['Garden Block', 15 * MIN, ['D16', 'D18']],
    ]);
    expect(b.readyCount).toBe(4);
    expect(b.counts).toEqual({ open: 4, late: 1 });
  });

  it('on the road: one lane per rider out (Q1 riders order), its stops out and delivered by promise', () => {
    const rider = { staff_id: 'S_O', name: 'Owais' };
    const b = buildBoard(
      {
        deliveries: [
          d({ order_id: 'D13', state: 'out', rider, trip_id: 'T1', promised_at: NOW + 10 * MIN }),
          d({ order_id: 'D10', state: 'delivered', rider, trip_id: 'T1', promised_at: NOW - 5 * MIN }),
        ],
        riders: [{ staff_id: 'S_O', name: 'Owais', out_deliveries: 1, out_since: NOW - 25 * MIN }],
      },
      { nowMs: NOW, travelMs: travel },
    );
    expect(b.lanes).toEqual([
      {
        staff_id: 'S_O',
        name: 'Owais',
        state: 'out', // ⚠️ 12 v1.5 DR-2 lane fields; a round-1 rider (no state) is out
        out_since: NOW - 25 * MIN,
        in_since: null,
        back_by: null,
        out_at: null, // ⚠️ 12 v1.5 §8 Board, DR-2: the trip's dispatch time for the time axis (none on a round-1 rider)
        behind_min: null,
        to_hand_in_minor: null,
        stops: [
          { order_id: 'D10', token_label: 'D10', done: true, late: false, promised_at: NOW - 5 * MIN },
          { order_id: 'D13', token_label: 'D13', done: false, late: false, promised_at: NOW + 10 * MIN },
        ],
        earlier: [], // 12 delivery QA ui (bug 41): no earlier trip on a round-1 rider
        to_collect_minor: 200_000,
      },
    ]);
    expect(b.roadCount).toBe(2);
  });

  it('a rider back with only delivered keys still has a lane (out_since from the earliest stop is unknown: null)', () => {
    const rider = { staff_id: 'S_F', name: 'Faisal' };
    const b = buildBoard({ deliveries: [d({ order_id: 'D3', state: 'delivered', rider, trip_id: 'T0' })], riders: [] }, { nowMs: NOW, travelMs: travel });
    expect(b.lanes.map((l) => [l.name, l.out_since, l.stops.map((s) => s.done)])).toEqual([['Faisal', null, [true]]]);
  });

  it('empty', () => {
    const b = buildBoard({ deliveries: [], riders: [] }, { nowMs: NOW, travelMs: travel });
    expect(b.empty).toBe(true);
  });
});

describe('[12 v1.4 R-2] pickable', () => {
  it('a ready waiting bag or a came-back bag, not a prepaid one not paid (R-2 not_paid)', () => {
    const ready = { points_ready: 2, points: 2 };
    expect(pickable(d({ order_id: 'A', ready }))).toBe(true);
    expect(pickable(d({ order_id: 'B', state: 'came_back' }))).toBe(true);
    expect(pickable(d({ order_id: 'C', ready, pay_plan: 'prepaid', paid: false }))).toBe(false);
    expect(pickable(d({ order_id: 'E', ready, pay_plan: 'prepaid', paid: true }))).toBe(true);
    expect(pickable(d({ order_id: 'F' }))).toBe(false);
    expect(pickable(d({ order_id: 'G', state: 'out', ready }))).toBe(false);
  });
});

describe('lateMin', () => {
  it('whole minutes past the promise for a late bag, else null', () => {
    expect(lateMin(d({ order_id: 'A', late: true, promised_at: NOW - 2 * MIN - 5_000 }), NOW)).toBe(2);
    expect(lateMin(d({ order_id: 'A', late: false, promised_at: NOW - 2 * MIN }), NOW)).toBeNull();
  });
});

// ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21, part A): a pay-first delivery sent held (Q1 `held`) is not in the
// kitchen — it waits for its payment, apart, and is never picked for a trip
describe('[12 v1.6 R3-07 D-23 (A)] a held pay-first delivery', () => {
  it('is in "Waiting for payment", not in the kitchen or later today; not pickable', () => {
    const held = d({ order_id: 'D8', pay_plan: 'prepaid', held: true });
    const b = buildBoard({ deliveries: [held, d({ order_id: 'D1' })], riders: [] }, { nowMs: NOW, travelMs: travel });
    expect(b.toPay.map((x) => x.order_id)).toEqual(['D8']);
    expect(b.kitchen.map((x) => x.order_id)).toEqual(['D1']);
    expect(b.later).toEqual([]);
    expect(pickable(held)).toBe(false);
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 21:15, D-24 → R3-26): a WAITING key the kitchen dropped (03a §3.3 abandon, Q1
// `kitchen_dropped`) leaves In the kitchen (and its count) for Needs a look at the bottom of the board; it can be picked
// for a trip (Dispatch), the money rules (prepaid not paid, blacklisted) unchanged.
describe('[12 v1.6 D-24; QA R3-26] a delivery dropped by the kitchen', () => {
  const H4 = 4 * 60 * MIN;
  it('not in the kitchen, Later today or Ready to go: in needsLook, by promise', () => {
    const dropped = d({ order_id: 'D4', promised_at: NOW - 200 * MIN, late: true, kitchen_dropped: { no_tap_ms: H4 } });
    const droppedReady = d({ order_id: 'D6', ready: { points_ready: 1, points: 1 }, promised_at: NOW - 100 * MIN, kitchen_dropped: { no_tap_ms: H4 } });
    const droppedLater = d({ order_id: 'D7', promised_at: NOW + 6 * 60 * MIN, kitchen_dropped: { no_tap_ms: H4 } });
    const b = buildBoard({ deliveries: [dropped, droppedLater, d({ order_id: 'D1' }), droppedReady], riders: [] }, { nowMs: NOW, travelMs: travel });
    expect(b.kitchen.map((x) => x.order_id)).toEqual(['D1']);
    expect(b.later).toEqual([]);
    expect(b.areas).toEqual([]);
    expect(b.readyCount).toBe(0);
    expect(b.needsLook.map((x) => x.order_id)).toEqual(['D4', 'D6', 'D7']);
    expect(b.counts.open).toBe(4);
  });

  it('a dropped key may be picked for a trip (Dispatch); a prepaid unpaid or blacklisted one still not; a held one is never dropped', () => {
    expect(pickable(d({ order_id: 'D4', kitchen_dropped: { no_tap_ms: H4 } }))).toBe(true);
    expect(pickable(d({ order_id: 'D5', pay_plan: 'prepaid', kitchen_dropped: { no_tap_ms: H4 } }))).toBe(false);
    expect(pickable(d({ order_id: 'D5', pay_plan: 'prepaid', paid: true, kitchen_dropped: { no_tap_ms: H4 } }))).toBe(true);
    const held = d({ order_id: 'D8', pay_plan: 'prepaid', held: true, kitchen_dropped: { no_tap_ms: H4 } });
    expect(buildBoard({ deliveries: [held], riders: [] }, { nowMs: NOW, travelMs: travel }).toPay.map((x) => x.order_id)).toEqual(['D8']);
  });
});
