// 08 v1.4 Part D §6.7 CloseDailySheet with Dp-5, Part C C19. ⚠️ 08 v1.4.3 (owner 2026-12-10): budget 500 ms on the pilot
// box for `theoreticalUsage` (p95) and for the whole CloseDailySheet (was 50 ms; Z2 on the owner's laptop measured 154 ms /
// 172 ms). 08d board Gates "Z2 perf". 08d plan c1.
//
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub, real
// disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts); never in CI or the cloud.
// No agent runs it; the owner does.
//
// Fixture: fixtures/peak-day.ts loadPeakDay (the 03a peak day of seed 7, every bill closed) with the peak inventory's
// eleven ingredients ticked as A-items, the day closed (CloseBusinessDay), every A-item counted on it (one RecordCount,
// the day's frozen set). Recorded:
//  - Z2-a: `theoreticalUsage` as the close calls it (the day, `count_seq_by_item` of every A-item) — p95 ≤ 500 ms;
//  - Z2-b: the whole CloseDailySheet through the hub pipeline (one sample: a day closes once) — ≤ 500 ms (08 v1.4.3).
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { theoreticalUsage } from '../../src/inventory/usage';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post } from '../billing/fixtures';
import { loadPeakDay, peakInventory, readyToCloseDay, useInventory, type PeakDay } from './fixtures/peak-day';

const USAGE_MS = 500; // C19 / Dp-5 (08 v1.4.3): theoreticalUsage ≤ 500 ms (p95) on the pilot box at the 03a peak day
const CLOSE_MS = 500; // 08 v1.4.3: the whole CloseDailySheet ≤ 500 ms on the pilot box (one sample)
const WARM_UP = 3;
const SAMPLES = 31;
const HOOK_MS = 3_600_000; // a watchdog for the day's load, not a bound

const pctl = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
};
const row = (xs: readonly number[]): string => `p50 ${pctl(xs, 0.5).toFixed(2)} / p95 ${pctl(xs, 0.95).toFixed(2)} / max ${Math.max(...xs).toFixed(2)}`;

describe('[08d #16 perf, Z2] CloseDailySheet on the 03a peak day', () => {
  let peak: PeakDay;
  let aItems: string[] = [];
  const db = () => peak.kit.hub.deps.db;

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    peak = await loadPeakDay();
    // the eleven ingredients ticked (S2: A-items in g)
    const inv = peakInventory() as { items: Array<Record<string, unknown>> } & Record<string, unknown>;
    useInventory({ ...inv, items: inv.items.map((i) => (i['kind'] === 'ingredient' ? { ...i, is_a_item: true } : i)) });
    aItems = inv.items.filter((i) => i['kind'] === 'ingredient').map((i) => i['stock_item_id'] as string);
    await readyToCloseDay(peak.kit);
    const closed = await post(peak.kit.hub, peak.kit.manager, 'close-business-day', 'CloseBusinessDay', {});
    expect(closed.status, JSON.stringify(closed.error)).toBe(200);
    const counted = await post(peak.kit.hub, peak.kit.manager, 'record-count', 'RecordCount', {
      business_day_id: peak.business_day_id,
      entries: aItems.map((id) => ({ stock_item_id: id, qty: { unit_name: 'kg', qty_num: 5 }, confirm_large: true })),
    });
    expect(counted.status, JSON.stringify(counted.error)).toBe(200);
  }, HOOK_MS);

  afterAll(async () => {
    swapBranchConfig(null);
    resetFiscalAdapters();
    await peak?.kit.hub.close();
  });

  it(`[08d #16 perf Z2-a, C19] theoreticalUsage as the close calls it ≤ ${USAGE_MS} ms (p95); then the whole close ≤ ${CLOSE_MS} ms`, async () => {
    expect(branchConfig()).not.toBeNull();
    const seqs = new Map(
      (db().prepare('SELECT stock_item_id, seq FROM inventory_counts WHERE business_day_id = ?').all(peak.business_day_id) as Array<{ stock_item_id: string; seq: number }>).map((r) => [r.stock_item_id, r.seq]),
    );
    expect(seqs.size).toBe(aItems.length);
    const q = { business_day_id: peak.business_day_id, count_seq_by_item: seqs };
    const timed = () => {
      const t0 = performance.now();
      const usage = theoreticalUsage(db(), q);
      return { ms: performance.now() - t0, usage };
    };
    const first = timed();
    expect(first.usage.items.size).toBeGreaterThan(0);
    for (let i = 0; i < WARM_UP; i += 1) timed();
    const totals: number[] = [];
    for (let i = 0; i < SAMPLES; i += 1) totals.push(timed().ms);

    // Z2-b: one close (a day closes once), through the pipeline
    const t0 = performance.now();
    const r = await post(peak.kit.hub, peak.kit.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: peak.business_day_id, confirm_moves_after_count: true });
    const closeMs = performance.now() - t0;
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect((r.result as { items: unknown[] }).items).toHaveLength(aItems.length);

    // For the board's "Z2 perf" table.
    process.stderr.write(
      `[08d Z2] peak day seed ${peak.day.seed}: ${peak.orders} orders, ${peak.lines} lines, ${aItems.length} A-items; theoreticalUsage first ${first.ms.toFixed(2)} ms; ` +
        `${SAMPLES} samples (ms) ${row(totals)}; CloseDailySheet (HTTP, one sample) ${closeMs.toFixed(2)} ms\n`,
    );
    expect(pctl(totals, 0.95)).toBeLessThanOrEqual(USAGE_MS);
    expect(closeMs).toBeLessThanOrEqual(CLOSE_MS);
  }, HOOK_MS);
});
