// ⚠️ 03a HD-1: inside one batch the in-flight lines are gathered once and kept right by what each fold changed. No rule
// changes:
//   - property: hostile logs (voids, removals, orders that leave, bad events rolled back, re-plans, closes) cut into
//     batches of random size give, as text, the state of the upkeep as it stood before (test/fold-before);
//   - the gathered lines are those of a pass over the lines after every fold, in its order;
//   - cost: a batch of N events goes over the lines a fixed number of times (a count, never a time: AD-32).
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { foldNamed } from '../src/apply-event';
import { FlightIndex, isInFlight } from '../src/flight';
import { applyEvent, applyEvents, getTickIntents, initialEngineState, type EngineLine, type EngineState } from '../src/index';
import { BatchMaps } from '../src/lifecycle';
import { upkeepSlips } from '../src/slip';
import * as before from './fold-before/slip';
import { hostileLog, prng } from './hostile-kit';
import { at, configEvent, doneEv, fold, M, orderEv, S, stamp, startEv, submit, type Item } from './priority-kit';

const NON_STRICT = { strict: false };

/** applyEvents as it stood: every fold's upkeep went over the lines again */
function foldedBefore(state: EngineState, events: readonly PosEvent[]): EngineState {
  const own = new BatchMaps();
  let s = state;
  for (const e of events) {
    const { next, named } = foldNamed(s, e, NON_STRICT, own);
    s = before.upkeepSlips(s, next, e.recorded_at, named);
    own.adopt(state, s);
  }
  return s;
}

/** the pass over the lines that the index stands for */
function pass(lines: EngineState['lines']): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id in lines) if (isInFlight(lines[id]!)) (out[lines[id]!.station_id] ??= []).push(id);
  return out;
}
const idsOf = (index: FlightIndex, lines: EngineState['lines']): Record<string, string[]> => Object.fromEntries([...index.of(lines)].map(([sid, ls]) => [sid, ls.map((l) => l.order_item_id)]));

/** small stations and late cooks: fired plates wait behind others, so what is in flight decides when an order is due */
function tightLog(seed: number): PosEvent[] {
  const r = prng(seed);
  const int = (n: number): number => Math.floor(r() * n);
  const log: PosEvent[] = [];
  let s = initialEngineState();
  const apply = (e: PosEvent): void => {
    s = applyEvent(s, e, NON_STRICT);
    log.push(e);
  };
  apply(configEvent([{ station_id: 'S1', capacity: 1 + int(2) }, { station_id: 'S2', capacity: 1 + int(3) }], { order_abandon_ms: 20 * M }));
  for (let k = 0; k < 90; k++) {
    const t = at(0) + k * 30 * S;
    if (k < 60 && r() < 0.35) {
      const events: PosEvent[] = [];
      submit(s, `T${k}`, Array.from({ length: 1 + int(4) }, (_, i): Item => ({ id: `T${k}-${i}`, station: `S${1 + int(2)}`, cook: (1 + int(6)) * M, prep: int(2) * 20 * S, early: int(3) * M, maxDelay: int(4) * M })), t, {}, events);
      events.forEach(apply);
    }
    for (const d of getTickIntents(s, t)) apply(stamp({ ...startEv('x', 'x', t), ...d, payload: d.payload as unknown as Record<string, unknown> } as PosEvent, t));
    for (const l of Object.values(s.lines)) {
      if (r() > 0.2) continue;
      if (l.stage === 'cooking') apply(doneEv(l.order_id, l.order_item_id, t));
      else if (l.stage === 'added' && l.fired_at !== null) apply(startEv(l.order_id, l.order_item_id, t));
      else if (l.stage === 'done') apply(orderEv('ItemServed', l.order_id, { order_item_ids: [l.order_item_id], source: 'tap' }, t));
    }
  }
  return log;
}

afterEach(() => vi.restoreAllMocks());

