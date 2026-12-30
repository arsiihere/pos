// 15 v0.3 §6: `order-needs` over 14 days × 2 000 lines, a weekly item counted 14 days ago, ≤ 200 ms (p95): the hub answers
// nobody else meanwhile. 03a AD-32: a wall-clock bound, so this file runs only in the clean measurement (`pnpm test:perf`,
// project perf-hub, real disk), never in the normal gate, CI or the cloud. The first call after the load is recorded apart.
//
// The days are light in the engine on purpose (orders of 20 lines, every day closed with its lines costed by 08c's own
// day-close appender): what is measured is the read, not the kitchen.
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import type { BranchConfig } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { costOnDayClose } from '../../src/inventory/sale-cost/day-close';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, signInOn, STAFF, type Who } from '../billing/fixtures';
import { KIT_STOCK, kitMenu } from '../inventory/fixtures/bills';
import { startSheetKit, type SheetKit } from '../inventory/fixtures/sheet';
import { append, openDay } from '../voids/fixtures';

const BUDGET_MS = 200;
const DAYS = 14;
const ORDERS = 100;
const LINES = 20;
const WARM_UP = 3;
const SAMPLES = 31;
const HOOK_MS = 3_600_000;

const RAW = Array.from({ length: 40 }, (_, i) => `RAW${i}`);
const recipe = (owner_type: string, owner_id: string, ids: string[], more: Record<string, unknown> = {}) => ({
  recipe_version_id: `R-${owner_id}`, status: 'published', owner_type, owner_id, basis: 'per_unit', base_qty: null, measure_unit: null, recipe_archived: false, batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1,
  lines: ids.map((stock_item_id) => ({ stock_item_id, stock_qty_num: '50', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' })),
  ...more,
});
/** two dishes of 12 ingredients each and a sauce of 8 more; RAW0 is counted once a week */
const inventory = {
  items: [
    ...RAW.map((id, i) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: i > 0, ...(i === 0 ? { count_weekday: 1 } : {}) })),
    { stock_item_id: 'SAUCE', kind: 'prepared', name: 'SAUCE', code: null, stock_unit: 'g', cost_category: 'food', is_a_item: true },
  ],
  units: [],
  prices: RAW.map((id) => ({ price_id: `P-${id}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: 'g', stock_unit: 'g', price_minor: '100000', stock_qty_num: '1000', stock_qty_den: '1', created_at: 1, valid_until_at: null })),
  yields: [],
  recipes: [
    recipe('stock_item', 'SAUCE', RAW.slice(24, 32), { basis: 'per_batch', batch_yield_qty: '1000', batch_stock_unit: 'g' }),
    recipe('menu_item', FX.naan, [...RAW.slice(0, 12), 'SAUCE']),
    recipe('menu_item', FX.ready, [...RAW.slice(12, 24), 'SAUCE']),
  ],
};

const pctl = (xs: readonly number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * xs.length) - 1)]!;

describe('[15 §6 perf] order-needs', () => {
  let kit: SheetKit;
  const at = (ms: number) => kit.hub.clock.set(ms);
  const closeDay = () => {
    const hub = kit.hub;
    const actor = { staffId: STAFF.manager, deviceId: 'D_FIXTURE' };
    hub.deps.writer.run((tx) => {
      const ctx = { tx, clock: tx.clock, state: tx.state, actor, branch: { branchId: hub.deps.config.provisioned!.branch_id } } as unknown as Parameters<typeof costOnDayClose>[0];
      return tx.append(costOnDayClose(ctx) as never);
    });
    append(hub, [{ stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
  };
  const as = (who: Who): Who => {
    kit.hub.deps.db.prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(who.deviceId);
    return signInOn(kit.hub, who.staffId, who);
  };

  beforeAll(async () => {
    // CLAUDE.md: perf runs on the real disk, never tmpfs
    expect(tmpdir().startsWith('/dev/shm'), 'test:perf must not run with TMPDIR=/dev/shm').toBe(false);
    kit = await startSheetKit();
    closeDay();
    const first = new Date('2025-12-15T12:00:00').getTime();
    let n = 0;
    for (let d = 0; d <= DAYS; d += 1) {
      at(first + d * 86_400_000);
      openDay(kit.hub, { menu: kitMenu(), stock: KIT_STOCK });
      const entry = currentConfigEntry()!;
      swapBranchConfig({ ...entry, config: { ...entry.config, inventory } as unknown as BranchConfig });
      if (d === DAYS) break;
      const business_day_id = kit.hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
      const entries = (d === 0 ? RAW : d === DAYS - 1 ? RAW.slice(1) : []).map((stock_item_id) => ({ stock_item_id, qty: { unit_name: 'g', qty_num: 900_000 }, is_estimated: false, confirm_large: true }));
      for (let i = 0; i < entries.length; i += 20) {
        const r = await post(kit.hub, as(kit.storeKeeper), 'record-count', 'RecordCount', { business_day_id, entries: entries.slice(i, i + 20) }, `perf-count-${d}-${i}`);
        expect(r.status, JSON.stringify(r.error)).toBe(200);
      }
      for (let o = 0; o < ORDERS; o += 1) {
        at(first + d * 86_400_000 + (o + 1) * 360_000);
        appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: Array.from({ length: LINES }, (_, i) => ({ order_item_id: `L-${(n += 1)}`, item_id: i % 2 === 0 ? FX.naan : FX.ready, quantity: 1, item: { station_id: null } })) });
      }
      closeDay();
    }
    const rows = kit.hub.deps.db.prepare(`SELECT COUNT(*) AS lines, SUM(c.cost_status = 'costed') AS costed FROM order_lines l LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id`).get();
    expect(rows).toEqual({ lines: DAYS * ORDERS * LINES, costed: DAYS * ORDERS * LINES });
  }, HOOK_MS);

  afterAll(async () => {
    swapBranchConfig(null);
    resetFiscalAdapters();
    await kit?.hub.close();
  });

  it(`14 days × 2 000 lines ≤ ${BUDGET_MS} ms (p95)`, async () => {
    const who = as(kit.storeKeeper);
    const call = async (): Promise<number> => {
      const t = performance.now();
      const res = await kit.hub.app.inject({ method: 'GET', url: '/queries/order-needs?until=2026-01-04', headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
      const ms = performance.now() - t;
      expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
      return ms;
    };
    const first = await call();
    for (let i = 0; i < WARM_UP; i += 1) await call();
    const ms: number[] = [];
    for (let i = 0; i < SAMPLES; i += 1) ms.push(await call());
    console.log(`order-needs: first ${first.toFixed(0)} ms, p50 ${pctl(ms, 0.5).toFixed(0)}, p95 ${pctl(ms, 0.95).toFixed(0)}, max ${Math.max(...ms).toFixed(0)}`);
    expect(pctl(ms, 0.95)).toBeLessThanOrEqual(BUDGET_MS);
  }, HOOK_MS);
});
