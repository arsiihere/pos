// 03d v1.0 §10.2, §3.12, §12.5 (lane-05/priority-build STEP 0 / 0.5 / 0.6): the AFTER scenarios — the BEFORE file's
// scenarios on the same driver with the switch ON (defaults: reserve 2 min, ε 1 min (step 0.5); R3 quality, picked by
// the owner's step-0.6 decision rule; Tandoor dine-in Higher, every batch station on Fire now), and the gate table. S1 / S2 / S4 are also run with the policies
// §12.5 was hand-worked with (STEP0: reserve 1, ε 2, strict R3): S1 / S2 equal §12.5 cell for cell, S4 differs in one
// place the owner accepted (fish 9 → 39). The values pinned here are measurements. A missed gate is pinned as
// missed with its numbers (CLAUDE.md: nothing is loosened to pass). With PRIORITY_SIM_OUT set, the order tables, the
// gate table, the batch rows and the per-pass timings (p50 / p95, printed only: AD-32) are appended to that file.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { at, batchStation, M, T0, type Item } from './priority-kit';
import { fridayRush, mins, orderTable, runScenario, type Scenario, type SimOrderSpec, type SimRun } from './priority-before-kit';
import { measure, pct, qualityOf, smart, STEP0, type BatchPolicy, type Quality, type R3Tolerance, type Row } from './priority-after-kit';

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
          // run); the defaults (R3 quality) are pinned (balanced let 3e's D naan fire early within its hold, 14 → 12)
          const strict = measure(smart(sc, STEP0), focus).run;
          const off = measure(sc, focus).run;
          expect(fires(strict, FIRE_NOW[name]![0])).toEqual(FIRE_NOW[name]![1]);
          expect(fires(strict, FIRE_NOW[name]![0])).toEqual(fires(off, FIRE_NOW[name]![0]));
          pin(`fire now defaults ${name}`, fires(r, FIRE_NOW[name]![0]));
        }
        if (name === 'S3e') expect(m('D-n', r).done).toBeLessThanOrEqual(o('D', r).P - 1);
      });
    }
  }
});

// S1, S2, S4 under the defaults (reserve 2, ε 1, R3 quality since step 0.6): measured, reported beside §12.5.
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
describe('[03d AFTER] S1, S2, S4 under the defaults (report rows)', () => {
  it('no promise broken; rows as measured', () => {
    const got: Record<string, unknown> = {};
    for (const [name, sc] of Object.entries(SMALL)) {
      const { run: r, row } = run(`${name} defaults`, smart(sc), ['K']);
      const fires = Object.fromEntries(Object.values(r.lines).filter((l) => l.station_id === 'K').map((l) => [l.id, `${mins(l.fired_at, T0)}→${mins(l.done_at, T0)}`]));
      out(`${name} defaults | ${JSON.stringify(brief(row))} | ${JSON.stringify(fires)}\n`);
      got[name] = { ...brief(row), fires };
    }
    expect(Object.values(got).map((g) => (g as { broken: number }).broken)).toEqual(Object.keys(SMALL).map(() => 0));
    pin('small defaults', got);
  });
});

// §3.12 gates as ruled at step 0.6. Measures (owner ruling 1): food past hold (a ready dish's wait beyond its own hold;
// waiting within hold is by design) and the honesty split (minutes ready after the promise, minutes ready before it).
// Total food wait and the old honesty gap are info only. Decision rule (ruling 2): the default stays balanced if food
// past hold = 0 and late minutes ≤ BEFORE on 5a, 5b and 5c; else it is quality, whose quote gate is ≤ BEFORE + 5 %.
const RUSHES: Record<string, Scenario> = { S5a: fridayRush(), S5b: fridayRush(2026, 8 * M), S5c: fridayRush(2026, 3 * M, 2) };
const TOLS: R3Tolerance[] = ['quality', 'balanced', 'speed'];
type Measures = ReturnType<typeof brief> & Quality & { levels: number };
const measures = (sc: Scenario, tag: string): Measures => {
  let levels = 0;
  const x = measure({
    ...sc,
    onPass: (_b, _a, drafts) => {
      for (const d of drafts) if (d.event_type === 'FireDispatched' && (d.payload as { why?: { rule: string } }).why?.rule === 'level') levels++;
    },
  }, RUSH);
  out(`\n### AFTER ${tag}\n\n${orderTable(x.run, T0)}\n`);
  out(`${tag} pass timing (ms): getTickIntents + nextDueAt p50 ${pct(x.timing.pass, 50).toFixed(3)} p95 ${pct(x.timing.pass, 95).toFixed(3)} (n ${x.timing.pass.length}); submit plan + fold p50 ${pct(x.timing.plan, 50).toFixed(3)} p95 ${pct(x.timing.plan, 95).toFixed(3)} (n ${x.timing.plan.length})\n`);
  return { ...brief(x.row), ...qualityOf(x.run, sc), levels };
};
const ALL: Record<string, Measures> = {};
const all = (key: string, sc: Scenario): Measures => (ALL[key] ??= measures(sc, key));

