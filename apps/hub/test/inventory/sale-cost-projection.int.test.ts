// 08 v1.4 Part C §5.1 (projection `sale_cost`), C4, C4a, §7 Rebuild; C§11 task 4 (08c plan k1): test #22. A day of
// real bills (the P0.4 kit) with their OrderCosted events written by the kit's writer (the appenders are b1 / b2):
// bill closes, a reopen and re-close, a weight change, a remake return, a carried order and the real day close.
// `reset` + replay gives byte-equal `sale_line_costs`; a config republish before the rebuild changes nothing;
// bill_close / day_close are first-wins, weight_change replaces; the fold is ONE statement per OrderCosted.
import type { OrderCostedPayload, PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { BillView } from '../../src/billing/queries/bill';
import { resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { saleCostProjection } from '../../src/inventory/sale-cost/projection';
import { branchConfig, runBranchConfigHooks, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, VX } from '../billing/fixtures';
import { carriedOrder, closeBill, dineInBill, returnedLine, startKit, weighedGramLine, type Kit } from './fixtures/bills';
import { meterRead } from './fixtures/meters';
import { writeOrderCosted } from './fixtures/order-costed';

let kit: Kit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
type Line = OrderCostedPayload['lines'][number];
type Costed = { cost: number | null; status?: Line['cost_status']; quantity?: number | null; recipe?: string | null };

/** The C§6.7 line of an order line as it stands (order_lines), with the cost given. */
function lineOf(order_item_id: string, c: Costed): Line {
  const row = db()
    .prepare('SELECT line_kind, parent_order_item_id, item_id, deal_id, sale_unit, units, return_of, added_seq, quantity FROM order_lines WHERE order_item_id = ?')
    .get(order_item_id) as Omit<Line, 'business_day_id' | 'recipe_version_ids' | 'line_cost_minor' | 'cost_status' | 'order_item_id'>;
  const day = db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
  return {
    order_item_id,
    ...row,
    business_day_id: day,
    quantity: c.quantity === undefined ? row.quantity : c.quantity,
    recipe_version_ids: { item: c.recipe === undefined ? `RV_${order_item_id}` : c.recipe, options: [], linked: [] },
    line_cost_minor: c.cost,
    cost_status: c.status ?? (c.cost === null ? 'partial' : 'costed'),
  };
}

function costed(order_id: string, trigger: OrderCostedPayload['trigger'], bill_id: string | null, lines: Array<[string, Costed]>): PosEvent {
  return writeOrderCosted(kit!.hub, {
    order_id,
    trigger,
    bill_id,
    cost_basis: 'menu',
    config_version: branchConfig()?.config_version ?? null,
    snapshot_hash: 'a'.repeat(64),
    lines: lines.map(([id, c]) => lineOf(id, c)),
  });
}

const rows = () => db().prepare('SELECT * FROM sale_line_costs ORDER BY order_item_id').all() as Array<Record<string, unknown>>;
/** Byte-level: every column's SQLite type and value (quote()), so 100 vs '100' or 1.0 vs 1 would differ. */
const bytes = () =>
  db()
    .prepare(
      `SELECT quote(order_item_id) || '|' || quote(order_id) || '|' || quote(quantity) || '|' || quote(recipe_ids_json) || '|' ||
              quote(line_cost_minor) || '|' || quote(cost_status) || '|' || quote(costed_seq) || '|' || quote(trigger)
       FROM sale_line_costs ORDER BY order_item_id`,
    )
    .pluck()
    .all() as string[];
const branchId = () => db().prepare('SELECT branch_id FROM events LIMIT 1').pluck().get() as string;

/** A reopened bill closed again: each split's balance paid in cash (the kit's closeBill pays a fresh bill's total). */
async function recloseBill(bill_id: string): Promise<{ bill_id: string }> {
  const k = kit!;
  const auth = { authorization: `Bearer ${k.cashier.token}`, 'x-session-token': k.cashier.sessionToken };
  const res = await k.hub.app.inject({ method: 'GET', url: `/queries/bill?bill_id=${bill_id}`, headers: auth });
  expect(res.statusCode, res.body).toBe(200);
  const view = (res.json() as { data: BillView }).data;
  for (const s of view.splits) {
    if (s.balance_minor > 0) {
      const paid = await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: s.balance_minor });
      expect(paid.status, JSON.stringify(paid.error)).toBe(200);
    }
    const close = await post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: s.split_no, expected_total_minor: s.totals.as_paid.total_minor });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
  }
  return { bill_id };
}

/** reset + replay: the 0021 refold pattern (no checkpoint row → catchUp resets, then replays from seq 0). */
function rebuild(): Record<string, number> {
  db().prepare(`DELETE FROM projection_checkpoints WHERE projection = 'sale_cost'`).run();
  return kit!.hub.deps.projections.catchUp(db(), branchId()).replayed;
}

