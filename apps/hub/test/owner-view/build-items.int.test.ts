// 07 v0.9.2 §3.3 (R3, C-16), §7.1 reads 5–8, owner G-5; test T2: the owner doc's `items` are exactly the Food cost
// page's rows for the same day (08 `foodCostDay`), a deal included (its header row once, its parts never a row of their
// own: C1, m12), an option child keyed apart from its item, a returned line, a comp and a void. The day runs on the 08
// P0.4 kit (real orders, bills and day close); cost rows from `OrderCosted` events as the Food cost tests write them.
import type { BranchConfig, OrderCostedPayload } from '@pos/events';
import { GUEST_ACTOR_ID, type OwnerItem } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { foodCostDay, type FoodCostDay } from '../../src/inventory/queries/food-cost';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, STAFF } from '../billing/fixtures';
import { append } from '../voids/fixtures';
import { closeBill, closeBusinessDay, dealX2GramPart, karahiWithStationlessOption, returnedLine, startKit, type Kit } from '../inventory/fixtures/bills';
import { writeOrderCosted } from '../inventory/fixtures/order-costed';
import { build, sessionId } from './fixtures';

let kit: Kit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

type Line = OrderCostedPayload['lines'][number];

/** The C§6.7 cost line of an order line as it stands: costed at 100 per unit (a deal header carries no recipe). */
function costLine(order_item_id: string, business_day_id: string, status: Line['cost_status'] = 'costed'): Line {
  const r = kit!.hub.deps.db
    .prepare('SELECT line_kind, parent_order_item_id, item_id, deal_id, sale_unit, units, return_of, added_seq, quantity FROM order_lines WHERE order_item_id = ?')
    .get(order_item_id) as Omit<Line, 'order_item_id' | 'business_day_id' | 'recipe_version_ids' | 'line_cost_minor' | 'cost_status'>;
  return { order_item_id, ...r, business_day_id, recipe_version_ids: { item: null, options: [], linked: [] }, line_cost_minor: status === 'no_recipe' ? 0 : 100 * r.units, cost_status: status };
}

function costAll(order_id: string, business_day_id: string, statusOf: (order_item_id: string) => Line['cost_status'] = () => 'costed'): void {
  const ids = kit!.hub.deps.db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ? ORDER BY added_seq, order_item_id').pluck().all(order_id) as string[];
  writeOrderCosted(kit!.hub, { order_id, trigger: 'bill_close', bill_id: null, cost_basis: 'menu', config_version: branchConfig()?.config_version ?? null, snapshot_hash: 'c'.repeat(64), lines: ids.map((id) => costLine(id, business_day_id, statusOf(id))) });
}

/** G-5: Food cost's row as the doc carries it: sales = revenue (a decimal string there), an uncosted row's units counted apart. */
function asOwnerItem(row: FoodCostDay['items'][number], config: BranchConfig): OwnerItem {
  const cost = row.cost_minor === null ? { cost_minor: 0, uncosted_units: row.units_sold } : { cost_minor: row.cost_minor, uncosted_units: 0 };
  const figures = { units: row.units_sold, sales_minor: Number(row.revenue_minor), ...cost };
  if ('deal_id' in row) return { deal_id: row.deal_id, line_kind: 'deal', category_id: null, ...figures, status: row.status };
  const category_id = config.items.find((i) => i.item_id === row.item_id)?.category_id ?? null;
  const weighed = config.items.find((i) => i.item_id === row.item_id)?.requires_weighing === true ? { weighed: true as const } : {};
  return { item_id: row.item_id, line_kind: row.line_kind as 'item' | 'option_child', category_id, ...figures, status: row.status, ...weighed };
}

