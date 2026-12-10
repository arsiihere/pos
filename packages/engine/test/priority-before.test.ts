// lane-05/engine-priority STEP 1: DOCUMENTS CURRENT BEHAVIOUR (03a v1.2.20), not a target. These are the BEFORE numbers
// of the owner's "Smart kitchen priority" model; docs/reviews/03a-priority-sim.md explains them. When the feature lands
// (a per-branch switch), these expectations stay true with the switch OFF, and the ON numbers get their own tests.
// Kitchen defaults are the product defaults (01a / 03a §4.5 A-12): Waada Guard, freeze 2 min, keep 1 min, padding 3 min
// every order type, weights dine-in 100 / takeaway 200, max_early 1 min, two_tap; Tandoor freshness 2 min.
// PRIORITY_SIM_OUT=<file> appends every scenario's table to <file> (how the report was produced).
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { at, batchStation, M, T0, type Item } from './priority-kit';
import { mins, orderTable, runScenario, summarize, type Scenario, type SimRun, type SimOrderSpec, type Summary } from './priority-before-kit';

// The BEFORE numbers (03a v1.2.20), per scenario: minutes, one decimal. See the report for how each is measured.
const EXPECTED: Record<string, Summary> = {
  'S1 — 1 Karahi slot, B at +2': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 51.5, worst_quote_min: 60, idle_slot_min: 19, idle_while_waiting_min: 19, idle_while_queued_min: 17, food_wait_min: 1 },
  'S1 — 1 Karahi slot, B at +10': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 47.5, worst_quote_min: 52, idle_slot_min: 19, idle_while_waiting_min: 19, idle_while_queued_min: 9, food_wait_min: 1 },
  'S1 — 1 Karahi slot, B at +15': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 45, worst_quote_min: 47, idle_slot_min: 19, idle_while_waiting_min: 19, idle_while_queued_min: 4, food_wait_min: 1 },
  'S1 — 1 Karahi slot, B at +17': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 44, worst_quote_min: 45, idle_slot_min: 19, idle_while_waiting_min: 19, idle_while_queued_min: 2, food_wait_min: 1 },
  'S1 — 1 Karahi slot, B at +19': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 43, worst_quote_min: 43, idle_slot_min: 19, idle_while_waiting_min: 19, idle_while_queued_min: 0, food_wait_min: 1 },
  'S2 — 2 Karahi slots (one busy to +20), B at +2': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 42, worst_quote_min: 43, idle_slot_min: 20, idle_while_waiting_min: 19, idle_while_queued_min: 17, food_wait_min: 1 },
  'S2 — 2 Karahi slots (one busy to +20), B at +10': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 38, worst_quote_min: 43, idle_slot_min: 20, idle_while_waiting_min: 19, idle_while_queued_min: 9, food_wait_min: 1 },
  'S2 — 2 Karahi slots (one busy to +20), B at +15': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 35.5, worst_quote_min: 43, idle_slot_min: 20, idle_while_waiting_min: 19, idle_while_queued_min: 4, food_wait_min: 1 },
  'S2 — 2 Karahi slots (one busy to +20), B at +17': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 34.5, worst_quote_min: 43, idle_slot_min: 20, idle_while_waiting_min: 19, idle_while_queued_min: 2, food_wait_min: 1 },
  'S2 — 2 Karahi slots (one busy to +20), B at +19': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 33.5, worst_quote_min: 43, idle_slot_min: 20, idle_while_waiting_min: 19, idle_while_queued_min: 0, food_wait_min: 1 },
  'S3a — dine-in round first, then a takeaway': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 10.3, worst_quote_min: 12.5, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 0 },
  'S3b — takeaway first, then a dine-in round': { orders: 2, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 10.3, worst_quote_min: 12.5, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 0 },
  'S3c — 5 takeaways in a row vs one dine-in table': { orders: 6, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 14.4, worst_quote_min: 20, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 0 },
  'S3d — dine-in first, then 5 takeaways': { orders: 6, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 13.4, worst_quote_min: 18.5, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 0 },
  'S3e — dine-in karahi + naan round vs 6 takeaways from +12': { orders: 7, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 18.3, worst_quote_min: 23, idle_slot_min: 14, idle_while_waiting_min: 14, idle_while_queued_min: 2, food_wait_min: 1 },
  'S4a — X done on time': { orders: 3, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 42, worst_quote_min: 61, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 9 },
  'S4b — X done 5 min early': { orders: 3, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 42, worst_quote_min: 61, idle_slot_min: 0, idle_while_waiting_min: 0, idle_while_queued_min: 0, food_wait_min: 4 },
  'S5a — Friday rush (36 orders), overruns +3 min': { orders: 36, broken: 0, avg_late_min: 0, worst_late_min: 0, avg_quote_min: 42, worst_quote_min: 81, idle_slot_min: 612.3, idle_while_waiting_min: 200.5, idle_while_queued_min: 23.3, food_wait_min: 202 },
  'S5b — Friday rush (36 orders), overruns +8 min': { orders: 36, broken: 3, avg_late_min: 0.3, worst_late_min: 5, avg_quote_min: 42, worst_quote_min: 81, idle_slot_min: 597.3, idle_while_waiting_min: 192, idle_while_queued_min: 23.3, food_wait_min: 231 },
};

