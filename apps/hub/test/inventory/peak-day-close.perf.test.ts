// 08 v1.4 Part C C19, §6.2, §10 test 35's `test:perf` half (08c plan Z2 row R3): CloseBusinessDay on the 03a peak day
// with 08c's day-close appender registered, recorded against the same close without it. No spec budget: both recorded for
// the board. 03a AD-32: wall-clock, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub,
// real disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts); never in CI or the
// cloud. No agent runs it; the owner does (owner machine; the pilot box before go-live, DoD).
//
// Fixture: fixtures/peak-day.ts loadPeakDay — the AD-27 normal peak day of seed 7 (generateDay(7), 2 000 orders) through
// the 08c kit, every bill closed by the real CloseSplit with the bill-close appender, so at the close every line already
// has its cost row (the normal day: 08c's day close reads its candidates and costs none). A day closes once, so each
// sample loads its own peak day on its own hub and times ONE close: the CloseBusinessDay POST through Fastify inject
// (guards, the appenders, BusinessDayClosed and 03a's releases, the folds, COMMIT with WAL + synchronous=FULL, the reply).
// The shift counts before it are untimed (fixtures/peak-day readyToCloseDay), and the C8 memo is warm (as after any close
// of the day). Variants:
//  - `with 08c`: the boot's list (05's billingDayCloseAppender, then costOnDayClose; 01a row A-4 order);
//  - `without 08c`: the list reset and only 05's appender registered again (01a: unregistered → today's close).
// First an untimed warm-up close on a small day (the peak day's first 50 orders, with 08c) takes the close path's JIT
// cost; then the pair alternates — with, without, with, without — each on its own freshly loaded peak day, both samples of
// each variant recorded. What this isolates is the day-close APPENDER (C19: +1 handler read, + 2 statements per
// OrderCosted, none on a normal day), not the sale_cost projection's standing cost on the order path (that is R5, the
// 03a task-28 SubmitOrder row): the projection is registered in both variants.
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { billingDayCloseAppender } from '../../src/billing/lanes/day-close';
import { registerDayCloseAppender, resetDayCloseAppenders } from '../../src/commands/close-business-day';
import { costInputsFor } from '../../src/inventory/inputs';
import { costOnDayClose } from '../../src/inventory/sale-cost/day-close';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { Kit } from './fixtures/bills';
import { loadPeakDay, readyToCloseDay, type PeakDay } from './fixtures/peak-day';

const HOOK_MS = 3_600_000; // a watchdog per day's load (2 000 orders, every bill closed), not a bound
const PAIRS = 2; // with, without, with, without
const WARM_UP_ORDERS = 50; // the untimed warm-up close's day: the peak day's first 50 orders
type Variant = 'with' | 'without';

/** The timed close: one CloseBusinessDay POST by the manager. Returns the wall time and the appended event types. */
async function timedClose(kit: Kit): Promise<{ ms: number; types: string[] }> {
  const started = performance.now();
  const res = await kit.hub.app.inject({
    method: 'POST',
    url: '/commands/close-business-day',
    headers: { authorization: `Bearer ${kit.manager.token}`, 'x-session-token': kit.manager.sessionToken },
    payload: {
      command_id: 'perf-close-day',
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'CloseBusinessDay',
      payload: {},
      occurred_at: kit.hub.clock.branchNow(),
      actor_id: kit.manager.staffId,
      device_id: kit.manager.deviceId,
    },
  });
  const ms = performance.now() - started;
  expect(res.statusCode, res.body).toBe(200);
  const ids = (res.json() as { data: { event_ids: string[] } }).data.event_ids;
  const types = kit.hub.deps.db.prepare('SELECT event_type FROM events WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq').pluck().all(JSON.stringify(ids)) as string[];
  return { ms, types };
}

describe('[08c #35 perf, C19] CloseBusinessDay on the 03a peak day, with 08c registered vs without', () => {
  let peak: PeakDay | null = null;
  const ms: Record<Variant, number[]> = { with: [], without: [] };

  afterAll(async () => {
    resetDayCloseAppenders();
    registerDayCloseAppender(billingDayCloseAppender);
    registerDayCloseAppender(costOnDayClose); // as the hub boot leaves the list
    swapBranchConfig(null);
    resetFiscalAdapters();
    await peak?.kit.hub.close();
    // For the board's "Z2 perf" table (R3), once the pairs are in.
    if (ms.with.length === PAIRS && ms.without.length === PAIRS) {
      const f = (xs: number[]) => xs.map((x) => x.toFixed(2)).join(', ');
      const shares = ms.with.map((w, i) => (w - ms.without[i]!).toFixed(2)).join(', ');
      process.stderr.write(`[08c #35 R3] CloseBusinessDay on the peak day (ms, in run order): with 08c [${f(ms.with)}], without [${f(ms.without)}], 08c's share per pair [${shares}]\n`);
    }
  });

  /** A new hub with the day (or its first `orders` orders) loaded, one close under `variant`; returns the close's wall time. */
  async function closeOnce(variant: Variant, orders?: number): Promise<number> {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    await peak?.kit.hub.close();
    peak = null;
    swapBranchConfig(null);
    resetDayCloseAppenders();
    registerDayCloseAppender(billingDayCloseAppender);
    registerDayCloseAppender(costOnDayClose);
    peak = await loadPeakDay(orders === undefined ? {} : { orders });
    await readyToCloseDay(peak.kit);
    if (variant === 'without') {
      resetDayCloseAppenders();
      registerDayCloseAppender(billingDayCloseAppender);
    }
    costInputsFor(branchConfig()); // C8: the memo of the applied config, as warmed at apply
    const close = await timedClose(peak.kit);
    expect(close.types.at(-1)).toBe('BusinessDayClosed');
    expect(close.types).toContain('ZReportIssued');
    expect(close.types).not.toContain('OrderCosted'); // every line was costed at its bill close
    const uncosted = peak.kit.hub.deps.db.prepare('SELECT COUNT(*) FROM order_lines l LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id WHERE c.order_item_id IS NULL').pluck().get() as number;
    expect(uncosted).toBe(0);
    process.stderr.write(`[08c #35 R3] ${orders === undefined ? variant : `warm-up (${variant})`} 08c: CloseBusinessDay (${peak.orders} orders, ${peak.lines} lines, ${peak.bills} bills): ${close.ms.toFixed(2)} ms\n`);
    return close.ms;
  }

  it(`[08c #35 perf R3, C19] CloseBusinessDay on the peak day, with 08c vs without, ${PAIRS} alternating pairs after a warm-up close, recorded`, async () => {
    await closeOnce('with', WARM_UP_ORDERS); // untimed for the record: takes the close path's once-per-process JIT cost
    for (let i = 0; i < PAIRS; i += 1) {
      for (const variant of ['with', 'without'] as const) ms[variant].push(await closeOnce(variant));
    }
    expect(ms.with).toHaveLength(PAIRS);
    expect(ms.without).toHaveLength(PAIRS);
  }, HOOK_MS * (2 * PAIRS + 1));
});
