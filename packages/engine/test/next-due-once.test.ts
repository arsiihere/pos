// ⚠️ 03a v1.2.27 LR-1: one pass reads the in-flight lines once and packs a station once per instant. No rule changes:
//   - property: on random kitchens (slot and batch stations, capacity changes, late starts, served, voided, remade, held and
//     pickup orders, a large order) the next due instant and every draft of the pass, in order, are those of the tick as
//     it stood before (test/tick-before);
//   - cost: the lines read by one nextDueAt on a kitchen behind a large order (a count, never a time: AD-32).
import { type PosEvent } from '@pos/events';
import { anItemStarted, aReturnLinesAdded } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { applyEvent, firesDue, getTickIntents, initialEngineState, isOrderInEngine, nextDueAt, type EngineLine, type EngineState } from '../src/index';
import { at, batchStation, capacityEv, configEvent, doneEv, G, M, orderEv, S, stamp, startEv, submit, type Item } from './priority-kit';
import * as before from './tick-before/tick';

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const STATIONS = ['S1', 'S2', 'S3'];
const stations = (caps: number[]) => [...STATIONS.map((station_id, i) => ({ station_id, capacity: caps[i]! })), batchStation('F')];
const draftEv = (d: { event_type: string; payload: object }, t: number): PosEvent => stamp({ ...anItemStarted(), ...d, payload: d.payload as Record<string, unknown>, actor_id: null, device_id: 'hub' } as PosEvent, t);
const inFlight = (s: EngineState): EngineLine[] => Object.values(s.lines).filter((l) => l.stage === 'cooking' || (l.stage === 'added' && l.fired_at !== null));

const seen = { compared: 0, due: 0, early: 0, loads: 0, shifts: 0, held: 0, remade: 0, voided: 0, served: 0, large: 0, left: 0 };

function same(s: EngineState, t: number): void {
  const due = nextDueAt(s, t);
  expect(due).toBe(before.nextDueAt(s, t));
  expect(firesDue(s, t - 500, t)).toEqual(before.firesDue(s, t - 500, t));
  const drafts = getTickIntents(s, t);
  expect(drafts).toEqual(before.getTickIntents(s, t));
  seen.compared++;
  if (inFlight(s).some((l) => !isOrderInEngine(s, l.order_id, t))) seen.left++;
  if (due !== null && due <= t) seen.due++;
  for (const d of drafts) {
    if (d.event_type === 'ReservationsShifted') seen.shifts++;
    if (d.event_type !== 'FireDispatched') continue;
    if (d.payload.reason === 'early_fill') seen.early++;
    if (d.payload.load_id !== null) seen.loads++;
  }
}