const OUT = process.env.PRIORITY_SIM_OUT;
const show = (title: string, sc: Scenario, focus?: string[]): { run: SimRun; sum: ReturnType<typeof summarize> } => {
  const run = runScenario(sc);
  const sum = summarize(run, focus);
  if (OUT !== undefined) {
    const st = run.stations.filter((x) => focus === undefined || focus.includes(x.station_id)).map((x) => `${x.station_id} idle ${Math.round(x.idle_ms / 6000) / 10} (while a line waited ${Math.round(x.idle_while_waiting_ms / 6000) / 10}, a queued line ${Math.round(x.idle_while_queued_ms / 6000) / 10})`);
    appendFileSync(OUT, `\n### ${title}\n\n${orderTable(run, T0)}\n\n${JSON.stringify(sum)}\n${st.join('; ')}\n`);
  }
  expect(sum, title).toEqual(EXPECTED[title]);
  return { run, sum };
};
const m = (id: string, run: SimRun) => ({ fire: mins(run.lines[id]!.fired_at, T0), done: mins(run.lines[id]!.done_at, T0), reason: run.lines[id]!.reason });
const o = (id: string, run: SimRun) => {
  const x = run.orders.find((y) => y.id === id)!;
  return { T: mins(x.T, T0), P: mins(x.P, T0), ready: mins(x.ready, T0), late: Math.round(x.late_ms / 6000) / 10 };
};

const karahi = (id: string, cook = 20 * M): Item => ({ id, station: 'K', cook });
const fish = (id: string, cook = 40 * M): Item => ({ id, station: 'F', cook });
const naan = (id: string, units: number, cook = 5 * M): Item => ({ id, station: 'N', cook, units, batch: true });

describe('[03a v1.2.20 BEFORE] 1. one Karahi slot: A (fish 40 + karahi 20, together) at t0, B (karahi 20) later', () => {
  for (const off of [2, 10, 15, 17, 19]) {
    it(`B at t0+${off}`, () => {
      const { run } = show(`S1 — 1 Karahi slot, B at +${off}`, {
        stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
        orders: [
          { id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] },
          { id: 'B', at: at(off), items: [karahi('B-kar')] },
        ],
      }, ['K']);
      // A's karahi sits 1 min early (Waada Guard keep: fire d − keep = 19), done 1 min before its fish; B never
      // backfills the idle slot 0–19, whatever its arrival: it waits behind A and lands at 59 (P 62).
      expect(m('A-kar', run)).toMatchObject({ fire: 19, done: 39 });
      expect(o('A', run)).toEqual({ T: 40, P: 43, ready: 40, late: 0 });
      expect(m('B-kar', run)).toEqual({ fire: 39, done: 59, reason: 'scheduled' });
      expect(o('B', run)).toEqual({ T: 59, P: 62, ready: 59, late: 0 });
    });
  }
});