describe('[08c §5.1] projection sale_cost', () => {
  it('[08c #22] rebuild: reset + replay of a day (bill closes, reopen, weight change, return, carried order, day close) gives byte-equal sale_line_costs; a republish before the rebuild changes nothing', async () => {
    kit = await startKit();
    resetBillCloseAppenders(); // ⚠️ 08c §4.5 Q-2 (run 2 n-11): this file writes its OrderCosted by hand; b1's appender off
    const seqs: number[] = [];
    // 1. a dine-in bill of two naans, costed at its close
    const a = await dineInBill(kit, { prefix: 'A', lines: 2 });
    seqs.push(costed(a.order_id, 'bill_close', a.bill_id, [['A_N1', { cost: 1_200 }], ['A_N2', { cost: 1_200 }]]).seq);
    // 2. a weighed line (1 250 g), costed at its bill's close; reopened the same day and closed again: nothing new to
    //    cost (C4), then its weight corrected → weight_change re-costs it (C4a)
    const w = await weighedGramLine(kit, { prefix: 'W', grams: 1_250 });
    const wb = await closeBill(kit, { order_id: w.order_id });
    seqs.push(costed(w.order_id, 'bill_close', wb.bill_id, [[w.line, { cost: 50_000 }]]).seq);
    const reopen = await post(kit.hub, kit.manager, 'reopen-bill', 'ReopenBill', { bill_id: wb.bill_id, reason_code: 'price_error' });
    expect(reopen.status, JSON.stringify(reopen.error)).toBe(200);
    const fixed = await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: w.line, quantity: 1_300 });
    expect(fixed.status, JSON.stringify(fixed.error)).toBe(200);
    const wb2 = await recloseBill(wb.bill_id);
    seqs.push(costed(w.order_id, 'weight_change', wb2.bill_id, [[w.line, { cost: 52_000, quantity: 1_300 }]]).seq);
    // 3. a remake return: the served line and the remake are costed at the bill's close (the remake with return_of)
    const r = await returnedLine(kit, 'remake', { prefix: 'R' });
    const rb = await closeBill(kit, { order_id: r.order_id });
    seqs.push(costed(r.order_id, 'bill_close', rb.bill_id, [[r.served, { cost: 30_000 }], [r.returned, { cost: null, status: 'partial', recipe: null }]]).seq);
    // 4. a takeaway carried over and the real day close (CloseBusinessDay): its line costed by the day close
    const c = await carriedOrder(kit, { prefix: 'C' });
    // ⚠️ 08c b2 (§6.2, C3; 01a row A-3): the real close now writes this OrderCosted itself (costOnDayClose)
    seqs.push(db().prepare(`SELECT seq FROM events WHERE event_type = 'OrderCosted' AND stream_id = ? AND json_extract(payload, '$.trigger') = 'day_close'`).pluck().get(c.order_id) as number);
    // 5. a not-configured order: every line no_recipe, cost 0 (C8)
    const n = await dineInBill(kit, { prefix: 'NR', lines: 1, table_id: VX.tables.T6 });
    seqs.push(costed(n.order_id, 'bill_close', n.bill_id, [['NR_N1', { cost: 0, status: 'no_recipe', recipe: null }]]).seq);

    const live = rows();
    expect(live.map((row) => row.order_item_id)).toEqual(['A_N1', 'A_N2', 'C_N', 'NR_N1', r.returned, r.served, w.line].sort());
    expect(live.find((row) => row.order_item_id === w.line)).toEqual({
      order_item_id: w.line,
      order_id: w.order_id,
      quantity: 1_300,
      recipe_ids_json: JSON.stringify({ item: `RV_${w.line}`, options: [], linked: [] }),
      line_cost_minor: 52_000,
      cost_status: 'costed',
      costed_seq: seqs[2],
      trigger: 'weight_change',
    });
    expect(live.find((row) => row.order_item_id === r.returned)).toMatchObject({ quantity: 1, line_cost_minor: null, cost_status: 'partial', costed_seq: seqs[3], trigger: 'bill_close' });
    expect(live.find((row) => row.order_item_id === 'C_N')).toMatchObject({ trigger: 'day_close', costed_seq: seqs[4] });
    expect(live.find((row) => row.order_item_id === 'NR_N1')).toMatchObject({ line_cost_minor: 0, cost_status: 'no_recipe', recipe_ids_json: '{"item":null,"options":[],"linked":[]}' });
    const before = bytes();

    // a republish (a new snapshot applied, prices changed) before the rebuild: the values come from the events
    const menu = branchConfig()!;
    const republished = { ...menu, config_version: menu.config_version + 1, items: menu.items.map((i) => ({ ...i, price_minor: i.price_minor * 2 })) };
    kit.hub.deps.writer.run((tx) => runBranchConfigHooks(branchConfig(), republished, tx));
    swapBranchConfig({ config: republished, snapshotHash: 'b'.repeat(64), configVersion: republished.config_version, snapshotSchemaVersion: 4, appliedAt: kit.hub.clock.branchNow() });
    expect(bytes()).toEqual(before);

    // a damaged table first, so the rebuild has to reset it
    db().prepare(`UPDATE sale_line_costs SET line_cost_minor = 1, trigger = 'day_close'`).run();
    db().prepare(`INSERT INTO sale_line_costs VALUES ('STRAY', 'O', 1, '{}', 1, 'costed', 1, 'bill_close')`).run();
    const replayed = rebuild();
    expect(replayed.sale_cost).toBe(seqs.length);
    expect(bytes()).toEqual(before);
  });

  it('[08c #22] C4: bill_close / day_close are first-wins (INSERT OR IGNORE); C4a: weight_change replaces the row; a rebuild keeps both rules', async () => {
    kit = await startKit();
    resetBillCloseAppenders(); // ⚠️ 08c §4.5 Q-2 (run 2 n-11): this file writes its OrderCosted by hand; b1's appender off
    const a = await dineInBill(kit, { prefix: 'F', lines: 2 });
    const first = costed(a.order_id, 'bill_close', a.bill_id, [['F_N1', { cost: 1_000 }]]);
    // a later bill_close / day_close for the same line (and a new one) changes nothing for the line already costed
    const dup = costed(a.order_id, 'bill_close', a.bill_id, [['F_N1', { cost: 9_999 }], ['F_N2', { cost: 2_000 }]]);
    costed(a.order_id, 'day_close', null, [['F_N1', { cost: 7_777 }], ['F_N2', { cost: 7_777 }]]);
    expect(rows()).toEqual([
      expect.objectContaining({ order_item_id: 'F_N1', line_cost_minor: 1_000, costed_seq: first.seq, trigger: 'bill_close' }),
      expect.objectContaining({ order_item_id: 'F_N2', line_cost_minor: 2_000, costed_seq: dup.seq, trigger: 'bill_close' }),
    ]);
    // weight_change: the latest wins, every listed column replaced; a line not costed yet is inserted
    const wc = costed(a.order_id, 'weight_change', a.bill_id, [['F_N1', { cost: 1_500, quantity: 3, status: 'partial', recipe: 'RV_NEW' }]]);
    expect(rows()[0]).toEqual({
      order_item_id: 'F_N1',
      order_id: a.order_id,
      quantity: 3,
      recipe_ids_json: '{"item":"RV_NEW","options":[],"linked":[]}',
      line_cost_minor: 1_500,
      cost_status: 'partial',
      costed_seq: wc.seq,
      trigger: 'weight_change',
    });
    // a bill_close after the weight change is ignored again (first-wins against any existing row)
    costed(a.order_id, 'bill_close', a.bill_id, [['F_N1', { cost: 1 }]]);
    expect(rows()[0]).toMatchObject({ line_cost_minor: 1_500, costed_seq: wc.seq });
    const before = bytes();
    rebuild();
    expect(bytes()).toEqual(before);
  });

  it('[08c §5.1] the fold is ONE statement per OrderCosted (meter), whatever the number of lines and the trigger', async () => {
    kit = await startKit();
    resetBillCloseAppenders(); // ⚠️ 08c §4.5 Q-2 (run 2 n-11): this file writes its OrderCosted by hand; b1's appender off
    const a = await dineInBill(kit, { prefix: 'M', lines: 3 });
    const three = costed(a.order_id, 'bill_close', a.bill_id, [['M_N1', { cost: 1 }], ['M_N2', { cost: 2 }], ['M_N3', { cost: 3 }]]);
    const weight = costed(a.order_id, 'weight_change', a.bill_id, [['M_N1', { cost: 5 }], ['M_N2', { cost: 6 }]]);
    const projection = saleCostProjection();
    expect(projection.eventTypes).toEqual(['OrderCosted']);
    for (const e of [three, weight]) {
      expect(meterRead(db(), () => projection.apply(db(), e, 'live')).statements).toBe(1);
      expect(meterRead(db(), () => projection.apply(db(), e, 'catchup')).statements).toBe(1);
    }
    // the hub registers it (one projection, one checkpoint) like the boot does
    expect(db().prepare(`SELECT COUNT(*) FROM projection_checkpoints WHERE projection = 'sale_cost'`).pluck().get()).toBe(1);
    expect(db().prepare(`SELECT last_seq FROM projection_checkpoints WHERE projection = 'sale_cost'`).pluck().get()).toBe(weight.seq);
    // reset deletes the table
    projection.reset!(db());
    expect(rows()).toEqual([]);
  });
});
