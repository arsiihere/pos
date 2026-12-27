// 08 v1.4 Part C C19 (run 2 N-4, run 3 m-2), §6.4, §6.6, §10 test 35's `test:perf` half (08c plan Z2 rows R2 and R4;
// board AD-38): on the 03a peak day,
//  - R2: `theoreticalUsage` ≤ 500 ms on the pilot box (08 v1.4.3; was 50 ms), recorded as read 1 / read 2 / read 3 / the in-memory step, so a
//    miss names its lever (read 3 → a `sale_cost` fold of ItemVoided into a per-line disposition table; the in-memory
//    step → a per-day memo of explosions; the owner rules the C19 fallback before 08d-2 ships, DoD);
//  - R4 (AD-38, no spec budget, recorded for the board): the `food-cost-day` breakdown — its 5 statements and its
//    in-memory step, where each costed line is exploded twice (q1's `usageOf` over the day, then `usageOf([line])` with a
//    1-minor probe invoice line per line for the per-line coverage). Recorded: the in-memory step beyond one `usageOf`
//    over the day — an upper bound of the probe's share (it also holds foodCostOf's own grouping); if material, the fix
//    is an additive `coverageOut` on `usageOf` (AD-38).
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub, real
// disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts); never in CI or the cloud.
// No agent runs it; the owner does (owner machine; the pilot box before go-live, DoD).
//
// Fixture: fixtures/peak-day.ts loadPeakDay — the AD-27 normal peak day of seed 7 (generateDay(7), 2 000 orders) through
// the 08c kit, every bill closed by the real CloseSplit with the bill-close appender (so every line has its cost row),
// the day still open (as 08d's CloseDailySheet and the Food cost detail read it on a live day).
//
// One sample = the function on the peak day as the hub runs it (no HTTP): each read and the in-memory step timed on its
// own, back to back, exactly as theoreticalUsage / foodCostDay chain them; the whole call is timed separately. The first
// call after the load is reported as `first` (JIT cold; the SQLite pages are in the page cache after the load); the
// warm-up calls are untimed.
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import type { BranchConfig } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { costInputsFor } from '../../src/inventory/inputs';
import { FOOD_COST_DAY_RETURNS_SQL, foodCostDay, foodCostOf, type DayReturnRow } from '../../src/inventory/queries/food-cost';
import { readDayInvoiceLines, readDayLines, readDayOrderEvents, theoreticalUsage, usageOf } from '../../src/inventory/usage';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { loadPeakDay, type PeakDay } from './fixtures/peak-day';

const USAGE_MS = 500; // C19 (08 v1.4.3, owner 2026-12-10): theoreticalUsage ≤ 500 ms (p95) on the pilot box at the 03a peak day
const WARM_UP = 3; // untimed calls after the first
const SAMPLES = 31;
const HOOK_MS = 3_600_000; // a watchdog for the day's load (2 000 orders, every bill closed), not a bound

const pctl = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
};
const row = (xs: readonly number[]): string => `p50 ${pctl(xs, 0.5).toFixed(2)} / p95 ${pctl(xs, 0.95).toFixed(2)} / max ${Math.max(...xs).toFixed(2)}`;
const NO_COUNTS = new Map<string, number>();