describe('[03d AFTER] 5a / 5b / 5c — measures under BEFORE and each R3 tolerance', () => {
  for (const [name, sc] of Object.entries(RUSHES)) {
    it(`${name} BEFORE`, () => pin(`${name} BEFORE`, all(`${name} BEFORE`, sc)));
    for (const tol of TOLS) it(`${name} ${tol}`, () => pin(`${name} ${tol}`, all(`${name} ${tol}`, smart(sc, { tol }))));
  }
});

describe('[03d AFTER] the step-0.6 decision rule and the final gate table', () => {
  it('the rule picks quality (balanced lets ready dishes wait past their hold on 5a, 5b and 5c)', () => {
    const names = Object.keys(RUSHES);
    const m = (k: string) => all(k, k.endsWith('BEFORE') ? RUSHES[k.split(' ')[0]!]! : smart(RUSHES[k.split(' ')[0]!]!, { tol: k.split(' ')[1] as R3Tolerance }));
    const reasons = names.flatMap((n) => {
      const b = m(`${n} balanced`);
      const before = m(`${n} BEFORE`);
      return [...(b.past_hold_sum > 0 ? [`${n} food past hold ${b.past_hold_sum}`] : []), ...(b.late_sum > before.late_sum ? [`${n} late ${b.late_sum} > ${before.late_sum}`] : [])];
    });
    const pick = reasons.length === 0 ? 'balanced' : 'quality';
    out(`\ndecision: ${pick} (${reasons.join('; ')})\n`);
    expect(pick).toBe('quality');
    pin('decision reasons', reasons);
  });
  // The gates on the default (quality): broken as before (5b's 8-min overruns are past the padding: P-1 exceptions),
  // average quote ≤ BEFORE + 5 %, 5c worst quote ≤ 43, late minutes ≤ BEFORE, food past hold ≤ BEFORE (0 the target),
  // queued idle as before.
  it('final gate table on the default (quality)', () => {
    type G = [string, keyof Measures, number, (a: number, b: number) => boolean, string];
    const G: G[] = [];
    for (const n of Object.keys(RUSHES)) {
      const b = all(`${n} BEFORE`, RUSHES[n]!);
      G.push([n, 'broken', b.broken, (a, x) => (n === 'S5b' ? a <= x : a === 0), n === 'S5b' ? '≤ BEFORE' : '0']);
      G.push([n, 'avg_quote', b.avg_quote, (a, x) => a <= Math.round(x * 1.05 * 10) / 10, '≤ BEFORE + 5 %']);
      if (n === 'S5c') G.push([n, 'worst_quote', b.worst_quote, (a) => a <= 43, '≤ 43']);
      G.push([n, 'late_sum', b.late_sum, (a, x) => a <= x, '≤ BEFORE']);
      G.push([n, 'past_hold_sum', b.past_hold_sum, (a, x) => a <= x, '≤ BEFORE (target 0)']);
      if (n !== 'S5b') G.push([n, 'idle_queued', b.idle_queued, (a, x) => a < x, '< BEFORE']);
    }
    const rows = G.map(([n, k, before, ok, text]) => {
      const a = all(`${n} quality`, smart(RUSHES[n]!, { tol: 'quality' }))[k];
      return { scenario: n, measure: k, before, after: a, gate: text, verdict: ok(a, before) ? 'met' : 'missed' };
    });
    out(`\n#### Final gates (default quality)\n\n| Scenario | Measure | BEFORE | AFTER | Gate | Verdict |\n|---|---|---|---|---|---|\n${rows.map((r) => `| ${r.scenario} | ${r.measure} | ${r.before} | ${r.after} | ${r.gate} | ${r.verdict} |`).join('\n')}\n`);
    pin('final gates', rows);
  });
  it('5c on Wait to fill N = 3 and Full loads only N = 3 (report rows; BF-5: no broken promise)', () => {
    const got: Record<string, ReturnType<typeof brief>> = {};
    for (const [pname, pol] of POLICIES.slice(1)) {
      const x = run(`S5c ${pname}`, smart(RUSHES.S5c!, { batch: pol }), RUSH);
      got[pname] = brief(x.row);
    }
    expect(Object.values(got).map((b) => b.broken)).toEqual([0, 0]);
    pin('5c batch policies', got);
  });
});

