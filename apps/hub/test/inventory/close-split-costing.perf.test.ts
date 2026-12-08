// 08 v1.4 Part C C19, §10 test 35's `test:perf` half (08c plan Z2 row R1): a 40-line bill's last CloseSplit with 08c's
// bill-close appender ≤ +10 ms p95 over the same close without it, with the CostInputs memo warm and with it cold.
// 03a AD-32: wall-clock bounds, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub, real
// disk), never in the normal gate (apps/hub/vitest.config.ts excludes test/**/*.perf.test.ts); never in CI or the cloud.
// No agent runs it; the owner does (owner machine; the pilot box before go-live, DoD).
//
// Fixture: the 08c kit on the 03a peak day's menu (fixtures/peak-day.ts: generateDay(7)'s five stations, one item per
// station, each with a recipe in the applied `inventory` key, a prepared masala nested in two). One bill = one dine-in
// seating on its own table, 4 rounds (orders) of 10 lines, 2 on each of the five stations (40 order lines, 08c C§6.1
// read 1 over 4 orders), served by the stubbed taps before the money (serveAll). One split.
//
// Three variants, round-robin per bill so drift falls on all three alike:
//  - `without`: no bill-close appender (05 row Q-1: unregistered → today's close; resetBillCloseAppenders);
//  - `warm`: the appender registered (costOnBillClose, as registerCostOnBillClose does at boot), the memo of the applied
//    config built before the close (C8: the normal case, warmed at apply);
//  - `cold`: the appender registered, the memo dropped before the close: one `costInputsFor` of a throw-away copy of the
//    config (the memo keeps one entry, inputs.ts `build`), so the close's lookup misses and builds the inputs of the
//    applied config. The applied config object itself is not swapped, so 05's per-config work stays as it was.
// One sample = the CloseSplit POST alone through Fastify inject (schema, pipeline, BEGIN IMMEDIATE, the handler, the
// appenders, the append, the folds, COMMIT with WAL + synchronous=FULL, the reply). The bill view and AddPayment before it
// are untimed. Warm-up bills (untimed, per variant) absorb the once-per-boot JIT and first-lock cost.
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { generateDay } from '@pos/engine/sim';
import type { BranchConfig } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerBillCloseAppender, resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { costInputsFor } from '../../src/inventory/inputs';
import { costOnBillClose } from '../../src/inventory/sale-cost/bill-close';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, openSeating, post, STAFF, type Reply } from '../billing/fixtures';
import type { Kit } from './fixtures/bills';
import { PEAK_SEED, peakLine, peakMenu, serveAll, startPeakKit } from './fixtures/peak-day';

const LINES = 40; // test 35: "40-line bill"
const ROUNDS = 4; // 4 orders of 10 lines on one seating
const DELTA_P95_MS = 10; // C19 / test 35: ≤ +10 ms p95 over the close without the appender
const WARM_UP = 3; // untimed bills per variant before the samples
const SAMPLES = 101; // per variant (a p95 over 101 is the 96th sample, not the 30th of 31)
const HOOK_MS = 600_000; // a watchdog for the seeding, not a bound

const VARIANTS = ['without', 'warm', 'cold'] as const;
type Variant = (typeof VARIANTS)[number];

const pctl = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
};
const summary = (xs: readonly number[]): string =>
  `p50 ${pctl(xs, 0.5).toFixed(2)} / p95 ${pctl(xs, 0.95).toFixed(2)} / max ${Math.max(...xs).toFixed(2)} ms`;

