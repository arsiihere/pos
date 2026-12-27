// 08 v1.4 Part C C§10.5 tests #15, #9, #14; C16, C17, C18, §6.4, §6.6 (08c plan Z1, gaps of the acceptance map): the
// sub-cases no earlier 08c test asserts, on a real hub through the 08c kit (fixtures/bills.ts):
//  - #15 coverage: (a) not configured with revenue > 0 → coverage 0; (b) a day closed before 08c (sales, no cost rows)
//    → coverage 0 and `unreliable` — through BOTH `theoreticalUsage` (usage.ts) and the real
//    `GET /admin/queries/food-cost-day` handler;
//  - #9 the same-day weight change 1 000 g → 1 500 g seen by `theoreticalUsage` (usage at 1 500 g);
//  - #9 cross-day: reopen on a later day → weight change → re-close → D's cost AND usage unchanged (C16: usage reads
//    the COSTED quantity, not the live one);
//  - #14 a weighed line voided before weighing, at a REAL bill close (CloseSplit): partial, money null; a carried
//    unweighed line weighed after its placing day closed → usage of D adds nothing, its item partial.
// Test-only: no source change.
import { OrderCostedPayload, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { billingDayCloseAppender } from '../../src/billing/lanes/day-close';
import type { BillView } from '../../src/billing/queries/bill';
import { registerDayCloseAppender, resetDayCloseAppenders } from '../../src/commands/close-business-day';
import type { FoodCostDay } from '../../src/inventory/queries/food-cost';
import { theoreticalUsage } from '../../src/inventory/usage';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, STAFF, type Reply } from '../billing/fixtures';
import { openSession, pairDevice } from '../helpers/test-hub';
import { append, toStage } from '../voids/fixtures';
import { closeBill, closeBusinessDay, nextDay, openNextDay, startKit, weighedGramLine, type Kit } from './fixtures/bills';

let kit: Kit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = (): Database.Database => kit!.hub.deps.db;
const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};
const openDayId = (): string => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
const costRow = (id: string) => db().prepare('SELECT quantity, line_cost_minor, cost_status, trigger FROM sale_line_costs WHERE order_item_id = ?').get(id) as Record<string, unknown> | undefined;
const costedOf = (r: Reply) => r.events.filter((e) => e.event_type === 'OrderCosted').map((e) => OrderCostedPayload.parse(e.payload));
const usage = (business_day_id: string = openDayId()) => theoreticalUsage(db(), { business_day_id, count_seq_by_item: new Map() });
const g = (n: number) => ({ num: BigInt(n), den: 1n });

// ------------------------------------------------------------------------------------------------ an `inventory` key
// beef 150 / g. Naan (FX.naan): 100 g beef (a stand-in ingredient). The weighed fish (FX.gram, sold by the gram):
// per_measure 1 000 g = 600 g beef → 90 a gram, 0.6 g beef per gram sold.
const stockItem = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
const price = (id: string, minorPerG: number) => ({
  price_id: 'PZ1',
  stock_item_id: id,
  branch_id: null,
  kind: 'manual',
  unit_name: 'kg',
  stock_unit: 'g',
  price_minor: String(minorPerG * 1000),
  stock_qty_num: '1000',
  stock_qty_den: '1',
  created_at: 1_700_000_000_000,
  valid_until_at: null,
});
const version = (id: string, owner_id: string, grams: number, extra: Record<string, unknown> = {}) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type: 'menu_item',
  owner_id,
  basis: 'per_unit',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: null,
  batch_stock_unit: null,
  misc_allowance_bp: 0,
  published_at: 1_700_000_000_000,
  lines: [{ stock_item_id: 'beef', stock_qty_num: String(grams), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
  ...extra,
});
const INVENTORY = {
  items: [stockItem('beef')],
  units: [],
  prices: [price('beef', 150)],
  yields: [],
  recipes: [version('V-NAAN', FX.naan, 100), version('V-FISH', FX.gram, 600, { basis: 'per_measure', base_qty: 1000, measure_unit: 'g' })],
};

