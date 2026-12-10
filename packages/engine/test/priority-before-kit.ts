// lane-05/engine-priority STEP 1 (report only, no engine change): a deterministic kitchen driver on the real engine, to
// measure what today's engine (03a v1.2.20) does for the owner's "Smart kitchen priority" scenarios. These are the
// BEFORE numbers of that feature; docs/reviews/03a-priority-sim.md reads them.
//
// The driver, the way the hub drives the engine (as test/sim/run.ts, on priority-kit's small kitchens):
//   submit  planOrder at now, the §4.2 batch folded at now (priority-kit `submit`);
//   pass    getTickIntents at every instant now ≥ nextDueAt(state, now), its drafts stamped and folded at now;
//   Start   tapped at the pass that fired the line (two_tap, the kit default);
//   Done    tapped at Start + prep + cook (or the scenario's own Done time, `doneAt`), ItemServed when the order's
//           last line is done.
// At one instant: Done taps, then the pass and its Start taps, then the submits. No wall clock (AD-32).
import type { PosEvent } from '@pos/events';
import { getTickIntents, isQueued, nextDueAt, type EngineLine, type EngineOrder, type EngineState, type TickDraft } from '../src/index';
import { at, batchStation, configEvent, doneEv, fold, kitchen, M, orderEv, stamp, startEv, submit, type Item, type OrderOpts, type StationCfg, type Settings } from './priority-kit';

export type SimOrderSpec = { id: string; at: number; items: Item[]; opts?: OrderOpts };
export type Scenario = {
  stations: Array<Partial<StationCfg> & { station_id: string }>;
  settings?: Partial<Settings>;
  orders: SimOrderSpec[];
  // a line's Done tap at this instant instead of Start + prep + cook (a dish done early / late)
  doneAt?: Record<string, number>;
  // a line's Done tap this much after (or, negative, before) Start + prep + cook
  doneDelta?: Record<string, number>;
  // a line started before the scenario (a busy slot): fired and started at `at`, Done at `at` + cook
  busy?: Array<{ id: string; station: string; at: number; cook: number }>;
  // called after each submit's fold (debugging only)
  trace?: (state: EngineState, order_id: string, t: number) => void;
  // 03d step 0: EngineConfigApplied payload keys beyond 03a's (smart_priority); absent = the BEFORE config exactly
  config?: Record<string, unknown>;
  // 03d step 0: config events folded at given instants (before the Done taps there), e.g. a mid-day toggle (P-6, P-7)
  toggles?: Array<{ at: number; config: Record<string, unknown> }>;
  // 03d step 0: every folded event, in order (replay = live, P-6)
  log?: PosEvent[];
  // 03d step 0: per-pass timing (ms) of the engine work (getTickIntents + nextDueAt, and each submit's plan + fold)
  timing?: { pass: number[]; plan: number[] };
  // 03d step 0: called after every pass with the drafts it folded (property checks)
  onPass?: (before: EngineState, after: EngineState, drafts: readonly TickDraft[], t: number) => void;
};

export type LineResult = {
  id: string;
  order_id: string;
  station_id: string;
  planned_fire: number; // fire_ms right after its submit
  fired_at: number;
  reason: string; // FireDispatched.reason of its fire
  done_at: number;
};
export type OrderResult = {
  id: string;
  order_type: string;
  placed_at: number;
  T: number; // the latest group target_land_ms at submit
  P: number; // the order's promise (EngineOrder.promise_ms)
  ready: number; // its last line's Done
  late_ms: number; // max(0, ready − P)
  food_wait_ms: number; // Σ over its sync groups' lines of (group ready − line done): a finished dish waiting for its partner
};
export type StationUse = { station_id: string; capacity: number; type: 'slot' | 'batch'; idle_ms: number; idle_while_waiting_ms: number; idle_while_queued_ms: number };
export type SimRun = { state: EngineState; lines: Record<string, LineResult>; orders: OrderResult[]; stations: StationUse[] };

let k = 0;
function asEvents(drafts: readonly TickDraft[], now: number): PosEvent[] {
  return drafts.map((d) =>
    stamp(
      { ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: now, recorded_at: now, actor_id: null, device_id: 'hub', seq: (k += 1) } as PosEvent,
      now,
    ),
  );
}

const clock = (): number => globalThis.performance.now();