describe('[08c #35 perf, C19] theoreticalUsage and food-cost-day on the 03a peak day', () => {
  let peak: PeakDay;
  const db = () => peak.kit.hub.deps.db;

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    peak = await loadPeakDay();
    // the day as loaded: every line has its cost row, costed (C2: the bill-close appender at every close)
    const rows = db().prepare(`SELECT COUNT(*) AS lines, SUM(c.cost_status = 'costed') AS costed FROM order_lines l LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id`).get() as { lines: number; costed: number };
    expect(rows.lines).toBe(peak.lines);
    expect(rows.costed).toBe(peak.lines);
  }, HOOK_MS);

  afterAll(async () => {
    swapBranchConfig(null);
    resetFiscalAdapters();
    await peak?.kit.hub.close();
  });

  it(`[08c #35 perf R2, C19] theoreticalUsage on the peak day ≤ ${USAGE_MS} ms (p95), read 1 / read 2 / read 3 / in-memory recorded`, () => {
    const q = { business_day_id: peak.business_day_id, count_seq_by_item: NO_COUNTS };
    /** theoreticalUsage's own body (usage.ts), each step timed. */
    const split = () => {
      const t0 = performance.now();
      const lines = readDayLines(db(), q.business_day_id);
      const t1 = performance.now();
      const orderIds = [...new Set(lines.map((l) => l.order_id))];
      const invoiceLines = readDayInvoiceLines(db(), orderIds);
      const t2 = performance.now();
      const events = readDayOrderEvents(db(), orderIds, ['ItemVoided']);
      const t3 = performance.now();
      const usage = usageOf(costInputsFor(currentConfigEntry()?.config ?? null), lines, invoiceLines, events, q.count_seq_by_item);
      const t4 = performance.now();
      return { ms: [t1 - t0, t2 - t1, t3 - t2, t4 - t3] as const, lines: lines.length, orders: orderIds.length, invoiceLines: invoiceLines.length, usage };
    };
    const whole = () => {
      const t0 = performance.now();
      const usage = theoreticalUsage(db(), q);
      return { ms: performance.now() - t0, usage };
    };

    const first = whole();
    expect(first.usage.coverage_bp).toBe(10_000);
    expect(first.usage.items.size).toBeGreaterThan(0);
    const probe = split();
    expect(probe.lines).toBe(peak.lines);
    expect(probe.orders).toBe(peak.orders);
    expect(probe.usage.revenue_minor).toBe(first.usage.revenue_minor);
    for (let i = 0; i < WARM_UP; i += 1) {
      split();
      whole();
    }
    const reads: [number[], number[], number[], number[]] = [[], [], [], []];
    const totals: number[] = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      const s = split();
      s.ms.forEach((ms, k) => reads[k]!.push(ms));
      totals.push(whole().ms);
    }
    // For the board's "Z2 perf" table (R2).
    process.stderr.write(
      `[08c #35 R2] peak day seed ${peak.day.seed}: ${peak.orders} orders, ${peak.lines} lines, ${probe.invoiceLines} invoice lines, ${peak.bills} bills, ` +
        `${db().prepare('SELECT COUNT(*) FROM events').pluck().get() as number} events; theoreticalUsage first ${first.ms.toFixed(2)} ms; ` +
        `${SAMPLES} samples (ms) — read 1 ${row(reads[0])}; read 2 ${row(reads[1])}; read 3 ${row(reads[2])}; in-memory ${row(reads[3])}; whole ${row(totals)}\n`,
    );
    expect(pctl(totals, 0.95)).toBeLessThanOrEqual(USAGE_MS);
  }, HOOK_MS);

  it('[08c #35 perf R4, AD-38] food-cost-day on the peak day: 5 statements vs the in-memory step, the probe explosion recorded', () => {
    const id = peak.business_day_id;
    const config: BranchConfig | null = branchConfig();
    /** foodCostDay's own body (queries/food-cost.ts), each step timed; statement 5 (staff names) is inside `whole` only. */
    const split = () => {
      const t0 = performance.now();
      const lines = readDayLines(db(), id); // 1
      const t1 = performance.now();
      const orderIds = [...new Set(lines.map((l) => l.order_id))];
      const invoiceLines = readDayInvoiceLines(db(), orderIds); // 2
      const t2 = performance.now();
      const events = readDayOrderEvents(db(), orderIds, ['ItemVoided', 'LineComped']); // 3
      const t3 = performance.now();
      const billIds = [...new Set(invoiceLines.map((i) => i.bill_id))];
      const dayRows = db().prepare(FOOD_COST_DAY_RETURNS_SQL).all({ business_day_id: id, bill_ids: JSON.stringify(billIds) }) as DayReturnRow[]; // 4
      const t4 = performance.now();
      const inputs = costInputsFor(config);
      const day = foodCostOf({ inputs, lines, invoiceLines, events, dayRows, staffNames: {}, mealPeople: new Map(), chargeItemId: null }); // the peak day has no comps: statement 5 binds []
      const t5 = performance.now();
      usageOf(inputs, lines, invoiceLines, events, NO_COUNTS); // q1's one explosion of the day, the part of the in-memory step that is not the probe
      const t6 = performance.now();
      return { ms: [t1 - t0, t2 - t1, t3 - t2, t4 - t3, t5 - t4, t6 - t5] as const, day };
    };
    const whole = () => {
      const t0 = performance.now();
      const day = foodCostDay(db(), config, id);
      return { ms: performance.now() - t0, day };
    };

    const first = whole();
    expect(first.day.business_day_id).toBe(id);
    expect(first.day.totals.coverage_bp).toBe(10_000);
    expect(first.day.uncovered_top).toEqual([]);
    expect(split().day).toEqual(first.day);
    for (let i = 0; i < WARM_UP; i += 1) {
      split();
      whole();
    }
    const steps: number[][] = [[], [], [], [], [], []];
    const totals: number[] = [];
    const probes: number[] = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      const s = split();
      s.ms.forEach((ms, k) => steps[k]!.push(ms));
      probes.push(s.ms[4] - s.ms[5]);
      totals.push(whole().ms);
    }
    // For the board's "Z2 perf" table (R4, AD-38). No spec budget: recorded only.
    process.stderr.write(
      `[08c #35 R4 AD-38] food-cost-day first ${first.ms.toFixed(2)} ms; ${SAMPLES} samples (ms) — stmt 1 ${row(steps[0]!)}; stmt 2 ${row(steps[1]!)}; stmt 3 ${row(steps[2]!)}; ` +
        `stmt 4 ${row(steps[3]!)}; in-memory (foodCostOf) ${row(steps[4]!)}; of which one usageOf over the day ${row(steps[5]!)}; foodCostOf beyond usageOf (upper bound of the probe share) ${row(probes)}; whole ${row(totals)}\n`,
    );
    expect(totals).toHaveLength(SAMPLES);
  }, HOOK_MS);
});
