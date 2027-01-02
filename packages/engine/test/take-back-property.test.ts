// 24 v0.3 §7, the property before everything else: give out and take back in any order and number, from the Pass, from the
// station or never started, soon after or hours later, with restarts between. Then the stock is the same as without it,
// every dish is given out exactly once at the end, and a hub that ran on equals one rebuilt from the events, from a
// snapshot or from a checkpoint. Seeds, no timing asserts (AD-32).
import { ItemsTakenBackPayload, type ItemAddedPayload, type OrderLinePayload, type PosEvent } from '@pos/events';
import { anItemStarted, anOrderBatch, aStockSet } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { applyEvents, buildEngineState, fromCheckpoint, getTickIntents, isOrderInEngine, noOrderInEngine, planOrder, stockEffects, toCheckpoint, type EngineState } from '../src/index';
import { at, batchStation, deepFreeze, fold, kitchen, M, proposed, stamp, type Item } from './priority-kit';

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
type Draft = { stream_type: string; stream_id: string; event_type: string; schema_version: number; payload: Record<string, unknown> };
const START = 1_000;
const rest = (s: EngineState) => ({ ...s, diagnostics: [] });
/** orders out of the engine go at the next listed fold (§3.3): what is left of both when they are gone */
const living = (s: EngineState, t: number) => ({
  orders: Object.fromEntries(Object.entries(s.orders).filter(([id]) => isOrderInEngine(s, id, t))),
  lines: Object.fromEntries(Object.entries(s.lines).filter(([, l]) => isOrderInEngine(s, l.order_id, t))),
  stock: s.stock,
});

class Hub {
  log: PosEvent[] = [];
  state: EngineState;
  t = at(0);
  /** what the order's own events say of a row, as the command reads it (24 §3) */
  readonly facts = new Map<string, { order_id: string; line: OrderLinePayload; item: ItemAddedPayload; draws: number; done_at: number | null; given_at: number | null; out: number; back: number }>();
  reentries = 0;
  checkpoints = 0;

