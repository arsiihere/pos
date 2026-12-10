// 03d v1.0 §10.2, §3.12, §12.5 (lane-05/priority-build STEP 0 / 0.5): the AFTER scenarios — the BEFORE file's scenarios
// on the same driver with the switch ON (step-0.5 defaults, owner ruling: reserve 2 min, ε 1 min, R3 balanced; Tandoor
// dine-in Higher, every batch station on Fire now), and the gate table. S1 / S2 / S4 are also run with the policies
// §12.5 was hand-worked with (STEP0: reserve 1, ε 2, strict R3): S1 / S2 equal §12.5 cell for cell, S4 differs in one
// place the owner accepted (fish 9 → 39). The values pinned here are measurements. A missed gate is pinned as
// missed with its numbers (CLAUDE.md: nothing is loosened to pass). With PRIORITY_SIM_OUT set, the order tables, the
// gate table, the batch rows and the per-pass timings (p50 / p95, printed only: AD-32) are appended to that file.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { at, batchStation, M, T0, type Item } from './priority-kit';
import { fridayRush, mins, orderTable, type Scenario, type SimOrderSpec, type SimRun } from './priority-before-kit';
import { measure, pct, smart, STEP0, type BatchPolicy, type R3Tolerance, type Row } from './priority-after-kit';

const OUT = process.env.PRIORITY_SIM_OUT;
const out = (s: string): void => {
  if (OUT !== undefined) appendFileSync(OUT, s);
};
const RUSH = ['K', 'H', 'B', 'N'];

const karahi = (id: string, cook = 20 * M): Item => ({ id, station: 'K', cook, hold: 8 * M });
const fish = (id: string, cook = 40 * M): Item => ({ id, station: 'F', cook, hold: 5 * M });
const naan = (id: string, units: number, cook = 5 * M): Item => ({ id, station: 'N', cook, units, batch: true, hold: 3 * M });

const m = (id: string, run: SimRun) => ({ fire: mins(run.lines[id]!.fired_at, T0), done: mins(run.lines[id]!.done_at, T0) });
const o = (id: string, run: SimRun) => {
  const x = run.orders.find((y) => y.id === id)!;
  return { P: mins(x.P, T0), ready: mins(x.ready, T0) };
};
const brief = (r: Row) => ({ broken: r.broken, avg_quote: r.avg_quote_min, worst_quote: r.worst_quote_min, gap: r.honesty_gap_min, idle: r.idle_slot_min, idle_waiting: r.idle_while_waiting_min, idle_queued: r.idle_while_queued_min, food_wait: r.food_wait_min });
const run = (title: string, sc: Scenario, focus: string[]) => {
  const x = measure(sc, focus);
  out(`\n### AFTER ${title}\n\n${orderTable(x.run, T0)}\n\n${JSON.stringify(x.row)}\n`);
  return x;
};

describe('[03d AFTER] S1 — one Karahi slot (§12.5)', () => {
  // [B arrives, B fire → done, A karahi fire → done, P_B, avg quote, worst, gap, idle K, idle waiting, idle queued, food wait]
  const T12_5: Array<[number, number, number, number, number, number, number, number, number, number, number, number, number]> = [
    [2, 2, 22, 22, 42, 25, 33, 43, 2, 2, 2, 0, 2],
    [10, 32, 52, 12, 32, 55, 44, 45, 3, 12, 12, 2, 8],
    [15, 35, 55, 15, 35, 58, 43, 43, 3, 15, 15, 0, 5],
    [17, 37, 57, 17, 37, 62, 44, 45, 4, 17, 17, 0, 3],
    [19, 39, 59, 19, 39, 62, 43, 43, 3, 19, 19, 0, 1],
  ];
  for (const [off, bf, bd, af, ad, pb, avg, worst, gap, idle, idleW, idleQ, food] of T12_5) {
    it(`B at +${off}`, () => {
      const { run: r, row } = run(`S1 +${off}`, smart({
        stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
        orders: [{ id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] }, { id: 'B', at: at(off), items: [karahi('B-kar')] }],
      }, STEP0), ['K']);
      expect([m('B-kar', r), m('A-kar', r), o('B', r).P]).toEqual([{ fire: bf, done: bd }, { fire: af, done: ad }, pb]);
      expect(brief(row)).toEqual({ broken: 0, avg_quote: avg, worst_quote: worst, gap, idle, idle_waiting: idleW, idle_queued: idleQ, food_wait: food });
    });
  }
});

