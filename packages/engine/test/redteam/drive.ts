// EXPERIMENT (lane-05/formula-redteam): one simulated day on the real engine, for Monte Carlo. Same loop as
// priority-before-kit's runScenario (Done taps → pass → Start taps → submits → pass), without its deep freeze, plus:
//   physics  a fired dish starts only when a unit is really free (an overdue dish keeps its pan); off = the old harness
//   taps     Start / Done taps can be late, missing or doubled; the engine sees only the taps, the measures read the truth
//   loads    an oven load overruns as one (all its members), not per naan
import { parseEvent, type EngineConfig, type ItemAddedPayload, type PosEvent } from '@pos/events';
import { aFireDispatched, anEngineConfigApplied, anItemAdded, anItemDone, anItemStarted, anOrderBatch } from '@pos/events/testing';
import { applyEvent, applyEvents, getAlertIntents, getTickIntents, initialEngineState, isQueued, lateStartShift, nextDueAt, planOrder, type EngineLine, type EngineState, type ProposedOrder, type TickDraft } from '../../src/index';
import { landOf, partnersOf, probe, promiseOf, type Decision } from '../../src/priority/slack';

export const M = 60_000;
export const T0 = 1_761_000_000_000;
export type OType = 'dine_in' | 'takeaway' | 'delivery';
export type Item = { id: string; st: string; cook: number; units?: number; batch?: boolean; hold?: number };
export type Order = { id: string; at: number; type: OType; items: Item[]; key?: string; follow_up?: boolean; pickup?: number | null; rider?: number };
export type Station = { id: string; cap: number; batch?: boolean; fire?: { policy: string; wait_ms?: number } };
export type Day = {
  stations: Station[];
  orders: Order[];
  // the extra real cook (ms) of a dish (a load: its first member) that really starts at t
  extra: (id: string, st: string, cook: number, t: number) => number;
  startTap?: (id: string) => number | null; // tap delay after the real start; null = never tapped
  doneTap?: (id: string) => number; // tap delay after the real done
  double?: (id: string) => boolean; // Start and Done tapped together at the real Done
  capacity?: Array<{ at: number; st: string; cap: number | null }>;
  busy?: Array<{ id: string; st: string; at: number; cook: number }>;
  overruns: Record<string, number[]>; // the host's history per station: minutes over, ≥ 0
};
export type Policy = { name: string; on: boolean; reserve?: number; tol?: string; adaptive?: Record<string, unknown>; roll?: boolean };

const BASE = parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig;
const addedBase = anItemAdded().payload as unknown as ItemAddedPayload;

export function configPayload(day: Day, p: Policy, mu: Record<string, number>, tail: Record<string, number[]>): Record<string, unknown> {
  const stations = [...day.stations].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({
    ...BASE.stations[0]!, name: s.id, station_id: s.id, capacity: s.cap,
    ...(s.batch === true ? { station_type: 'batch', freshness_window_ms: 2 * M, freeze_ms: 2 * M, min_slack_keep_ms: M, programs: [{ program_id: 'P1', name: 'Bake', cook_time_ms: 999_999, is_archived: false }] } : {}),
    ...(s.batch === true && p.on ? { levels: { dine_in: 'higher' } } : {}),
    ...(s.fire === undefined ? {} : { batch_fire: s.fire }),
  }));
  const sp: Record<string, unknown> = { enabled: p.on };
  if (p.reserve !== undefined) sp.padding_reserve_ms = p.reserve;
  if (p.tol !== undefined) sp.r3_tolerance = p.tol;
  if (p.adaptive !== undefined) {
    const { useTail, ...a } = p.adaptive as { useTail?: boolean };
    sp.adaptive = { mu_min: mu, ...a, ...(useTail === true ? { tail } : {}) };
  }
  return { ...BASE, stations, settings: BASE.settings, smart_priority: sp };
}

export type OrderOut = { id: string; type: OType; pickup: boolean; placed: number; P: number; ready: number; late: number; early: number; quote: number; wait: number; fireWait: number; rider: number; pushed: number; pushes: number; flips: number; jumps: number; reversals: number; past: number };
// one allowed push: s left after it, g it bought, and (filled at the end) whether the pushed order was late
export type Move = { t: number; where: string; mover: string; order: string; st: string; s: number; g: number; by: number; late: number };
export type DayOut = { moves: Move[]; orders: OrderOut[]; pastHold: number; pastHoldMax: number; queuedIdle: number; allowed: number; refused: number; falseSafe: number; caused: number; passMs: number[]; planMs: number[]; decisions: Decision[]; fires: Array<{ id: string; st: string; fire: number; start: number; done: number; cook: number; why?: string }>; trace: string[]; nan: boolean; phantom: number; phantomSmart: number; fired: number; waitedMs: number };

