// 08c plan Z2 (review of the perf files): a guard on fixtures/peak-day.ts, the loader the 08c perf files
// (*.perf.test.ts, perf-hub only) stand on, so a fixture break shows in the normal gate rather than in the owner's perf
// run. A slice of the 03a peak day (its first 30 orders), no wall clock: every order placed and billed, every line
// costed by the bill-close appender, the usage and Food cost reads covered, and the day closes.
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { foodCostDay } from '../../src/inventory/queries/food-cost';
import { theoreticalUsage } from '../../src/inventory/usage';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post } from '../billing/fixtures';
import { loadPeakDay, readyToCloseDay, type PeakDay } from './fixtures/peak-day';

let peak: PeakDay | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await peak?.kit.hub.close();
  peak = undefined;
});

describe('[08c Z2] fixtures/peak-day — the perf files\' loader on a slice of the 03a peak day', () => {
  it('[08c Z2, C19] the first 30 orders load, bill and cost; usage and Food cost are fully covered; the day closes', async () => {
    peak = await loadPeakDay({ orders: 30 });
    const { kit } = peak;
    const db = kit.hub.deps.db;
    expect(peak.orders).toBe(30);
    expect(peak.bills).toBeGreaterThan(0);
    const rows = db.prepare(`SELECT COUNT(*) AS lines, SUM(c.cost_status = 'costed') AS costed FROM order_lines l LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id`).get() as { lines: number; costed: number };
    expect(rows).toEqual({ lines: peak.lines, costed: peak.lines });
    const open = db.prepare(`SELECT COUNT(*) FROM bills WHERE state <> 'closed'`).pluck().get() as number;
    expect(open).toBe(0);
    expect(theoreticalUsage(db, { business_day_id: peak.business_day_id, count_seq_by_item: new Map() }).coverage_bp).toBe(10_000);
    expect(foodCostDay(db, branchConfig(), peak.business_day_id).totals.coverage_bp).toBe(10_000);
    await readyToCloseDay(kit);
    const close = await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {});
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    expect(close.events.map((e) => e.event_type).at(-1)).toBe('BusinessDayClosed');
  });
});