/** The applied config gains the `inventory` key (a new config object: the memo builds it lazily, C8). */
function configureInventory(): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, inventory: INVENTORY } as BranchConfig });
}

// ------------------------------------------------------------------------------------------------ bills and reads

async function billView(bill_id: string): Promise<BillView> {
  const res = await kit!.hub.app.inject({ method: 'GET', url: `/queries/bill?bill_id=${bill_id}`, headers: { authorization: `Bearer ${kit!.cashier.token}`, 'x-session-token': kit!.cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

/** A reopened one-split bill closed again: the balance paid in (or out), then CloseSplit at the new total. */
async function reclose(bill_id: string): Promise<Reply> {
  const s = (await billView(bill_id)).splits[0]!;
  const bill_ref = { bill_id };
  if (s.balance_minor !== 0) {
    const direction = s.balance_minor > 0 ? 'in' : 'out';
    ok(await post(kit!.hub, kit!.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction, amount_minor: Math.abs(s.balance_minor) }), 'AddPayment');
  }
  return post(kit!.hub, kit!.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: s.totals.as_paid.total_minor });
}

/** The real `GET /admin/queries/food-cost-day` in an admin session of the Manager (00 H-1 `view-reports`). */
async function foodCostDay(business_day_id: string): Promise<FoodCostDay> {
  const hub = kit!.hub;
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: device.deviceId });
  const res = await hub.app.inject({ method: 'GET', url: `/admin/queries/food-cost-day?business_day_id=${business_day_id}`, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: FoodCostDay }).data;
}

/** A takeaway of one naan, billed (real CloseSplit). */
async function soldNaan(prefix: string): Promise<{ order_id: string; line: string; bill_id: string }> {
  const line = `${prefix}_N`;
  const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const { bill_id } = await closeBill(kit!, { order_id });
  return { order_id, line, bill_id };
}

// ================================================================================================================ #15

describe('[08c #15, C17] coverage when nothing is costed by a recipe', () => {
  it('[08c #15] not configured (no inventory key applied), revenue > 0 → the line no_recipe, cost 0; coverage 0 by theoreticalUsage and by GET food-cost-day (unreliable)', async () => {
    kit = await startKit();
    expect((currentConfigEntry()!.config as { inventory?: unknown }).inventory).toBeUndefined();
    const s = await soldNaan('NC15');
    expect(costRow(s.line)).toEqual({ quantity: 1, line_cost_minor: 0, cost_status: 'no_recipe', trigger: 'bill_close' });
    const day = openDayId();

    const u = usage(day);
    expect(BigInt(u.revenue_minor)).toBeGreaterThan(0n);
    expect(u.coverage_bp).toBe(0);
    expect(u.items.size).toBe(0);

    const r = await foodCostDay(day);
    expect(r.totals.revenue_minor).toBe(u.revenue_minor);
    expect(r.totals).toMatchObject({ coverage_bp: 0, unreliable: true, sold_cost_minor: 0 });
  });

  it('[08c #15] a day closed before 08c (sales, no cost rows) → coverage 0, unreliable, by theoreticalUsage and by GET food-cost-day', async () => {
    kit = await startKit();
    configureInventory(); // configured now: coverage 0 comes from the missing cost rows, not from the config
    // the day as 08c found it: neither appender ran at its closes (the 05 / 01a lists without 08c's appenders)
    resetBillCloseAppenders();
    resetDayCloseAppenders();
    registerDayCloseAppender(billingDayCloseAppender);
    try {
      const s = await soldNaan('PRE15');
      const day = openDayId();
      const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
      expect(close.events.map((e) => e.event_type)).toContain('BusinessDayClosed');
      expect(close.events.map((e) => e.event_type)).not.toContain('OrderCosted');
      expect(db().prepare('SELECT COUNT(*) FROM sale_line_costs').pluck().get()).toBe(0);
      // added_seq is set here by the live fold; on a real pre-08c database the O-3 migration's refold fills it (#36,
      // added-seq.int.test.ts)
      expect(db().prepare('SELECT added_seq FROM order_lines WHERE order_item_id = ?').pluck().get(s.line)).toEqual(expect.any(Number));

      const u = usage(day);
      expect(BigInt(u.revenue_minor)).toBeGreaterThan(0n);
      expect(u.coverage_bp).toBe(0);
      expect(u.items.size).toBe(0);

      const r = await foodCostDay(day);
      expect(r.closed).toBe(true);
      expect(r.totals.revenue_minor).toBe(u.revenue_minor);
      expect(r.totals).toMatchObject({ coverage_bp: 0, unreliable: true, uncosted_lines: 1, sold_cost_minor: 0 });
    } finally {
      // back to the boot's lists for later files: the day-close list emptied; the bill-close list is left empty on
      // purpose — the next startKit (test hub boot) re-registers 05's and 08c's appenders on both lists
      resetDayCloseAppenders();
    }
  });
});