describe('[08c #35 perf, C19] the 40-line last CloseSplit with the bill-close appender vs without it, memo warm and cold', () => {
  let kit: Kit;
  const seatings: string[] = [];
  let commandSeq = 0;

  async function view(seating_id: string): Promise<BillView> {
    const res = await kit.hub.app.inject({
      method: 'GET',
      url: `/queries/bill?seating_id=${seating_id}`,
      headers: { authorization: `Bearer ${kit.cashier.token}`, 'x-session-token': kit.cashier.sessionToken },
    });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { data: BillView }).data;
  }

  /** One bill: the variant set up, the untimed view and payment, then the timed CloseSplit. */
  async function close(seating_id: string, variant: Variant): Promise<number> {
    resetBillCloseAppenders();
    if (variant !== 'without') registerBillCloseAppender(costOnBillClose);
    const config = branchConfig()!;
    if (variant === 'warm') costInputsFor(config);
    if (variant === 'cold') costInputsFor({ ...config } as BranchConfig); // evicts the applied config's entry (one-entry memo)
    const v = await view(seating_id);
    expect(v.splits).toHaveLength(1);
    const total = v.splits[0]!.totals.as_paid.total_minor;
    const paid: Reply = await post(kit.hub, kit.cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total });
    expect(paid.status, JSON.stringify(paid.error)).toBe(200);
    commandSeq += 1;
    const started = performance.now();
    const res = await kit.hub.app.inject({
      method: 'POST',
      url: '/commands/close-split',
      headers: { authorization: `Bearer ${kit.cashier.token}`, 'x-session-token': kit.cashier.sessionToken },
      payload: {
        command_id: `perf-close-${commandSeq}`,
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type: 'CloseSplit',
        payload: { bill_ref: { seating_id }, split_no: 1, expected_total_minor: total },
        occurred_at: kit.hub.clock.branchNow(),
        actor_id: kit.cashier.staffId,
        device_id: kit.cashier.deviceId,
      },
    });
    const ms = performance.now() - started;
    expect(res.statusCode, res.body).toBe(200);
    const ids = (res.json() as { data: { event_ids: string[] } }).data.event_ids;
    const types = kit.hub.deps.db.prepare('SELECT event_type FROM events WHERE event_id IN (SELECT value FROM json_each(?))').pluck().all(JSON.stringify(ids)) as string[];
    expect(types).toContain('InvoiceIssued');
    expect(types.filter((t) => t === 'OrderCosted')).toHaveLength(variant === 'without' ? 0 : ROUNDS);
    return ms;
  }

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    const day = generateDay(PEAK_SEED);
    const bills = VARIANTS.length * (WARM_UP + SAMPLES);
    kit = await startPeakKit(peakMenu(day, bills), day.start_ms);
    for (let b = 0; b < bills; b += 1) {
      kit.hub.clock.advance(1_000);
      const seating_id = `PS${b + 1}`;
      openSeating(kit.hub, { table_id: `PT${b + 1}`, seating_id, holder_staff_id: STAFF.orderTaker });
      for (let r = 0; r < ROUNDS; r += 1) {
        const order_id = `PB${b + 1}_R${r + 1}`;
        const lines = Array.from({ length: LINES / ROUNDS }, (_, i) => peakLine(`${order_id}_L${i + 1}`, day.stations[i % day.stations.length]!));
        appendOrder(kit.hub, { order_type: 'dine_in', order_id, seating_id, placed_by: STAFF.orderTaker, follow_up: r > 0, lines });
      }
      serveAll(kit.hub);
      seatings.push(seating_id);
    }
    const lines = kit.hub.deps.db.prepare(`SELECT COUNT(*) FROM order_lines WHERE order_id LIKE 'PB1\\_%' ESCAPE '\\'`).pluck().get() as number;
    expect(lines).toBe(LINES);
  }, HOOK_MS);

  afterAll(async () => {
    resetBillCloseAppenders();
    registerBillCloseAppender(costOnBillClose); // as the hub boot leaves it
    swapBranchConfig(null);
    resetFiscalAdapters();
    await kit?.hub.close();
  });

  it(`[08c #35 perf, C19] ${LINES}-line last CloseSplit: appender p95 ≤ +${DELTA_P95_MS} ms over without, memo warm and cold`, async () => {
    const samples: Record<Variant, number[]> = { without: [], warm: [], cold: [] };
    let next = 0;
    for (let i = 0; i < WARM_UP + SAMPLES; i += 1) {
      for (const variant of VARIANTS) {
        const ms = await close(seatings[next]!, variant);
        next += 1;
        if (i >= WARM_UP) samples[variant].push(ms);
      }
    }
    for (const variant of VARIANTS) expect(samples[variant]).toHaveLength(SAMPLES);
    const base = pctl(samples.without, 0.95);
    const warm = pctl(samples.warm, 0.95) - base;
    const cold = pctl(samples.cold, 0.95) - base;
    // For the board's "Z2 perf" table (R1).
    process.stderr.write(
      `[08c #35 R1] ${SAMPLES} closes of ${LINES} lines per variant — without: ${summary(samples.without)}; warm: ${summary(samples.warm)}; cold: ${summary(samples.cold)}; ` +
        `p95 delta warm ${warm.toFixed(2)} ms, cold ${cold.toFixed(2)} ms\n`,
    );
    expect(warm).toBeLessThanOrEqual(DELTA_P95_MS);
    expect(cold).toBeLessThanOrEqual(DELTA_P95_MS);
  }, HOOK_MS);
});