function runKitchen(seed: number): void {
  const rnd = prng(seed);
  const int = (n: number): number => Math.floor(rnd() * n);
  const pick = <V>(xs: readonly V[]): V | undefined => xs[int(xs.length)];
  const log: PosEvent[] = [];
  let s = initialEngineState();
  const apply = (e: PosEvent): void => {
    s = applyEvent(s, e, { strict: false });
    log.push(e);
  };
  // in every second kitchen an order nobody touches for 3 minutes is out, also with dishes on the fire
  apply(configEvent(stations([1 + int(4), 1 + int(4), 2 + int(10)]), seed % 2 === 0 ? { order_abandon_ms: 3 * M } : {}));
  let n = 0;
  const largeAt = 3 + int(12);
  for (let k = 0; k < 40; k++) {
    const t = at(0) + k * 20 * S + int(20) * 500;
    if (k < 25 && (rnd() < 0.4 || k === largeAt)) {
      const id = `O${n++}`;
      const large = k === largeAt;
      if (large) seen.large++;
      const items: Item[] = Array.from({ length: large ? 24 : 1 + int(5) }, (_, j) => {
        const batch = rnd() < 0.2;
        return { id: `${id}-${j}`, station: batch ? 'F' : pick(STATIONS)!, batch, cook: (1 + int(12)) * M, prep: int(3) * 20 * S, units: 1 + int(large ? 5 : 2), carry: int(3) * 30 * S, early: int(4) * M, mode: rnd() < 0.8 ? 'sync' : 'immediate' };
      });
      const events: PosEvent[] = [];
      submit(s, id, items, t, { pickup_at_ms: rnd() < 0.15 ? t + (10 + int(30)) * M : null }, events);
      const held = !large && rnd() < 0.15;
      for (const e of events) {
        apply(e);
        if (held && e.event_type === 'OrderPlaced') {
          apply(orderEv('OrderHeld', id, { order_id: id }, t));
          seen.held++;
        }
      }
    }
    if (rnd() < 0.05) apply(capacityEv(pick([...STATIONS, 'F'])!, rnd() < 0.5 ? 1 + int(6) : null, t));
    const waiting = pick(Object.values(s.lines).filter((l) => l.stage === 'added'));
    if (waiting !== undefined && rnd() < 0.08) {
      apply(orderEv('ItemVoided', waiting.order_id, { order_item_id: waiting.order_item_id, units: waiting.units }, t));
      seen.voided++;
    }
    const heldOrder = Object.values(s.orders).find((o) => o.held === true);
    if (heldOrder !== undefined && rnd() < 0.2) apply(orderEv('HeldOrderSent', heldOrder.order_id, { order_id: heldOrder.order_id }, t));
    // the cooks tap late, or not at all: fired lines pile up behind overrunning ones
    for (const l of inFlight(s)) {
      if (rnd() > 0.25) continue;
      apply(l.stage === 'cooking' ? doneEv(l.order_id, l.order_item_id, t) : startEv(l.order_id, l.order_item_id, t));
    }
    for (const l of Object.values(s.lines)) {
      if (l.stage !== 'done' || rnd() > 0.3) continue;
      apply(orderEv('ItemServed', l.order_id, { order_item_ids: [l.order_item_id], source: 'tap' }, t));
      seen.served++;
      const added = log.find((e) => e.event_type === 'ItemAdded' && (e.payload as { order_item_id: string }).order_item_id === l.order_item_id);
      if (added === undefined || rnd() > 0.15) continue;
      for (const e of aReturnLinesAdded(added, 'remake', { recorded_at: t, target_land_ms: t + 15 * M })) apply(stamp(e, t));
      seen.remade++;
    }
    same(s, t);
    same(s, t + int(600) * 500);
    // 1 of 4 passes is missed, so that lines come due late
    if (rnd() < 0.75) for (const d of getTickIntents(s, t)) apply(draftEv(d, t));
    same(s, t);
  }
}

describe('[03a v1.2.27 LR-1] the shared reads of one pass', () => {
  it('property: the next due instant and every draft are those of the tick before, on 3 000 and more random kitchens', { timeout: 120_000 }, () => {
    for (let seed = 1; seed <= 30; seed++) runKitchen(seed);
    expect(seen.compared).toBeGreaterThanOrEqual(3_000);
    // the kitchens hold what the rule is about, or the comparison says nothing
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(5);
  });

  it('cost: behind a large order a pass reads the lines of the kitchen a few times, not once per waiting line and sibling', () => {
    let s = applyEvent(initialEngineState(), configEvent(stations([12, 12, 12])));
    const big = Array.from({ length: 40 }, (_, i): Item => ({ id: `B${i}`, station: STATIONS[i % 3]!, cook: (5 + (i % 4) * 5) * M, units: 5 }));
    s = submit(s, 'BIG', big, at(0)).state;
    // half of it fired, nobody has tapped Start
    for (const d of getTickIntents(s, at(0) + 5 * M)) s = applyEvent(s, draftEv(d, at(0) + 5 * M));
    const waiting = big.filter((i) => s.lines[i.id]!.fired_at === null).length;
    expect(40 - waiting).toBeGreaterThan(5);
    expect(waiting).toBeGreaterThan(5);
    expect(s.orders['BIG']!.groups[G('BIG')]!.line_ids).toHaveLength(40);

    const scans = (f: (x: EngineState) => unknown): number => {
      let count = 0;
      const lines = new Proxy(s.lines, { ownKeys: (target) => (count++, Reflect.ownKeys(target)) });
      f({ ...s, lines });
      return count;
    };
    const t = at(0) + 5 * M + 500;
    expect(scans((x) => before.nextDueAt(x, t)), 'the tick before').toBeGreaterThan(100);
    // ctxOf's own pass, and one for the in-flight lines
    expect(scans((x) => nextDueAt(x, t))).toBeLessThanOrEqual(2);
  });
});