// ================================================================================================================= #9

describe('[08c #9, C4a, C16] the same-day weight change seen by theoreticalUsage', () => {
  it('[08c #9] same-day reopen → weight 1 000 g → 1 500 g → re-close: theoreticalUsage reads the re-costed quantity (usage at 1 500 g)', async () => {
    kit = await startKit();
    configureInventory();
    const w = await weighedGramLine(kit, { prefix: 'W9U', grams: 1_000 });
    const { bill_id } = await closeBill(kit, { order_id: w.order_id });
    const day = openDayId();
    expect(costRow(w.line)).toMatchObject({ quantity: 1_000, trigger: 'bill_close' });
    expect(usage(day).items.get('beef')).toMatchObject({ sold: g(600), status: 'costed' }); // 1 000 g × 0.6

    ok(await post(kit.hub, kit.manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' }), 'ReopenBill');
    ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: w.line, quantity: 1_500 }), 'SetLineWeight');
    const re = ok(await reclose(bill_id), 'reclose');
    expect(costedOf(re).map((p) => p.trigger)).toEqual(['weight_change']);
    expect(costRow(w.line)).toMatchObject({ quantity: 1_500, trigger: 'weight_change' });

    const u = usage(day);
    expect(u.items.get('beef')).toEqual({ sold: g(900), comp: g(0), void_waste: g(0), staff_meal: g(0), sold_after_count: g(0), used_after_count: g(0), used_after_open: false, status: 'costed' }); // 1 500 g × 0.6
    expect(u.coverage_bp).toBe(10_000);
  });

  it('[08c #9, C16, Q-B] cross-day: D\'s bill reopened on D+1 → weight 1 000 g → 1 500 g → re-close: no re-cost; D\'s cost AND usage unchanged (usage reads the costed quantity, not the live one)', async () => {
    kit = await startKit();
    configureInventory();
    const w = await weighedGramLine(kit, { prefix: 'X9U', grams: 1_000 });
    const { bill_id } = await closeBill(kit, { order_id: w.order_id });
    const D = openDayId();
    const first = costRow(w.line);
    expect(first).toMatchObject({ quantity: 1_000, trigger: 'bill_close' });
    expect(usage(D).items.get('beef')).toMatchObject({ sold: g(600), status: 'costed' });

    await nextDay(kit);
    configureInventory();
    ok(await post(kit.hub, kit.manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' }), 'ReopenBill');
    ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: w.line, quantity: 1_500 }), 'SetLineWeight');
    const re = ok(await reclose(bill_id), 'reclose');
    expect(costedOf(re)).toEqual([]);
    expect(db().prepare('SELECT quantity FROM order_lines WHERE order_item_id = ?').pluck().get(w.line)).toBe(1_500); // live
    expect(costRow(w.line)).toEqual(first);
    expect(usage(D).items.get('beef')).toMatchObject({ sold: g(600), status: 'costed' }); // still 1 000 g × 0.6
  });
});

// ================================================================================================================ #14

