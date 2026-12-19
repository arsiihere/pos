// 08 v1.4 Part C §6.1, C2, C2a, C4, C4a, C6, C8, §6.7; 05 v1.0.78 §4.5 rows Q-1, Q-2; C§11 task 6 (08c plan b1): the
// bill-close appender `costOnBillClose` (apps/hub/src/inventory/sale-cost/bill-close.ts), registered by the hub boot
// after registerBilling (the test hub too, Q-2). Real commands over HTTP through the 08c kit (fixtures/bills.ts);
// statement counts with meterCommand (handler and folds apart, Q-2). Tests #7, #8, #9 (hook half), #24 (close half),
// #28 (bill half).
import { plateCost, roundMinor, type SaleLineShape } from '@pos/domain';
import { OrderCostedPayload, type BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBillCloseAppender, resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { costInputsFor } from '../../src/inventory/inputs';
import { BILL_CLOSE_READ, costOnBillClose } from '../../src/inventory/sale-cost/bill-close';
import { commandRegistry } from '../../src/commands/route';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, openSeating, post, signIn, STAFF, VX, type Reply } from '../billing/fixtures';
import { append, voidLine } from '../voids/fixtures';
import { closeBill, dealX2GramPart, dineInBill, KX, nextDay, returnedLine, seatingTwoOrders, startKit, weighedGramLine, type Kit } from './fixtures/bills';
import { meterCommand } from './fixtures/meters';
import { writeOrderCosted } from './fixtures/order-costed';

// C2a / #28: a switch on the memo lookup the appender makes inside its try (the real costInputsFor otherwise)
const fault = vi.hoisted(() => ({ mode: null as null | 'throw' }));
vi.mock('../../src/inventory/inputs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/inventory/inputs')>();
  return {
    ...actual,
    costInputsFor: (config: Parameters<typeof actual.costInputsFor>[0]) => {
      if (fault.mode === 'throw') throw new Error('costing bug');
      return actual.costInputsFor(config);
    },
  };
});

let kit: Kit | undefined;

