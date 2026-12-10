// 03d v1.0 §10.2, §10.3 (lane-05/priority-build STEP 0): the AFTER side of the BEFORE harness — the same driver
// (priority-before-kit runScenario), the switch ON with the §3.12 default policies, hold times per line, and the
// §3.12 measures (honesty gap = average P − real ready). No timing asserts (AD-32): pass timings are printed only.
import { M } from './priority-kit';
import { runScenario, summarize, type Scenario, type SimRun, type Summary } from './priority-before-kit';

// Hold times of the rush's stations (03d §3.8 H-1: per dish; the prototype sets them per station) and of S1 – S4.
export const RUSH_HOLD: Record<string, number> = { K: 8 * M, H: 8 * M, B: 5 * M, N: 3 * M, F: 5 * M };
export type BatchPolicy = { policy: 'fire_now' | 'wait_to_fill' | 'full_only'; wait_ms?: number };

// The switch ON (§3.1 S-3), reserve `reserve` (§2.4), Tandoor dine-in Higher (§3.12), every item's hold from RUSH_HOLD
// unless it has its own, and the Tandoor's "When to fire a batch" (§3.3a; absent = Fire now).
export type R3Tolerance = 'quality' | 'balanced' | 'speed';
export type SmartOpts = { reserve?: number; eps?: number; tol?: R3Tolerance; batch?: BatchPolicy; levels?: boolean; on?: boolean };
// The policies §12.5 was hand-worked with (step 0): reserve 1 min, ε 2 min, strict R3. The step-0.5 defaults (owner
// ruling): reserve 2 min, ε 1 min, R3 balanced — what smart() gives with no options.
export const STEP0: SmartOpts = { reserve: 60_000, eps: 120_000, tol: 'quality' };
export function smart(sc: Scenario, o: SmartOpts = {}): Scenario {
  const sp: Record<string, unknown> = { enabled: o.on ?? true };
  if (o.reserve !== undefined) sp.padding_reserve_ms = o.reserve;
  if (o.eps !== undefined) sp.epsilon_ms = o.eps;
  if (o.tol !== undefined) sp.r3_tolerance = o.tol;
  return {
    ...sc,
    config: { ...(sc.config ?? {}), smart_priority: sp },
    stations: sc.stations.map((s) => {
      if (s.station_id !== 'N') return s;
      return { ...s, ...(o.levels === false ? {} : { levels: { dine_in: 'higher' } }), ...(o.batch === undefined ? {} : { batch_fire: o.batch }) } as typeof s;
    }),
    orders: sc.orders.map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, hold: i.hold ?? RUSH_HOLD[i.station ?? ''] })) })),
  };
}

// The same scenario with only the batch policy set (switch absent = OFF).
export function withBatch(sc: Scenario, batch: BatchPolicy): Scenario {
  return { ...sc, stations: sc.stations.map((s) => (s.station_id === 'N' ? ({ ...s, batch_fire: batch } as typeof s) : s)) };
}

const r1 = (ms: number): number => Math.round(ms / M * 10) / 10;
export type Row = Summary & { honesty_gap_min: number };
export function rowOf(run: SimRun, focus: readonly string[]): Row {
  const gap = run.orders.reduce((a, x) => a + (x.P - x.ready), 0) / Math.max(1, run.orders.length);
  return { ...summarize(run, focus), honesty_gap_min: Math.round(gap / M * 100) / 100 };
}

export function pct(xs: readonly number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

export type Measured = { run: SimRun; row: Row; timing: { pass: number[]; plan: number[] } };
export function measure(sc: Scenario, focus: readonly string[]): Measured {
  const timing = { pass: [] as number[], plan: [] as number[] };
  const run = runScenario({ ...sc, timing });
  return { run, row: rowOf(run, focus), timing };
}

export const minsOf = r1;

// Owner ruling step 0.6 (1): the measures that replace food wait and the honesty gap as gates.
// Food past hold: per sync dish, the minutes it waits for its group beyond its own hold (dish hold from the scenario,
// else RUSH_HOLD by station — the same holds BEFORE and AFTER); sum and max. Honesty split: per order, minutes ready
// after its promise (late) and before it (early), average and p90.
export type Quality = { past_hold_sum: number; past_hold_max: number; late_avg: number; late_p90: number; late_sum: number; early_avg: number; early_p90: number };
export function qualityOf(run: SimRun, sc: Scenario): Quality {
  const hold = new Map<string, number>();
  for (const o of sc.orders) for (const i of o.items) hold.set(i.id, i.hold ?? RUSH_HOLD[i.station ?? ''] ?? 0);
  const byOrder = new Map<string, Array<{ id: string; done: number }>>();
  for (const l of Object.values(run.lines)) {
    const line = run.state.lines[l.id];
    if (line !== undefined && line.serve_mode !== 'sync') continue;
    byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), { id: l.id, done: l.done_at }]);
  }
  const past: number[] = [];
  for (const ls of byOrder.values()) {
    if (ls.length < 2) continue;
    const ready = Math.max(...ls.map((x) => x.done));
    for (const x of ls) past.push(Math.max(0, ready - x.done - (hold.get(x.id) ?? 0)));
  }
  const late = run.orders.map((o) => Math.max(0, o.ready - o.P));
  const early = run.orders.map((o) => Math.max(0, o.P - o.ready));
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const r = (ms: number) => Math.round((ms / M) * 100) / 100;
  return {
    past_hold_sum: r(past.reduce((a, b) => a + b, 0)),
    past_hold_max: r(Math.max(0, ...past)),
    late_avg: r(avg(late)),
    late_p90: r(pct(late, 90)),
    late_sum: r(late.reduce((a, b) => a + b, 0)),
    early_avg: r(avg(early)),
    early_p90: r(pct(early, 90)),
  };
}