describe('[08c #14, C16] a weighed line voided before weighing, at a real bill close', () => {
  it('[08c #14] the weighed fish voided before weighing, the naan billed (CloseSplit): OrderCosted { bill_close } has the fish partial, money null, quantity null; usage adds nothing for it', async () => {
    kit = await startKit();
    configureInventory();
    const fish = 'V14_F';
    const naan = 'V14_N';
    const { order_id } = appendOrder(kit.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: fish, item_id: FX.gram },
        { order_item_id: naan, item_id: FX.naan },
      ],
    });
    toStage(kit.hub, order_id, [fish], 'cooking');
    // voided before any LineWeightSet, as wastage: a disposition that WOULD add void_waste (C13), so "adds nothing" below
    // is the null-quantity rule (C16), not a void without disposition
    append(kit.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemVoided', payload: { order_item_id: fish, units: 1, disposition: 'wastage' } }], { actor: 'S_MGR' });
    expect(db().prepare('SELECT quantity, voided_units, units FROM order_lines WHERE order_item_id = ?').get(fish)).toEqual({ quantity: null, voided_units: 1, units: 1 });

    const { closes } = await closeBill(kit, { order_id });
    const last = closes.at(-1)!;
    const types = last.events.map((e) => e.event_type);
    expect(types).toContain('OrdersBilled');
    expect(types.indexOf('OrderCosted')).toBeGreaterThan(types.indexOf('OrdersBilled'));
    const costed = costedOf(last);
    expect(costed).toHaveLength(1);
    expect(costed[0]).toMatchObject({ order_id, trigger: 'bill_close' });
    const byId = new Map(costed[0]!.lines.map((l) => [l.order_item_id, l]));
    expect(byId.get(fish)).toMatchObject({ quantity: null, line_cost_minor: null, cost_status: 'partial', recipe_version_ids: { item: 'V-FISH', options: [], linked: [] } });
    expect(byId.get(naan)).toMatchObject({ quantity: 1, line_cost_minor: 15_000, cost_status: 'costed' });
    expect(costRow(fish)).toEqual({ quantity: null, line_cost_minor: null, cost_status: 'partial', trigger: 'bill_close' });

    // C16: the null quantity adds nothing (no void_waste despite the wastage void); beef (touched by the fish) partial;
    // the naan's 100 g only
    const u = usage();
    expect(u.items.get('beef')).toMatchObject({ sold: g(100), void_waste: g(0), status: 'partial' });
  });

  it('[08c #14, C16, Q-B] a carried unweighed line weighed on D+1 (its placing day closed): theoreticalUsage(D) adds nothing for it, beef partial; food-cost-day(D) uncosted_lines 1', async () => {
    kit = await startKit();
    configureInventory();
    const line = 'UW14_F';
    const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.gram }] });
    const D = openDayId();
    ok(await post(kit.hub, kit.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
    const closedDate = (kit.hub.deps.state.get() as { business_day: { business_date: string } }).business_day.business_date;
    ok(await closeBusinessDay(kit), 'CloseBusinessDay D');
    expect(costRow(line)).toEqual({ quantity: null, line_cost_minor: null, cost_status: 'partial', trigger: 'day_close' });

    await openNextDay(kit, closedDate);
    configureInventory();
    toStage(kit.hub, order_id, [line], 'cooking');
    ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: line, quantity: 1_500 }), 'SetLineWeight');
    expect(db().prepare('SELECT quantity FROM order_lines WHERE order_item_id = ?').pluck().get(line)).toBe(1_500); // live
    expect(costRow(line)).toMatchObject({ quantity: null }); // costed: still unknown

    const u = usage(D);
    expect(u.items.get('beef')).toEqual({ sold: g(0), comp: g(0), void_waste: g(0), staff_meal: g(0), sold_after_count: g(0), used_after_count: g(0), used_after_open: false, status: 'partial' });
    const r = await foodCostDay(D);
    expect(r.totals.uncosted_lines).toBe(1);
  });
});