describe('[03a v1.2.20 BEFORE] 2. two Karahi slots, one busy (Z, karahi 30, started t0−10, done +20)', () => {
  for (const off of [2, 10, 15, 17, 19]) {
    it(`B at t0+${off}`, () => {
      const { run } = show(`S2 — 2 Karahi slots (one busy to +20), B at +${off}`, {
        stations: [{ station_id: 'K', capacity: 2 }, { station_id: 'F', capacity: 4 }],
        busy: [{ id: 'Z-kar', station: 'K', at: at(-10), cook: 30 * M }],
        orders: [
          { id: 'A', at: T0, items: [fish('A-fish'), karahi('A-kar')] },
          { id: 'B', at: at(off), items: [karahi('B-kar')] },
        ],
      }, ['K']);
      // the free slot is idle 0–19: B's 20 min would overlap A's 1-min keep cushion (19–20) while Z still holds the
      // other slot, so B takes Z's slot when it frees at 20.
      expect(m('A-kar', run)).toMatchObject({ fire: 19, done: 39 });
      expect(m('B-kar', run)).toEqual({ fire: 20, done: 40, reason: 'scheduled' });
      expect(o('B', run)).toEqual({ T: 40, P: 43, ready: 40, late: 0 });
    });
  }
});

describe('[03a v1.2.20 BEFORE] 3. Tandoor batch (8 naan, 5 min, freshness 2 min)', () => {
  const N = batchStation('N', { capacity: 8 });
  it('3a dine-in round (6 naan) at t0, takeaway (4 naan) at t0+0.5', () => {
    const { run } = show('S3a — dine-in round first, then a takeaway', { stations: [N], orders: [
      { id: 'D', at: T0, items: [naan('D-n', 6)] },
      { id: 'TA', at: T0 + 30_000, items: [naan('TA-n', 4)], opts: { order_type: 'takeaway' } },
    ] }, ['N']);
    expect([m('D-n', run).fire, m('TA-n', run).fire]).toEqual([0, 5]); // arrival order; the takeaway weight (200) is not read on a batch station
  });
  it('3b takeaway (4 naan) at t0, dine-in round (6 naan) at t0+0.5', () => {
    const { run } = show('S3b — takeaway first, then a dine-in round', { stations: [N], orders: [
      { id: 'TA', at: T0, items: [naan('TA-n', 4)], opts: { order_type: 'takeaway' } },
      { id: 'D', at: T0 + 30_000, items: [naan('D-n', 6)] },
    ] }, ['N']);
    expect([m('TA-n', run).fire, m('D-n', run).fire]).toEqual([0, 5]);
  });
  it('3c five takeaways (4 naan each, one a minute) against one dine-in table (6 naan at +1.5)', () => {
    const orders: SimOrderSpec[] = [0, 1, 2, 3, 4].map((n) => ({ id: `TA${n + 1}`, at: at(n), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' as const } }));
    orders.push({ id: 'D', at: at(1.5), items: [naan('D-n', 6)] });
    const { run } = show('S3c — 5 takeaways in a row vs one dine-in table', { stations: [N], orders }, ['N']);
    // nobody starves; TA3 (arrived 2) joins TA2's open load (4 + 4 = 8) and so goes ahead of D (arrived 1.5, 6 naan
    // do not fit beside TA2's 4)
    expect(m('TA3-n', run).fire).toBe(5);
    expect(m('D-n', run).fire).toBe(10);
    expect([m('TA4-n', run).fire, m('TA5-n', run).fire]).toEqual([15, 15]);
  });
  it('3d one dine-in table (6 naan) at t0 against five takeaways (4 naan each, one a minute from +0.5)', () => {
    const orders: SimOrderSpec[] = [0, 1, 2, 3, 4].map((n) => ({ id: `TA${n + 1}`, at: at(n + 0.5), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' as const } }));
    orders.push({ id: 'D', at: T0, items: [naan('D-n', 6)] });
    const { run } = show('S3d — dine-in first, then 5 takeaways', { stations: [N], orders }, ['N']);
    expect(['D', 'TA1', 'TA2', 'TA3', 'TA4', 'TA5'].map((x) => m(`${x}-n`, run).fire)).toEqual([0, 5, 5, 10, 10, 15]);
  });
  it('3e a dine-in naan timed to its karahi vs takeaways (naan waits for the karahi; does the Tandoor wait for it?)', () => {
    const orders: SimOrderSpec[] = [{ id: 'D', at: T0, items: [karahi('D-kar'), naan('D-n', 6)] }];
    for (const n of [0, 1, 2, 3, 4, 5]) orders.push({ id: `TA${n + 1}`, at: at(12 + n), items: [naan(`TA${n + 1}-n`, 4)], opts: { order_type: 'takeaway' as const } });
    const { run } = show('S3e — dine-in karahi + naan round vs 6 takeaways from +12', { stations: [N, { station_id: 'K', capacity: 2 }], orders }, ['N']);
    // the Tandoor is idle 0–14; TA1 (12) and TA2 (13) wait for D's naan load (timed to its karahi) and fire at 19
    expect(m('D-n', run)).toMatchObject({ fire: 14, done: 19 });
    expect([m('TA1-n', run).fire, m('TA2-n', run).fire]).toEqual([19, 19]);
  });
});

describe('[03a v1.2.20 BEFORE] 4. a slot frees early (Karahi Done 5 min early) with a queued and a scheduled line waiting', () => {
  const base = (doneEarly: boolean): Scenario => ({
    stations: [{ station_id: 'K', capacity: 1 }, { station_id: 'F', capacity: 4 }],
    orders: [
      { id: 'X', at: T0, items: [karahi('X-kar')] },
      { id: 'S', at: at(1), items: [fish('S-fish', 30 * M), karahi('S-kar')] }, // scheduled: timed to its fish
      { id: 'Q', at: at(2), items: [karahi('Q-kar')] }, // queued: waits only for the slot
    ],
    ...(doneEarly ? { doneAt: { 'X-kar': at(15) } } : {}),
  });
  it('4a X done on time (+20): reference', () => {
    const { run } = show('S4a — X done on time', base(false), ['K']);
    // S's fish is early-filled at 1 (isQueued: its karahi "could" land at 21 if fired now, though K is busy), so it is
    // done at 31 and waits 9 min for its karahi (40)
    expect(m('S-fish', run)).toEqual({ fire: 1, done: 31, reason: 'early_fill' });
    expect(m('S-kar', run)).toEqual({ fire: 20, done: 40, reason: 'scheduled' });
    expect(m('Q-kar', run)).toEqual({ fire: 40, done: 60, reason: 'scheduled' });
  });
  it('4b X done at +15: who takes the freed slot?', () => {
    const { run } = show('S4b — X done 5 min early', base(true), ['K']);
    // the freed slot goes to S's karahi (queued by then: its fish is cooking and lands first) in queue order (fire_ms
    // 20 before Q's 40); Q is pulled in to 35
    expect(m('S-kar', run)).toEqual({ fire: 15, done: 35, reason: 'early_fill' });
    expect(m('Q-kar', run)).toEqual({ fire: 35, done: 55, reason: 'early_fill' });
  });
});

// A seeded Friday rush: 36 orders in ~95 min, mixed dine-in / takeaway, Karahi (3 slots), Handi (2), BBQ (4), Tandoor
// (batch 12 naan, 4 min). Every 6th slot line is done 3 min early, every 8th `overrun` late (default 3 min = the padding).
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296);
}
function fridayRush(seed = 2026, overrun = 3 * M): Scenario {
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
    items.push(naan(`${id}-naan`, 2 + Math.floor(r() * 5), 4 * M));
    orders.push({ id, at: at(t), items, ...(type === 'takeaway' ? { opts: { order_type: 'takeaway' as const } } : {}) });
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

describe('[03a v1.2.20 BEFORE] 5. one simulated Friday rush (36 orders, seed 2026)', () => {
  it('5a overruns of 3 min (= the padding)', () => {
    const { run } = show('S5a — Friday rush (36 orders), overruns +3 min', fridayRush(), ['K', 'H', 'B', 'N']);
    // D36: O06's longer Handi is serialised to end where its sibling starts (planned 21–38 for T 54)
    expect(m('O06-han0', run)).toMatchObject({ fire: 21, done: 38 });
    expect(o('O06', run).T).toBe(54);
    // EF-1: O21's karahi is queued (its Handi sibling "could" land sooner if fired now, though H is full) and fires 34
    // min before plan; it waits 33 min for its group (Handi done 120.5, naan 125.5)
    expect(m('O21-kar1', run)).toEqual({ fire: 69.5, done: 92.5, reason: 'early_fill' });
    expect(m('O21-han0', run).done).toBe(120.5);
  });
  it('5b overruns of 8 min (past the padding)', () => {
    const { run } = show('S5b — Friday rush (36 orders), overruns +8 min', fridayRush(2026, 8 * M), ['K', 'H', 'B', 'N']);
    expect(run.orders.filter((x) => x.late_ms > 0).map((x) => [x.id, o(x.id, run).late])).toEqual([['O04', 2.5], ['O09', 4], ['O26', 5]]);
  });
});

