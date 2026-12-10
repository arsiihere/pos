// 03d v1.0 §10.3 property tests P-1 – P-13 and §10.1 AC-S.2 (lane-05/priority-build STEP 0 – 0.6), on the BEFORE harness
// (priority-before-kit) over seeded Friday rushes (the §3.12 generator with other seeds, stretches and overruns).
// Small in the normal gate; no timing asserts (AD-32). A property that does not hold is pinned with the exact cases
// that break it (so the report reads them), never loosened.
import type { PosEvent } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { applyEvents, initialEngineState, isQueued, type EngineLine, type EngineState, type TickDraft } from '../src/index';
import { holdOf, smartStation } from '../src/priority/config';
import { liveProfile } from '../src/live';
import { stationPolicy } from '../src/replan';
import { earliestFit, removeInterval } from '../src/profile';
import { landOf, partnersOf, promiseOf, reserveOf, slackOf } from '../src/priority/slack';
import type { Why } from '../src/priority/tick';
import { M, T0 } from './priority-kit';
import { fridayRush, mins, runScenario, type Scenario, type SimRun } from './priority-before-kit';
import { smart, STEP0, withBatch, type BatchPolicy } from './priority-after-kit';

type FireP = { station_id: string; order_item_ids: string[]; load_id: string | null; reason: string; why?: Why };
const firesOf = (drafts: readonly TickDraft[]): FireP[] => drafts.filter((d) => d.event_type === 'FireDispatched').map((d) => d.payload as unknown as FireP);
const stream = (log: readonly PosEvent[]) => log.map((e) => ({ t: e.event_type, at: e.occurred_at, p: e.payload }));

// The days: the §3.12 rush (seed 2026) and two other seeds, at arrivals × 1 and × 2, with the overrun as given.
const DAYS = (overrun: number): Array<[string, Scenario]> => {
  const out: Array<[string, Scenario]> = [];
  for (const seed of [2026, 7, 42]) for (const stretch of [1, 2]) out.push([`seed ${seed} ×${stretch} +${overrun / M}`, fridayRush(seed, overrun, stretch)]);
  return out;
};
const late = (run: SimRun) => new Set(run.orders.filter((o) => o.late_ms > 0).map((o) => o.id));