export function driveDay(day: Day, p: Policy, o: { physics?: boolean; trace?: boolean; prio?: number | null } = {}): DayOut {
  const physics = o.physics !== false;
  let seq = 10;
  const stamp = (e: PosEvent, t: number): PosEvent => ({ ...e, recorded_at: t, occurred_at: t, seq: (seq += 1), event_id: `01P${String(seq).padStart(23, '0')}` });
  const mean = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
  const hist: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(day.overruns)) hist[k] = [...v];
  const tailOf = (): Record<string, number[]> => Object.fromEntries(Object.entries(hist).map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
  const muOf = (): Record<string, number> => Object.fromEntries(Object.entries(hist).map(([k, v]) => [k, mean(v)]));
  const cfg = (t: number): PosEvent => stamp(anEngineConfigApplied({ payload: configPayload(day, p, muOf(), tailOf()) as never }), t);
  let s: EngineState = applyEvent(initialEngineState(), cfg(T0 - 60 * M));
  const foldAll = (evs: PosEvent[]): void => { s = applyEvents(s, evs); };

  const real = new Map<string, { fire: number; start: number; done: number; cook: number; st: string; why?: string }>();
  const itemOf = new Map<string, Item>();
  const orderOf = new Map<string, Order>();
  for (const x of day.orders) for (const i of x.items) { itemOf.set(i.id, i); orderOf.set(i.id, x); }
  for (const b of day.busy ?? []) itemOf.set(b.id, { id: b.id, st: b.st, cook: b.cook });
  const cap = new Map(day.stations.map((x) => [x.id, x.cap]));
  const isBatch = new Map(day.stations.map((x) => [x.id, x.batch === true]));
  // the truth: jobs waiting for a unit (a load is one job), units in use, real Dones
  type Job = { ids: string[]; st: string; units: number; cook: number };
  const waiting: Job[] = [];
  const busyUnits = new Map<string, number>();
  type Ev = { t: number; k: 'free' | 'start' | 'done'; ids: string[]; job?: Job };
  const q: Ev[] = [];
  const push = (e: Ev): void => { q.push(e); };
  const remaining = new Map<string, number>();
  const meta = new Map<string, { P: number; placed: number; pushed: number; pushes: number; jumps: number; reversals: number; lastDir: number; lastLand: number | null }>();
  const decisions: Decision[] = [];
  const last = new Map<string, boolean>();
  const flips = new Map<string, number>();
  const refusedSeen = new Set<string>();
  const trace: string[] = [];
  const mm = (t: number): string => ((t - T0) / M).toFixed(1);
  const say = (t: number, x: string): void => { if (o.trace === true) trace.push(`${mm(t)}  ${x}`); };
  const passMs: number[] = [];
  const planMs: number[] = [];
  let allowed = 0;
  const nd: { s: EngineState | null; at: number | null; ms: number } = { s: null, at: null, ms: 0 };
  const moves: Move[] = [];
  let phantom = 0; // fires onto a station whose every unit is really busy (an overdue dish still has the pan)
  let phantomSmart = 0; // ... of them early fills
  let fired = 0;
  let waitedMs = 0;
  const sink = (d: Decision): void => {
    decisions.push(d);
    const pushedOrder = s.lines[d.pushed]?.order_id ?? '?';
    const key = `${d.mover}>${pushedOrder}`;
    if (d.where === 'tick') {
      const was = last.get(key);
      if (was !== undefined && was !== d.allowed) { const oid = d.mover; flips.set(oid, (flips.get(oid) ?? 0) + 1); }
      last.set(key, d.allowed);
    }
    if (!d.allowed) refusedSeen.add(`${Math.floor(d.t / M)}|${key}`);
  };
  const groupLand = (st: EngineState, l: EngineLine, t: number): number => Math.max(...[l, ...partnersOf(st, l)].map((x) => landOf(st, x, t) ?? Number.NEGATIVE_INFINITY));
  const notePush = (before: EngineState, after: EngineState, id: string, t: number, mover: string): void => {
    const b = before.lines[id];
    const a = after.lines[id];
    if (b === undefined || a === undefined) return;
    const g0 = groupLand(before, b, t);
    const g1 = groupLand(after, a, t);
    if (!(g1 > g0)) return;
    allowed++;
    const mt = meta.get(a.order_id);
    if (mt !== undefined) { mt.pushed += g1 - g0; mt.pushes++; }
    const pt = promiseOf(after, a);
    let g = Number.NaN;
    for (let k = decisions.length - 1; k >= 0 && decisions[k]!.t === t; k--) if (decisions[k]!.allowed && decisions[k]!.pushed === id) { g = decisions[k]!.g_ms; break; }
    if (pt !== null) moves.push({ t, where: mover === a.order_id || meta.has(mover) ? 'placement' : 'tick', mover, order: a.order_id, st: a.station_id, s: pt.P - g1, g, by: g1 - g0, late: 0 });
    say(t, `${mover} takes the unit; ${id} pushed ${((g1 - g0) / M).toFixed(1)} min: order ${a.order_id} now planned ready ${mm(g1)}, promised ${pt === null ? '—' : mm(pt.P)} → slack left ${pt === null ? '—' : ((pt.P - g1) / M).toFixed(1)}`);
  };
  const startJobs = (t: number): void => {
    for (let i = 0; i < waiting.length; i++) {
      const j = waiting[i]!;
      const c = isBatch.get(j.st) === true ? 1 : cap.get(j.st)!;
      const u = isBatch.get(j.st) === true ? 1 : Math.min(j.units, c);
      const used = busyUnits.get(j.st) ?? 0;
      if (physics && used + u > c) continue;
      busyUnits.set(j.st, used + u);
      waiting.splice(i--, 1);
      const ex = day.extra(j.ids[0]!, j.st, j.cook, t);
      waitedMs += t - real.get(j.ids[0]!)!.fire;
      const done = t + Math.max(M / 2, j.cook + ex);
      if (ex > 0 && o.trace === true) say(t, `(${j.ids.join(', ')} will really run ${(ex / M).toFixed(1)} min over)`);
      for (const id of j.ids) {
        const r = real.get(id)!;
        r.start = t;
        r.done = done;
        const dt = done + (day.doneTap?.(id) ?? 0);
        const both = day.double?.(id) === true;
        const sd = day.startTap === undefined ? 0 : day.startTap(id);
        if (both) push({ t: dt, k: 'start', ids: [id] });
        else if (sd !== null && t + sd < dt) push({ t: t + sd, k: 'start', ids: [id] });
        push({ t: dt, k: 'done', ids: [id] });
      }
      push({ t: done, k: 'free', ids: j.ids, job: { ...j, units: u } });
    }
  };
  const rank = { free: 0, start: 1, done: 2 } as const;
  const taps = (t: number): void => {
    for (;;) {
      q.sort((a, b) => a.t - b.t || rank[a.k] - rank[b.k]);
      if (q.length === 0 || q[0]!.t > t) break;
      const e = q.shift()!;
      if (e.k === 'free') { busyUnits.set(e.job!.st, busyUnits.get(e.job!.st)! - e.job!.units); continue; }
      const id = e.ids[0]!;
      const l = s.lines[id];
      if (l === undefined) continue;
      if (e.k === 'start') {
        if (l.stage !== 'added') continue;
        const ev = stamp(anItemStarted({ stream_id: l.order_id, payload: { order_item_id: id, started_at: t, source: 'tap' } }), t);
        const shift = lateStartShift(s, id, t);
        foldAll([ev]);
        if (shift !== null) foldAll([asEvent(shift as TickDraft, t)]);
        say(t, `Start tapped: ${id}`);
      } else {
        if (p.roll === true && l.started_at !== null) (hist[l.station_id] ??= []).push(Math.max(0, (t - l.started_at - l.cook_ms) / M));
        foldAll([stamp(anItemDone({ stream_id: l.order_id, payload: { order_item_id: id, done_at: t, source: 'tap' } }), t)]);
        const it = itemOf.get(id)!;
        say(t, `Done: ${id}${t - real.get(id)!.start > it.cook + M / 4 ? ` (${((t - real.get(id)!.start - it.cook) / M).toFixed(1)} over)` : ''}`);
        const left = remaining.get(l.order_id)! - 1;
        remaining.set(l.order_id, left);
        if (left === 0) {
          const mt = meta.get(l.order_id);
          if (mt !== undefined) say(t, `== ${l.order_id} ready, promised ${mm(mt.P)}${t > mt.P ? ` → LATE ${((t - mt.P) / M).toFixed(1)}` : ''}`);
          foldAll([stamp({ ...anItemStarted(), event_type: 'ItemServed', stream_id: l.order_id, payload: { order_item_ids: s.orders[l.order_id]!.line_ids, source: 'tap', served_at: t } } as PosEvent, t)]);
        }
      }
    }
  };
  const asEvent = (d: TickDraft, t: number): PosEvent => stamp({ ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: t, recorded_at: t, actor_id: null, device_id: 'hub', seq: 0 } as PosEvent, t);
  // o.prio (default off, as the step-0.6 harness): the hub's fires_alerts priority half — every line copies this max delay
  // (null = No limit, the engine's 30 min) and each LinePrioritized draft is folded when its group is due
  const prioDue = (): number => (o.prio === undefined ? Number.POSITIVE_INFINITY : Math.min(Number.POSITIVE_INFINITY, ...Object.values(s.priority_due)));
  let parked = Number.NEGATIVE_INFINITY;
  const pass = (t: number): void => {
    if (prioDue() <= t && parked !== t) {
      parked = t;
      for (const d of getAlertIntents(s, t).prioritized) {
        foldAll([stamp({ ...anItemStarted(), stream_type: 'order', stream_id: d.stream_id, event_type: 'LinePrioritized', schema_version: 1, payload: { ...d.payload } } as unknown as PosEvent, t)]);
        say(t, `PRIORITY: ${d.stream_id}`);
      }
    }
    const c0 = performance.now();
    const cached = nd.s === s && nd.at === t; // the loop's own nextDueAt of this very state: not asked twice
    const due = cached ? t : nextDueAt(s, t);
    if (due === null || t < due) { passMs.push(performance.now() - c0); return; }
    probe.sink = sink;
    const drafts = getTickIntents(s, t);
    probe.sink = null;
    passMs.push(performance.now() - c0 + (cached ? nd.ms : 0));
    const before = s;
    if (drafts.length > 0) foldAll(drafts.map((d) => asEvent(d, t)));
    for (const d of drafts) {
      if (d.event_type !== 'FireDispatched') continue;
      const f = d.payload as unknown as { station_id: string; order_item_ids: string[]; load_id: string | null; reason: string; why?: { rule: string; displaced: Array<{ order_item_id: string }> } };
      for (const x of f.why?.displaced ?? []) notePush(before, s, x.order_item_id, t, f.order_item_ids.join(','));
      const ids = f.order_item_ids.filter((id) => before.lines[id]?.fired_at === null);
      if (ids.length === 0) continue;
      fired++;
      const full = (busyUnits.get(f.station_id) ?? 0) + waiting.filter((j) => j.st === f.station_id).length >= (isBatch.get(f.station_id) === true ? 1 : cap.get(f.station_id)!);
      if (full) { phantom++; if (f.reason === 'early_fill') phantomSmart++; }
      say(t, `fire ${ids.join(', ')} on ${f.station_id} (${f.why?.rule ?? f.reason})`);
      for (const id of ids) real.set(id, { fire: t, start: t, done: t, cook: itemOf.get(id)!.cook, st: f.station_id, why: f.why?.rule ?? f.reason });
      if (f.load_id !== null) waiting.push({ ids: [...ids].sort(), st: f.station_id, units: 1, cook: Math.max(...ids.map((id) => itemOf.get(id)!.cook)) });
      else for (const id of ids) waiting.push({ ids: [id], st: f.station_id, units: itemOf.get(id)!.units ?? 1, cook: itemOf.get(id)!.cook });
    }
    startJobs(t);
  };
  const submit = (x: { id: string; items: Item[]; type: OType; key?: string; follow_up?: boolean; pickup?: number | null }, t: number): void => {
    const fields = (i: Item): Record<string, unknown> => ({
      station_id: i.st, prep_buffer_ms: 0, serve_mode: 'sync', quantity: i.units ?? 1, ...(i.hold === undefined ? {} : { hold_ms: i.hold }), ...(o.prio === undefined ? {} : { max_delay_ms: o.prio }),
      ...(i.batch === true ? { program_id: 'P1', program_cook_time_ms: i.cook, stock_program_id: null, stock_program_cook_time_ms: null, cook_time_ms: 999_999 } : { cook_time_ms: i.cook }),
    });
    const key = x.key ?? `t:${x.id}`;
    const order = { order_type: x.type, table_id: 'T12', table_key: key, follow_up: x.follow_up ?? false, pickup_at_ms: x.pickup ?? null };
    const prop = { order_id: x.id, order, lines: x.items.map((i) => ({ ...addedBase, ...fields(i), order_id: x.id, order_item_id: i.id, alternates: [], point_id: null, carry_ms: 0, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null, cook_ms_override: null, return_of: null })) } as unknown as ProposedOrder;
    const before = s;
    const c0 = performance.now();
    const plan = planOrder(s, prop, t, {});
    const first = (seq += 1);
    seq += x.items.length + 2;
    const evs = anOrderBatch({
      order_id: x.id, recorded_at: t, seq: first,
      lines: x.items.map((i) => ({ order_item_id: i.id, item: fields(i), line: { station_id: plan.lines.find((l) => l.order_item_id === i.id)!.station_id, carry_ms: 0, max_early_ms: 60_000, weight_pct: 100 } })),
      order: { groups: plan.groups, ...order },
    }).map((e, k) => ({ ...e, event_id: `01Q${String(first + k).padStart(23, '0')}` }));
    probe.sink = sink;
    foldAll(evs);
    probe.sink = null;
    planMs.push(performance.now() - c0);
    remaining.set(x.id, x.items.length);
    if (!x.id.startsWith('Z-')) {
      if (!Number.isFinite(s.orders[x.id]!.promise_ms)) throw new Error('promise not finite');
      meta.set(x.id, { P: s.orders[x.id]!.promise_ms, placed: t, pushed: 0, pushes: 0, jumps: 0, reversals: 0, lastDir: 0, lastLand: null });
      say(t, `order ${x.id} (${x.type}${x.pickup == null ? '' : `, pickup ${mm(x.pickup)}`}): ${x.items.map((i) => `${i.id} ${i.cook / M} min, planned fire ${mm(s.lines[i.id]!.fire_ms!)}`).join('; ')} → promised ${mm(s.orders[x.id]!.promise_ms)}`);
    }
    if (p.on) for (const l of Object.values(before.lines)) {
      const a = s.lines[l.order_item_id];
      if (l.stage === 'added' && l.fired_at === null && a !== undefined && a.deadline_ms !== l.deadline_ms && a.fire_ms !== null && l.fire_ms !== null && a.fire_ms > l.fire_ms) notePush(before, s, l.order_item_id, t, x.id);
    }
  };

  for (const b of day.busy ?? []) submit({ id: `Z-${b.id}`, items: [itemOf.get(b.id)!], type: 'dine_in' }, b.at);
  const orders = [...day.orders].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const caps = [...(day.capacity ?? [])].sort((a, b) => a.at - b.at);
  let i = 0;
  let ci = 0;
  let t = Math.min(orders[0]?.at ?? Number.POSITIVE_INFINITY, ...(day.busy ?? []).map((b) => b.at));
  let queuedIdle = 0;
  let nextRoll = T0 + 10 * M;
  for (let guard = 0; ; guard++) {
    if (guard > 40_000) throw new Error('driver did not finish');
    while (ci < caps.length && caps[ci]!.at <= t) {
      const c = caps[ci++]!;
      cap.set(c.st, c.cap ?? day.stations.find((x) => x.id === c.st)!.cap);
      foldAll([stamp({ ...aFireDispatched(), stream_type: 'station', stream_id: c.st, event_type: 'StationCapacitySet', payload: { station_id: c.st, capacity_override: c.cap, previous: null, reason: 'manager' } } as unknown as PosEvent, t)]);
      say(t, `capacity of ${c.st} → ${c.cap ?? 'normal'}`);
    }
    if (p.roll === true && t >= nextRoll) { // the host re-learns μ from today's taps every 10 min (last 30 dishes)
      for (const k of Object.keys(hist)) hist[k] = hist[k]!.slice(-30);
      foldAll([cfg(t)]);
      nextRoll = t + 10 * M;
    }
    taps(t);
    startJobs(t);
    pass(t);
    let sub = false;
    while (i < orders.length && orders[i]!.at <= t) { submit(orders[i++]!, t); sub = true; }
    if (sub) pass(t);
    // plan jumps: an order's planned ready moved ≥ 1 min since the last look
    for (const eo of Object.values(s.orders)) {
      const mt = meta.get(eo.order_id);
      if (mt === undefined || (remaining.get(eo.order_id) ?? 0) === 0) continue;
      let land = Number.NEGATIVE_INFINITY;
      for (const id of eo.line_ids) { const l = s.lines[id]; if (l !== undefined) land = Math.max(land, landOf(s, l, t) ?? Number.NEGATIVE_INFINITY); }
      if (mt.lastLand !== null && Math.abs(land - mt.lastLand) >= M) {
        const dir = Math.sign(land - mt.lastLand);
        mt.jumps++;
        if (mt.lastDir !== 0 && dir !== mt.lastDir) mt.reversals++;
        mt.lastDir = dir;
        mt.lastLand = land;
      } else if (mt.lastLand === null) mt.lastLand = land;
    }
    const n0 = performance.now();
    const due = nextDueAt(s, t);
    nd.s = s;
    nd.at = due;
    nd.ms = performance.now() - n0;
    const next = Math.min(q.length === 0 ? Number.POSITIVE_INFINITY : Math.min(...q.map((e) => e.t)), orders[i]?.at ?? Number.POSITIVE_INFINITY, due === null ? Number.POSITIVE_INFINITY : due > t ? due : t + 500, caps[ci]?.at ?? Number.POSITIVE_INFINITY, prioDue() > t ? prioDue() : Number.POSITIVE_INFINITY);
    if (next === Number.POSITIVE_INFINITY) break;
    for (const st of day.stations) { // idle units beside a queued line, until the next stop
      const units = st.batch === true ? 1 : cap.get(st.id)!;
      const free = units - (busyUnits.get(st.id) ?? 0);
      if (free <= 0) continue;
      let n = 0;
      for (const id of s.stations[st.id]!.unfired) { const l = s.lines[id]; if (l !== undefined && l.fired_at === null && isQueued(s, l, t)) n++; }
      queuedIdle += Math.min(free, n) * (next - t);
    }
    t = next;
  }

  let pastHold = 0;
  let pastHoldMax = 0;
  let nan = false;
  let falseSafe = 0;
  let caused = 0;
  const out: OrderOut[] = day.orders.map((x) => {
    const rs = x.items.map((y) => real.get(y.id));
    if (rs.some((r) => r === undefined)) throw new Error(`${x.id} never fired`);
    const ready = Math.max(...rs.map((r) => r!.done));
    let past = 0;
    for (const y of x.items) {
      const w = Math.max(0, ready - real.get(y.id)!.done - (y.hold ?? 0));
      if (x.items.length < 2) continue;
      pastHold += w;
      past += w;
      pastHoldMax = Math.max(pastHoldMax, w);
    }
    const mt = meta.get(x.id)!;
    if (!Number.isFinite(ready) || !Number.isFinite(mt.P)) nan = true;
    const late = Math.max(0, ready - mt.P);
    if (late > 0 && mt.pushes > 0) { falseSafe += mt.pushes; if (ready - mt.pushed <= mt.P) caused += mt.pushes; }
    const fl = x.items.reduce((a, y) => a + (flips.get(y.id) ?? 0), 0);
    return { id: x.id, type: x.type, pickup: x.pickup != null, placed: mt.placed, P: mt.P, ready, late, early: Math.max(0, mt.P - ready), quote: mt.P - mt.placed, wait: ready - mt.placed, fireWait: Math.max(...rs.map((r) => r!.fire)) - mt.placed, rider: x.rider === undefined ? 0 : Math.max(0, ready - x.rider), pushed: mt.pushed, pushes: mt.pushes, flips: fl, jumps: mt.jumps, reversals: mt.reversals, past };
  });
  const lateOf = new Map(out.map((x) => [x.id, x.late]));
  for (const m of moves) m.late = lateOf.get(m.order) ?? 0;
  return { moves, orders: out, pastHold, pastHoldMax, queuedIdle, allowed, refused: refusedSeen.size, falseSafe, caused, passMs, planMs, decisions, fires: [...real].filter(([id]) => orderOf.has(id)).map(([id, r]) => ({ id, ...r })), trace, nan, phantom, phantomSmart, fired, waitedMs };
}