  constructor(
    auto: boolean,
    /** S2 cooks in loads: its dishes carry a program, from stock another one */
    readonly batch: boolean,
  ) {
    const completion_mode = auto ? 'auto_done' as const : 'two_tap' as const;
    this.state = kitchen(
      [{ station_id: 'S1', capacity: 3 }, batch ? batchStation('S2', { capacity: 4, completion_mode }) : { station_id: 'S2', capacity: 2, completion_mode }],
      { order_abandon_ms: 86_400_000 }, // nothing is given up here
      this.log,
    );
    this.add(['K1', 'K2'].map((id) => ({ ...aStockSet(), stream_type: 'stock', stream_id: id, event_type: 'StockSet', payload: { stock_item_id: id, on_hand: START, unit: 'piece' } })));
  }
  add(drafts: Draft[]): void {
    const events = drafts.map((d) => stamp({ ...anItemStarted(), ...d } as PosEvent, this.t));
    this.state = fold(this.state, events, this.log);
  }
  /** a command's or the clock's events, with the stock each of them moves */
  commit(drafts: Draft[]): void {
    const causes = drafts.map((d) => ({ ...anItemStarted(), ...d, occurred_at: this.t }));
    this.add(stockEffects(this.state, causes as never[]) as unknown as Draft[]);
  }
  order(event_type: string, order_id: string, payload: Record<string, unknown>): Draft {
    return { stream_type: 'order', stream_id: order_id, event_type, schema_version: 1, payload };
  }
  submit(order_id: string, wanted: Array<Item & { draws: number }>): void {
    const items = wanted.map((i) => ({ ...i, batch: this.batch && i.station === 'S2' }));
    const program = (i: Item) => (i.batch === true ? { program_id: 'P1', program_cook_time_ms: i.cook, stock_program_id: 'P1', stock_program_cook_time_ms: i.cook } : {});
    const o = proposed(order_id, items);
    const plan = planOrder(this.state, { ...o, lines: o.lines.map((l, n) => ({ ...l, stock_time_ms: l.cook_time_ms, ...program(items[n]!) })) }, this.t, Object.fromEntries(items.map((i) => [i.id, i.draws > 0])));
    const batch = anOrderBatch({
      order_id,
      recorded_at: this.t,
      seq: 0,
      lines: items.map((i) => ({
        order_item_id: i.id,
        item: { station_id: i.station!, cook_time_ms: i.cook, stock_time_ms: i.cook, prep_buffer_ms: 0, serve_mode: i.mode ?? 'sync', quantity: 1, ...program(i), stock_draws: i.draws === 0 ? [] : [{ stock_item_id: i.station === 'S1' ? 'K1' : 'K2', quantity: i.draws }] },
        line: { station_id: plan.lines.find((l) => l.order_item_id === i.id)!.station_id, carry_ms: 30_000, from_stock: i.draws > 0 },
      })),
      order: { groups: plan.groups, order_type: 'dine_in', table_id: 'T1', table_key: `t:${order_id}`, follow_up: false, pickup_at_ms: null },
    });
    this.add(batch as unknown as Draft[]);
    this.add(items.filter((i) => i.draws > 0).map((i) => ({ stream_type: 'stock', stream_id: i.station === 'S1' ? 'K1' : 'K2', event_type: 'StockReserved', schema_version: 1, payload: { stock_item_id: i.station === 'S1' ? 'K1' : 'K2', order_item_id: i.id, quantity: i.draws } })));
    const listed = (batch[0]!.payload as { lines: OrderLinePayload[] }).lines;
    for (const e of batch.slice(1)) {
      const item = e.payload as unknown as ItemAddedPayload;
      this.facts.set(item.order_item_id, { order_id, item, line: listed.find((l) => l.order_item_id === item.order_item_id)!, draws: items.find((i) => i.id === item.order_item_id)!.draws, done_at: null, given_at: null, out: 0, back: 0 });
    }
  }
  tick(): void {
    const drafts = getTickIntents(this.state, this.t) as unknown as Draft[];
    for (const d of drafts) if (d.event_type === 'ItemDone') this.facts.get(d.payload['order_item_id'] as string)!.done_at = d.payload['done_at'] as number;
    this.add(drafts); // the tick drafts its own StockConsumed
  }
  start(id: string): void {
    this.commit([this.order('ItemStarted', this.facts.get(id)!.order_id, { order_item_id: id, started_at: this.t, source: 'tap' })]);
  }
  done(id: string): void {
    this.commit([this.order('ItemDone', this.facts.get(id)!.order_id, { order_item_id: id, done_at: this.t, source: 'tap' })]);
    this.facts.get(id)!.done_at = this.t;
  }
  give(ids: string[]): void {
    this.commit([this.order('ItemServed', this.facts.get(ids[0]!)!.order_id, { order_item_ids: ids, source: 'tap' })]);
    for (const id of ids) Object.assign(this.facts.get(id)!, { given_at: this.t, out: this.facts.get(id)!.out + 1 });
  }
  takeBack(ids: string[]): void {
    const order_id = this.facts.get(ids[0]!)!.order_id;
    const inEngine = isOrderInEngine(this.state, order_id, this.t);
    const missing = ids.filter((id) => !inEngine || this.state.lines[id] === undefined);
    const before = this.state.stock;
    const lines = ids.map((id) => {
      const f = this.facts.get(id)!;
      const held = missing.includes(id) ? undefined : this.state.lines[id]!;
      const done_at = held === undefined ? f.done_at ?? f.given_at! : held.done_at;
      return { order_item_id: id, was: 'served', to: done_at === null ? 'cooking' : 'done', done_at, handover_id: null, given_at: f.given_at!, given_by: 'A', given_to: null, point_id: 'PT1', carry_ms: 30_000 };
    });
    const header = { order_type: 'dine_in', table_key: `t:${order_id}`, table_id: 'T1', follow_up: false, pickup_at_ms: null, placed_by: null };
    const reentry = missing.length === 0 ? null : { order_header: header, lines: missing.map((id) => ({ line: this.facts.get(id)!.line, item: this.facts.get(id)!.item })) };
    const payload = ItemsTakenBackPayload.parse({ order_id, lines, food_served_left: false, ok_alert_id: null, ok_by_staff_id: null, reentry });
    this.commit([this.order('ItemsTakenBack', order_id, payload)]);
    if (reentry !== null) this.reentries += 1;
    for (const l of lines) {
      expect(this.state.lines[l.order_item_id], 'back at its stage, holding no place').toMatchObject({ stage: l.to, done_at: l.done_at, booked: null, reserved_seq: null });
      const f = this.facts.get(l.order_item_id)!;
      f.back += 1;
      if (l.to === 'cooking') f.done_at = null;
    }
    expect(this.state.stock, 'a take-back moves no stock').toEqual(before);
  }
  /** the hub stops and starts: from all its events, from a snapshot, and from a checkpoint where one may be written */
  restart(r: number): void {
    expect(rest(buildEngineState(this.log))).toEqual(rest(this.state));
    if (r < 0.5) this.state = deepFreeze(JSON.parse(JSON.stringify(this.state)) as EngineState);
    else if (noOrderInEngine(this.state, this.t)) {
      this.state = deepFreeze(fromCheckpoint(JSON.parse(JSON.stringify(toCheckpoint(this.state, this.log.length))) as never));
      this.checkpoints += 1;
      this.log = [...this.log];
      this.fromCheckpoint = true;
    }
  }
  fromCheckpoint = false;
}