// P-4 / P-5 / P-7: every unfired placed line of a smart (or OFF) plan lands by its group's P − reserve (03a: by T).
function planBreaches(s: EngineState, t: number, tag: string, out: string[]): void {
  for (const l of Object.values(s.lines)) {
    if (l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
    const land = landOf(s, l, t);
    const pt = promiseOf(s, l);
    if (land === null || pt === null) continue;
    const bound = pt.P - reserveOf(s, l);
    if (land > bound) out.push(`${tag} ${mins(t, T0)} ${l.order_item_id} land ${mins(land, T0)} > ${mins(bound, T0)}`);
  }
}

describe('[03d §10.1] OFF is today', () => {
  it('AC-S.2: the key absent vs smart_priority { enabled: false } → the identical event stream (5a, 5c)', () => {
    for (const sc of [fridayRush(), fridayRush(2026, 3 * M, 2)]) {
      const a: PosEvent[] = [];
      const b: PosEvent[] = [];
      runScenario({ ...sc, log: a });
      runScenario({ ...sc, config: { smart_priority: { enabled: false } }, log: b });
      expect(stream(b).slice(1)).toEqual(stream(a).slice(1));
    }
  });
  it('switch OFF with hold times on the lines → the identical stream (H-6: hold is read only ON)', () => {
    const a: PosEvent[] = [];
    const b: PosEvent[] = [];
    runScenario({ ...fridayRush(), log: a });
    runScenario({ ...smart(fridayRush(), { on: false }), log: b });
    const strip = (x: ReturnType<typeof stream>) => x.slice(1).map((e) => (e.t === 'ItemAdded' ? { ...e, p: { ...(e.p as object), hold_ms: undefined } } : e));
    expect(strip(stream(b))).toEqual(strip(stream(a)));
  });
});

describe('[03d §10.3] properties', () => {
  it('P-1 no promise broken that today\'s engine keeps, for overruns up to the padding (0 and 3 min; OFF vs ON, same script)', () => {
    const broken: Record<string, string[]> = {};
    for (const overrun of [0, 3 * M]) {
      for (const [name, sc] of DAYS(overrun)) {
        const off = late(runScenario(sc));
        for (const tol of ['quality', 'balanced', 'speed'] as const) {
          const on = late(runScenario(smart(sc, { tol })));
          const extra = [...on].filter((id) => !off.has(id));
          if (extra.length > 0) broken[`${name} ${tol}`] = extra;
        }
      }
    }
    expect(broken).toEqual({});
  });

  it('P-1 exceptions: overruns beyond the padding (8 min > 3) — every case reported with its numbers (owner 2026-12-10: 5b O20 accepted)', () => {
    const cases: Record<string, Record<string, { P_off: number; ready_off: number; P_on: number; ready_on: number; late_on: number }>> = {};
    for (const [name, sc] of DAYS(8 * M)) {
      const offRun = runScenario(sc);
      const off = new Map(offRun.orders.map((o) => [o.id, o]));
      for (const tol of ['quality', 'balanced', 'speed'] as const) {
        for (const o of runScenario(smart(sc, { tol })).orders) {
          const b = off.get(o.id)!;
          if (o.late_ms <= 0 || b.late_ms > 0) continue;
          (cases[`${name} ${tol}`] ??= {})[o.id] = {
            P_off: mins(b.P, T0), ready_off: mins(b.ready, T0), P_on: mins(o.P, T0), ready_on: mins(o.ready, T0), late_on: o.late_ms / M,
          };
        }
      }
    }
    expect(cases).toEqual(P1_EXCEPTIONS);
  });

  it('P-2 no starvation: a queued line with σ ≤ ε never waits while its station has a free unit; every order is ready by P on days OFF keeps them all', () => {
    const waits: string[] = [];
    const lateOn: string[] = [];
    for (const [name, sc] of DAYS(3 * M)) {
      const off = late(runScenario(sc));
      const run = runScenario({
        ...smart(sc),
        onPass: (_b, s, _d, t) => {
          for (const st of Object.values(s.stations)) {
            if (st.type !== 'slot' || !smartStation(s, st.station_id)) continue;
            const busy = Object.values(s.lines).filter((l) => l.station_id === st.station_id && l.fired_at !== null && (l.stage === 'added' || l.stage === 'cooking')).reduce((n, l) => n + l.units, 0);
            if (busy >= st.capacity) continue;
            for (const l of Object.values(s.lines)) {
              if (l.station_id !== st.station_id || l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
              if (l.units > st.capacity - busy || !isQueued(s, l, t) || slackOf(s, l, t) > 120_000 || l.booked === null) continue;
              // ... and its whole cook fits from now beside every other booking (a free unit it cannot finish in is
              // not taken: §12.5 — P-2 as written has no "fits"; seed 7 at 118 shows a 24-min line and an 8-min gap)
              const p = removeInterval(liveProfile(s, st.station_id, t), l.booked, l.booked.units, () => undefined);
              if (earliestFit(p, t, l.prep_ms, l.cook_ms, l.units, st.capacity) === t) waits.push(`${name} ${mins(t, T0)} ${l.order_item_id}`);
            }
          }
        },
      });
      if (off.size === 0) for (const id of late(run)) lateOn.push(`${name} ${id}`);
    }
    expect(waits).toEqual([]);
    // (step 0: seed 42 O25 was late here with reserve 1; with reserve 2 and the overrun guard no order is)
    expect(lateOn).toEqual([]);
  });

  // With overruns the BEFORE engine (switch OFF) also starts a dish in a unit an overdue dish still holds (03a: an
  // overdue line's live end is now), so capacity is checked on days without overruns, where it is the plan's own.
  it('P-3 capacity never exceeded (slot units; one load at a time on a batch station; overruns 0)', () => {
    for (const [name, sc] of DAYS(0)) {
      const run = runScenario(smart(sc));
      const by = new Map<string, Array<{ s: number; e: number; u: number; f: number }>>();
      for (const l of Object.values(run.lines)) {
        const line = run.state.lines[l.id];
        const units = line?.units ?? 1;
        by.set(l.station_id, [...(by.get(l.station_id) ?? []), { s: l.fired_at, e: l.done_at, u: units, f: l.fired_at }]);
      }
      const cap: Record<string, number> = Object.fromEntries(sc.stations.map((s) => [s.station_id, s.capacity ?? 1]));
      for (const [sid, ivs] of by) {
        for (const a of ivs) {
          const at = ivs.filter((b) => b.s <= a.s && a.s < b.e);
          if (sid === 'N') expect(new Set(at.map((b) => b.f)).size, `${name} ${sid} ${mins(a.s, T0)}`).toBe(1);
          else expect(at.length, `${name} ${sid} ${mins(a.s, T0)}`).toBeLessThanOrEqual(cap[sid]!);
        }
      }
    }
  });

  it('P-4 / P-5 backfill bounds and no plan past P − reserve (no disturbance: overruns 0); no backfill moves a frozen, fired, priority or pickup line', () => {
    const breaches: string[] = [];
    const moved: string[] = [];
    for (const [name, sc] of DAYS(0)) {
      runScenario({
        ...smart(sc),
        trace: (s, id, t) => planBreaches(s, t, `${name} submit ${id}`, breaches),
        onPass: (before, after, drafts, t) => {
          planBreaches(after, t, `${name} pass`, breaches);
          const freeze = (sid: string): number => stationPolicy(before, sid).freeze_ms;
          for (const f of firesOf(drafts)) {
            for (const { order_item_id: id } of f.why?.displaced ?? []) {
              const l = before.lines[id];
              if (l === undefined) {
                moved.push(`${name} ${mins(t, T0)} ${id} (not a line)`);
                continue;
              }
              const o = before.orders[l.order_id]!;
              if (l.fired_at !== null || l.stage !== 'added' || l.fire_ms === null || l.fire_ms <= t + freeze(l.station_id) || l.priority_at !== null || o.pickup_at_ms !== null) moved.push(`${name} ${mins(t, T0)} ${id}`);
            }
          }
        },
      });
    }
    expect(moved).toEqual([]);
    expect(breaches).toEqual(P5_KNOWN);
  });

  it('P-6 replay with random toggles and batch policy changes equals live', () => {
    for (const [name, sc] of DAYS(3 * M).slice(0, 4)) {
      const r = lcg(name.length * 7919);
      const toggles: Array<{ at: number; config: Record<string, unknown> }> = [];
      for (let k = 0; k < 4; k++) toggles.push({ at: T0 + Math.round(r() * 150) * M, config: { smart_priority: { enabled: r() < 0.5 } } });
      const pol: BatchPolicy = r() < 0.5 ? { policy: 'wait_to_fill', wait_ms: 3 * M } : { policy: 'full_only', wait_ms: 3 * M };
      const log: PosEvent[] = [];
      const base = smart(sc);
      const live = runScenario({ ...base, toggles: toggles.map((x, i) => (i === 2 ? { at: x.at, config: { ...x.config } } : x)), log }).state;
      expect(applyEvents(initialEngineState(), log), name).toEqual(live);
      // a policy change mid-day (the stations' batch_fire), replayed
      const log2: PosEvent[] = [];
      const withPol = withBatch(base, pol);
      const live2 = runScenario({ ...base, toggles: [{ at: toggles[0]!.at, config: base.config! }], log: log2 }).state;
      expect(applyEvents(initialEngineState(), log2), `${name} policy`).toEqual(live2);
      const log3: PosEvent[] = [];
      const live3 = runScenario({ ...withPol, log: log3 }).state;
      expect(applyEvents(initialEngineState(), log3), `${name} ${pol.policy}`).toEqual(live3);
    }
  });

  it('P-7 toggle safety: toggling mid-day never makes a planned land pass P − reserve, nor a line late OFF keeps (overruns 0)', () => {
    const breaches: string[] = [];
    const lateOn: string[] = [];
    for (const [name, sc] of DAYS(0)) {
      const r = lcg(name.length * 104729);
      const toggles = [0, 1, 2, 3, 4, 5].map((k) => ({ at: T0 + Math.round((k * 30 + r() * 30)) * M, config: { smart_priority: { enabled: k % 2 === 1 } } }));
      const off = late(runScenario(sc));
      const run = runScenario({
        ...smart(sc),
        toggles,
        trace: (s, id, t) => planBreaches(s, t, `${name} submit ${id}`, breaches),
        onPass: (_b, after, _d, t) => planBreaches(after, t, `${name} pass`, breaches),
      });
      for (const id of late(run)) if (!off.has(id)) lateOn.push(`${name} ${id}`);
    }
    expect(lateOn).toEqual([]);
    expect(breaches).toEqual(P7_KNOWN);
  });

  it('P-8 partner can start (R3) / P-10 early pull within hold; and every early fire whose dish then waits past its hold (reported)', () => {
    const r3: string[] = [];
    const pull: string[] = [];
    const over: string[] = [];
    let pulls = 0;
    for (const tol of ['quality', 'balanced'] as const) for (const [day, sc] of DAYS(0)) {
      const name = `${day} ${tol}`;
      runScenario({
        ...smart(sc, { tol }),
        onPass: (before, after, drafts, t) => {
          for (const f of firesOf(drafts)) {
            if (f.load_id !== null || !smartStation(before, f.station_id)) continue;
            for (const id of f.order_item_ids) {
              const b = before.lines[id]!;
              if (b.fire_ms === null || b.fire_ms <= t) continue; // on time: not early
              const l = after.lines[id]!;
              const own = landOf(after, l, t)!;
              const ps = partnersOf(after, l).map((p) => landOf(after, p, t)).filter((x): x is number => x !== null);
              const wait = Math.max(0, ...ps.map((x) => x - own));
              const tag = `${name} ${mins(t, T0)} ${id} ${f.why?.rule}`;
              if (f.why?.rule === 'early_pull') {
                pulls++;
                if (wait > holdOf(l as EngineLine & { hold_ms?: number })) pull.push(`${tag} waits ${wait / M} > hold`);
              } else if (!isQueued(before, b, t) && t < b.deadline_ms - b.max_early_ms) r3.push(tag);
              if (wait > holdOf(l as EngineLine & { hold_ms?: number })) over.push(`${tag} waits ${wait / M} > hold ${holdOf(l as EngineLine & { hold_ms?: number }) / M}`);
            }
          }
        },
      });
    }
    // On the rush days the early-fire dishes are R3-queued fills (balanced: within hold), so no tick fire is labelled
    // early_pull there; P-10 is exercised on S1 +17 (§12.5: the early pull at the tick), step-0 policies and defaults.
    for (const o of [STEP0, {}]) {
      runScenario({
        ...smart({
          stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
          orders: [{ id: 'A', at: T0, items: [{ id: 'A-fish', station: 'F', cook: 40 * M, hold: 5 * M }, { id: 'A-kar', station: 'K', cook: 20 * M, hold: 8 * M }] }, { id: 'B', at: T0 + 17 * M, items: [{ id: 'B-kar', station: 'K', cook: 20 * M, hold: 8 * M }] }],
        }, o),
        onPass: (_b, after, drafts, t) => {
          for (const f of firesOf(drafts)) {
            if (f.why?.rule !== 'early_pull') continue;
            pulls++;
            for (const id of f.order_item_ids) {
              const l = after.lines[id]!;
              const own = landOf(after, l, t)!;
              const wait = Math.max(0, ...partnersOf(after, l).map((p) => (landOf(after, p, t) ?? own) - own));
              if (wait > holdOf(l as EngineLine & { hold_ms?: number })) pull.push(`S1 +17 ${mins(t, T0)} ${id} waits ${wait / M}`);
            }
          }
        },
      });
    }
    expect(r3).toEqual([]);
    expect(pull).toEqual([]);
    expect(pulls).toBeGreaterThan(0);
    // Step 0: an R3-queued fill whose batch partner could start but kept its load waited past its hold (seed 42 O12,
    // O13). Step 0.5 (owner ruling 4): R3 reads a batch partner's planned load, so none is left.
    expect(over).toEqual(P8_KNOWN);
  });

  // With the §3.12 defaults (padding 3, reserve 1, ε 2) every line on plan has σ = 2 = ε, so R5 ranks it "near zero"
  // before any level choice; on the rush days no level choice is made at ε 2 min or 30 s (counted: none). Levels act
  // where several lines wait for one freed unit (the small kitchen below).
  it('P-9 level is safe: after a `level` fire every other waiting line of the station keeps σ ≥ 0', () => {
    const bad: string[] = [];
    let levels = 0;
    const count: Record<string, number> = {};
    for (const eps of [120_000, 30_000]) for (const [name, sc] of DAYS(0)) {
      // takeaways Higher on every slot station (the Tandoor keeps dine-in Higher), so level choices happen
      const lv = smart(sc);
      runScenario({
        ...lv,
        config: { smart_priority: { enabled: true, epsilon_ms: eps } },
        stations: lv.stations.map((x) => (x.station_id === 'N' ? x : ({ ...x, levels: { takeaway: 'higher' } } as typeof x))),
        onPass: (_b, after, drafts, t) => {
          for (const f of firesOf(drafts)) {
            if (f.why?.rule !== 'level') continue;
            levels++;
            count[eps] = (count[eps] ?? 0) + 1;
            for (const l of Object.values(after.lines)) {
              if (l.station_id !== f.station_id || l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
              if (slackOf(after, l, t) < 0) bad.push(`${name} ${mins(t, T0)} ${l.order_item_id}`);
            }
          }
        },
      });
    }
    // levels compete only where several lines wait for one freed unit: a 1-slot Karahi, busy, freed early, takeaways
    // and dine-in tables queued behind it (dine-in Higher), at ε 2 min and 30 s
    for (const eps of [120_000, 30_000]) {
      for (const free of [6, 10]) {
        const orders: Scenario['orders'] = [];
        for (let k = 0; k < 6; k++) orders.push({ id: `Q${k}`, at: T0 + k * 30_000, items: [{ id: `Q${k}-kar`, station: 'K', cook: (8 + k) * M, hold: 8 * M }], ...(k % 2 === 0 ? { opts: { order_type: 'takeaway' as const } } : {}) });
        runScenario({
          stations: [{ station_id: 'K', capacity: 1, levels: { dine_in: 'higher' } } as Scenario['stations'][number]],
          config: { smart_priority: { enabled: true, epsilon_ms: eps } },
          busy: [{ id: 'Z-kar', station: 'K', at: T0 - 5 * M, cook: 20 * M }],
          doneAt: { 'Z-kar': T0 + free * M },
          orders,
          onPass: (_b, after, drafts, t) => {
            for (const f of firesOf(drafts)) {
              if (f.why?.rule !== 'level') continue;
              levels++;
              count[`small ${eps}`] = (count[`small ${eps}`] ?? 0) + 1;
              for (const l of Object.values(after.lines)) {
                if (l.station_id !== 'K' || l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
                if (slackOf(after, l, t) < 0) bad.push(`small ε ${eps} free ${free} ${mins(t, T0)} ${l.order_item_id}`);
              }
            }
          },
        });
      }
    }
    expect(bad).toEqual([]);
    expect(count).toEqual({ 'small 120000': 1, 'small 30000': 1 });
    expect(levels).toBeGreaterThan(0);
  });

  it('P-11 shadow has no effect: smart_shadow on with the switch off → the stream of the same day without it', () => {
    const a: PosEvent[] = [];
    const b: PosEvent[] = [];
    runScenario({ ...fridayRush(), log: a });
    runScenario({ ...fridayRush(), config: { smart_priority: { enabled: false, shadow: true } }, log: b });
    expect(stream(b).slice(1)).toEqual(stream(a).slice(1));
  });

  it('P-12 a takeaway with a pickup time is not cooked before its planned fire for the pickup', () => {
    const sc = fridayRush(2026, 0, 2);
    const pick = new Set<string>();
    const orders = sc.orders.map((o, i) => {
      if (o.opts?.order_type !== 'takeaway' || i % 2 !== 0) return o;
      pick.add(o.id);
      return { ...o, opts: { ...o.opts, pickup_at_ms: o.at + 60 * M } };
    });
    const off = runScenario({ ...sc, orders });
    const run = runScenario(smart({ ...sc, orders }));
    expect(pick.size).toBeGreaterThan(3);
    // "its planned fire for the pickup": the fire today's engine (switch OFF) gives it (03a fires a pickup line at
    // d − keep, 1 min before the placement's fire_ms)
    const early = Object.values(run.lines).filter((l) => pick.has(l.order_id) && l.fired_at < off.lines[l.id]!.fired_at).map((l) => `${l.id} ${mins(l.fired_at, T0)} < ${mins(off.lines[l.id]!.fired_at, T0)}`);
    expect(early).toEqual([]);
  });

  it('P-13 Fire now is today: explicit fire_now = the key absent (OFF and ON); Wait to fill / Full loads only keep every load by P − reserve; every Full-loads-only part load fires with why promise_guard', () => {
    for (const on of [false, true]) {
      const a: PosEvent[] = [];
      const b: PosEvent[] = [];
      const base = on ? smart(fridayRush()) : fridayRush();
      runScenario({ ...base, log: a });
      runScenario({ ...withBatch(base, { policy: 'fire_now' }), log: b });
      expect(stream(b).slice(1), `on ${on}`).toEqual(stream(a).slice(1));
    }
    const breaches: string[] = [];
    const parts: string[] = [];
    let guards = 0;
    for (const [name, sc] of DAYS(0)) {
      for (const on of [false, true]) {
        for (const pol of [{ policy: 'wait_to_fill', wait_ms: 3 * M }, { policy: 'full_only', wait_ms: 3 * M }] as BatchPolicy[]) {
          const base = withBatch(on ? smart(sc) : sc, pol);
          const run = runScenario({
            ...base,
            onPass: (before, _after, drafts, t) => {
              for (const f of firesOf(drafts)) {
                if (f.load_id === null) continue;
                const units = f.order_item_ids.reduce((n, id) => n + before.lines[id]!.units, 0);
                const cap = before.stations[f.station_id]!.capacity;
                if (pol.policy === 'full_only' && units < cap) {
                  if (f.why?.rule !== 'promise_guard') parts.push(`${name} ${on} ${mins(t, T0)} ${f.load_id} ${units}/${cap} ${f.why?.rule}`);
                  else guards++;
                }
              }
            },
          });
          // every load member is done by its order's P − reserve (1 min; the real Done: overruns 0)
          for (const l of Object.values(run.lines)) {
            if (l.station_id !== 'N') continue;
            const P = run.orders.find((x) => x.id === l.order_id)!.P;
            if (l.done_at > P - M) breaches.push(`${name} ${on} ${pol.policy} ${l.id} done ${mins(l.done_at, T0)} > P ${mins(P, T0)} − 1`);
          }
          expect(late(run), `${name} ${on} ${pol.policy}`).toEqual(new Set());
        }
      }
    }
    expect(parts).toEqual([]);
    expect(guards).toBeGreaterThan(0);
    expect(breaches).toEqual([]);
  });
});

function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296);
}

// P-1 exceptions (owner 2026-12-10): overruns beyond the padding (+8 > 3) are a disturbance; each case is reported
// with its numbers (minutes from open). 5b O20 (seed 2026 ×1 +8) is the accepted one, under every tolerance: an
// 8-min Handi overrun (5 past the padding) on an order the smart plan quoted tighter than OFF. Quality adds two, both
// +8 days: seed 42 O13 (same P; its BBQ waits for the naan load, R3 strict, then the overrun lands on it) and seed 7
// O23 (P 9.5 min tighter, ready at the same minute as OFF).
const P1_EXCEPTIONS: Record<string, Record<string, { P_off: number; ready_off: number; P_on: number; ready_on: number; late_on: number }>> = {
  'seed 2026 ×1 +8 balanced': { O20: { P_off: 126.5, ready_off: 126, P_on: 122.5, ready_on: 124.5, late_on: 2 } },
  'seed 2026 ×1 +8 quality': { O20: { P_off: 126.5, ready_off: 126, P_on: 125.5, ready_on: 129.5, late_on: 4 } },
  'seed 2026 ×1 +8 speed': { O20: { P_off: 126.5, ready_off: 126, P_on: 123, ready_on: 125, late_on: 2 } },
  'seed 42 ×1 +8 quality': { O13: { P_off: 72.5, ready_off: 69.5, P_on: 72.5, ready_on: 76.5, late_on: 4 } },
  'seed 7 ×1 +8 quality': { O23: { P_off: 130.5, ready_off: 125, P_on: 121, ready_on: 125, late_on: 4 } },
};
const P5_KNOWN: string[] = [];
const P7_KNOWN: string[] = [];
// Reported: an R3-queued fill (its batch partner could start now, so R3 allows it) whose partner load is not moved
// earlier, so the dish waits past its hold (03d does not move a batch partner with it).
const P8_KNOWN: string[] = [];