describe('[03a HD-1] the in-flight lines of a batch', () => {
  it('property: hostile logs in batches of random size fold to the state of the fold before', { timeout: 240_000 }, () => {
    const seen = { batches: 0, in_flight: 0, invalid: 0, gone: 0, priority: 0 };
    for (let seed = 1; seed <= 24; seed++) {
      const log = seed % 3 === 0 ? tightLog(seed) : hostileLog(seed, 40, 0.25);
      const r = prng(seed + 1_000);
      let a = initialEngineState();
      let b = initialEngineState();
      for (let i = 0; i < log.length; ) {
        const n = 1 + Math.floor(r() * (r() < 0.2 ? 120 : 12));
        const chunk = log.slice(i, i + n);
        const orders = Object.keys(a.orders);
        const wrong = a.diagnostics.length;
        a = applyEvents(a, chunk, NON_STRICT);
        b = foldedBefore(b, chunk);
        expect(JSON.stringify(a), `seed ${seed}, events ${i} to ${i + n}`).toBe(JSON.stringify(b));
        seen.batches++;
        if (Object.values(a.lines).some(isInFlight)) seen.in_flight++;
        if (Object.keys(a.priority_due).length > 0) seen.priority++;
        if (a.diagnostics.length > wrong) seen.invalid++;
        if (orders.some((id) => a.orders[id] === undefined)) seen.gone++;
        i += n;
      }
    }
    expect(seen.batches).toBeGreaterThan(1_000);
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(30);
  });

  it('after every fold of a batch, a rolled back one too, it holds what a pass over the lines finds, in that order', { timeout: 120_000 }, () => {
    let rolledBack = 0;
    let compared = 0;
    for (const seed of [2, 5, 9]) {
      const input = initialEngineState();
      const own = new BatchMaps();
      let s: EngineState = input;
      for (const e of hostileLog(seed, 40, 0.25)) {
        // gathered before the event, so that the event has something to spoil
        own.flight.of(s.lines);
        const { next, named } = foldNamed(s, e, NON_STRICT, own);
        const bad = next.diagnostics.length > s.diagnostics.length && next.diagnostics.at(-1)!.kind === 'invalid_event';
        s = upkeepSlips(s, next, e.recorded_at, named, own.flight);
        own.adopt(input, s);
        expect(idsOf(own.flight, s.lines), e.event_type).toEqual(pass(s.lines));
        for (const [, lines] of own.flight.of(s.lines)) for (const l of lines) expect(l).toBe(s.lines[l.order_item_id]);
        compared++;
        if (bad) rolledBack++;
      }
    }
    expect(compared).toBeGreaterThan(1_000);
    expect(rolledBack).toBeGreaterThan(30);
  });

  it('a line that changes its station, one that comes back from served, one added, one deleted and put back', () => {
    const line = (id: string, station_id: string, stage: EngineLine['stage']): EngineLine => ({ order_item_id: id, station_id, stage, fired_at: 1 }) as unknown as EngineLine;
    const lines: Record<string, EngineLine> = { a: line('a', 'S1', 'cooking'), b: line('b', 'S2', 'served'), c: line('c', 'S2', 'cooking'), d: line('d', 'S1', 'added') };
    const index = new FlightIndex();
    const put = (l: EngineLine): void => {
      const was = lines[l.order_item_id];
      lines[l.order_item_id] = l;
      index.changed(was, l);
    };
    expect(idsOf(index, lines)).toEqual({ S1: ['a', 'd'], S2: ['c'] });
    put(line('a', 'S2', 'cooking'));
    expect(idsOf(index, lines)).toEqual({ S2: ['a', 'c'], S1: ['d'] });
    put(line('b', 'S2', 'cooking'));
    expect(idsOf(index, lines)).toEqual({ S2: ['a', 'b', 'c'], S1: ['d'] });
    put(line('e', 'S1', 'cooking'));
    put(line('c', 'S2', 'done'));
    expect(idsOf(index, lines)).toEqual({ S2: ['a', 'b'], S1: ['d', 'e'] });
    const a = lines['a']!;
    delete lines['a'];
    index.changed(a, undefined);
    put(a);
    expect(idsOf(index, lines)).toEqual({ S2: ['b', 'a'], S1: ['d', 'e'] });
  });

  it('an order that leaves and a new one with its dish id in one event: the dish stands at its new place', () => {
    const log: PosEvent[] = [];
    let alone = initialEngineState();
    const add = (...events: PosEvent[]): void => {
      alone = fold(alone, events, log);
    };
    const order = (id: string, t: number, dish: string): void => void (alone = submit(alone, id, [{ id: dish, cook: 5 * M }], t, {}, log).state);
    add(configEvent([{ station_id: 'S1', capacity: 9 }]));
    order('A', at(0), 'DISH');
    order('B', at(0), 'OTHER');
    add(startEv('A', 'DISH', at(1)), doneEv('A', 'DISH', at(5)), orderEv('ItemServed', 'A', { order_item_ids: ['DISH'], source: 'tap' }, at(5)));
    add(startEv('B', 'OTHER', at(20)));
    // 'A' is out 30 minutes after it was served; nothing was folded in between, so the new order's event removes it
    order('C', at(40), 'DISH');
    add(startEv('C', 'DISH', at(41)));
    expect(alone.orders['A']).toBeUndefined();

    const input = initialEngineState();
    const own = new BatchMaps();
    let s: EngineState = input;
    for (const e of log) {
      const { next, named } = foldNamed(s, e, {}, own);
      s = upkeepSlips(s, next, e.recorded_at, named, own.flight);
      own.adopt(input, s);
      expect(idsOf(own.flight, s.lines), e.event_type).toEqual(pass(s.lines));
    }
    expect(pass(s.lines)).toEqual({ S1: ['OTHER', 'DISH'] });
  });

  it('a config event that touches every key and at which a forgotten order leaves: its dish in flight is gone from the lists', () => {
    const log: PosEvent[] = [];
    let alone = fold(initialEngineState(), [configEvent([{ station_id: 'S1', capacity: 9 }], { order_abandon_ms: 20 * M })], log);
    alone = submit(alone, 'A', [{ id: 'DISH', cook: 5 * M }], at(0), {}, log).state;
    alone = fold(alone, [startEv('A', 'DISH', at(1))], log);
    expect(pass(alone.lines)).toEqual({ S1: ['DISH'] });
    const input = initialEngineState();
    const own = new BatchMaps();
    let s: EngineState = input;
    for (const e of [...log, stamp(configEvent([{ station_id: 'S1', capacity: 9 }], { order_abandon_ms: 15 * M }), at(300))]) {
      own.flight.of(s.lines);
      const { next, named } = foldNamed(s, e, {}, own);
      s = upkeepSlips(s, next, e.recorded_at, named, own.flight);
      own.adopt(input, s);
      expect(idsOf(own.flight, s.lines), e.event_type).toEqual(pass(s.lines));
    }
    expect(s.orders['A']).toBeUndefined();
  });

  it('cost: a batch of many taps goes over the lines as often as one of a single tap', () => {
    const items = Array.from({ length: 12 }, (_, i): Item => ({ id: `A${i}`, cook: 10 * M }));
    let s = fold(initialEngineState(), [configEvent([{ station_id: 'S1', capacity: 12 }])]);
    s = submit(s, 'A', items, at(0)).state;
    const fire = { ...startEv('A', 'A0', at(1)), event_type: 'FireDispatched', stream_type: 'station', stream_id: 'S1', payload: { station_id: 'S1', order_item_ids: items.map((i) => i.id), load_id: null, due_at: at(1), reason: 'pulled' } } as PosEvent;
    s = applyEvents(s, [fire]);
    expect(Object.values(s.lines).filter(isInFlight)).toHaveLength(12);
    const taps = items.flatMap((i, k) => [startEv('A', i.id, at(1) + k * S), doneEv('A', i.id, at(4) + k * S)]);
    const gathers = (events: readonly PosEvent[]): number => {
      const spy = vi.spyOn(FlightIndex.prototype as unknown as { gather: () => unknown }, 'gather');
      applyEvents(s, events);
      const n = spy.mock.calls.length;
      spy.mockRestore();
      return n;
    };
    expect(taps).toHaveLength(24);
    expect(gathers(taps.slice(0, 1))).toBe(1);
    expect(gathers(taps)).toBe(1);
  });
});
