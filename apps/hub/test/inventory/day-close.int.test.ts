// 08 v1.4 Part C §6.2, C3, C2a, C4, C4a, C8, C17; 01a row A-3 (08c plan b2): the day-close appender
// `costOnDayClose` (apps/hub/src/inventory/sale-cost/day-close.ts) on a real hub: the real CloseBusinessDay, the
// boot's registration (after 05's appender), the sale_cost projection. Tests #12, #13, #15, #14 (day half), #28 (day
// half), #24 (CloseBusinessDay count, A-3). Robust to b1's bill-close appender: every "already costed" line is costed
// through the P0.4 writer (INSERT OR IGNORE), and D+1's assertions read the whole event log after D's close.
import { purgeRiderSlips } from '../../src/delivery/day-close';
import { buildCostInputs } from '@pos/domain';
import { OrderCostedPayload, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { billingDayCloseAppender } from '../../src/billing/lanes/day-close';
import { registerDayCloseAppender, resetDayCloseAppenders } from '../../src/commands/close-business-day';
import type { CommandCtx } from '../../src/commands/registry';
import { costOnDayClose, DAY_CLOSE_READ } from '../../src/inventory/sale-cost/day-close';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, openSeating, post, signIn, STAFF, VX, type Reply } from '../billing/fixtures';
import { append, toStage } from '../voids/fixtures';
import { voidLine } from '../voids/fixtures';
import { closeBill, closeBusinessDay, dealX2GramPart, karahiWithStationlessOption, openNextDay, returnedLine, startKit, weighedGramLine, type Kit } from './fixtures/bills';
import { meterCommand } from './fixtures/meters';
import { writeOrderCosted } from './fixtures/order-costed';

let kit: Kit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = (): Database.Database => kit!.hub.deps.db;
const typesOf = (events: Array<{ event_type: string }>) => events.map((e) => e.event_type);
const costedOf = (r: Reply) => r.events.filter((e) => e.event_type === 'OrderCosted').map((e) => e.payload as unknown as OrderCostedPayload);
const openId = (): string => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
const today = (): string => (kit!.hub.deps.state.get() as { business_day: { business_date: string } }).business_day.business_date;
const lastSeq = (): number => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
const costedSince = (seq: number): OrderCostedPayload[] =>
  (db().prepare(`SELECT payload FROM events WHERE event_type = 'OrderCosted' AND seq > ? ORDER BY seq`).pluck().all(seq) as string[]).map((p) => JSON.parse(p) as OrderCostedPayload);
const costRow = (id: string) => db().prepare('SELECT quantity, line_cost_minor, cost_status, trigger FROM sale_line_costs WHERE order_item_id = ?').get(id) as Record<string, unknown> | undefined;
const logLines = (msg: string): Array<Record<string, unknown>> =>
  kit!.hub
    .logs()
    .split('\n')
    .filter((l) => l.includes(`"${msg}"`))
    .map((l) => JSON.parse(l) as Record<string, unknown>);

const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};

/** A takeaway of `lines` naans (or `item_id`), not closed. */
function takeaway(prefix: string, o: { lines?: number; item_id?: string } = {}): { order_id: string; lines: string[] } {
  const lines = Array.from({ length: o.lines ?? 1 }, (_, i) => `${prefix}_${i + 1}`);
  const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: lines.map((order_item_id) => ({ order_item_id, item_id: o.item_id ?? FX.naan })) });
  return { order_id, lines };
}

