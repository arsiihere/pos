// ⚠️ 03a v1.2.20 EF-1 (owner ruling 10 Dec 2026): early fill per free slot. When a line leaves a slot station (Done /
// served / handed over / cancelled) and a unit frees, the waiting lines that are late only because of the queue
// (isQueued) fire now, in queue order, one per free unit. A line held back to finish together with something else (a
// naan timed to a karahi, a pickup, a held round) keeps its planned time. A batch station: when it is free, the next
// waiting load whose members are all queued fires now.
import { describe, expect, it } from 'vitest';
import { getTickIntents, isQueued, nextDueAt, stationsLive, type EngineState, type TickDraft } from '../src/index';
import { at, batchStation, doneEv, fold, kitchen, M, stamp, startEv, submit, T0 } from './priority-kit';
import type { PosEvent } from '@pos/events';

let k = 0;
function asEvents(drafts: readonly TickDraft[], now: number): PosEvent[] {
  return drafts.map((d) => stamp({ ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: now, recorded_at: now, actor_id: null, device_id: 'hub', seq: (k += 1) } as PosEvent, now));
}
function pass(s: EngineState, now: number): EngineState {
  return fold(s, asEvents(getTickIntents(s, now), now));
}
const fills = (s: EngineState, now: number) =>
  getTickIntents(s, now).flatMap((d) => (d.event_type === 'FireDispatched' && (d.payload as { reason: string }).reason === 'early_fill' ? (d.payload as { order_item_ids: string[] }).order_item_ids : []));

// Karahi K: 4 slots. K1–K4 fire at 0 and start (20 min each); K5 and K6 (two more orders) queue behind them.
function fullKarahi(extra: (s: EngineState) => EngineState = (s) => s): EngineState {
  let s = kitchen([{ station_id: 'K', capacity: 4 }, batchStation('B', { capacity: 12 })]);
  for (const n of [1, 2, 3, 4]) s = submit(s, `O${n}`, [{ id: `K${n}`, station: 'K', cook: 20 * M }], T0).state;
  s = pass(s, T0);
  for (const n of [1, 2, 3, 4]) s = fold(s, [startEv(`O${n}`, `K${n}`, T0)]);
  return extra(s);
}

describe('03a v1.2.20 EF-1: early fill per free slot', () => {
  it('[03a EF-1] a 4-slot Karahi full, one finishes early: the next queued karahi fires at once, one per free slot', () => {
    let s = fullKarahi((x) => submit(submit(x, 'O5', [{ id: 'K5', station: 'K', cook: 20 * M }], at(1)).state, 'O6', [{ id: 'K6', station: 'K', cook: 20 * M }], at(1)).state);
    expect(s.lines.K5!.fire_ms).toBeGreaterThanOrEqual(at(19));
    expect(isQueued(s, s.lines.K5!, at(8))).toBe(true);
    expect(fills(s, at(8))).toEqual([]); // no unit free
    s = fold(s, [doneEv('O1', 'K1', at(8))]);
    expect(nextDueAt(s, at(8))).toBe(at(8));
    expect(fills(s, at(8))).toEqual(['K5']); // one free unit: the queue's first only
    s = pass(s, at(8));
    expect(s.lines.K5!.fired_at).toBe(at(8));
    expect(s.lines.K6!.fired_at).toBeNull();
  });

  it('[03a EF-1] a naan timed to a queued karahi keeps its planned time; the karahi fires when a slot frees', () => {
    let s = fullKarahi((x) => submit(x, 'O7', [{ id: 'K7', station: 'K', cook: 20 * M }, { id: 'N7', station: 'B', cook: 4 * M, batch: true }], at(1)).state);
    const naanFire = s.lines.N7!.fire_ms!;
    expect(naanFire).toBeGreaterThan(at(30));
    expect(isQueued(s, s.lines.K7!, at(8))).toBe(true);
    expect(isQueued(s, s.lines.N7!, at(8))).toBe(false); // timed to K7
    s = fold(s, [doneEv('O1', 'K1', at(8))]);
    s = pass(s, at(8));
    expect(s.lines.K7!.fired_at).toBe(at(8));
    expect(s.lines.N7!.fired_at).toBeNull(); // the Tandoor is idle, yet the naan waits for its karahi
    expect(s.lines.N7!.fire_ms).toBe(naanFire);
  });

  it('[03a EF-1] a pickup holds the line: a free slot does not fire it early', () => {
    let s = fullKarahi((x) => submit(x, 'O8', [{ id: 'K8', station: 'K', cook: 20 * M }], at(1), { order_type: 'takeaway', pickup_at_ms: at(90) }).state);
    expect(isQueued(s, s.lines.K8!, at(8))).toBe(false);
    s = fold(s, [doneEv('O1', 'K1', at(8))]);
    expect(fills(s, at(8))).toEqual([]);
  });

  it('[03a EF-1] batch: a load done and the station free, the next queued load fires now', () => {
    let s = kitchen([batchStation('B', { capacity: 12, freshness_window_ms: 0 })]);
    s = submit(s, 'O1', [{ id: 'N1', station: 'B', cook: 4 * M, batch: true }], T0).state;
    s = pass(s, T0);
    s = fold(s, [startEv('O1', 'N1', T0)]);
    s = submit(s, 'O2', [{ id: 'N2', station: 'B', cook: 4 * M, batch: true }], at(1)).state;
    expect(s.lines.N2!.fire_ms).toBeGreaterThanOrEqual(at(3));
    expect(isQueued(s, s.lines.N2!, at(2))).toBe(true);
    expect(fills(s, at(2))).toEqual([]); // the load still cooks
    s = fold(s, [doneEv('O1', 'N1', at(2))]);
    expect(fills(s, at(2))).toEqual(['N2']);
    s = pass(s, at(2));
    expect(s.lines.N2!.fired_at).toBe(at(2));
  });

  it('[03a EF-1, QA18-13] a station freed early: its menu-tile wait drops on the next pass, with no send', () => {
    let s = kitchen([{ station_id: 'K', capacity: 1, reference_cook_ms: 10 * M }]);
    s = submit(s, 'O1', [{ id: 'A', station: 'K', cook: 10 * M }], T0).state;
    s = pass(s, T0);
    s = fold(s, [startEv('O1', 'A', T0)]);
    s = submit(s, 'O2', [{ id: 'B', station: 'K', cook: 10 * M }], T0).state; // queued behind A: +10 to +20
    const wait = (x: EngineState, now: number) => stationsLive(x, now, ['K']).stations[0]!.wait_ms;
    expect(wait(s, at(3))).toBe(17 * M);
    s = fold(s, [doneEv('O1', 'A', at(3))]);
    s = pass(s, at(3)); // B fills the freed unit
    expect(s.lines.B!.fired_at).toBe(at(3));
    expect(wait(s, at(3))).toBe(10 * M);
  });
});
