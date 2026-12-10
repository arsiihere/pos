// 03d v1.0 §10.2, §3.12, §12.5 (lane-05/priority-build STEP 0): the AFTER scenarios — the BEFORE file's scenarios on
// the same driver with the switch ON (§3.12 defaults: reserve 1 min, Tandoor dine-in Higher, every batch station on
// Fire now), and the gate table. The values pinned here are the step-0 measurements; S1 / S2 equal the §12.5 hand
// tables cell for cell; S4 differs from §12.5 in one documented place (see 4a / 4b). A missed gate is pinned as
// missed with its numbers (CLAUDE.md: nothing is loosened to pass). With PRIORITY_SIM_OUT set, the order tables, the
// gate table, the batch rows and the per-pass timings (p50 / p95, printed only: AD-32) are appended to that file.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { at, batchStation, M, T0, type Item } from './priority-kit';
import { fridayRush, mins, orderTable, type Scenario, type SimOrderSpec, type SimRun } from './priority-before-kit';
import { measure, pct, smart, type BatchPolicy, type Row } from './priority-after-kit';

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
      }), ['K']);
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
      }), ['K']);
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
  });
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
          expect(fires(r, FIRE_NOW[name]![0])).toEqual(FIRE_NOW[name]![1]);
          // Fire now with the switch ON fires every naan when the switch OFF does (the BEFORE run)
          const off = measure(sc, focus).run;
          expect(fires(r, FIRE_NOW[name]![0])).toEqual(fires(off, FIRE_NOW[name]![0]));
        }
        if (name === 'S3e') expect(m('D-n', r).done).toBeLessThanOrEqual(o('D', r).P - 1);
      });
    }
  }
});

// §3.12: the gate table. BEFORE = priority-before.test.ts (03a v1.2.20, measured); AFTER = the switch ON.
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
    { measure: 'avg_quote', before: 26.1, gate: (a) => a <= 24.8, text: '≤ 24.8' },
    { measure: 'worst_quote', before: 54, gate: (a) => a <= 43, text: '≤ 43' },
    { measure: 'food_wait', before: 141, gate: (a) => a < 141, text: '< 141' },
    { measure: 'idle_queued', before: 3, gate: (a) => a < 3, text: '< 3.0' },
  ],
};
// Step-0 measurements (switch ON, reserve 1 min, Fire now). Pinned: a change in the rules shows here.
const AFTER: Record<string, ReturnType<typeof brief>> = {
  S5a: { broken: 0, avg_quote: 43.8, worst_quote: 85, gap: 3.57, idle: 625, idle_waiting: 273, idle_queued: 12, food_wait: 88.5 },
  S5b: { broken: 4, avg_quote: 43.8, worst_quote: 85, gap: 3.01, idle: 610, idle_waiting: 263.5, idle_queued: 12, food_wait: 118.5 },
  S5c: { broken: 0, avg_quote: 26.1, worst_quote: 43, gap: 2.94, idle: 1012, idle_waiting: 206, idle_queued: 1, food_wait: 83 },
};
const MISSED: Record<string, string[]> = { S5a: ['avg_quote'], S5b: ['broken', 'avg_quote'], S5c: ['avg_quote'] };
const RUSHES: Record<string, Scenario> = { S5a: fridayRush(), S5b: fridayRush(2026, 8 * M), S5c: fridayRush(2026, 3 * M, 2) };

describe('[03d AFTER] 5a / 5b / 5c — the §3.12 release gates (switch ON, reserve 1 min, Fire now)', () => {
  for (const [name, sc] of Object.entries(RUSHES)) {
    it(`${name}: gates`, () => {
      const x = run(name, smart(sc), RUSH);
      const b = brief(x.row);
      const verdicts = GATES[name]!.map((g) => ({ ...g, after: b[g.measure], met: g.gate(b[g.measure]) }));
      out(`\n#### ${name} gates\n\n| Measure | BEFORE | AFTER | Gate | Verdict |\n|---|---|---|---|---|\n${verdicts.map((v) => `| ${v.measure} | ${v.before} | ${v.after} | ${v.text} | ${v.met ? 'met' : 'MISSED'} |`).join('\n')}\n\n${JSON.stringify(b)}\n`);
      out(`${name} pass timing (ms): getTickIntents + nextDueAt p50 ${pct(x.timing.pass, 50).toFixed(3)} p95 ${pct(x.timing.pass, 95).toFixed(3)} (n ${x.timing.pass.length}); submit plan + fold p50 ${pct(x.timing.plan, 50).toFixed(3)} p95 ${pct(x.timing.plan, 95).toFixed(3)} (n ${x.timing.plan.length})\n`);
      expect(b).toEqual(AFTER[name]);
      expect(verdicts.filter((v) => !v.met).map((v) => v.measure)).toEqual(MISSED[name]);
    });
  }
  // OQ-21 is not triggered (5a breaks no promise with reserve 1 min); 2 min is measured for the report all the same.
  it('5a and 5b with reserve 2 min (report rows)', () => {
    const got: Record<string, ReturnType<typeof brief>> = {};
    for (const [name, sc] of [['S5a', RUSHES.S5a!], ['S5b', RUSHES.S5b!]] as const) {
      const x = run(`${name} reserve 2 min`, smart(sc, { reserve: 2 * M }), RUSH);
      out(`${name} reserve 2 min | ${JSON.stringify(brief(x.row))}\n`);
      got[name] = brief(x.row);
    }
    expect(got).toEqual(AFTER2);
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
const AFTER2: Record<string, ReturnType<typeof brief>> = {
  S5a: { broken: 0, avg_quote: 43.8, worst_quote: 85, gap: 3.57, idle: 625, idle_waiting: 273, idle_queued: 12, food_wait: 88.5 },
  S5b: { broken: 4, avg_quote: 43.8, worst_quote: 85, gap: 3.01, idle: 610, idle_waiting: 263.5, idle_queued: 12, food_wait: 118.5 },
};
const AFTER_BATCH: Record<string, ReturnType<typeof brief>> = {
  'Wait to fill N=3': { broken: 0, avg_quote: 26.4, worst_quote: 43, gap: 2.89, idle: 1016, idle_waiting: 214, idle_queued: 7, food_wait: 98 },
  'Full loads only N=3': { broken: 0, avg_quote: 26.7, worst_quote: 43, gap: 1.25, idle: 1021, idle_waiting: 224, idle_queued: 31, food_wait: 176 },
};