export function runScenario(sc: Scenario): SimRun {
  const log = sc.log;
  let s = kitchen(sc.stations, sc.settings ?? {}, log, sc.config ?? {});
  const foldL = (st: EngineState, evs: PosEvent[]): EngineState => fold(st, evs, log);
  const toggles = [...(sc.toggles ?? [])].sort((a, b) => a.at - b.at);
  const orders = [...sc.orders].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const plannedFire = new Map<string, number>();
  const reasons = new Map<string, string>();
  const doneQ = new Map<number, string[]>();
  const remaining = new Map<string, number>();
  const T = new Map<string, number>();
  const busyIds = new Set<string>();
  // orders leave the engine 30 min after service (§3.3): lines and orders are copied as they finish
  const doneLines = new Map<string, EngineLine>();
  const servedOrders = new Map<string, EngineOrder>();
  // isQueued per waiting line, read at every instant the driver stops (it changes only at events and at the
  // queuedCandidates instants, which nextDueAt includes): [t, queued] transitions
  const queuedLog = new Map<string, Array<[number, boolean]>>();
  const logQueued = (t: number): void => {
    for (const l of Object.values(s.lines)) {
      if (l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
      const q = isQueued(s, l, t);
      const log = queuedLog.get(l.order_item_id) ?? [];
      if (log.length === 0 || log[log.length - 1]![1] !== q) log.push([t, q]);
      queuedLog.set(l.order_item_id, log);
    }
  };

  const scheduleDone = (id: string, t: number): void => {
    doneQ.set(t, [...(doneQ.get(t) ?? []), id]);
  };
  const startAt = (id: string, t: number): void => {
    const l = s.lines[id]!;
    s = foldL(s, [startEv(l.order_id, id, t)]);
    scheduleDone(id, sc.doneAt?.[id] ?? t + l.prep_ms + l.cook_ms + (sc.doneDelta?.[id] ?? 0));
  };

  for (const b of sc.busy ?? []) {
    s = submit(s, `Z-${b.id}`, [{ id: b.id, station: b.station, cook: b.cook }], b.at, {}, log).state;
    remaining.set(`Z-${b.id}`, 1);
    busyIds.add(b.id);
  }

  let i = 0;
  let t = Math.min(...[...(sc.busy ?? []).map((b) => b.at), orders[0]?.at ?? Number.POSITIVE_INFINITY]);
  let ti = 0;
  for (let guard = 0; guard < 100_000; guard++) {
    // 0. config changes at this instant (03d: a mid-day toggle)
    while (ti < toggles.length && toggles[ti]!.at <= t) {
      s = foldL(s, [configEvent(sc.stations, sc.settings ?? {}, t, toggles[ti]!.config)]);
      ti++;
    }
    // 1. Done taps
    for (const id of doneQ.get(t) ?? []) {
      const l = s.lines[id]!;
      s = foldL(s, [doneEv(l.order_id, id, t)]);
      doneLines.set(id, s.lines[id]!);
      const left = remaining.get(l.order_id)! - 1;
      remaining.set(l.order_id, left);
      if (left === 0) {
        servedOrders.set(l.order_id, s.orders[l.order_id]!);
        s = foldL(s, [orderEv('ItemServed', l.order_id, { order_item_ids: s.orders[l.order_id]!.line_ids, source: 'tap', served_at: t }, t)]);
      }
    }
    doneQ.delete(t);
    // 2. the pass, then Start taps on what it fired
    passAt(t);
    // 3. submits, then the pass again when a new line is due at this instant (the hub's next tick, ≤ 500 ms later,
    // taken at the same instant here)
    let submitted = false;
    while (i < orders.length && orders[i]!.at === t) {
      const o = orders[i++]!;
      const c0 = clock();
      s = submit(s, o.id, o.items, t, o.opts ?? {}, log).state;
      sc.timing?.plan.push(clock() - c0);
      remaining.set(o.id, o.items.length);
      for (const it of o.items) plannedFire.set(it.id, s.lines[it.id]!.fire_ms!);
      T.set(o.id, Math.max(...Object.values(s.orders[o.id]!.groups).map((g) => g.target_land_ms)));
      sc.trace?.(s, o.id, t);
      submitted = true;
    }
    if (submitted) passAt(t);
    logQueued(t);
    // next instant
    const nextDone = doneQ.size === 0 ? Number.POSITIVE_INFINITY : Math.min(...doneQ.keys());
    const nextOrder = orders[i]?.at ?? Number.POSITIVE_INFINITY;
    const nd = nextDueAt(s, t);
    const nextPass = nd === null ? Number.POSITIVE_INFINITY : Math.max(nd, t + 1);
    const nextToggle = toggles[ti]?.at ?? Number.POSITIVE_INFINITY;
    const next = Math.min(nextDone, nextOrder, nextPass, nextToggle);
    if (next === Number.POSITIVE_INFINITY) break;
    t = next;
  }
  function passAt(t: number): void {
    const c0 = clock();
    const due = nextDueAt(s, t);
    if (due !== null && t >= due) {
      const drafts = getTickIntents(s, t);
      sc.timing?.pass.push(clock() - c0);
      const before = s;
      s = foldL(s, asEvents(drafts, t));
      sc.onPass?.(before, s, drafts, t);
      for (const d of drafts) {
        if (d.event_type !== 'FireDispatched') continue;
        const p = d.payload as { order_item_ids: string[]; reason: string };
        for (const id of p.order_item_ids) {
          reasons.set(id, p.reason);
          if (s.lines[id]!.stage === 'added') startAt(id, t);
        }
      }
    }
  }

  const lines: Record<string, LineResult> = {};
  for (const l of doneLines.values()) {
    if (busyIds.has(l.order_item_id)) continue;
    lines[l.order_item_id] = {
      id: l.order_item_id,
      order_id: l.order_id,
      station_id: l.station_id,
      planned_fire: plannedFire.get(l.order_item_id)!,
      fired_at: l.fired_at!,
      reason: reasons.get(l.order_item_id) ?? '?',
      done_at: l.done_at!,
    };
  }
  const result: OrderResult[] = orders.map((o) => {
    const eo = servedOrders.get(o.id)!;
    const ls = eo.line_ids.map((id) => doneLines.get(id)!);
    const ready = Math.max(...ls.map((l) => l.done_at!));
    let food = 0;
    for (const g of Object.values(eo.groups)) {
      const gl = g.line_ids.map((id) => doneLines.get(id)!).filter((l) => l.serve_mode === 'sync');
      if (gl.length < 2) continue;
      const gr = Math.max(...gl.map((l) => l.done_at!));
      for (const l of gl) food += gr - l.done_at!;
    }
    return { id: o.id, order_type: eo.order_type, placed_at: eo.placed_at, T: T.get(o.id)!, P: eo.promise_ms, ready, late_ms: Math.max(0, ready - eo.promise_ms), food_wait_ms: food };
  });
  return { state: s, lines, orders: result, stations: stationUse(s, sc, busyIds, [...doneLines.values()], servedOrders, queuedLog) };
}

// Idle unit-time of each station from the first order to the last Done, in 15 s samples; "while waiting" counts only
// the idle units while a line for that station was placed and not yet fired (min(idle, waiting lines)). A batch
// station counts as one unit (a load holds the whole station).
function stationUse(
  s: EngineState,
  sc: Scenario,
  busy: Set<string>,
  all: EngineLine[],
  orders: Map<string, EngineOrder>,
  queuedLog: Map<string, Array<[number, boolean]>>,
): StationUse[] {
  const queuedAt = (id: string, t: number): boolean => {
    let q = false;
    for (const [at, v] of queuedLog.get(id) ?? []) if (at <= t) q = v;
    return q;
  };
  const from = Math.min(...sc.orders.map((o) => o.at));
  const to = Math.max(...all.map((l) => l.done_at!));
  const STEP = 15_000;
  return Object.values(s.stations).map((st) => {
    const ls = all.filter((l) => l.station_id === st.station_id);
    const units = st.type === 'batch' ? 1 : st.capacity;
    let idle = 0;
    let wasted = 0;
    let wastedQ = 0;
    for (let t = from; t < to; t += STEP) {
      const cooking = ls.filter((l) => l.started_at! <= t && t < l.done_at!);
      const inUse = st.type === 'batch' ? (cooking.length > 0 ? 1 : 0) : cooking.reduce((n, l) => n + l.units, 0);
      const waiting = ls.filter((l) => !busy.has(l.order_item_id) && orders.get(l.order_id)!.placed_at <= t && t < l.fired_at!);
      const free = Math.max(0, units - inUse);
      idle += free * STEP;
      wasted += Math.min(free, waiting.length) * STEP;
      wastedQ += Math.min(free, waiting.filter((l) => queuedAt(l.order_item_id, t)).length) * STEP;
    }
    return { station_id: st.station_id, capacity: st.capacity, type: st.type, idle_ms: idle, idle_while_waiting_ms: wasted, idle_while_queued_ms: wastedQ };
  });
}

export type Summary = { orders: number; broken: number; avg_late_min: number; worst_late_min: number; avg_quote_min: number; worst_quote_min: number; idle_slot_min: number; idle_while_waiting_min: number; idle_while_queued_min: number; food_wait_min: number };
const r1 = (ms: number): number => Math.round(ms / M * 10) / 10;
// stations: the stations whose idle time counts (default all).
export function summarize(run: SimRun, stations?: readonly string[]): Summary {
  const late = run.orders.map((o) => o.late_ms);
  const st = run.stations.filter((x) => stations === undefined || stations.includes(x.station_id));
  return {
    orders: run.orders.length,
    broken: late.filter((x) => x > 0).length,
    avg_late_min: r1(late.reduce((a, b) => a + b, 0) / Math.max(1, late.length)),
    worst_late_min: r1(Math.max(0, ...late)),
    avg_quote_min: r1(run.orders.reduce((a, o) => a + o.P - o.placed_at, 0) / Math.max(1, run.orders.length)),
    worst_quote_min: r1(Math.max(0, ...run.orders.map((o) => o.P - o.placed_at))),
    idle_slot_min: r1(st.reduce((a, x) => a + x.idle_ms, 0)),
    idle_while_waiting_min: r1(st.reduce((a, x) => a + x.idle_while_waiting_ms, 0)),
    idle_while_queued_min: r1(st.reduce((a, x) => a + x.idle_while_queued_ms, 0)),
    food_wait_min: r1(run.orders.reduce((a, o) => a + o.food_wait_ms, 0)),
  };
}

// Minutes from t0, one decimal (the report's notation).
export const mins = (t: number, t0: number): number => Math.round(((t - t0) / M) * 10) / 10;

export function orderTable(run: SimRun, t0: number): string {
  const rows = run.orders.map((o) => {
    const ls = s(run, o.id).map((l) => `${l.id}@${l.station_id} plan ${mins(l.planned_fire, t0)} fire ${mins(l.fired_at, t0)}${l.reason === 'scheduled' ? '' : ` (${l.reason})`} done ${mins(l.done_at, t0)}`);
    return `| ${o.id} | ${o.order_type} | ${mins(o.placed_at, t0)} | ${ls.join('; ')} | ${mins(o.T, t0)} | ${mins(o.P, t0)} | ${mins(o.ready, t0)} | ${r1(o.late_ms)} | ${r1(o.food_wait_ms)} |`;
  });
  return ['| Order | Type | Placed | Lines (planned fire / fired / done) | T | P | Ready | Late | Food wait |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
}
function s(run: SimRun, order_id: string): LineResult[] {
  return Object.values(run.lines).filter((l) => l.order_id === order_id);
}

// A seeded Friday rush: 36 orders in ~95 min, mixed dine-in / takeaway, Karahi (3 slots), Handi (2), BBQ (4), Tandoor
// (batch 12 naan, 4 min). Every 6th slot line is done 3 min early, every 8th `overrun` late (default 3 min = the padding).
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296);
}
// stretch: every arrival time × stretch (03d §3.12 OQ-24: scenario 5c = the same 36 orders, arrivals × 2).
export function fridayRush(seed = 2026, overrun = 3 * M, stretch = 1): Scenario {
  const r = lcg(seed);
  const mains = [
    { st: 'K', name: 'kar', cook: [18, 25] },
    { st: 'H', name: 'han', cook: [15, 18] },
    { st: 'B', name: 'bbq', cook: [10, 15] },
  ] as const;
  const orders: SimOrderSpec[] = [];
  let t = 0;
  const doneDelta: Record<string, number> = {};
  let slotLines = 0;
  for (let n = 1; n <= 36; n++) {
    // busier in the middle hour: gaps 2–6 min at the edges, 1–3 min in the peak
    const peak = t > 40 && t < 100;
    t += Math.round((peak ? 1 + r() * 2 : 2 + r() * 4) * 2) / 2;
    const type = r() < 0.6 ? 'dine_in' : 'takeaway';
    const id = `O${String(n).padStart(2, '0')}`;
    const items: Item[] = [];
    const nm = 1 + (r() < 0.45 ? 1 : 0);
    for (let j = 0; j < nm; j++) {
      const mm = mains[Math.floor(r() * mains.length)]!;
      const cook = Math.round(mm.cook[0] + r() * (mm.cook[1] - mm.cook[0])) * M;
      const lid = `${id}-${mm.name}${j}`;
      items.push({ id: lid, station: mm.st, cook });
      slotLines++;
      if (slotLines % 6 === 0) doneDelta[lid] = -3 * M;
      else if (slotLines % 8 === 0) doneDelta[lid] = overrun;
    }
    items.push({ id: `${id}-naan`, station: 'N', cook: 4 * M, units: 2 + Math.floor(r() * 5), batch: true });
    orders.push({ id, at: at(t * stretch), items, ...(type === 'takeaway' ? { opts: { order_type: 'takeaway' as const } } : {}) });
  }
  return {
    stations: [
      { station_id: 'K', capacity: 3 },
      { station_id: 'H', capacity: 2 },
      { station_id: 'B', capacity: 4 },
      batchStation('N', { capacity: 12 }),
    ],
    orders,
    doneDelta,
  };
}