async function carry(order_id: string): Promise<void> {
  ok(await post(kit!.hub, kit!.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
}

/** A takeaway whose every unit is voided (04's ItemVoided) and the order cancelled. */
function fullyVoided(prefix: string): { order_id: string; line: string } {
  const t = takeaway(prefix);
  toStage(kit!.hub, t.order_id, t.lines, 'cooking');
  voidLine(kit!.hub, t.order_id, t.lines[0]!, 1);
  append(kit!.hub, [{ stream_type: 'order', stream_id: t.order_id, event_type: 'OrderCancelled', payload: { order_id: t.order_id } }], { actor: STAFF.manager });
  return { order_id: t.order_id, line: t.lines[0]! };
}

/** 05's empty close (close-split.int.test emptiedBill): a dine-in bill paid, its order cancelled, the payment removed, CloseSplit → BillClosedEmpty. */
async function emptiedBill(prefix: string): Promise<{ order_id: string; line: string; close: Reply }> {
  const seating_id = `SEAT_${prefix}`;
  openSeating(kit!.hub, { table_id: VX.tables.T5, seating_id });
  const line = `${prefix}_N`;
  const { order_id } = appendOrder(kit!.hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const bill_ref = { seating_id };
  const pay = ok(await post(kit!.hub, kit!.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000 }), 'AddPayment');
  const taker = signIn(kit!.hub, STAFF.orderTaker);
  const ri = ok(await post(kit!.hub, taker, 'remove-items', 'RemoveItems', { order_id, seating_id, lines: [{ order_item_id: line }] }), 'RemoveItems');
  expect(typesOf(ri.events)).toContain('OrderCancelled');
  ok(await post(kit!.hub, kit!.cashier, 'remove-payment', 'RemovePayment', { payment_id: pay.result!['payment_id'], reason_code: 'wrong_amount' }), 'RemovePayment');
  const close = ok(await post(kit!.hub, kit!.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: 0 }), 'CloseSplit');
  expect(typesOf(close.events)).toContain('BillClosedEmpty');
  return { order_id, line, close };
}

/** The lines of `order_id` as an OrderCosted (no_recipe, cost 0), written through the P0.4 writer: "already costed" (as b1 would). */
function markCosted(order_id: string, o: { quantity?: Record<string, number | null> } = {}): void {
  const rows = db().prepare('SELECT * FROM order_lines WHERE order_id = ? ORDER BY added_seq, order_item_id').all(order_id) as Array<Record<string, unknown>>;
  const day = openId();
  writeOrderCosted(kit!.hub, {
    order_id,
    trigger: 'bill_close',
    bill_id: 'BILL_X',
    cost_basis: 'menu',
    config_version: 1,
    snapshot_hash: 'h',
    lines: rows.map((r) => ({
      order_item_id: r.order_item_id as string,
      line_kind: r.line_kind as 'item',
      parent_order_item_id: (r.parent_order_item_id as string | null) ?? null,
      item_id: (r.item_id as string | null) ?? null,
      deal_id: (r.deal_id as string | null) ?? null,
      sale_unit: r.sale_unit as 'piece',
      units: r.units as number,
      return_of: null,
      business_day_id: day,
      added_seq: r.added_seq as number,
      quantity: o.quantity !== undefined && (r.order_item_id as string) in o.quantity ? o.quantity[r.order_item_id as string]! : ((r.quantity as number | null) ?? null),
      recipe_version_ids: { item: null, options: [], linked: [] },
      line_cost_minor: 0,
      cost_status: 'no_recipe',
    })),
  });
}

/** closeBusinessDay's steps before the post (every open shift counted, the minimum gap 0), so a test can change the entry. */
async function readyToClose(): Promise<void> {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
  const open = db().prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open'`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>;
  for (const s of open) ok(await post(kit!.hub, s.staff_id === kit!.cashier.staffId ? kit!.cashier : kit!.manager, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
}

/** A copy of `from`'s ItemAdded as a new line `id` on the same order, now (a line added on a later day). */
function addLineNow(order_id: string, from: string, id: string): void {
  const payload = JSON.parse(db().prepare(`SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = ?`).pluck().get(from) as string) as Record<string, unknown>;
  append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemAdded', payload: { ...payload, order_item_id: id } }]);
}

// --------------------------------------------------------------------------------------------- an `inventory` key
// flour 10 / g, fish 2 / g (minor units). I_NAAN: 100 g flour → 1 000 a piece. I_FISH (sold by the gram): per_measure
// 1 000 g = 1 000 g fish → 2 minor per gram sold.
const stockItem = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
const price = (id: string, n: number, minorPerG: number) => ({
  price_id: `PR${n}`,
  stock_item_id: id,
  branch_id: null,
  kind: 'manual',
  unit_name: 'kg',
  stock_unit: 'g',
  price_minor: String(minorPerG * 1000),
  stock_qty_num: '1000',
  stock_qty_den: '1',
  created_at: 1_700_000_000_000 + n,
  valid_until_at: null,
});
const recipe = (id: string, owner_id: string, stock: string, grams: number, extra: Record<string, unknown> = {}) => ({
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
  lines: [{ stock_item_id: stock, stock_qty_num: String(grams), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
  ...extra,
});
const INVENTORY = {
  items: [stockItem('flour'), stockItem('fish')],
  units: [],
  prices: [price('flour', 1, 10), price('fish', 2, 2)],
  yields: [],
  recipes: [recipe('V-NAAN', FX.naan, 'flour', 100), recipe('V-FISH', FX.gram, 'fish', 1000, { basis: 'per_measure', base_qty: 1000, measure_unit: 'g' })],
};

/** The applied config gains the `inventory` key (a new config object: the memo builds it lazily, C8). */
function configureInventory(): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, inventory: INVENTORY } as BranchConfig });
  expect(buildCostInputs(INVENTORY).items.size).toBe(2);
}

// ================================================================================================================

describe('[08c §6.2] costOnDayClose — the day-close appender', () => {
  it('[08c #13] day close: carried order, BillClosedEmpty order and fully voided order → one OrderCosted each (day_close, bill_id null) after ZReportIssued, before BusinessDayClosed; an already-costed order absent', async () => {
    kit = await startKit();
    // ⚠️ [08c b1] (05 Q-2 run 2 n-11): markCosted below stands in for b1's bill close (and this test counts the day close's
    // own sale_cost.costed line), so the real bill-close appender is off here
    resetBillCloseAppenders();
    const D = openId();
    const carried = takeaway('C1', { lines: 2 });
    await carry(carried.order_id);
    const voided = fullyVoided('V1');
    const billed = takeaway('B1');
    await closeBill(kit, { order_id: billed.order_id });
    markCosted(billed.order_id); // as b1's bill close would have
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    const types = typesOf(close.events);
    const z = types.indexOf('ZReportIssued');
    const closed = types.indexOf('BusinessDayClosed');
    const costed = close.events.map((e, i) => ({ e, i })).filter(({ e }) => e.event_type === 'OrderCosted');
    expect(costed).toHaveLength(2);
    for (const { e, i } of costed) {
      expect(i).toBeGreaterThan(z);
      expect(i).toBeLessThan(closed);
      expect(e).toMatchObject({ stream_type: 'order', stream_id: (e.payload as { order_id: string }).order_id });
    }
    const payloads = costedOf(close);
    expect(payloads.map((p) => p.order_id).sort()).toEqual([carried.order_id, voided.order_id].sort());
    const entry = currentConfigEntry()!;
    for (const p of payloads) {
      expect(OrderCostedPayload.safeParse(p).success).toBe(true);
      expect(p).toMatchObject({ trigger: 'day_close', bill_id: null, cost_basis: 'menu', config_version: entry.configVersion, snapshot_hash: entry.snapshotHash });
      for (const l of p.lines) expect(l).toMatchObject({ business_day_id: D, cost_status: 'no_recipe', line_cost_minor: 0 });
    }
    expect(payloads.find((p) => p.order_id === carried.order_id)!.lines.map((l) => l.order_item_id)).toEqual(carried.lines);
    expect(payloads.find((p) => p.order_id === voided.order_id)!.lines).toEqual([expect.objectContaining({ order_item_id: voided.line, units: 1, quantity: 1, return_of: null })]);
    expect(payloads.some((p) => p.order_id === billed.order_id)).toBe(false);
    // the projection folded them inside the close (first wins)
    expect(costRow(carried.lines[0]!)).toEqual({ quantity: 1, line_cost_minor: 0, cost_status: 'no_recipe', trigger: 'day_close' });
    expect(costRow(billed.lines[0]!)).toMatchObject({ trigger: 'bill_close' });
    // the log: ids and counts only
    expect(logLines('sale_cost.costed')).toEqual([expect.objectContaining({ trigger: 'day_close', orders: 2, lines: 3, partial: 0, no_recipe: 3, ms: expect.any(Number) })]);
    expect(kit.hub.logs()).not.toContain('sale_cost.failed');
  });

  it('[08c #13] carried to D+1: D\'s lines not costed again (bill close or day close); a line added on D+1 → business_day_id = D+1; carried across two closes → costed at the first only', async () => {
    kit = await startKit();
    const D = openId();
    const carried = takeaway('C2');
    const handOver = takeaway('H2');
    await carry(carried.order_id);
    await carry(handOver.order_id);
    const first = ok(await closeBusinessDay(kit), 'CloseBusinessDay D');
    expect(costedOf(first).map((p) => p.order_id).sort()).toEqual([carried.order_id, handOver.order_id].sort());
    const after = lastSeq();
    await openNextDay(kit, today());
    const D1 = openId();
    expect(D1).not.toBe(D);
    addLineNow(carried.order_id, carried.lines[0]!, 'C2_NEXT');
    expect(db().prepare('SELECT added_seq > ? FROM order_lines WHERE order_item_id = ?').pluck().get(after, 'C2_NEXT')).toBe(1);
    await closeBill(kit, { order_id: carried.order_id });
    await carry(handOver.order_id); // the unpaid hand-over carried again (05 QM-3)
    const second = ok(await closeBusinessDay(kit), 'CloseBusinessDay D+1');
    expect(costedOf(second).every((p) => p.order_id === carried.order_id)).toBe(true);
    // across D+1's bill close and day close: the D+1 line once under D+1; no D line again; the hand-over nothing
    const since = costedSince(after);
    expect(since.flatMap((p) => p.lines.map((l) => [l.order_item_id, l.business_day_id]))).toEqual([['C2_NEXT', D1]]);
    expect(costRow(carried.lines[0]!)).toMatchObject({ trigger: 'day_close' });
  });

  it('[08c §6.2] a line added after D closed and before D+1 opened → placing day D (C17), costed at the next close; sale_cost.line_after_close once', async () => {
    kit = await startKit();
    const D = openId();
    const carried = takeaway('AC');
    await carry(carried.order_id);
    const date = today();
    ok(await closeBusinessDay(kit), 'CloseBusinessDay D');
    addLineNow(carried.order_id, carried.lines[0]!, 'AC_GAP'); // refused by SubmitOrder today; a raw append
    await openNextDay(kit, date);
    await carry(carried.order_id);
    expect(logLines('sale_cost.line_after_close')).toEqual([]);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay D+1');
    expect(costedOf(close)).toEqual([expect.objectContaining({ order_id: carried.order_id, lines: [expect.objectContaining({ order_item_id: 'AC_GAP', business_day_id: D })] })]);
    expect(logLines('sale_cost.line_after_close')).toEqual([expect.objectContaining({ trigger: 'day_close', lines: 1 })]);
  });

  it('[08c #12] BillClosedEmpty: no OrderCosted at the empty close; the day close costs the cancelled order', async () => {
    kit = await startKit();
    const empty = await emptiedBill('E1');
    expect(typesOf(empty.close.events)).not.toContain('OrderCosted');
    expect(db().prepare('SELECT cancelled_at IS NOT NULL, day_closed_at FROM orders WHERE order_id = ?').raw().get(empty.order_id)).toEqual([1, null]);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    const payloads = costedOf(close);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({ order_id: empty.order_id, trigger: 'day_close', bill_id: null, lines: [expect.objectContaining({ order_item_id: empty.line, units: 1 })] });
  });

  it('[08c #14] (day half) a line with no BusinessDayOpened below it is skipped, the rest of its order costed; sale_cost.line_without_day once; no sale_cost.failed', async () => {
    kit = await startKit();
    const t = takeaway('ND', { lines: 2 });
    const other = takeaway('ND2');
    await carry(t.order_id);
    await carry(other.order_id);
    // a dev hub with lines from before 01a's business day: added_seq below the first BusinessDayOpened
    const firstOpen = db().prepare(`SELECT MIN(seq) FROM events WHERE event_type = 'BusinessDayOpened'`).pluck().get() as number;
    expect(firstOpen).toBeGreaterThan(1);
    db().prepare('UPDATE order_lines SET added_seq = 1 WHERE order_item_id IN (?, ?)').run(t.lines[0], other.lines[0]);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    const payloads = costedOf(close);
    expect(payloads.map((p) => [p.order_id, p.lines.map((l) => l.order_item_id)])).toEqual([[t.order_id, [t.lines[1]]]]);
    expect(costRow(t.lines[0]!)).toBeUndefined();
    expect(logLines('sale_cost.line_without_day')).toEqual([expect.objectContaining({ trigger: 'day_close', bill_id: null, count: 2, order_item_ids: expect.arrayContaining([t.lines[0], other.lines[0]]) })]);
    expect(kit.hub.logs()).not.toContain('sale_cost.failed');
  });

  it('[08c #14] (day half) a live unweighed line of a carried order → partial, money null; weighed on D+1 (placing day closed) → no second cost (Q-B)', async () => {
    kit = await startKit();
    configureInventory();
    const t = takeaway('UW', { item_id: FX.gram });
    expect(db().prepare('SELECT quantity FROM order_lines WHERE order_item_id = ?').pluck().get(t.lines[0])).toBeNull();
    await carry(t.order_id);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay D');
    expect(costedOf(close)).toEqual([
      expect.objectContaining({ order_id: t.order_id, lines: [expect.objectContaining({ order_item_id: t.lines[0], sale_unit: 'g', quantity: null, line_cost_minor: null, cost_status: 'partial', recipe_version_ids: { item: 'V-FISH', options: [], linked: [] } })] }),
    ]);
    const after = lastSeq();
    await openNextDay(kit, today());
    configureInventory();
    toStage(kit.hub, t.order_id, t.lines, 'cooking');
    ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: t.lines[0], quantity: 900 }), 'SetLineWeight');
    await carry(t.order_id);
    ok(await closeBusinessDay(kit), 'CloseBusinessDay D+1');
    expect(costedSince(after)).toEqual([]);
    expect(costRow(t.lines[0]!)).toEqual({ quantity: null, line_cost_minor: null, cost_status: 'partial', trigger: 'day_close' });
  });

  it('[08c #14] (day half, C4a) weighed again while the placing day is open → re-costed at the day close: OrderCosted { trigger: weight_change }, the row replaced', async () => {
    kit = await startKit();
    configureInventory();
    const w = await weighedGramLine(kit, { prefix: 'RC', grams: 1_000 });
    markCosted(w.order_id); // costed at 1 000 g (as a bill close would)
    expect(costRow(w.line)).toMatchObject({ quantity: 1_000, trigger: 'bill_close' });
    ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: w.line, quantity: 1_500 }), 'SetLineWeight');
    await carry(w.order_id);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    expect(costedOf(close)).toEqual([
      expect.objectContaining({ order_id: w.order_id, trigger: 'weight_change', bill_id: null, lines: [expect.objectContaining({ order_item_id: w.line, quantity: 1_500, line_cost_minor: 3_000, cost_status: 'costed' })] }),
    ]);
    expect(costRow(w.line)).toEqual({ quantity: 1_500, line_cost_minor: 3_000, cost_status: 'costed', trigger: 'weight_change' });
  });

  it('[08c #15] not configured: every line no_recipe, cost 0; configured: the naan costed', async () => {
    kit = await startKit();
    const plain = takeaway('NC');
    await carry(plain.order_id);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    expect(costedOf(close)[0]!.lines).toEqual([expect.objectContaining({ cost_status: 'no_recipe', line_cost_minor: 0, recipe_version_ids: { item: null, options: [], linked: [] } })]);
    await openNextDay(kit, today());
    configureInventory();
    await carry(plain.order_id); // carried again: costed at D's close only
    const naan = takeaway('CF', { lines: 1 });
    await carry(naan.order_id);
    const second = ok(await closeBusinessDay(kit), 'CloseBusinessDay D+1');
    expect(costedOf(second)).toEqual([expect.objectContaining({ order_id: naan.order_id, lines: [expect.objectContaining({ cost_status: 'costed', line_cost_minor: 1_000, recipe_version_ids: { item: 'V-NAAN', options: [], linked: [] } })] })]);
  });

  it('[08c #15] no branch config (the Z skipped, 05 R-85): OrderCosted with no_recipe, snapshot_hash and config_version null', async () => {
    kit = await startKit();
    const t = takeaway('NB');
    await carry(t.order_id);
    // closeBusinessDay's steps without a config: every shift counted, the config gone, the gap passed
    const open = db().prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open'`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>;
    for (const s of open) ok(await post(kit.hub, s.staff_id === kit.cashier.staffId ? kit.cashier : kit.manager, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
    swapBranchConfig(null);
    kit.hub.clock.advance(24 * 3_600_000);
    kit.manager = signIn(kit.hub, STAFF.manager); // a fresh session after the clock moved
    const close = ok(await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}), 'CloseBusinessDay');
    expect(typesOf(close.events)).not.toContain('ZReportIssued');
    expect(costedOf(close)).toEqual([expect.objectContaining({ order_id: t.order_id, trigger: 'day_close', snapshot_hash: null, config_version: null, lines: [expect.objectContaining({ cost_status: 'no_recipe', line_cost_minor: 0 })] })]);
    expect(typesOf(close.events).at(-1)).toBe('BusinessDayClosed');
  });
  it('[08c §6.2] read 1 is the §6.1 shape: a deal ×2 with a g part (parts first, deal_qty 2, the header after its last part); a remake from the first original with its station-less child; a fix line dropped', async () => {
    kit = await startKit();
    const d = dealX2GramPart(kit, { prefix: 'SD' });
    const k = karahiWithStationlessOption(kit, { prefix: 'SK' });
    const remake = await returnedLine(kit, 'remake', { served: { order_id: k.order_id, line: k.item } });
    const again = await returnedLine(kit, 'remake', { served: { order_id: k.order_id, line: remake.returned } });
    const fix = await returnedLine(kit, 'fix', { prefix: 'SF' });
    for (const id of [d.order_id, k.order_id, fix.order_id]) await carry(id);
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    const byOrder = new Map(costedOf(close).map((p) => [p.order_id, p.lines]));
    expect(byOrder.get(d.order_id)!.map((l) => [l.order_item_id, l.line_kind, l.quantity, l.units])).toEqual([
      [d.gramPart, 'deal_part', 500, 2],
      [d.naanPart, 'deal_part', 2, 2],
      [d.deal, 'deal', 2, 2],
    ]);
    const kLines = byOrder.get(k.order_id)!;
    expect(kLines.map((l) => l.order_item_id)).toEqual([k.item, k.child, remake.returned, again.returned]);
    for (const id of [remake.returned, again.returned]) {
      const l = kLines.find((x) => x.order_item_id === id)!;
      // costed from the FIRST original (k.item): its item, its quantity; the child at its own line quantity
      expect(l).toMatchObject({ item_id: FX.piece, quantity: 1, recipe_version_ids: { item: null, options: [], linked: [{ item_id: expect.any(String), recipe_version_id: null, quantity: 1 }] } });
    }
    expect(kLines.find((x) => x.order_item_id === again.returned)!.return_of).toBe(remake.returned);
    expect(byOrder.get(fix.order_id)!.map((l) => l.order_item_id)).toEqual([fix.served]); // the fix line never costed (C14)
    expect(costRow(fix.returned)).toBeUndefined();
  });
});