describe('[03d AFTER] S2 — two Karahi slots, Z busy to +20 (§12.5)', () => {
  // [B arrives, B fire → done, A karahi fire → done, avg quote, worst, gap, idle K, idle waiting, idle queued, food wait]
  const T12_5: Array<[number, number, number, number, number, number, number, number, number, number, number, number]> = [
    [2, 2, 22, 20, 40, 33, 43, 3, 20, 2, 0, 0],
    [10, 10, 30, 20, 40, 33, 43, 3, 20, 10, 0, 0],
    [15, 15, 35, 20, 40, 33, 43, 3, 20, 15, 0, 0],
    [17, 20, 40, 19, 39, 34.5, 43, 3, 20, 19, 2, 1],
    [19, 20, 40, 19, 39, 33.5, 43, 3, 20, 19, 0, 1],
  ];
  for (const [off, bf, bd, af, ad, avg, worst, gap, idle, idleW, idleQ, food] of T12_5) {
    it(`B at +${off}`, () => {
      const { run: r, row } = run(`S2 +${off}`, smart({
        stations: [{ station_id: 'K', capacity: 2 }, { station_id: 'F', capacity: 4 }],
        busy: [{ id: 'Z-kar', station: 'K', at: at(-10), cook: 30 * M }],
        orders: [{ id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] }, { id: 'B', at: at(off), items: [karahi('B-kar')] }],
      }, STEP0), ['K']);
      expect([m('B-kar', r), m('A-kar', r)]).toEqual([{ fire: bf, done: bd }, { fire: af, done: ad }]);
      expect(brief(row)).toEqual({ broken: 0, avg_quote: avg, worst_quote: worst, gap, idle, idle_waiting: idleW, idle_queued: idleQ, food_wait: food });
    });
  }
});

describe('[03d AFTER] S4 — a slot frees early with a scheduled and a queued line waiting (§12.5, one documented difference)', () => {
  const base = (early: boolean): Scenario => smart({
    stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
    orders: [
      { id: 'X', at: T0, items: [karahi('X-kar')] },
      { id: 'S', at: at(1), items: [fish('S-fish', 30 * M), karahi('S-kar')] },
      { id: 'Q', at: at(2), items: [karahi('Q-kar')] },
    ],
    ...(early ? { doneAt: { 'X-kar': at(15) } } : {}),
  }, STEP0);
  // §12.5 says S's fish fires 10 (R3: its karahi cannot start before 20). Measured: 9. The fish is placed 10 → 40
  // (T 40, keep 1 = the 03a placement) and auto-filled at 9 = d − max_early (EF-1 eligibility, kept by R5 §3.6:
  // its karahi can start at 20 ≤ 40 − 20, so R3 allows it; R3 bounds the start, not the eligibility). The same
  // eligibility fill is what §12.5 S2 +19 itself uses (A's karahi 19 → 39), so §12.5 S4 is inconsistent with S2 +19.
  it('4a X done on time: fish 9 → 39 (§12.5: 10 → 40), S karahi 20 → 40, Q 40 → 60', () => {
    const { run: r, row } = run('S4a', base(false), ['K']);
    expect([m('S-fish', r), m('S-kar', r), m('Q-kar', r)]).toEqual([{ fire: 9, done: 39 }, { fire: 20, done: 40 }, { fire: 40, done: 60 }]);
    expect(brief(row)).toEqual({ broken: 0, avg_quote: 42, worst_quote: 61, gap: 3, idle: 0, idle_waiting: 0, idle_queued: 0, food_wait: 1 });
  });
  it('4b X done at 15: S karahi early-pulled 15 → 35 (waits ≤ 8), Q 35 → 55, S ready 39 (§12.5: 40)', () => {
    const { run: r, row } = run('S4b', base(true), ['K']);
    expect([m('S-fish', r), m('S-kar', r), m('Q-kar', r)]).toEqual([{ fire: 9, done: 39 }, { fire: 15, done: 35 }, { fire: 35, done: 55 }]);
    expect(brief(row)).toEqual({ broken: 0, avg_quote: 42, worst_quote: 61, gap: 6.67, idle: 0, idle_waiting: 0, idle_queued: 0, food_wait: 4 });
  });
});