// Owner ruling step 0.6 (4): S5 — one Karahi slot, busy, freed early, takeaways and dine-in tables waiting for it
// (dine-in Higher): the level decides who takes the freed pan while every promise stays safe, and gives way when it
// would not; no promise breaks.
describe('[03d AFTER] S5 — levels decide on a small kitchen', () => {
  for (const free of [6, 10]) {
    it(`freed at +${free}`, () => {
      const orders: SimOrderSpec[] = [];
      for (let k = 0; k < 3; k++) orders.push({ id: `Q${k}`, at: T0 + k * 30_000, items: [{ id: `Q${k}-kar`, station: 'K', cook: (8 + k) * M, hold: 8 * M }], ...(k % 2 === 0 ? { opts: { order_type: 'takeaway' as const } } : {}) });
      const whys: string[] = [];
      const r = runScenario({
        stations: [{ station_id: 'K', capacity: 1, levels: { dine_in: 'higher' } } as Scenario['stations'][number]],
        config: { smart_priority: { enabled: true } },
        busy: [{ id: 'Z-kar', station: 'K', at: T0 - 5 * M, cook: 20 * M }],
        doneAt: { 'Z-kar': T0 + free * M },
        orders,
        onPass: (_b, _a, drafts, t) => {
          for (const d of drafts) {
            const p = d.payload as { order_item_ids?: string[]; why?: { rule: string } };
            if (d.event_type === 'FireDispatched' && p.order_item_ids?.[0] !== 'Z-kar') whys.push(`${mins(t, T0)} ${p.order_item_ids!.join(',')} ${p.why?.rule}`);
          }
        },
      });
      out(`S5 freed +${free}: ${whys.join(' | ')}\n`);
      expect(r.orders.filter((x) => x.late_ms > 0)).toEqual([]);
      // +6: the dine-in Q1 (arrived second) takes the freed pan ahead of the takeaway Q0 (level, Q0 still safe);
      // +10: Q1 first would land Q0 past P − reserve, so the level gives way (Q-4 "only while safe") and Q0 goes first
      expect(whys[0]).toMatch(free === 6 ? / Q1-kar level$/ : / Q0-kar queued$/);
      pin(`S5 +${free}`, { whys, orders: r.orders.map((x) => [x.id, mins(x.P, T0), mins(x.ready, T0)]) });
    });
  }
});

// Owner ruling step 0.6 (5): no batch-partner re-plan. A dish whose batch partner's load is planned later waits (does
// not fire early past its tolerance), and the load keeps its time: seed 42 O12 / O13 (step 0: fired early, waited 7
// and 8.5 min against a 5-min hold), on the default and on balanced.
describe('[03d AFTER] a batch partner is not re-planned: the dish waits', () => {
  for (const tol of ['quality', 'balanced'] as const) {
    it(`seed 42 O12 / O13 (${tol})`, () => {
      const sc = smart(fridayRush(42, 0, 1), { tol });
      const r = runScenario(sc);
      const got: Record<string, unknown> = {};
      for (const o of ['O12', 'O13']) {
        const bbq = r.lines[`${o}-bbq0`]!;
        const naan = r.lines[`${o}-naan`]!;
        expect(naan.done_at - bbq.done_at, `${o} BBQ waits within its 5-min hold`).toBeLessThanOrEqual(5 * M);
        got[o] = { bbq: [mins(bbq.planned_fire, T0), mins(bbq.fired_at, T0), mins(bbq.done_at, T0)], naan: [mins(naan.planned_fire, T0), mins(naan.fired_at, T0), mins(naan.done_at, T0)] };
      }
      pin(`batch partner ${tol}`, got);
    });
  }
});