describe('07 owner build: items from Food cost reads 1–4 (§3.3, §7.1 reads 5–8; G-5; T2)', () => {
  it('T2: items = the Food cost page rows of the same closed day, a deal included', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const deal = dealX2GramPart(kit);
    const opt = karahiWithStationlessOption(kit);
    const ret = await returnedLine(kit, 'remake');
    const plain = appendOrder(kit.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'PL_N', item_id: FX.naan, quantity: 3 },
        { order_item_id: 'PL_K', item_id: FX.piece, quantity: 2 },
      ],
    }).order_id;
    append(kit.hub, [{ stream_type: 'order', stream_id: plain, event_type: 'ItemVoided', payload: { order_item_id: 'PL_K', units: 1, disposition: 'wastage' } }], { actor: STAFF.manager });
    append(
      kit.hub,
      [{ stream_type: 'order', stream_id: plain, event_type: 'LineComped', payload: { order_item_id: 'PL_N', units: 1, value_minor: 0, reason_code: 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null } }],
      { actor: STAFF.manager },
    );
    costAll(plain, day); // first wins (08 C4): before the bill close writes its own
    costAll(deal.order_id, day);
    for (const o of [deal.order_id, opt.order_id, ret.order_id, plain]) await closeBill(kit, { order_id: o });
    expect((await closeBusinessDay(kit)).status).toBe(200);
    kit.hub.deps.db.prepare('DELETE FROM sale_line_costs WHERE order_item_id = ?').run(opt.child); // no cost row (08 C2a): an uncosted row (after the day close, which costs what is left)

    const config = branchConfig()!;
    const page = foodCostDay(kit.hub.deps.db, config, day);
    expect(page.items.some((r) => 'deal_id' in r)).toBe(true); // the day has a deal row
    expect(page.items.some((r) => r.line_kind === 'option_child')).toBe(true);
    expect(page.items.some((r) => r.cost_minor === null)).toBe(true); // an uncosted row
    expect(page.items.some((r) => (r.cost_minor ?? 0) > 0)).toBe(true); // and a costed one

    const { doc } = await build(kit.hub, day);
    expect(doc.sums.items).toEqual(page.items.map((r) => asOwnerItem(r, config)));
    // C1, m12: a deal's parts are never rows of their own; its header is one row
    expect(doc.sums.items.filter((r) => 'deal_id' in r)).toHaveLength(1);
    expect(doc.sums.items.some((r) => 'item_id' in r && (r.item_id === FX.naan || r.item_id === FX.piece) && r.units === 0)).toBe(false);
    // Q07-1: the page's own coverage and its revenue (the merge weight); every bill closed → nothing on open bills (Q07-9)
    expect(page.totals.coverage_bp).toBeLessThan(10_000); // the uncosted option child
    expect(doc.sums.items_meta).toEqual({ coverage_bp: page.totals.coverage_bp, revenue_minor: Number(page.totals.revenue_minor), open_units: 0 });
  });

  it('[Q07-9] an open day: Food cost counts the units on open bills too, as the doc does; items_meta.open_units names them', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const charged = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'CH_N', item_id: FX.naan, quantity: 2 }] }).order_id;
    appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'OP_N', item_id: FX.naan, quantity: 3 }, { order_item_id: 'OP_P', item_id: FX.piece, quantity: 1 }] });
    await closeBill(kit, { order_id: charged });
    const config = branchConfig()!;
    const page = foodCostDay(kit.hub.deps.db, config, day);
    const naan = page.items.find((r) => 'item_id' in r && r.item_id === FX.naan)!;
    expect(naan.units_sold).toBe(5); // the Food cost page: 2 charged + 3 on the open bill
    const { doc } = await build(kit.hub, day);
    expect(doc.meta.closed).toBe(false);
    expect(doc.sums.items).toEqual(page.items.map((r) => asOwnerItem(r, config)));
    expect(doc.sums.items_meta?.open_units).toBe(4); // 3 naan + 1 piece, no invoice line yet
    expect(doc.sums.items_meta?.coverage_bp).toBe(page.totals.coverage_bp);
  });

  it('[07 v0.9.5 §19, Q07-23] a weighed item row says weighed: true (the screen shows orders); others carry no flag', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const o = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'W_N', item_id: FX.naan, quantity: 2 }, { order_item_id: 'W_P', item_id: FX.piece, quantity: 1 }] }).order_id;
    await closeBill(kit, { order_id: o });
    const entry = currentConfigEntry()!;
    const config = entry.config;
    swapBranchConfig({ ...entry, config: { ...config, items: config.items.map((it) => (it.item_id === FX.naan ? { ...it, requires_weighing: true } : it)) } });
    const { doc } = await build(kit.hub, day);
    const row = (id: string) => doc.sums.items.find((r) => 'item_id' in r && r.item_id === id) as Record<string, unknown>;
    expect(row(FX.naan).weighed).toBe(true);
    expect('weighed' in row(FX.piece)).toBe(false);
  });

  it('[07 v0.9.6 §20 Q07-1] each item row carries Food cost\'s own status: QA 13 Dec (a "No recipe · Menu cost Rs 0" item, a Partial one; costed rows in T2) and 8 Dec (a deal whose parts have no recipe)', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const deal = dealX2GramPart(kit);
    const o = appendOrder(kit.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'Q_DAAL', item_id: FX.naan, quantity: 2 }, // no recipe, menu cost Rs 0 (Daal Mash, Seekh Kabab …)
        { order_item_id: 'Q_KAR', item_id: FX.piece, quantity: 1 }, // partial (Karahi, Naan, Mutton Karahi)
      ],
    }).order_id;
    costAll(o, day, (id) => (id === 'Q_DAAL' ? 'no_recipe' : 'partial'));
    costAll(deal.order_id, day, (id) => (id === deal.deal ? 'costed' : 'no_recipe')); // the Family deal: its parts have no recipe
    for (const id of [o, deal.order_id]) await closeBill(kit, { order_id: id });
    expect((await closeBusinessDay(kit)).status).toBe(200);
    const config = branchConfig()!;
    const page = foodCostDay(kit.hub.deps.db, config, day);
    const { doc } = await build(kit.hub, day);
    expect(doc.sums.items).toEqual(page.items.map((r) => asOwnerItem(r, config)));
    const statusOf = (rows: Array<Record<string, unknown>>, key: string, id: string) => rows.find((r) => r[key] === id)?.status;
    expect(statusOf(doc.sums.items as unknown as Array<Record<string, unknown>>, 'item_id', FX.naan)).toBe('no_recipe');
    expect(statusOf(doc.sums.items as unknown as Array<Record<string, unknown>>, 'item_id', FX.piece)).toBe('partial');
    expect(statusOf(doc.sums.items as unknown as Array<Record<string, unknown>>, 'deal_id', page.items.find((r) => 'deal_id' in r)!.deal_id)).toBe('no_recipe');
    // the page itself says so (no recipe → cost 0, a margin of 100 % if the owner view trusted it)
    expect(page.items.find((r) => 'item_id' in r && r.item_id === FX.naan)).toMatchObject({ cost_minor: 0, status: 'no_recipe' });
  });

  it('a session with no orders has no item rows', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    expect((await closeBusinessDay(kit)).status).toBe(200);
    const { doc } = await build(kit.hub, day);
    expect(doc.sums.items).toEqual([]);
    expect(doc.sums.items_meta).toEqual({ coverage_bp: 10_000, revenue_minor: 0, open_units: 0 });
  });

  it("02q X-10a: the rounds from the guests' phones and what they sold for; a day without them says nothing", async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const order = (placed_by: string, id: string, quantity: number) => appendOrder(kit!.hub, { order_type: 'takeaway', placed_by, lines: [{ order_item_id: id, item_id: FX.naan, quantity }] }).order_id;
    const staff = order(STAFF.orderTaker, 'S_N', 5);
    await closeBill(kit, { order_id: staff });
    expect((await build(kit.hub, day)).doc.sums.qr).toBeUndefined();
    const guests = [order(GUEST_ACTOR_ID, 'G_1', 3), order(GUEST_ACTOR_ID, 'G_2', 2)];
    for (const order_id of guests) await closeBill(kit, { order_id });
    const { qr, items } = (await build(kit.hub, day)).doc.sums;
    // half of the ten naan came from phones
    expect(qr).toEqual({ rounds: 2, sales_minor: items[0]!.sales_minor / 2 });
    expect(qr!.sales_minor).toBeGreaterThan(0);
  });

  it('02q X-10, G-4: what the phones offered beside a dish: how often it stood there, what was taken and stayed, in units and rupees', async () => {
    kit = await startKit();
    const day = sessionId(kit.hub);
    const order_id = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: GUEST_ACTOR_ID, lines: [{ order_item_id: 'G_1', item_id: FX.naan, quantity: 3 }, { order_item_id: 'G_2', item_id: FX.naan, quantity: 1 }] }).order_id;
    kit.hub.deps.writer.run(({ db }) => {
      db.prepare("UPDATE order_lines SET suggested_from = 'KARAHI' WHERE order_item_id = 'G_1'").run();
      const date = db.prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(order_id);
      for (const [from, item, n] of [['KARAHI', FX.naan, 40], ['KARAHI', 'RAITA', 7]]) db.prepare('INSERT INTO qr_suggestion_shown VALUES (?, ?, ?, ?)').run(date, from, item, n);
      db.prepare("INSERT INTO qr_suggestion_shown VALUES ('2001-01-01', 'KARAHI', 'RAITA', 99)").run();
    });
    await closeBill(kit, { order_id });
    const { qr } = (await build(kit.hub, day)).doc.sums;
    expect(qr!.suggestions).toEqual([{ from_item_id: 'KARAHI', item_id: FX.naan, shown: 40, units: 3, sales_minor: (qr!.sales_minor * 3) / 4 }, { from_item_id: 'KARAHI', item_id: 'RAITA', shown: 7, units: 0, sales_minor: 0 }]);
  });
});