describe('[08c C2a] costOnDayClose — failure isolation (day half of #28)', () => {
  it('[08c #28] a day-close appender that throws → CloseBusinessDay 200, ZReportIssued and BusinessDayClosed written, no OrderCosted, lines uncovered; sale_cost.failed (ids only)', async () => {
    kit = await startKit();
    const t = takeaway('TH');
    await carry(t.order_id);
    db().exec('ALTER TABLE sale_line_costs RENAME TO sale_line_costs_gone'); // read 1 fails (a costing bug)
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    expect(typesOf(close.events)).toContain('ZReportIssued');
    expect(typesOf(close.events)).toContain('BusinessDayClosed');
    expect(typesOf(close.events)).not.toContain('OrderCosted');
    expect(db().prepare('SELECT COUNT(*) FROM sale_line_costs_gone').pluck().get()).toBe(0);
    const failed = logLines('sale_cost.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ level: 50, trigger: 'day_close', bill_id: null, code: expect.any(String) });
    expect(Object.keys(failed[0]!).filter((k) => !['level', 'time', 'pid', 'hostname', 'msg', 'trigger', 'bill_id', 'code'].includes(k))).toEqual([]);
  });

  it('[08c #28] a draft that fails OrderCostedPayload → that order dropped inside the try; CloseBusinessDay 200; sale_cost.failed', async () => {
    kit = await startKit();
    const t = takeaway('BP');
    await carry(t.order_id);
    await readyToClose();
    swapBranchConfig({ ...currentConfigEntry()!, configVersion: 1.5 }); // the entry's version, not an int
    const close = ok(await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}), 'CloseBusinessDay');
    expect(typesOf(close.events)).not.toContain('OrderCosted');
    expect(typesOf(close.events)).toContain('BusinessDayClosed');
    expect(logLines('sale_cost.failed')).toEqual([expect.objectContaining({ trigger: 'day_close', bill_id: null, code: 'payload_invalid', order_id: t.order_id })]);
  });

  it('[08c #28] an error that ended the transaction (read 1 after ROLLBACK, SQLITE_FULL) → CloseBusinessDay fails, nothing committed; the retry closes exactly once', async () => {
    kit = await startKit();
    const t = takeaway('RT');
    await carry(t.order_id);
    await readyToClose();
    const hubDb = db();
    const realPrepare = hubDb.prepare.bind(hubDb);
    hubDb.prepare = ((sql: string) => {
      if (sql === DAY_CLOSE_READ) {
        hubDb.exec('ROLLBACK');
        throw Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' });
      }
      return realPrepare(sql);
    }) as typeof hubDb.prepare;
    const before = lastSeq();
    const failed = await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}, 'cmd-close-full');
    hubDb.prepare = realPrepare as typeof hubDb.prepare;
    expect(failed.status).toBe(500);
    expect(lastSeq()).toBe(before);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type IN ('ZReportIssued', 'BusinessDayClosed', 'OrderCosted')`).pluck().get()).toBe(0);
    expect(db().prepare('SELECT COUNT(*) FROM processed_commands WHERE command_id = ?').pluck().get('cmd-close-full')).toBe(0);
    expect((kit.hub.deps.state.get() as { business_day: { closed_at: number | null } }).business_day.closed_at).toBeNull();
    const retry = ok(await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}, 'cmd-close-full'), 'CloseBusinessDay retry');
    expect(typesOf(retry.events).filter((x) => x === 'BusinessDayClosed')).toHaveLength(1);
    for (const type of ['ZReportIssued', 'BusinessDayClosed']) expect(db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type)).toBe(1);
    expect(costedOf(retry).map((p) => p.order_id)).toEqual([t.order_id]);
  });

  it('[08c #28] an error that ended the transaction (!inTransaction) is rethrown; any other error → []', () => {
    const boom = Object.assign(new Error('disk full'), { code: 'SQLITE_FULL' });
    const ctxOf = (inTransaction: boolean) =>
      ({
        tx: { db: { inTransaction, prepare: () => { throw boom; } } },
        state: { business_day: { closed_at: null } },
        clock: { branchNow: () => 1 },
        branch: { tenantId: 't', branchId: 'b' },
        actor: { staffId: 'S', deviceId: 'D' },
      }) as unknown as CommandCtx;
    expect(() => costOnDayClose(ctxOf(false))).toThrow('disk full');
    expect(costOnDayClose(ctxOf(true))).toEqual([]);
  });
});

describe('[08c #24 / 01a A-3] CloseBusinessDay statements', () => {
  /** n carried takeaways, then the close metered (handler and the append with its folds apart). */
  async function meteredClose(n: number, withSaleCost: boolean): Promise<{ handler: number; folds: number; costed: number }> {
    kit = await startKit();
    if (!withSaleCost) {
      resetDayCloseAppenders();
      registerDayCloseAppender(purgeRiderSlips); // ⚠️ 12 v1.4 (03c P-1 (c)): the boot list's other appender, kept so only 08c's differs
      registerDayCloseAppender(billingDayCloseAppender);
    }
    for (let i = 0; i < n; i += 1) await carry(takeaway(`M${i}`).order_id);
    const meter = meterCommand(kit.hub, 'close-business-day');
    const close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
    const out = { handler: meter.handler!, folds: meter.folds!, costed: costedOf(close).length };
    await kit.hub.close();
    kit = undefined;
    swapBranchConfig(null);
    resetFiscalAdapters();
    return out;
  }

  it('[08c #24] CloseBusinessDay: + 1 handler read (read 1); the append + 2 per OrderCosted (its event row and its one sale_cost fold)', async () => {
    try {
      const without = await meteredClose(2, false);
      const withTwo = await meteredClose(2, true);
      expect(without.costed).toBe(0);
      expect(withTwo.costed).toBe(2);
      expect(withTwo.handler).toBe(without.handler + 1);
      expect(withTwo.folds).toBe(without.folds + 2 * 2);
      const withNone = await meteredClose(0, true);
      const withoutNone = await meteredClose(0, false);
      expect(withNone.handler).toBe(withoutNone.handler + 1); // the read runs also when nothing is uncosted
      expect(withNone.folds).toBe(withoutNone.folds);
    } finally {
      // back to the boot's lists for later files: 05's appender, then 08c's (a later test hub re-registers both)
      resetDayCloseAppenders();
    }
  });

  it('[08c §6.2] read 1 takes orders_not_day_closed (EXPLAIN QUERY PLAN)', async () => {
    kit = await startKit();
    const plan = (db().prepare(`EXPLAIN QUERY PLAN ${DAY_CLOSE_READ}`).all({ branch_id: 'branch-1', day_open: 1 }) as Array<{ detail: string }>).map((r) => r.detail).join('\n');
    // the partial index holds only the not-day-closed orders; the lines by order, the cost row by key
    expect(plan).toMatch(/SCAN o USING (COVERING )?INDEX orders_not_day_closed/);
    expect(plan).toMatch(/SEARCH l USING INDEX order_lines_order/);
    expect(plan).toMatch(/SEARCH c USING INDEX sqlite_autoindex_sale_line_costs_1/);
    expect(plan).toMatch(/SEARCH e USING (COVERING )?INDEX events_branch_stream/);
    expect(plan).not.toMatch(/SCAN (c|e|b|r|pd|og|ogpd|p)\b/); // no table or index scan beyond the partial index
  });
});
