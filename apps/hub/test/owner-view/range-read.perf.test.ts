// 07 v0.9.3 §7.6 P2 (plan 7.3): a 31-date hub read ≤ 300 ms on the pilot box.
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub,
// real disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts). No agent runs it,
// in the cloud or in CI; the owner records it on the pilot mini PC (§12.1). A miss goes to the owner (§7.6).
//
// Fixture (perf-fixtures.ts): 31 closed sessions on consecutive business dates, 300 takeaway orders each, all paid and
// closed through the real commands; the owner worker ticks after each close, so every day has its built doc (§7.2
// step 2). One sample = one GET /admin/queries/owner-sales (and owner-leaks) for the 31 dates through Fastify inject
// (the admin and permission checks, the 2 statements of §6.1, the merge and compose, the reply).
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OWNER_RANGE_DATES_MAX } from '../../src/owner-view/queries';
import { ownerWorker } from '../../src/owner-view/worker';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { openSession, pairDevice, type TestHub } from '../helpers/test-hub';
import { STAFF } from './fixtures';
import { closedDays, perfHub } from './perf-fixtures';

const DAYS = OWNER_RANGE_DATES_MAX; // 31
const ORDERS = 300; // per day
const READ_MS = 300; // §7.6 P2
const SAMPLES = 20;
const WARM_UP = 3;
const HOOK_MS = 3_600_000; // a watchdog for the seeding (31 × 300 paid orders), not a bound

const pctl = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
};
const summary = (xs: readonly number[]): string =>
  `p50 ${pctl(xs, 0.5).toFixed(2)} / p99 ${pctl(xs, 0.99).toFixed(2)} / max ${Math.max(...xs).toFixed(2)} ms`;

describe('[07 §7.6 P2] a 31-date hub read', () => {
  let hub: TestHub;
  let headers: Record<string, string>;
  let from = '';
  let to = '';

  async function read(resource: 'owner-sales' | 'owner-leaks'): Promise<number> {
    const started = performance.now();
    const res = await hub.app.inject({ method: 'GET', url: `/admin/queries/${resource}?from=${from}&to=${to}`, headers });
    const ms = performance.now() - started;
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { data: { dates: string[] } }).data.dates).toHaveLength(DAYS);
    return ms;
  }

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    hub = await perfHub();
    await closedDays(hub, { days: DAYS, orders: ORDERS, onClosed: () => ownerWorker(hub.app).tick() });
    const dates = hub.deps.db.prepare('SELECT business_date FROM owner_days WHERE closed = 1 ORDER BY business_date').pluck().all() as string[];
    expect(dates).toHaveLength(DAYS);
    [from, to] = [dates[0]!, dates[DAYS - 1]!];
    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: device.deviceId });
    headers = { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token };
  }, HOOK_MS);

  afterAll(async () => {
    swapBranchConfig(null);
    await hub?.close();
  });

  for (const resource of ['owner-sales', 'owner-leaks'] as const) {
    it(`[P2] ${resource} over ${DAYS} dates ≤ ${READ_MS} ms`, async () => {
      for (let i = 0; i < WARM_UP; i += 1) await read(resource);
      const samples: number[] = [];
      for (let i = 0; i < SAMPLES; i += 1) samples.push(await read(resource));
      process.stderr.write(`[07 P2 ${resource}] ${DAYS} dates × ${ORDERS} orders: ${summary(samples)}\n`);
      expect(pctl(samples, 0.99)).toBeLessThanOrEqual(READ_MS);
    });
  }
});