afterEach(async () => {
  fault.mode = null;
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ----------------------------------------------------------------------------------------------- the menu's recipes

let priceSeq = 0;
const stockItem = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
/** `minorPerG` minor units per gram */
const price = (id: string, minorPerG: number) => {
  priceSeq += 1;
  return { price_id: `P${String(priceSeq).padStart(4, '0')}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: 'kg', stock_unit: 'g', price_minor: String(minorPerG * 1000), stock_qty_num: '1000', stock_qty_den: '1', created_at: 1_700_000_000_000 + priceSeq, valid_until_at: null };
};
const rline = (id: string, grams: number) => ({ stock_item_id: id, stock_qty_num: String(grams), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' });
const version = (id: string, owner_type: string, owner_id: string, lines: ReturnType<typeof rline>[], extra: Record<string, unknown> = {}) => ({
  recipe_version_id: id, status: 'published', owner_type, owner_id, basis: 'per_unit', base_qty: null, measure_unit: null, recipe_archived: false,
  batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1_700_000_000_000, lines, ...extra,
});
/** A plain option with a recipe (not on the fixture menu: it lives only on the line's ItemAdded options → option_refs_json). */
const RAITA_PLAIN = 'O_RAITA_PLAIN';
/**
 * beef 150 / g, yogurt 20 / g. Karahi (FX.piece) 200 g beef = 30 000 a piece; the plain raita option 50 g yogurt =
 * 1 000; the weighed fish (FX.gram) per_measure 1 000 g = 600 g beef → 90 a gram; the linked raita item (FX.optionItem)
 * 100 g yogurt = 2 000; the g karahi (KX.karahiG, a deal's g part) as the fish, 90 a gram. Naan: no recipe.
 */
function inventory(o: { karahiVersion?: string } = {}) {
  return {
    items: [stockItem('beef'), stockItem('yogurt')],
    units: [],
    prices: [price('beef', 150), price('yogurt', 20)],
    yields: [],
    recipes: [
      version(o.karahiVersion ?? 'V-KAR', 'menu_item', FX.piece, [rline('beef', 200)]),
      version('V-RAITA-OPT', 'modifier_option', RAITA_PLAIN, [rline('yogurt', 50)]),
      version('V-FISH', 'menu_item', FX.gram, [rline('beef', 600)], { basis: 'per_measure', base_qty: 1000, measure_unit: 'g' }),
      version('V-RAITA', 'menu_item', FX.optionItem, [rline('yogurt', 100)]),
      version('V-KARG', 'menu_item', KX.karahiG, [rline('beef', 600)], { basis: 'per_measure', base_qty: 1000, measure_unit: 'g' }),
    ],
  };
}

/** The applied config gains the `inventory` key (a new config object: the memo builds once for it, C8). */
function applyInventory(o: { karahiVersion?: string; configVersion?: number } = {}): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, configVersion: o.configVersion ?? e.configVersion, config: { ...e.config, inventory: inventory(o) } as BranchConfig });
}

async function startCosted(): Promise<Kit> {
  kit = await startKit();
  applyInventory();
  return kit;
}

// -------------------------------------------------------------------------------------------------------- helpers

const db = () => kit!.hub.deps.db;
const costedOf = (r: Reply) => r.events.filter((e) => e.event_type === 'OrderCosted');
const typesOf = (r: Reply) => r.events.map((e) => e.event_type);
const costRow = (id: string) => db().prepare('SELECT quantity, line_cost_minor, cost_status, trigger FROM sale_line_costs WHERE order_item_id = ?').get(id) as Record<string, unknown> | undefined;
const countEvents = (type: string) => db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;
const logsOf = (msg: string) => kit!.hub.logs().split('\n').filter((l) => l.includes(`"${msg}"`)).map((l) => JSON.parse(l) as Record<string, unknown>);
const failedLogs = () => logsOf('sale_cost.failed');
const openDayId = () => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};

async function billView(k: Kit, bill_id: string): Promise<BillView> {
  const res = await k.hub.app.inject({ method: 'GET', url: `/queries/bill?bill_id=${bill_id}`, headers: { authorization: `Bearer ${k.cashier.token}`, 'x-session-token': k.cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

/** A reopened one-split bill closed again: the balance paid in (or out), then CloseSplit at the new total. */
async function reclose(k: Kit, bill_id: string): Promise<Reply> {
  const s = (await billView(k, bill_id)).splits[0]!;
  const bill_ref = { bill_id };
  if (s.balance_minor !== 0) {
    const direction = s.balance_minor > 0 ? 'in' : 'out';
    ok(await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction, amount_minor: Math.abs(s.balance_minor) }), 'AddPayment');
  }
  return post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: s.totals.as_paid.total_minor });
}

const reopen = async (k: Kit, bill_id: string) => ok(await post(k.hub, k.manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' }), 'ReopenBill');
const setWeight = async (k: Kit, order_item_id: string, quantity: number) => ok(await post(k.hub, k.manager, 'set-line-weight', 'SetLineWeight', { order_item_id, quantity }), 'SetLineWeight');

/** C6 by hand: plateCost on the memoised inputs of the applied config, rounded once. */
function expectedMinor(shape: SaleLineShape): number {
  const inputs = costInputsFor(currentConfigEntry()!.config);
  return Number(roundMinor(plateCost(inputs, shape, kit!.hub.deps.config.provisioned!.branch_id, kit!.hub.clock.branchNow()).value));
}

// ================================================================================================================ #7

describe('[08c §6.1, C2, C6] the bill close appends OrderCosted', () => {
  it('[08c #7] dine-in karahi ×2 with a plain raita (option_refs_json) and a naan: one OrderCosted { bill_close, bill_id, menu } after OrdersBilled in the same append; costs = plateCost rounded once; naan no_recipe; karahi costed with the raita usage', async () => {
    const k = await startCosted();
    const seating_id = 'SEAT_B7';
    openSeating(k.hub, { table_id: VX.tables.T5, seating_id });
    const raita = { option_id: RAITA_PLAIN, modifier_group_id: 'M_SAUCE', name: 'Raita', price_minor: 0, quantity: 1, charge_minor: 0 };
    const { order_id } = appendOrder(k.hub, {
      order_type: 'dine_in',
      seating_id,
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'B7_K', item_id: FX.piece, quantity: 2, item: { options: [raita] } },
        { order_item_id: 'B7_N', item_id: FX.naan },
      ],
    });
    // the line keeps its plain option by id only in option_refs_json (options_json has names)
    expect(db().prepare('SELECT option_refs_json FROM order_lines WHERE order_item_id = ?').pluck().get('B7_K')).toBe(JSON.stringify([{ option_id: RAITA_PLAIN, quantity: 1 }]));

    const { bill_id, closes } = await closeBill(k, { seating_id });
    const close = closes[0]!;
    const costed = costedOf(close);
    expect(costed).toHaveLength(1);
    const types = typesOf(close);
    expect(types.indexOf('OrderCosted')).toBeGreaterThan(types.indexOf('OrdersBilled'));
    expect(types.indexOf('OrderCosted')).toBeGreaterThan(types.indexOf('BillClosed'));
    // one append, one transaction: the log's tail is this close's events, OrderCosted in its place
    const tail = db().prepare('SELECT event_type FROM events ORDER BY seq DESC LIMIT ?').pluck().all(types.length) as string[];
    expect(tail.reverse()).toEqual(types);

    const e = costed[0]!;
    expect(e).toMatchObject({ stream_type: 'order', stream_id: order_id });
    const p = OrderCostedPayload.parse(e.payload);
    const entry = currentConfigEntry()!;
    expect(p).toMatchObject({ order_id, trigger: 'bill_close', bill_id, cost_basis: 'menu', config_version: entry.configVersion, snapshot_hash: entry.snapshotHash });
    const day = openDayId();
    const karahi = p.lines.find((l) => l.order_item_id === 'B7_K')!;
    const naan = p.lines.find((l) => l.order_item_id === 'B7_N')!;
    expect(p.lines.map((l) => l.order_item_id)).toEqual(['B7_K', 'B7_N']);
    const withRaita = expectedMinor({ kind: 'item', item_id: FX.piece, sale_unit: 'piece', quantity: 2n, options: [{ option_id: RAITA_PLAIN, quantity: 1n }] });
    const alone = expectedMinor({ kind: 'item', item_id: FX.piece, sale_unit: 'piece', quantity: 2n, options: [] });
    expect(withRaita).toBeGreaterThan(alone); // the raita usage is in (an options_json read would find no option id)
    expect(karahi).toEqual({
      order_item_id: 'B7_K',
      line_kind: 'item',
      parent_order_item_id: null,
      item_id: FX.piece,
      deal_id: null,
      sale_unit: 'piece',
      units: 2,
      return_of: null,
      business_day_id: day,
      added_seq: db().prepare('SELECT added_seq FROM order_lines WHERE order_item_id = ?').pluck().get('B7_K'),
      quantity: 2,
      recipe_version_ids: { item: 'V-KAR', options: [{ option_id: RAITA_PLAIN, recipe_version_id: 'V-RAITA-OPT', quantity: 1 }], linked: [] },
      line_cost_minor: withRaita,
      cost_status: 'costed',
    });
    expect(naan).toMatchObject({ item_id: FX.naan, deal_id: null, cost_status: 'no_recipe', line_cost_minor: 0, recipe_version_ids: { item: null, options: [], linked: [] }, business_day_id: day });
    // the fold ran in the same append
    expect(costRow('B7_K')).toEqual({ quantity: 2, line_cost_minor: withRaita, cost_status: 'costed', trigger: 'bill_close' });
    expect(failedLogs()).toEqual([]);
    // §7 Logging: one info line per hook call, counts only
    expect(logsOf('sale_cost.costed').map(({ level, trigger, orders, lines, partial, no_recipe, ms }) => ({ level, trigger, orders, lines, partial, no_recipe, ms: typeof ms }))).toEqual([
      { level: 30, trigger: 'bill_close', orders: 1, lines: 2, partial: 0, no_recipe: 1, ms: 'number' },
    ]);
  });

  it('[08c #7, C8] inventory not configured: OrderCosted still written, every line no_recipe, cost 0', async () => {
    kit = await startKit(); // kitMenu() has no `inventory` key
    const b = await dineInBill(kit, { prefix: 'NC', lines: 2 });
    const costed = costedOf(b.closes[0]!);
    expect(costed).toHaveLength(1);
    const p = OrderCostedPayload.parse(costed[0]!.payload);
    expect(p.lines.map((l) => [l.order_item_id, l.cost_status, l.line_cost_minor])).toEqual([
      ['NC_N1', 'no_recipe', 0],
      ['NC_N2', 'no_recipe', 0],
    ]);
  });

  it('[08c §6.1 edge, C6] a kitchen remake is costed from the original; a fix line is not costed', async () => {
    const k = await startCosted();
    const r = await returnedLine(k, 'remake', { prefix: 'RMK' });
    const f = await returnedLine(k, 'fix', { prefix: 'FXK' });
    const remake = costedOf((await closeBill(k, { order_id: r.order_id })).closes[0]!);
    const fix = costedOf((await closeBill(k, { order_id: f.order_id })).closes[0]!);
    const one = expectedMinor({ kind: 'item', item_id: FX.piece, sale_unit: 'piece', quantity: 1n, options: [] });
    expect(OrderCostedPayload.parse(remake[0]!.payload).lines.map((l) => [l.order_item_id, l.return_of, l.line_cost_minor, l.cost_status])).toEqual([
      [r.served, null, one, 'costed'],
      [r.returned, r.served, one, 'costed'],
    ]);
    expect(OrderCostedPayload.parse(fix[0]!.payload).lines.map((l) => l.order_item_id)).toEqual([f.served]);
  });
});

// ================================================================================================================ #8

describe('[08c C2] only the last split close costs', () => {
  it('[08c #8] 3 item splits: splits 1–2 append no OrderCosted, split 3 one per order', async () => {
    const k = await startCosted();
    const lines = ['S8_N1', 'S8_N2', 'S8_N3'];
    const seating_id = 'SEAT_S8';
    openSeating(k.hub, { table_id: VX.tables.T5, seating_id });
    const { order_id } = appendOrder(k.hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: lines.map((order_item_id) => ({ order_item_id, item_id: FX.naan })) });
    const { closes } = await closeBill(k, { seating_id }, { mode: 'item', splits: lines.map((order_item_id) => [{ order_item_id, units: 1 }]) });
    expect(closes.map((c) => costedOf(c).length)).toEqual([0, 0, 1]);
    const p = OrderCostedPayload.parse(costedOf(closes[2]!)[0]!.payload);
    expect(p.order_id).toBe(order_id);
    expect(p.lines.map((l) => l.order_item_id)).toEqual(lines);
  });

  it('[08c #8] a seating with 2 orders on one bill → 2 OrderCosted, one per order', async () => {
    const k = await startCosted();
    const before = countEvents('OrderCosted');
    const s = await seatingTwoOrders(k, { prefix: 'S82' });
    expect(countEvents('OrderCosted') - before).toBe(2);
    const streams = db().prepare(`SELECT stream_id, json_extract(payload, '$.bill_id') AS bill_id FROM events WHERE event_type = 'OrderCosted' ORDER BY stream_id`).all();
    expect(streams).toEqual([...s.order_ids].sort().map((stream_id) => ({ stream_id, bill_id: s.bill_id })));
  });
});

// ======================================================================================================= #9 hook half

describe('[08c C4, C4a] costed once; a same-day weight fix re-costed', () => {
  it('[08c #9] reopen → add → re-close: one OrderCosted with only the new line; first costs unchanged after a republish in between (C4)', async () => {
    const k = await startCosted();
    const { order_id } = appendOrder(k.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'R9_K', item_id: FX.piece }] });
    const { bill_id } = await closeBill(k, { order_id });
    const first = costRow('R9_K');
    await reopen(k, bill_id);
    applyInventory({ karahiVersion: 'V-KAR-2' }); // republished between the two closes
    const add = appendOrder(k.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, adds_to_order_id: order_id, lines: [{ order_item_id: 'R9_ADD', item_id: FX.piece }] });
    const re = ok(await reclose(k, bill_id), 'reclose');
    const costed = costedOf(re);
    expect(costed).toHaveLength(1);
    const p = OrderCostedPayload.parse(costed[0]!.payload);
    expect(p).toMatchObject({ order_id: add.order_id, trigger: 'bill_close', bill_id });
    expect(p.lines.map((l) => [l.order_item_id, l.recipe_version_ids.item])).toEqual([['R9_ADD', 'V-KAR-2']]);
    expect(costRow('R9_K')).toEqual(first);
  });

  it('[08c #9] reopen → remove a unit → re-close: no OrderCosted', async () => {
    const k = await startCosted();
    const { order_id } = appendOrder(k.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'V9_N', item_id: FX.naan, quantity: 2 }] });
    const { bill_id } = await closeBill(k, { order_id });
    await reopen(k, bill_id);
    ok(await post(k.hub, signIn(k.hub, STAFF.orderTaker), 'remove-items', 'RemoveItems', { order_id, lines: [{ order_item_id: 'V9_N', units: 1 }] }), 'RemoveItems');
    const re = ok(await reclose(k, bill_id), 'reclose');
    expect(typesOf(re)).toContain('OrdersBilled');
    expect(costedOf(re)).toEqual([]);
    expect(costRow('V9_N')).toMatchObject({ quantity: 2, trigger: 'bill_close' });
  });

  it('[08c #9] reopen → void a unit → re-close: no OrderCosted; the first cost kept (the void is counted live, C12)', async () => {
    const k = await startCosted();
    const { order_id } = appendOrder(k.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'VD9_K', item_id: FX.piece, quantity: 2 }] });
    const { bill_id } = await closeBill(k, { order_id });
    const first = costRow('VD9_K');
    await reopen(k, bill_id);
    voidLine(k.hub, order_id, 'VD9_K', 1);
    expect(db().prepare('SELECT voided_units FROM order_lines WHERE order_item_id = ?').pluck().get('VD9_K')).toBe(1);
    const re = ok(await reclose(k, bill_id), 'reclose');
    expect(typesOf(re)).toContain('OrdersBilled');
    expect(costedOf(re)).toEqual([]);
    expect(costRow('VD9_K')).toEqual(first);
  });

  it('[08c #9, C4a, Q-B] cross-day reopen: D\'s bill closed on D, reopened on D+1 → weight change → re-close → no re-cost; D\'s cost unchanged', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'XR9', grams: 1_000 });
    const { bill_id } = await closeBill(k, { order_id: w.order_id });
    const first = costRow(w.line);
    expect(first).toMatchObject({ quantity: 1_000, trigger: 'bill_close' });
    await nextDay(k);
    applyInventory();
    await reopen(k, bill_id);
    await setWeight(k, w.line, 1_500);
    expect(db().prepare('SELECT quantity FROM order_lines WHERE order_item_id = ?').pluck().get(w.line)).toBe(1_500);
    const re = ok(await reclose(k, bill_id), 'reclose');
    expect(typesOf(re)).toContain('OrdersBilled');
    expect(costedOf(re)).toEqual([]);
    expect(costRow(w.line)).toEqual(first);
  });

  it('[08c #9, C4a] same-day reopen → weight 1 000 g → 1 500 g → re-close: one OrderCosted { weight_change } for that line, the row replaced', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'W9', grams: 1_000 });
    const { bill_id } = await closeBill(k, { order_id: w.order_id });
    expect(costRow(w.line)).toEqual({ quantity: 1_000, line_cost_minor: 90_000, cost_status: 'costed', trigger: 'bill_close' });
    await reopen(k, bill_id);
    await setWeight(k, w.line, 1_500);
    const re = ok(await reclose(k, bill_id), 'reclose');
    const costed = costedOf(re);
    expect(costed).toHaveLength(1);
    const p = OrderCostedPayload.parse(costed[0]!.payload);
    expect(p).toMatchObject({ order_id: w.order_id, trigger: 'weight_change', bill_id });
    expect(p.lines.map((l) => [l.order_item_id, l.quantity, l.line_cost_minor, l.cost_status])).toEqual([[w.line, 1_500, 135_000, 'costed']]);
    expect(costRow(w.line)).toEqual({ quantity: 1_500, line_cost_minor: 135_000, cost_status: 'costed', trigger: 'weight_change' });
    // a second re-close with the weight unchanged costs nothing
    await reopen(k, bill_id);
    expect(costedOf(ok(await reclose(k, bill_id), 'reclose 2'))).toEqual([]);
  });

  it('[08c #9, C4a, spot check N-1] D closed and D+1 not opened: reopen → weight change → re-close → no re-cost', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'N9', grams: 1_000 });
    const { bill_id } = await closeBill(k, { order_id: w.order_id });
    // a bare BusinessDayClosed (the shifts stay open, as 05's day-1 / day-2 tests); D's open is still the newest
    append(k.hub, [{ stream_type: 'hub', stream_id: k.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
    expect((k.hub.deps.state.get() as { business_day: { closed_at: number | null } }).business_day.closed_at).not.toBeNull();
    await reopen(k, bill_id);
    await setWeight(k, w.line, 1_500);
    const re = ok(await reclose(k, bill_id), 'reclose');
    expect(typesOf(re)).toContain('OrdersBilled');
    expect(costedOf(re)).toEqual([]);
    expect(costRow(w.line)).toMatchObject({ quantity: 1_000, trigger: 'bill_close' });
  });

  it('[08c #9, C4a, Q-B] cross-day: a D line costed on D (a D day_close row), weighed again and billed on D+1 → no re-cost', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'X9', grams: 1_000 });
    const dDay = openDayId();
    const added_seq = db().prepare('SELECT added_seq FROM order_lines WHERE order_item_id = ?').pluck().get(w.line) as number;
    // D's close costed it (b2's day close; written here through the kit's OrderCosted writer)
    writeOrderCosted(k.hub, {
      order_id: w.order_id, trigger: 'day_close', bill_id: null, cost_basis: 'menu', config_version: 1, snapshot_hash: null,
      lines: [{ order_item_id: w.line, line_kind: 'item', parent_order_item_id: null, item_id: FX.gram, deal_id: null, sale_unit: 'g', units: 1, return_of: null, business_day_id: dDay, added_seq, quantity: 1_000, recipe_version_ids: { item: 'V-FISH', options: [], linked: [] }, line_cost_minor: 90_000, cost_status: 'costed' }],
    });
    ok(await post(k.hub, k.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [w.order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
    await nextDay(k);
    applyInventory();
    await setWeight(k, w.line, 1_500);
    const { closes } = await closeBill(k, { order_id: w.order_id });
    expect(costedOf(closes[0]!)).toEqual([]);
    expect(costRow(w.line)).toMatchObject({ quantity: 1_000, line_cost_minor: 90_000, trigger: 'day_close' });
  });
});

// =========================================================================================== read 1's remake / deal columns

describe('[08c §6.1 read 1, C6] remake and deal columns pinned (read 1 run directly, then the close)', () => {
  /** Read 1 as the appender runs it, before the close (recost flag on: the day is open). */
  const read1 = (order_ids: string[]) =>
    db().prepare(BILL_CLOSE_READ).all({ order_ids: JSON.stringify(order_ids), branch_id: kit!.hub.deps.config.provisioned!.branch_id, recost: 1 }) as Array<Record<string, unknown>>;
  const rowOf = (rows: Array<Record<string, unknown>>, id: string) => rows.find((r) => r['order_item_id'] === id)!;
  const lineOf = (r: Reply, id: string) => costedOf(r).flatMap((e) => OrderCostedPayload.parse(e.payload).lines).find((l) => l.order_item_id === id)!;

  it('[08c #16 read half, C6 m-1, M-1] a remake of a remake of a weighed karahi: the first original\'s grams (1 250 g) through the bounded walk; costed', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'RR', grams: 1_250 });
    const r1 = await returnedLine(k, 'remake', { served: { order_id: w.order_id, line: w.line } });
    const r2 = await returnedLine(k, 'remake', { served: { order_id: w.order_id, line: r1.returned } });
    const rows = read1([w.order_id]);
    for (const id of [r1.returned, r2.returned]) {
      expect(rowOf(rows, id)).toMatchObject({ is_remake: 1, quantity: null, orig_item_id: FX.gram, orig_sale_unit: 'g', orig_quantity: 1_250, orig_line_kind: 'item', orig_parent_deal_quantity: null, orig_linked_json: '[]' });
    }
    const { closes } = await closeBill(k, { order_id: w.order_id });
    for (const id of [w.line, r1.returned, r2.returned]) {
      expect(lineOf(closes[0]!, id)).toMatchObject({ quantity: 1_250, line_cost_minor: 112_500, cost_status: 'costed', recipe_version_ids: { item: 'V-FISH', options: [], linked: [] } });
    }
    expect(lineOf(closes[0]!, r2.returned).return_of).toBe(r1.returned);
  });

  it('[08c #16 read half, C6 M-2] karahi ×2 with a station-less linked raita: the child line\'s own quantity 2 → linked[0].quantity 2; the remake costs 2 karahis + 2 raitas', async () => {
    const k = await startCosted();
    const { order_id } = appendOrder(k.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'LK_K', item_id: FX.piece, quantity: 2 },
        { order_item_id: 'LK_R', option_id: FX.option, parent_order_item_id: 'LK_K', item: { station_id: null } },
      ],
    });
    expect(db().prepare('SELECT quantity, station_id FROM order_lines WHERE order_item_id = ?').get('LK_R')).toEqual({ quantity: 2, station_id: null });
    const r = await returnedLine(k, 'remake', { served: { order_id, line: 'LK_K' } });
    expect(rowOf(read1([order_id]), r.returned)).toMatchObject({ is_remake: 1, orig_item_id: FX.piece, orig_quantity: 2, orig_linked_json: JSON.stringify([{ item_id: FX.optionItem, quantity: 2 }]) });
    const { closes } = await closeBill(k, { order_id });
    expect(lineOf(closes[0]!, r.returned)).toMatchObject({
      quantity: 2,
      recipe_version_ids: { item: 'V-KAR', options: [], linked: [{ item_id: FX.optionItem, recipe_version_id: 'V-RAITA', quantity: 2 }] },
      line_cost_minor: 2 * 30_000 + 2 * 2_000,
      cost_status: 'costed',
    });
  });

  it('[08c #10 / #16 read half, C6 t-3] deal ×2 with a g part: parent_deal_quantity 2 on the parts; a remake of the g part → orig_parent_deal_quantity 2, costed like the part', async () => {
    const k = await startCosted();
    const d = dealX2GramPart(k, { prefix: 'DQ' });
    const r = await returnedLine(k, 'remake', { served: { order_id: d.order_id, line: d.gramPart } });
    const rows = read1([d.order_id]);
    expect(rowOf(rows, d.gramPart)).toMatchObject({ line_kind: 'deal_part', quantity: 500, parent_deal_quantity: 2 });
    expect(rowOf(rows, d.naanPart)).toMatchObject({ parent_deal_quantity: 2 });
    expect(rowOf(rows, d.deal)).toMatchObject({ line_kind: 'deal', parent_deal_quantity: null });
    expect(rowOf(rows, r.returned)).toMatchObject({ is_remake: 1, orig_item_id: KX.karahiG, orig_sale_unit: 'g', orig_quantity: 500, orig_line_kind: 'deal_part', orig_parent_deal_quantity: 2 });
    const part = expectedMinor({ kind: 'item', item_id: KX.karahiG, sale_unit: 'g', quantity: 500n, deal_qty: 2n, options: [] });
    expect(part).toBe(45_000);
    const { closes } = await closeBill(k, { order_id: d.order_id });
    expect(lineOf(closes[0]!, d.gramPart)).toMatchObject({ quantity: 500, line_cost_minor: part, cost_status: 'costed' });
    expect(lineOf(closes[0]!, r.returned)).toMatchObject({ return_of: d.gramPart, quantity: 500, line_cost_minor: part, cost_status: 'costed', recipe_version_ids: { item: 'V-KARG', options: [], linked: [] } });
    expect(lineOf(closes[0]!, d.deal)).toMatchObject({ line_kind: 'deal', recipe_version_ids: { item: null, options: [], linked: [] } });
  });

  it('[08c #24, C19] read 1 has no table scan: every order_lines / events / sale_line_costs access is an index search (EXPLAIN QUERY PLAN)', async () => {
    const k = await startCosted();
    const w = await weighedGramLine(k, { prefix: 'QP' });
    await returnedLine(k, 'remake', { served: { order_id: w.order_id, line: w.line } });
    const plan = db().prepare(`EXPLAIN QUERY PLAN ${BILL_CLOSE_READ}`).all({ order_ids: JSON.stringify([w.order_id]), branch_id: k.hub.deps.config.provisioned!.branch_id, recost: 1 }) as Array<{ detail: string }>;
    const details = plan.map((p) => p.detail);
    // aliases of real tables in read 1: l, c, o, r, PD, O, OPD (order_lines / sale_line_costs / events) and the opens' events
    const scans = details.filter((d) => /^SCAN (l|c|o|r|PD|O|OPD|events|order_lines|sale_line_costs)\b/.test(d));
    expect(scans).toEqual([]);
    expect(details.some((d) => /^SEARCH c USING INDEX order_lines_order/.test(d))).toBe(true);
  });
});

// ================================================================================================= #24 close half

describe('[08c #24; 05 Q-2] CloseSplit statements with the appender (meterCommand: handler and folds apart)', () => {
  // The kit's dine-in close (no printer routed, no receipt job) is 05's count without the print statements: 9 at an
  // earlier split and 10 at the last one with no appender. The 05 pinned test (receipt printed) moves 13 → 14 (Q-2).
  // ⚠️ 05 v1.0.97 B-1 (pin): every close + 1, nextInvoiceNumber's floor read: 9 → 10, 10 → 11, with the appender 11 → 12.
  it('[08c #24] last split: 05\'s handler count + 1 read (10 → 11); an earlier split unchanged (9), no fold added; folds + 2 per OrderCosted (its event row + its sale_cost fold)', async () => {
    const k = await startCosted();
    const meter = meterCommand(k.hub, 'close-split');
    const closes: Array<{ handler: number; folds: number }> = [];
    const def = commandRegistry(k.hub.app).byPath('close-split')!;
    const metered = def.handle;
    def.handle = (ctx, payload, cmd) => {
      try {
        return metered.call(def, ctx, payload, cmd);
      } finally {
        closes.push({ handler: meter.handler!, folds: meter.folds! });
      }
    };
    const splitBill = async (prefix: string, table_id: string) => {
      closes.length = 0;
      await dineInBill(k, { prefix, lines: 2, splits: 2, table_id });
      const [earlier, last] = closes;
      return { earlier: earlier!, last: last! };
    };
    const twoOrders = async (prefix: string, table_id: string) => {
      closes.length = 0;
      await seatingTwoOrders(k, { prefix, table_id });
      return closes[0]!;
    };

    const withHook = await splitBill('M1', VX.tables.T5);
    const withHook2 = await twoOrders('M2', VX.tables.T6);
    // reference: the same bill shapes with no appender registered
    resetBillCloseAppenders();
    const without = await splitBill('M3', VX.tables.T7);
    const without2 = await twoOrders('M4', VX.tables.T4);
    registerBillCloseAppender(costOnBillClose);

    expect({ with: withHook.earlier, without: without.earlier }).toEqual({ with: { handler: 10, folds: without.earlier.folds }, without: { handler: 10, folds: without.earlier.folds } });
    expect({ last: withHook.last.handler, reference: without.last.handler }).toEqual({ last: 12, reference: 11 });
    expect({ last: withHook2.handler, reference: without2.handler }).toEqual({ last: 12, reference: 11 });
    // folds: per OrderCosted its event row and its sale_cost fold (one statement for all its lines)
    expect(withHook.last.folds - without.last.folds).toBe(2); // 1 order
    expect(withHook2.folds - without2.folds).toBe(4); // 2 orders
  });

  it('[08c #24] the read is one statement whatever the bill: 1 line and 40 lines', async () => {
    const k = await startCosted();
    const meter = meterCommand(k.hub, 'close-split');
    const counts: number[] = [];
    for (const [n, table_id] of [[1, VX.tables.T5], [40, VX.tables.T6]] as const) {
      await dineInBill(k, { prefix: `L${n}`, lines: n, table_id });
      counts.push(meter.handler!);
    }
    expect(counts).toEqual([12, 12]); // ⚠️ 05 v1.0.97 B-1 (pin): + the floor read (was 11)
  });
});

// ======================================================================================================= #28 bill half

describe('[08c C2a] a costing failure never refuses the close', () => {
  it('[08c #28] the appender throws inside → CloseSplit 200, bill closed, no OrderCosted, sale_cost.failed logged with ids', async () => {
    const k = await startCosted();
    fault.mode = 'throw';
    const b = await dineInBill(k, { prefix: 'F1', lines: 1 });
    expect(typesOf(b.closes[0]!)).toContain('OrdersBilled');
    expect(costedOf(b.closes[0]!)).toEqual([]);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(b.bill_id)).toBe('closed');
    expect(costRow('F1_N1')).toBeUndefined();
    expect(failedLogs()).toEqual([expect.objectContaining({ level: 50, trigger: 'bill_close', bill_id: b.bill_id, code: 'Error' })]);
  });

  it('[08c #28] a draft that fails OrderCostedPayload → CloseSplit 200, that order not costed, sale_cost.failed', async () => {
    const k = await startCosted();
    applyInventory({ configVersion: 1.5 }); // not an int: every draft fails the schema
    const b = await dineInBill(k, { prefix: 'F2', lines: 1 });
    expect(typesOf(b.closes[0]!)).toContain('OrdersBilled');
    expect(costedOf(b.closes[0]!)).toEqual([]);
    expect(failedLogs()).toEqual([expect.objectContaining({ trigger: 'bill_close', bill_id: b.bill_id, code: 'payload_invalid', order_id: b.order_id })]);
  });

  it('[08c #28, C2a run 2 N-1] an error that ended the transaction → rethrown: CloseSplit fails, no invoice and no command row committed; the retry issues exactly one invoice', async () => {
    const k = await startCosted();
    const { order_id } = appendOrder(k.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'F3_N', item_id: FX.naan }] });
    const res = await k.hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${k.cashier.token}`, 'x-session-token': k.cashier.sessionToken } });
    const total = (res.json() as { data: BillView }).data.splits[0]!.totals.as_paid.total_minor;
    const bill_ref = { order_id };
    ok(await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total }), 'AddPayment');
    const written = () => ({
      invoices: db().prepare('SELECT COUNT(*) FROM invoices').pluck().get(),
      commands: db().prepare(`SELECT COUNT(*) FROM processed_commands WHERE command_type = 'CloseSplit'`).pluck().get(),
      billed: countEvents('OrdersBilled'),
      costed: countEvents('OrderCosted'),
    });
    const before = written();
    // the read throws after a ROLLBACK (the transaction is gone, as after SQLITE_FULL / IOERR), as C2a words it
    const real = db().prepare.bind(db());
    let injected = 0;
    db().prepare = ((sql: string) => {
      const stmt = real(sql);
      if (sql !== BILL_CLOSE_READ) return stmt;
      const run = stmt.all.bind(stmt);
      stmt.all = ((...args: unknown[]) => {
        if (injected > 0) return run(...(args as []));
        injected += 1;
        db().exec('ROLLBACK');
        throw Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' });
      }) as typeof stmt.all;
      return stmt;
    }) as ReturnType<typeof db>['prepare'];
    const failed = await post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total });
    expect(injected).toBe(1);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(written()).toEqual(before);
    expect(failedLogs()).toEqual([]); // rethrown, not swallowed
    // the close failed on the SQLITE_FULL error itself, not on a later write in autocommit
    expect(k.hub.logs()).toContain('database or disk is full');
    expect(k.hub.logs()).not.toContain('requires a transaction');
    const retry = ok(await post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total }), 'retry');
    expect(costedOf(retry)).toHaveLength(1);
    expect(written()).toEqual({ invoices: (before.invoices as number) + 1, commands: (before.commands as number) + 1, billed: before.billed + 1, costed: before.costed + 1 });
  });
});
