// 08 v1.4.9 §10.2 test 84 (E6-3): the owner's delivery list over three years of lines, within 07 §7.6 P1.
//   the read ≤ 500 ms (the whole build's bound); one stretch between two yields ≤ 20 ms (the bound of a command's rise)
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub,
// real disk), never in the normal gate. No agent runs it, in the cloud or in CI; the owner records it on the pilot mini PC.
//
// The worst case: 120 items, 48 lines a day for three years, and no supplier ever comes twice, so every item is read
// back to the 200-line stop. The next build finds nothing moved and reads no line.
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { deliveriesReader } from '../../src/owner-view/deliveries';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { seedDeliveryLines } from './fixtures/delivery-years';
import { useInventory } from './fixtures/peak-day';
import { startSheetKit, type SheetKit } from './fixtures/sheet';

const ITEMS = Array.from({ length: 120 }, (_, i) => `DP_${i}`);
const DAYS = 3 * 365;
const PER_DAY = 48;
const READ_MS = 500;
const STRETCH_MS = 20;
const SAMPLES = 20;
const HOOK_MS = 600_000; // a watchdog for the seeding, not a bound

let kit: SheetKit;
beforeAll(async () => {
  // CLAUDE.md: perf runs on the real disk, never tmpfs
  expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
  kit = await startSheetKit();
  useInventory({ items: ITEMS.map((id) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false })), units: [], prices: [], yields: [], recipes: [] });
  expect(seedDeliveryLines(kit.hub.deps.db, { items: ITEMS, days: DAYS, perDay: PER_DAY, supplier: (r) => `S${r}` })).toBe(DAYS * PER_DAY);
}, HOOK_MS);
afterAll(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
});

it(`[08 #84] three years of lines: the list ≤ ${READ_MS} ms, a stretch ≤ ${STRETCH_MS} ms`, async () => {
  const reads: number[] = [];
  const stretches: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const read = deliveriesReader({ warn: vi.fn() }); // a new one: nothing kept
    let done = false;
    let last = performance.now();
    const started = last;
    const watch = (): void => {
      const now = performance.now();
      stretches.push(now - last);
      last = now;
      if (!done) setImmediate(watch);
    };
    setImmediate(watch);
    const list = await read(kit.hub.deps.ownerReadDb, branchConfig()!);
    done = true;
    reads.push(performance.now() - started);
    expect(list!.items).toHaveLength(ITEMS.length);
  }
  process.stderr.write(`[08 #84] ${DAYS * PER_DAY} lines: read max ${Math.max(...reads).toFixed(1)} ms, stretch max ${Math.max(...stretches).toFixed(1)} ms\n`);
  expect(Math.max(...reads)).toBeLessThanOrEqual(READ_MS);
  expect(Math.max(...stretches)).toBeLessThanOrEqual(STRETCH_MS);
});