function runScenarioCount(sc: Scenario, onLevel: () => void): ReturnType<typeof brief> {
  return brief(measure({ ...sc, onPass: (_b, _a, drafts) => {
    for (const d of drafts) if (d.event_type === 'FireDispatched' && (d.payload as { why?: { rule: string } }).why?.rule === 'level') onLevel();
  } }, RUSH).row);
}
describe('[03d AFTER] level choices on the rush (accepted: none)', () => {
  it('5a / 5c with dine-in Higher on every station, ε 1 min and 30 s', () => {
    const got: Record<string, { levels: number; broken: number; avg_quote: number }> = {};
    for (const name of ['S5a', 'S5c']) {
      for (const eps of [60_000, 30_000]) {
        let levels = 0;
        const sc = smart(RUSHES[name]!, { eps });
        const b = runScenarioCount({ ...sc, stations: sc.stations.map((x) => ({ ...x, levels: { dine_in: 'higher' } }) as typeof x) }, () => levels++);
        got[`${name} ε ${eps / 1000} s`] = { levels, broken: b.broken, avg_quote: b.avg_quote };
      }
    }
    pin('levels on the rush', got);
  });
});

// Pinned measurements (PIN lines in PRIORITY_SIM_OUT; regenerate with the scratch script, never by hand).
function pin(key: string, value: unknown): void {
  out(`PIN ${key}\t${JSON.stringify(value)}\n`);
  expect(value, key).toEqual(PINS[key]);
}
const PINS: Record<string, unknown> = {
  "fire now defaults S3a": [0, 5],
  "fire now defaults S3b": [0, 5],
  "fire now defaults S3c": [0, 5, 5, 10, 15, 15],
  "fire now defaults S3d": [0, 5, 5, 10, 10, 15],
  "fire now defaults S3e": [14, 19, 19, 24, 24, 29, 29],
  "small defaults": {"S1 +2": {"broken": 0, "avg_quote": 48, "worst_quote": 53, "gap": 3, "idle": 12, "idle_waiting": 12, "idle_queued": 10, "food_wait": 8, "fires": {"A-kar": "12→32", "B-kar": "32→52"}}, "S2 +2": {"broken": 0, "avg_quote": 33, "worst_quote": 43, "gap": 3, "idle": 20, "idle_waiting": 2, "idle_queued": 0, "food_wait": 0, "fires": {"B-kar": "2→22", "A-kar": "20→40"}}, "S1 +10": {"broken": 0, "avg_quote": 44, "worst_quote": 45, "gap": 3, "idle": 12, "idle_waiting": 12, "idle_queued": 2, "food_wait": 8, "fires": {"A-kar": "12→32", "B-kar": "32→52"}}, "S2 +10": {"broken": 0, "avg_quote": 33, "worst_quote": 43, "gap": 3, "idle": 20, "idle_waiting": 10, "idle_queued": 0, "food_wait": 0, "fires": {"B-kar": "10→30", "A-kar": "20→40"}}, "S1 +15": {"broken": 0, "avg_quote": 43, "worst_quote": 43, "gap": 3, "idle": 15, "idle_waiting": 15, "idle_queued": 0, "food_wait": 5, "fires": {"A-kar": "15→35", "B-kar": "35→55"}}, "S2 +15": {"broken": 0, "avg_quote": 33, "worst_quote": 43, "gap": 3, "idle": 20, "idle_waiting": 15, "idle_queued": 0, "food_wait": 0, "fires": {"B-kar": "15→35", "A-kar": "20→40"}}, "S1 +17": {"broken": 0, "avg_quote": 44, "worst_quote": 45, "gap": 4, "idle": 17, "idle_waiting": 17, "idle_queued": 0, "food_wait": 3, "fires": {"A-kar": "17→37", "B-kar": "37→57"}}, "S2 +17": {"broken": 0, "avg_quote": 34.5, "worst_quote": 43, "gap": 3, "idle": 20, "idle_waiting": 19, "idle_queued": 2, "food_wait": 1, "fires": {"A-kar": "19→39", "B-kar": "20→40"}}, "S1 +19": {"broken": 0, "avg_quote": 43, "worst_quote": 43, "gap": 3, "idle": 19, "idle_waiting": 19, "idle_queued": 0, "food_wait": 1, "fires": {"A-kar": "19→39", "B-kar": "39→59"}}, "S2 +19": {"broken": 0, "avg_quote": 33.5, "worst_quote": 43, "gap": 3, "idle": 20, "idle_waiting": 19, "idle_queued": 0, "food_wait": 1, "fires": {"A-kar": "19→39", "B-kar": "20→40"}}, "S4a": {"broken": 0, "avg_quote": 42, "worst_quote": 61, "gap": 3, "idle": 0, "idle_waiting": 0, "idle_queued": 0, "food_wait": 1, "fires": {"X-kar": "0→20", "S-kar": "20→40", "Q-kar": "40→60"}}, "S4b": {"broken": 0, "avg_quote": 42, "worst_quote": 61, "gap": 6.67, "idle": 0, "idle_waiting": 0, "idle_queued": 0, "food_wait": 4, "fires": {"X-kar": "0→15", "S-kar": "15→35", "Q-kar": "35→55"}}},
  "S5a BEFORE": {"broken": 0, "avg_quote": 42, "worst_quote": 81, "gap": 4.28, "idle": 612.3, "idle_waiting": 200.5, "idle_queued": 23.3, "food_wait": 202, "past_hold_sum": 57, "past_hold_max": 25, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 4.28, "early_p90": 7.5, "levels": 0},
  "S5a quality": {"broken": 0, "avg_quote": 43.8, "worst_quote": 85, "gap": 3.04, "idle": 645, "idle_waiting": 293, "idle_queued": 2, "food_wait": 76.5, "past_hold_sum": 1, "past_hold_max": 1, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 3.04, "early_p90": 4, "levels": 0},
  "S5a balanced": {"broken": 0, "avg_quote": 40.3, "worst_quote": 77, "gap": 4.96, "idle": 601.3, "idle_waiting": 178.3, "idle_queued": 10, "food_wait": 152.5, "past_hold_sum": 8.5, "past_hold_max": 3, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 4.96, "early_p90": 7, "levels": 0},
  "S5a speed": {"broken": 0, "avg_quote": 39.8, "worst_quote": 77.5, "gap": 3.64, "idle": 579.8, "idle_waiting": 185.8, "idle_queued": 11, "food_wait": 177, "past_hold_sum": 35.5, "past_hold_max": 22, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 3.64, "early_p90": 5.5, "levels": 0},
  "S5b BEFORE": {"broken": 3, "avg_quote": 42, "worst_quote": 81, "gap": 3.74, "idle": 597.3, "idle_waiting": 192, "idle_queued": 23.3, "food_wait": 231, "past_hold_sum": 74, "past_hold_max": 25, "late_avg": 0.32, "late_p90": 0, "late_sum": 11.5, "early_avg": 4.06, "early_p90": 7.5, "levels": 0},
  "S5b quality": {"broken": 4, "avg_quote": 43.8, "worst_quote": 85, "gap": 2.49, "idle": 630, "idle_waiting": 283.5, "idle_queued": 2, "food_wait": 106.5, "past_hold_sum": 23, "past_hold_max": 6, "late_avg": 0.47, "late_p90": 4, "late_sum": 17, "early_avg": 2.96, "early_p90": 4, "levels": 0},
  "S5b balanced": {"broken": 3, "avg_quote": 40.3, "worst_quote": 77, "gap": 4.46, "idle": 588.3, "idle_waiting": 170.8, "idle_queued": 10, "food_wait": 176.5, "past_hold_sum": 31, "past_hold_max": 8, "late_avg": 0.26, "late_p90": 0, "late_sum": 9.5, "early_avg": 4.72, "early_p90": 7, "levels": 0},
  "S5b speed": {"broken": 4, "avg_quote": 39.8, "worst_quote": 77.5, "gap": 3.08, "idle": 564.8, "idle_waiting": 177.3, "idle_queued": 10, "food_wait": 207, "past_hold_sum": 54.5, "past_hold_max": 22, "late_avg": 0.38, "late_p90": 2, "late_sum": 13.5, "early_avg": 3.46, "early_p90": 5.5, "levels": 0},
  "S5c BEFORE": {"broken": 0, "avg_quote": 26.1, "worst_quote": 54, "gap": 3.39, "idle": 1022, "idle_waiting": 161, "idle_queued": 3, "food_wait": 141, "past_hold_sum": 23, "past_hold_max": 14, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 3.39, "early_p90": 6, "levels": 0},
  "S5c quality": {"broken": 0, "avg_quote": 26.6, "worst_quote": 44, "gap": 2.89, "idle": 1072, "idle_waiting": 228, "idle_queued": 0, "food_wait": 76, "past_hold_sum": 1, "past_hold_max": 1, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 2.89, "early_p90": 4, "levels": 0},
  "S5c balanced": {"broken": 0, "avg_quote": 25.6, "worst_quote": 41, "gap": 3.86, "idle": 1028, "idle_waiting": 138, "idle_queued": 7, "food_wait": 149, "past_hold_sum": 13, "past_hold_max": 3, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 3.86, "early_p90": 6, "levels": 0},
  "S5c speed": {"broken": 0, "avg_quote": 25.5, "worst_quote": 41, "gap": 3, "idle": 988, "idle_waiting": 154, "idle_queued": 2, "food_wait": 125, "past_hold_sum": 17, "past_hold_max": 14, "late_avg": 0, "late_p90": 0, "late_sum": 0, "early_avg": 3, "early_p90": 4, "levels": 0},
  "decision reasons": ["S5a food past hold 8.5", "S5b food past hold 31", "S5c food past hold 13"],
  "final gates": [{"scenario": "S5a", "measure": "broken", "before": 0, "after": 0, "gate": "0", "verdict": "met"}, {"scenario": "S5a", "measure": "avg_quote", "before": 42, "after": 43.8, "gate": "≤ BEFORE + 5 %", "verdict": "met"}, {"scenario": "S5a", "measure": "late_sum", "before": 0, "after": 0, "gate": "≤ BEFORE", "verdict": "met"}, {"scenario": "S5a", "measure": "past_hold_sum", "before": 57, "after": 1, "gate": "≤ BEFORE (target 0)", "verdict": "met"}, {"scenario": "S5a", "measure": "idle_queued", "before": 23.3, "after": 2, "gate": "< BEFORE", "verdict": "met"}, {"scenario": "S5b", "measure": "broken", "before": 3, "after": 4, "gate": "≤ BEFORE", "verdict": "missed"}, {"scenario": "S5b", "measure": "avg_quote", "before": 42, "after": 43.8, "gate": "≤ BEFORE + 5 %", "verdict": "met"}, {"scenario": "S5b", "measure": "late_sum", "before": 11.5, "after": 17, "gate": "≤ BEFORE", "verdict": "missed"}, {"scenario": "S5b", "measure": "past_hold_sum", "before": 74, "after": 23, "gate": "≤ BEFORE (target 0)", "verdict": "met"}, {"scenario": "S5c", "measure": "broken", "before": 0, "after": 0, "gate": "0", "verdict": "met"}, {"scenario": "S5c", "measure": "avg_quote", "before": 26.1, "after": 26.6, "gate": "≤ BEFORE + 5 %", "verdict": "met"}, {"scenario": "S5c", "measure": "worst_quote", "before": 54, "after": 44, "gate": "≤ 43", "verdict": "missed"}, {"scenario": "S5c", "measure": "late_sum", "before": 0, "after": 0, "gate": "≤ BEFORE", "verdict": "met"}, {"scenario": "S5c", "measure": "past_hold_sum", "before": 23, "after": 1, "gate": "≤ BEFORE (target 0)", "verdict": "met"}, {"scenario": "S5c", "measure": "idle_queued", "before": 3, "after": 0, "gate": "< BEFORE", "verdict": "met"}],
  "5c batch policies": {"Wait to fill N=3": {"broken": 0, "avg_quote": 26.8, "worst_quote": 44, "gap": 2.94, "idle": 1072, "idle_waiting": 233, "idle_queued": 0, "food_wait": 75}, "Full loads only N=3": {"broken": 0, "avg_quote": 27.2, "worst_quote": 45, "gap": 1.97, "idle": 1118, "idle_waiting": 257, "idle_queued": 17, "food_wait": 110}},
  "S5 +6": {"whys": ["6 Q1-kar level", "15 Q0-kar planned", "23 Q2-kar queued"], "orders": [["Q0", 26, 23], ["Q1", 35, 15], ["Q2", 45, 33]]},
  "S5 +10": {"whys": ["10 Q0-kar queued", "18 Q1-kar queued", "27 Q2-kar queued"], "orders": [["Q0", 26, 18], ["Q1", 35, 27], ["Q2", 45, 37]]},
  "batch partner quality": {"O12": {"bbq": [53.5, 52.5, 64.5], "naan": [61.5, 61.5, 65.5]}, "O13": {"bbq": [56.5, 55.5, 68.5], "naan": [65.5, 65.5, 69.5]}},
  "batch partner balanced": {"O12": {"bbq": [53.5, 48.5, 60.5], "naan": [61.5, 59.5, 63.5]}, "O13": {"bbq": [56.5, 51.5, 64.5], "naan": [65.5, 63.5, 67.5]}},
  "levels on the rush": {"S5a ε 60 s": {"levels": 0, "broken": 0, "avg_quote": 43.8}, "S5a ε 30 s": {"levels": 0, "broken": 0, "avg_quote": 43.8}, "S5c ε 60 s": {"levels": 0, "broken": 0, "avg_quote": 26.6}, "S5c ε 30 s": {"levels": 0, "broken": 0, "avg_quote": 26.6}},
};
