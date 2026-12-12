// 07 v0.9.3 §7.6 P1 (plan 7.3): the open session's owner build at 2 000 orders on the pilot box.
//   total ≤ 500 ms; read 2′ (the live X, loadReportInput) and read 5 (Food cost's day lines) ≤ 150 ms each;
//   command p99 rise ≤ 20 ms while a build runs.
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub,
// real disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts). No agent runs it,
// in the cloud or in CI; the owner records it on the pilot mini PC (§12.1). A miss goes to the owner (§7.6).
//
// Fixture (perf-fixtures.ts): one open session of 2 000 takeaway orders over ~14 h, all paid and closed through the real
// commands except the last 40, which stay unbilled (the X's open rows and the live section).
//
// Build total: one sample = one owner worker tick that builds the open session (§7.2 step 1: the reads of §7.1 on
// ownerReadDb, the fold, the store of the doc) — the session's head moves before each sample (one more order), so
// every tick builds. The hub's owner cloud is the test stub (unreachable): the reset and the push answer at once.
// Read 2′ and read 5: the same 05 / 08 calls the build makes, timed alone on ownerReadDb inside one read transaction.
// Command rise: one sample = one POST /commands/submit-order (a takeaway naan) through Fastify inject; p99 with no build
// against p99 while ticks build (each submit lands between the build's setImmediate yields, §7.1).
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadReportInput } from '../../src/billing/queries/reports';
import { readDayLines } from '../../src/inventory/usage';
import { ownerWorker } from '../../src/owner-view/worker';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { FX, post, signIn, STAFF, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { sessionId, today } from './fixtures';
import { busyDay, openDrawerShift, perfCashier, perfHub } from './perf-fixtures';

const ORDERS = 2_000; // §7.6 P1
const OPEN = 40; // unbilled at the time of the build
const TOTAL_MS = 500;
const READ_MS = 150; // read 2′ and read 5, each
const RISE_MS = 20; // command p99 rise during a build
const BUILDS = 20; // timed build samples
const READS = 20; // timed samples of each read
const COMMANDS = 200; // command samples, each side
const WARM_UP = 3;
const HOOK_MS = 1_800_000; // a watchdog for the seeding, not a bound

const pctl = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
};
const summary = (xs: readonly number[]): string =>
  `p50 ${pctl(xs, 0.5).toFixed(2)} / p99 ${pctl(xs, 0.99).toFixed(2)} / max ${Math.max(...xs).toFixed(2)} ms`;

describe('[07 §7.6 P1] the open owner build at 2 000 orders', () => {
  let hub: TestHub;
  let taker: Who;
  let n = 0;

  /** One timed SubmitOrder (a takeaway naan); it also moves the session head, so the next tick builds. */
  async function submit(): Promise<number> {
    n += 1;
    const order_id = `O_CMD${n}`;
    const started = performance.now();
    const r = await post(hub, taker, 'submit-order', 'SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}_N`, item_id: FX.naan, quantity: 1 }] });
    const ms = performance.now() - started;
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return ms;
  }

  /** One timed tick that builds the open session. */
  async function build(): Promise<number> {
    await submit(); // the head moves: the open doc is behind
    const started = performance.now();
    const t = await ownerWorker(hub.app).tick();
    const ms = performance.now() - started;
    expect(t.open).toBe('built');
    return ms;
  }

  /** `f` timed on ownerReadDb inside one read transaction, as the build reads. */
  function timedRead(f: () => unknown): number {
    const db = hub.deps.ownerReadDb;
    db.exec('BEGIN');
    try {
      const started = performance.now();
      f();
      return performance.now() - started;
    } finally {
      db.exec('COMMIT');
    }
  }

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    hub = await perfHub();
    const cashier = perfCashier(hub, 'Counter kiosk');
    await openDrawerShift(hub, cashier);
    await busyDay(hub, cashier, { prefix: 'P1_', orders: ORDERS, open: OPEN });
    taker = signIn(hub, STAFF.orderTaker);
  }, HOOK_MS);

  afterAll(async () => {
    swapBranchConfig(null);
    await hub?.close();
  });

  it(`[P1] a build of the open session (reads, fold, store) ≤ ${TOTAL_MS} ms`, async () => {
    for (let i = 0; i < WARM_UP; i += 1) await build();
    const samples: number[] = [];
    for (let i = 0; i < BUILDS; i += 1) samples.push(await build());
    const doc = JSON.parse(hub.deps.db.prepare('SELECT doc_json FROM owner_days WHERE business_day_id = ?').pluck().get(sessionId(hub)) as string) as { live: { open_bills: unknown[] } };
    expect(doc.live.open_bills.length).toBeGreaterThanOrEqual(OPEN);
    process.stderr.write(`[07 P1 build] ${ORDERS} orders, ${BUILDS} builds: ${summary(samples)}\n`);
    expect(pctl(samples, 0.99)).toBeLessThanOrEqual(TOTAL_MS);
  }, HOOK_MS);

  it(`[P1] read 2′ (the live X) and read 5 (the day's lines) ≤ ${READ_MS} ms each`, () => {
    const config = branchConfig()!;
    const day = today(hub);
    const business_day_id = sessionId(hub);
    const x = () => loadReportInput(hub.deps.ownerReadDb, config, { kind: 'x', z_no: null, business_date: day.business_date, opened_at: day.opened_at, issued_at: hub.clock.branchNow() });
    const lines = () => readDayLines(hub.deps.ownerReadDb, business_day_id);
    for (let i = 0; i < WARM_UP; i += 1) {
      timedRead(x);
      timedRead(lines);
    }
    const xs: number[] = [];
    const ls: number[] = [];
    for (let i = 0; i < READS; i += 1) {
      xs.push(timedRead(x));
      ls.push(timedRead(lines));
    }
    expect(readDayLines(hub.deps.ownerReadDb, business_day_id).length).toBeGreaterThanOrEqual(ORDERS);
    process.stderr.write(`[07 P1 read 2′] ${summary(xs)}\n[07 P1 read 5] ${summary(ls)}\n`);
    expect(pctl(xs, 0.99)).toBeLessThanOrEqual(READ_MS);
    expect(pctl(ls, 0.99)).toBeLessThanOrEqual(READ_MS);
  });

  it(`[P1] command p99 rises ≤ ${RISE_MS} ms while builds run`, async () => {
    for (let i = 0; i < WARM_UP; i += 1) await submit();
    const quiet: number[] = [];
    for (let i = 0; i < COMMANDS; i += 1) quiet.push(await submit());
    const busy: number[] = [];
    while (busy.length < COMMANDS) {
      let done = false;
      const tick = ownerWorker(hub.app)
        .tick()
        .finally(() => {
          done = true;
        });
      while (!done) busy.push(await submit());
      expect((await tick).open).toBe('built');
    }
    const rise = pctl(busy, 0.99) - pctl(quiet, 0.99);
    process.stderr.write(`[07 P1 command] quiet ${summary(quiet)}; during builds (${busy.length}) ${summary(busy)}; p99 rise ${rise.toFixed(2)} ms\n`);
    expect(rise).toBeLessThanOrEqual(RISE_MS);
  }, HOOK_MS);
});