function run(seed: number): Hub {
  const rnd = prng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const hub = new Hub(seed % 2 === 0, seed % 3 === 0);
  let orders = 0;
  for (let step = 0; step < 90; step += 1) {
    hub.t += Math.floor(rnd() * 2 * M) + (rnd() < 0.08 ? 45 * M : 0) + 1; // now and then the orders leave the kitchen's memory
    hub.tick();
    const by = (...stages: string[]) => Object.values(hub.state.lines).filter((l) => stages.includes(l.stage) && isOrderInEngine(hub.state, l.order_id, hub.t)).map((l) => l.order_item_id);
    const open = (id: string) => ['added', 'cooking', 'done'].includes(hub.state.lines[id]?.stage ?? '') && isOrderInEngine(hub.state, hub.facts.get(id)!.order_id, hub.t);
    const given = [...hub.facts].filter(([id, f]) => f.out === f.back + 1 && !open(id)).map(([id]) => id);
    const a = rnd();
    if (a < 0.18 && orders < 9) {
      const o = `O${orders++}`;
      hub.submit(o, Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) => ({ id: `${o}-${i}`, station: pick(['S1', 'S2']), cook: (2 + Math.floor(rnd() * 8)) * M, mode: rnd() < 0.3 ? 'immediate' as const : 'sync' as const, draws: Math.floor(rnd() * 3) })));
    } else if (a < 0.32 && by('added').length > 0) hub.start(pick(by('added')));
    else if (a < 0.45 && by('cooking').length > 0) hub.done(pick(by('cooking')));
    else if (a < 0.68 && by('added', 'cooking', 'done').length > 0) {
      const one = pick(by('added', 'cooking', 'done'));
      hub.give(rnd() < 0.5 ? [one] : by('added', 'cooking', 'done').filter((id) => hub.facts.get(id)!.order_id === hub.facts.get(one)!.order_id));
    } else if (a < 0.92 && given.length > 0) {
      const one = pick(given);
      hub.takeBack(rnd() < 0.5 ? [one] : given.filter((id) => hub.facts.get(id)!.order_id === hub.facts.get(one)!.order_id));
    } else if (!hub.fromCheckpoint) hub.restart(rnd());
  }
  // the evening ends: everything goes out
  const left = [...hub.facts].filter(([, f]) => f.out === f.back);
  for (const [id, f] of left) {
    if (!isOrderInEngine(hub.state, f.order_id, hub.t) || hub.state.lines[id] === undefined) throw new Error(`seed ${seed}: ${id} is given to nobody and the kitchen forgot it`);
    hub.give([id]);
  }
  return hub;
}

describe('[24 v0.3 §7] give out and take back, any order and number', () => {
  it('no stock twice, every dish out exactly once, a hub that ran on = a hub that restarted', () => {
    let backs = 0, reentries = 0, checkpoints = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const hub = run(seed);
      const facts = [...hub.facts.values()];
      for (const f of facts) expect(f.out - f.back, `seed ${seed}`).toBe(1);
      const used = (k: string) => facts.filter((f) => (f.item.station_id === 'S1' ? 'K1' : 'K2') === k).reduce((n, f) => n + f.draws, 0);
      for (const k of ['K1', 'K2']) expect(hub.state.stock[k], `seed ${seed}`).toMatchObject({ on_hand: START - used(k), reserved: 0 });
      // one by one, in one batch, from a checkpoint on: the same kitchen
      expect(living(applyEvents(buildEngineState([]), hub.log), hub.t), `seed ${seed}`).toEqual(living(hub.state, hub.t));
      backs += facts.reduce((n, f) => n + f.back, 0);
      reentries += hub.reentries;
      checkpoints += hub.checkpoints;
    }
    expect([backs > 300, reentries > 60, checkpoints > 5], `${backs} backs, ${reentries} re-entries, ${checkpoints} checkpoints`).toEqual([true, true, true]);
  }, 60_000);
});