// S3: the Tandoor (8 naan, 5 min, freshness 2 min), as the BEFORE file; Fire now (default), Wait to fill N = 3 and
// Full loads only N = 3 (§3.12 extra report rows; BF-5: no broken promise under any policy).
const N = batchStation('N', { capacity: 8 });
const S3: Record<string, Scenario> = {
  S3a: { stations: [N], orders: [{ id: 'D', at: T0, items: [naan('D-n', 6)] }, { id: 'TA', at: T0 + 30_000, items: [naan('TA-n', 4)], opts: { order_type: 'takeaway' } }] },
  S3b: { stations: [N], orders: [{ id: 'TA', at: T0, items: [naan('TA-n', 4)], opts: { order_type: 'takeaway' } }, { id: 'D', at: T0 + 30_000, items: [naan('D-n', 6)] }] },
  S3c: {
    stations: [N],
    orders: [...[0, 1, 2, 3, 4].map((n): SimOrderSpec => ({ id: `TA${n + 1}`, at: at(n), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' } })), { id: 'D', at: at(1.5), items: [naan('D-n', 6)] }],
  },
  S3d: {
    stations: [N],
    orders: [...[0, 1, 2, 3, 4].map((n): SimOrderSpec => ({ id: `TA${n + 1}`, at: at(n + 0.5), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' } })), { id: 'D', at: T0, items: [naan('D-n', 6)] }],
  },
  S3e: {
    stations: [N, { station_id: 'K', capacity: 2 }],
    orders: [{ id: 'D', at: T0, items: [karahi('D-kar'), naan('D-n', 6)] }, ...[0, 1, 2, 3, 4, 5].map((n): SimOrderSpec => ({ id: `TA${n + 1}`, at: at(12 + n), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' } }))],
  },
};
const POLICIES: Array<[string, BatchPolicy | undefined]> = [['Fire now', undefined], ['Wait to fill N=3', { policy: 'wait_to_fill', wait_ms: 3 * M }], ['Full loads only N=3', { policy: 'full_only', wait_ms: 3 * M }]];
const fires = (r: SimRun, ids: string[]) => ids.map((id) => m(`${id}-n`, r).fire);

describe('[03d AFTER] S3 — Tandoor batch, Fire now and the §3.3a policies (report rows)', () => {
  // Fire now, switch ON: fire order as BEFORE (3a, 3b, 3d), AC-5.1 (3c); 3e: D's naan never past P_D − 1.
  const FIRE_NOW: Record<string, [string[], number[]]> = {
    S3a: [['D', 'TA'], [0, 5]],
    S3b: [['TA', 'D'], [0, 5]],
    S3c: [['TA1', 'TA2', 'TA3', 'D', 'TA4', 'TA5'], [0, 5, 5, 10, 15, 15]],
    S3d: [['D', 'TA1', 'TA2', 'TA3', 'TA4', 'TA5'], [0, 5, 5, 10, 10, 15]],
    S3e: [['D', 'TA1', 'TA2', 'TA3', 'TA4', 'TA5', 'TA6'], [14, 19, 19, 24, 24, 29, 29]],
  };
  for (const [name, sc] of Object.entries(S3)) {
    for (const [pname, pol] of POLICIES) {
      it(`${name} on ${pname}: no promise broken`, () => {
        const focus = name === 'S3e' ? ['N', 'K'] : ['N'];
        const { run: r, row } = run(`${name} ${pname}`, smart(sc, pol === undefined ? {} : { batch: pol }), focus);
        out(`${name} | ${pname} | ${JSON.stringify(brief(row))} | fires ${JSON.stringify(Object.fromEntries(Object.values(r.lines).filter((l) => l.station_id === 'N').map((l) => [l.id, [mins(l.fired_at, T0), l.reason]])))}\n`);
        expect(row.broken).toBe(0);
        if (pol === undefined) {
          // Fire now with the switch ON and strict R3 (STEP0) fires every naan when the switch OFF does (the BEFORE
          // run); under the defaults (R3 balanced) a naan may fire early within its hold (3e: D's naan 14 → 12)
          const strict = measure(smart(sc, STEP0), focus).run;
          const off = measure(sc, focus).run;
          expect(fires(strict, FIRE_NOW[name]![0])).toEqual(FIRE_NOW[name]![1]);
          expect(fires(strict, FIRE_NOW[name]![0])).toEqual(fires(off, FIRE_NOW[name]![0]));
          expect(fires(r, FIRE_NOW[name]![0])).toEqual(FIRE_NOW_DEFAULTS[name]);
        }
        if (name === 'S3e') expect(m('D-n', r).done).toBeLessThanOrEqual(o('D', r).P - 1);
      });
    }
  }
});

// S1, S2, S4 under the step-0.5 defaults (reserve 2, ε 1, R3 balanced): measured, reported beside §12.5.
const SMALL: Record<string, Scenario> = {};
for (const off of [2, 10, 15, 17, 19]) {
  SMALL[`S1 +${off}`] = { stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }], orders: [{ id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] }, { id: 'B', at: at(off), items: [karahi('B-kar')] }] };
  SMALL[`S2 +${off}`] = { stations: [{ station_id: 'K', capacity: 2 }, { station_id: 'F', capacity: 4 }], busy: [{ id: 'Z-kar', station: 'K', at: at(-10), cook: 30 * M }], orders: [{ id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] }, { id: 'B', at: at(off), items: [karahi('B-kar')] }] };
}
for (const early of [false, true]) {
  SMALL[early ? 'S4b' : 'S4a'] = {
    stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
    orders: [{ id: 'X', at: T0, items: [karahi('X-kar')] }, { id: 'S', at: at(1), items: [fish('S-fish', 30 * M), karahi('S-kar')] }, { id: 'Q', at: at(2), items: [karahi('Q-kar')] }],
    ...(early ? { doneAt: { 'X-kar': at(15) } } : {}),
  };
}
describe('[03d AFTER] S1, S2, S4 under the step-0.5 defaults (report rows)', () => {
  it('no promise broken; rows as measured', () => {
    const got: Record<string, unknown> = {};
    for (const [name, sc] of Object.entries(SMALL)) {
      const { run: r, row } = run(`${name} defaults`, smart(sc), ['K']);
      const fires = Object.fromEntries(Object.values(r.lines).filter((l) => l.station_id === 'K').map((l) => [l.id, `${mins(l.fired_at, T0)}→${mins(l.done_at, T0)}`]));
      out(`${name} defaults | ${JSON.stringify(brief(row))} | ${JSON.stringify(fires)}\n`);
      got[name] = { ...brief(row), fires };
    }
    expect(Object.values(got).map((g) => (g as { broken: number }).broken)).toEqual(Object.keys(SMALL).map(() => 0));
    expect(got).toEqual(SMALL_DEFAULTS);
  });
});

// §3.12: the gate table (owner ruling step 0.5 (5): the average quote of 5a, 5b and 5c no worse than BEFORE).
// BEFORE = priority-before.test.ts (03a v1.2.20, measured); AFTER = the switch ON with the defaults.
type Gate = { measure: keyof ReturnType<typeof brief>; before: number; gate: (after: number) => boolean; text: string };
const GATES: Record<string, Gate[]> = {
  S5a: [
    { measure: 'broken', before: 0, gate: (a) => a === 0, text: '0' },
    { measure: 'avg_quote', before: 42, gate: (a) => a <= 42, text: '≤ 42' },
    { measure: 'gap', before: 4.28, gate: (a) => a < 4.28, text: '< 4.28' },
    { measure: 'idle_queued', before: 23.3, gate: (a) => a < 23.3, text: '< 23.3' },
    { measure: 'food_wait', before: 202, gate: (a) => a <= 100, text: '≤ 100' },
  ],
  S5b: [
    { measure: 'broken', before: 3, gate: (a) => a <= 3, text: '≤ 3' },
    { measure: 'avg_quote', before: 42, gate: (a) => a <= 42, text: '≤ 42' },
    { measure: 'gap', before: 3.74, gate: (a) => a < 3.74, text: '< 3.74' },
  ],
  S5c: [
    { measure: 'broken', before: 0, gate: (a) => a === 0, text: '0' },
    { measure: 'avg_quote', before: 26.1, gate: (a) => a <= 26.1, text: '≤ 26.1' },
    { measure: 'worst_quote', before: 54, gate: (a) => a <= 43, text: '≤ 43' },
    { measure: 'food_wait', before: 141, gate: (a) => a < 141, text: '< 141' },
    { measure: 'idle_queued', before: 3, gate: (a) => a < 3, text: '< 3.0' },
  ],
};
const RUSHES: Record<string, Scenario> = { S5a: fridayRush(), S5b: fridayRush(2026, 8 * M), S5c: fridayRush(2026, 3 * M, 2) };
const TOLS: R3Tolerance[] = ['quality', 'balanced', 'speed'];

describe('[03d AFTER] 5a / 5b / 5c — the §3.12 release gates under each R3 tolerance (default: balanced)', () => {
  for (const tol of TOLS) {
    for (const [name, sc] of Object.entries(RUSHES)) {
      it(`${name} ${tol}: gates`, () => {
        let levels = 0;
        const x = measure({
          ...smart(sc, { tol }),
          onPass: (_b, _a, drafts) => {
            for (const d of drafts) if (d.event_type === 'FireDispatched' && (d.payload as { why?: { rule: string } }).why?.rule === 'level') levels++;
          },
        }, RUSH);
        out(`\n### AFTER ${name} ${tol}\n\n${orderTable(x.run, T0)}\n`);
        const b = brief(x.row);
        const verdicts = GATES[name]!.map((g) => ({ ...g, after: b[g.measure], met: g.gate(b[g.measure]) }));
        out(`\n#### ${name} ${tol} gates (level choices ${levels})\n\n| Measure | BEFORE | AFTER | Gate | Verdict |\n|---|---|---|---|---|\n${verdicts.map((v) => `| ${v.measure} | ${v.before} | ${v.after} | ${v.text} | ${v.met ? 'met' : 'MISSED'} |`).join('\n')}\n\n${JSON.stringify(b)}\n`);
        out(`${name} ${tol} pass timing (ms): getTickIntents + nextDueAt p50 ${pct(x.timing.pass, 50).toFixed(3)} p95 ${pct(x.timing.pass, 95).toFixed(3)} (n ${x.timing.pass.length}); submit plan + fold p50 ${pct(x.timing.plan, 50).toFixed(3)} p95 ${pct(x.timing.plan, 95).toFixed(3)} (n ${x.timing.plan.length})\n`);
        expect({ ...b, levels }).toEqual(AFTER[`${name} ${tol}`]);
        expect(verdicts.filter((v) => !v.met).map((v) => v.measure)).toEqual(MISSED[`${name} ${tol}`]);
      });
    }
  }
  // Level choices (owner ruling step 0.5 (3)). In the §3.12 kitchen only the Tandoor has a level (dine-in Higher) and
  // its loads rarely compete (oven ≈ 26 %): 0 above. Counted here with dine-in Higher on every station too, at ε 1 min
  // (= padding 3 − reserve 2: every on-plan line has σ = ε and ranks "near zero" first) and at ε 30 s.
  it('level choices on 5a / 5c with dine-in Higher on every station, ε 1 min and 30 s (report)', () => {
    const got: Record<string, { levels: number; broken: number; avg_quote: number }> = {};
    for (const name of ['S5a', 'S5c']) {
      for (const eps of [60_000, 30_000]) {
        let levels = 0;
        const sc = smart(RUSHES[name]!, { eps });
        const b = runScenarioCount({ ...sc, stations: sc.stations.map((x) => ({ ...x, levels: { dine_in: 'higher' } }) as typeof x) }, () => levels++);
        got[`${name} ε ${eps / 1000} s`] = { levels, broken: b.broken, avg_quote: b.avg_quote };
      }
    }
    out(`level choices, dine-in Higher everywhere: ${JSON.stringify(got)}\n`);
    expect(got).toEqual(LEVELS_ALL);
  });
  it('5c on Wait to fill N = 3 and Full loads only N = 3 (report rows; BF-5: no broken promise)', () => {
    const got: Record<string, ReturnType<typeof brief>> = {};
    for (const [pname, pol] of POLICIES.slice(1)) {
      const x = run(`S5c ${pname}`, smart(RUSHES.S5c!, { batch: pol }), RUSH);
      out(`S5c ${pname} | ${JSON.stringify(brief(x.row))}\n`);
      got[pname] = brief(x.row);
    }
    expect(Object.values(got).map((b) => b.broken)).toEqual([0, 0]);
    expect(got).toEqual(AFTER_BATCH);
  });
});
function runScenarioCount(sc: Scenario, onLevel: () => void): ReturnType<typeof brief> {
  return brief(measure({ ...sc, onPass: (_b, _a, drafts) => {
    for (const d of drafts) if (d.event_type === 'FireDispatched' && (d.payload as { why?: { rule: string } }).why?.rule === 'level') onLevel();
  } }, RUSH).row);
}

const AFTER: Record<string, ReturnType<typeof brief> & { levels: number }> = {
  'S5a quality': {broken: 0, avg_quote: 43.8, worst_quote: 85, gap: 3.04, idle: 645, idle_waiting: 293, idle_queued: 2, food_wait: 76.5, levels: 0},
  'S5b quality': {broken: 4, avg_quote: 43.8, worst_quote: 85, gap: 2.49, idle: 630, idle_waiting: 283.5, idle_queued: 2, food_wait: 106.5, levels: 0},
  'S5c quality': {broken: 0, avg_quote: 26.6, worst_quote: 44, gap: 2.89, idle: 1072, idle_waiting: 228, idle_queued: 0, food_wait: 76, levels: 0},
  'S5a balanced': {broken: 0, avg_quote: 40.3, worst_quote: 77, gap: 4.96, idle: 601.3, idle_waiting: 178.3, idle_queued: 10, food_wait: 152.5, levels: 0},
  'S5b balanced': {broken: 3, avg_quote: 40.3, worst_quote: 77, gap: 4.46, idle: 588.3, idle_waiting: 170.8, idle_queued: 10, food_wait: 176.5, levels: 0},
  'S5c balanced': {broken: 0, avg_quote: 25.6, worst_quote: 41, gap: 3.86, idle: 1028, idle_waiting: 138, idle_queued: 7, food_wait: 149, levels: 0},
  'S5a speed': {broken: 0, avg_quote: 39.8, worst_quote: 77.5, gap: 3.64, idle: 579.8, idle_waiting: 185.8, idle_queued: 11, food_wait: 177, levels: 0},
  'S5b speed': {broken: 4, avg_quote: 39.8, worst_quote: 77.5, gap: 3.08, idle: 564.8, idle_waiting: 177.3, idle_queued: 10, food_wait: 207, levels: 0},
  'S5c speed': {broken: 0, avg_quote: 25.5, worst_quote: 41, gap: 3, idle: 988, idle_waiting: 154, idle_queued: 2, food_wait: 125, levels: 0},
};
const MISSED: Record<string, string[]> = {
  'S5a quality': ['avg_quote'],
  'S5b quality': ['broken', 'avg_quote'],
  'S5c quality': ['avg_quote', 'worst_quote'],
  'S5a balanced': ['gap', 'food_wait'],
  'S5b balanced': ['gap'],
  'S5c balanced': ['food_wait', 'idle_queued'],
  'S5a speed': ['food_wait'],
  'S5b speed': ['broken'],
  'S5c speed': [],
};
const LEVELS_ALL: Record<string, unknown> = {
  'S5a ε 60 s': {levels: 0, broken: 0, avg_quote: 40.3},
  'S5a ε 30 s': {levels: 0, broken: 0, avg_quote: 40.3},
  'S5c ε 60 s': {levels: 0, broken: 0, avg_quote: 25.6},
  'S5c ε 30 s': {levels: 0, broken: 0, avg_quote: 25.6},
};
const FIRE_NOW_DEFAULTS: Record<string, number[]> = {S3a: [0, 5], S3b: [0, 5], S3c: [0, 5, 5, 10, 15, 15], S3d: [0, 5, 5, 10, 10, 15], S3e: [12, 17, 17, 22, 22, 27, 27]};
const AFTER_BATCH: Record<string, ReturnType<typeof brief>> = {
  'Wait to fill N=3': {broken: 0, avg_quote: 26.5, worst_quote: 41, gap: 3.19, idle: 1036, idle_waiting: 173, idle_queued: 43, food_wait: 162},
  'Full loads only N=3': {broken: 0, avg_quote: 26.5, worst_quote: 41, gap: 2.31, idle: 1041, idle_waiting: 180, idle_queued: 55, food_wait: 193},
};
const SMALL_DEFAULTS: Record<string, unknown> = {
  'S1 +2': {broken: 0, avg_quote: 48, worst_quote: 53, gap: 3, idle: 12, idle_waiting: 12, idle_queued: 10, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "32→52"}},
  'S2 +2': {broken: 0, avg_quote: 33, worst_quote: 43, gap: 3, idle: 20, idle_waiting: 2, idle_queued: 0, food_wait: 0, fires: {"B-kar": "2→22", "A-kar": "20→40"}},
  'S1 +10': {broken: 0, avg_quote: 44, worst_quote: 45, gap: 3, idle: 12, idle_waiting: 12, idle_queued: 2, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "32→52"}},
  'S2 +10': {broken: 0, avg_quote: 33, worst_quote: 43, gap: 3, idle: 20, idle_waiting: 10, idle_queued: 0, food_wait: 0, fires: {"B-kar": "10→30", "A-kar": "20→40"}},
  'S1 +15': {broken: 0, avg_quote: 41.5, worst_quote: 43, gap: 3, idle: 12, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "32→52"}},
  'S2 +15': {broken: 0, avg_quote: 35.5, worst_quote: 43, gap: 3, idle: 20, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "20→40"}},
  'S1 +17': {broken: 0, avg_quote: 40.5, worst_quote: 43, gap: 3, idle: 12, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "32→52"}},
  'S2 +17': {broken: 0, avg_quote: 34.5, worst_quote: 43, gap: 3, idle: 20, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "20→40"}},
  'S1 +19': {broken: 0, avg_quote: 39.5, worst_quote: 43, gap: 3, idle: 12, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "32→52"}},
  'S2 +19': {broken: 0, avg_quote: 33.5, worst_quote: 43, gap: 3, idle: 20, idle_waiting: 12, idle_queued: 0, food_wait: 8, fires: {"A-kar": "12→32", "B-kar": "20→40"}},
  'S4a': {broken: 0, avg_quote: 42, worst_quote: 61, gap: 3, idle: 0, idle_waiting: 0, idle_queued: 0, food_wait: 5, fires: {"X-kar": "0→20", "S-kar": "20→40", "Q-kar": "40→60"}},
  'S4b': {broken: 0, avg_quote: 42, worst_quote: 61, gap: 8, idle: 0, idle_waiting: 0, idle_queued: 0, food_wait: 0, fires: {"X-kar": "0→15", "S-kar": "15→35", "Q-kar": "35→55"}},
};
