// ⚠️ 03a v1.2.20 (QA18-23, QA18-13; owner rulings 10 Dec 2026): a waiting line never fires later than its promise allows
// (FB-1: the overrun and late-Start shifts are capped at P − carry − cook − prep, P the promise shown — ready_by; a T bound
// would leave no room for F §4.7 D42's cascade, since placement already fires a line at its latest fit), and a line that leaves its station
// (Done, served / handed over) re-runs pass 1 there so shifted bookings move back earlier, never later (FB-2).
import { describe, expect, it } from 'vitest';
import { getTickIntents, lateStartShift, type EngineState, type TickDraft } from '../src/index';
import { at, doneEv, fireEv, fold, kitchen, M, orderEv, stamp, startEv, stationEv, submit, T0 } from './priority-kit';
import type { PosEvent } from '@pos/events';

let k = 0;
function asEvents(drafts: readonly TickDraft[], now: number): PosEvent[] {
  return drafts.map((d) => stamp({ ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: now, recorded_at: now, actor_id: null, device_id: 'hub', seq: (k += 1) } as PosEvent, now));
}
function pass(s: EngineState, now: number): EngineState {
  return fold(s, asEvents(getTickIntents(s, now), now));
}
const shiftEv = (id: string, by_ms: number, t: number): PosEvent => stationEv('ReservationsShifted', 'X', { station_id: 'X', cause: 'overrun', shifts: [{ order_item_id: id, by_ms }] }, t);
const served = (order_id: string, id: string, t: number): PosEvent => orderEv('ItemServed', order_id, { order_item_ids: [id], source: 'tap', served_at: t }, t);

// X and Y: capacity-1 slot stations (Waada Guard, freeze 2 min, keep 1 min), cascade_step_ms 60 s.
// A (X, cook 10) fired and started at 0; C (X, cook 5) is synced with C2 (Y, cook 25): T = +25, C fires at +20; its
// bound is P − carry − cook − prep (P = the takeaway's promise).
function base(withB: boolean): EngineState {
  let s = kitchen([{ station_id: 'X', capacity: 1 }, { station_id: 'Y', capacity: 1 }]);
  s = submit(s, 'O1', [{ id: 'A', station: 'X', cook: 10 * M }], T0).state;
  s = fold(s, [fireEv('X', ['A'], T0), startEv('O1', 'A', T0)]);
  if (withB) s = submit(s, 'O2', [{ id: 'B', station: 'X', cook: 10 * M }], T0).state;
  s = submit(s, 'O3', [{ id: 'C', station: 'X', cook: 5 * M, mode: 'sync' }, { id: 'C2', station: 'Y', cook: 25 * M, mode: 'sync' }], T0, { order_type: 'takeaway' }).state;
  return s;
}

describe('03a v1.2.20 FB-1: a shift never takes a fire past P − carry − cook − prep', () => {
  it('[03a FB-1, QA18-23] an overrunning line with a fired, unstarted line packed behind it: the waiting takeaway fires no later than P − cook', () => {
    let s = base(true);
    expect(s.orders.O3!.groups['O3:0']!.target_land_ms).toBe(at(25));
    expect(s.lines.C!.fire_ms).toBe(at(20));
    const P = s.orders.O3!.promise_ms!;
    expect(P).toBeGreaterThan(at(25)); // the takeaway padding: room for D42's cascade between T and P
    const bound = P - 5 * M;
    s = pass(s, at(10)); // B fires; nobody starts it; A overruns from +10
    expect(s.lines.B!.fired_at).toBe(at(10));
    let m = 11;
    for (; s.lines.C!.fired_at === null && m <= 60; m += 1) {
      s = pass(s, at(m));
      if (s.lines.C!.fired_at === null) expect(s.lines.C!.fire_ms, `+${m}`).toBeLessThanOrEqual(bound);
    }
    expect(s.lines.C!.fired_at).not.toBeNull();
    expect(s.lines.C!.fired_at!).toBeLessThanOrEqual(bound); // before the fix the cascade slid it with the clock, past P − cook
  });

  it('[03a FB-1] a late Start shifts nothing past the bound', () => {
    let s = base(true);
    s = pass(s, at(10));
    s = fold(s, [doneEv('O1', 'A', at(10))]);
    const shift = lateStartShift(s, 'B', at(15));
    const by = (shift?.payload.shifts ?? []).find((x) => x.order_item_id === 'C')?.by_ms ?? 0;
    expect(s.lines.C!.fire_ms! + by).toBeLessThanOrEqual(s.orders.O3!.promise_ms! - 5 * M);
  });
});

describe('03a v1.2.20 FB-2: a line that leaves its station pulls the shifted bookings back, never later', () => {
  it('[03a FB-2, QA18-23] Done on the blocker: a booking shifted past its bound moves back to it (pass 1, keep 1 min)', () => {
    let s = base(false);
    s = fold(s, [shiftEv('C', 3 * M, at(1))]); // as an uncapped overrun once did
    expect(s.lines.C!.fire_ms).toBe(at(23));
    s = fold(s, [doneEv('O1', 'A', at(5))]);
    expect(s.lines.C!.fire_ms).toBeLessThanOrEqual(at(20));
    expect(s.lines.C!.booked).toEqual({ start: s.lines.C!.fire_ms, end: s.lines.C!.fire_ms! + 5 * M, units: 1 });
  });

  it('[03a FB-2] served (handed over) without a Done: the same pull back', () => {
    let s = kitchen([{ station_id: 'X', capacity: 1 }, { station_id: 'Y', capacity: 1 }]);
    s = submit(s, 'O1', [{ id: 'A', station: 'X', cook: 10 * M }], T0).state;
    s = fold(s, [fireEv('X', ['A'], T0)]); // fired, never started
    s = submit(s, 'O3', [{ id: 'C', station: 'X', cook: 5 * M, mode: 'sync' }, { id: 'C2', station: 'Y', cook: 25 * M, mode: 'sync' }], T0, { order_type: 'takeaway' }).state;
    s = fold(s, [shiftEv('C', 3 * M, at(1))]);
    s = fold(s, [served('O1', 'A', at(5))]);
    expect(s.lines.C!.fire_ms).toBeLessThanOrEqual(at(20));
  });

  it('[03a FB-2] never later: a line ahead of its slot stays where it is', () => {
    let s = base(false);
    s = fold(s, [shiftEv('C', -5 * M, at(1))]);
    expect(s.lines.C!.fire_ms).toBe(at(15));
    s = fold(s, [doneEv('O1', 'A', at(5))]);
    expect(s.lines.C!.fire_ms).toBe(at(15));
  });
});
