// 08 v1.4 Part C §6.4, C12 – C19; C§11 task 9 (08c plan q1): `theoreticalUsage` (apps/hub/src/inventory/usage.ts).
// Real orders and bills through the P0.4 kit; the cost rows come from `OrderCosted` events written by the kit's writer
// (the appenders are b1 / b2), folded by k1's `sale_cost` projection. The CostInputs are the memo of the applied
// config (C8), here the kit menu + a small `inventory` key. EVERY call is metered: exactly 3 statements (C19, §6.4).
// Tests 17 – 21, 39; the usage halves of 16, 23, 24.
import type { Fraction } from '@pos/domain';
import type { BranchConfig, OrderCostedPayload, SnapshotBilling } from '@pos/events';
import { rateBpRates, SnapshotBillingSchema } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { BillView } from '../../src/billing/queries/bill';
import { resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { hubBilling } from '../../src/billing/defaults';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { lineCoverage, readDayLines, theoreticalUsage, type TheoreticalUsage } from '../../src/inventory/usage';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, appendOrder, dealX2, FX, post, STAFF, VX } from '../billing/fixtures';
import { withModeTaxRates } from '../orders/fixtures';
import { append, openDay } from '../voids/fixtures';
import { closeBill, closeBusinessDay, KIT_STOCK, kitMenu, KX, nextDay, returnedLine, seatingTwoOrders, startKit, weighedGramLine, type Kit } from './fixtures/bills';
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

// ------------------------------------------------------------------------------------------------ inventory key

const SPICY = 'O_SPICY'; // a synthetic plain option (on ItemAdded.options): 5 g chili per unit
const PAYE_PLATE = VX.slow; // stands in for a paye plate: its recipe draws 1 piece of PAYE_COOKED

/** Recipe version ids recorded per menu item / plain option (what b1 / b2 would record from the applied config). */
const RV: Record<string, string> = { [FX.naan]: 'V-NAAN', [FX.piece]: 'V-KAR', [FX.optionItem]: 'V-RAITA', [FX.gram]: 'V-FISH', [KX.karahiG]: 'V-KG', [PAYE_PLATE]: 'V-PAYE' };
const OV: Record<string, string> = { [SPICY]: 'V-SPICY' };

const stock = (id: string, kind = 'ingredient', stock_unit = 'g') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item: false });
const rline = (id: string, qty: number, qty_basis = 'AP', stock_unit = 'g') => ({ stock_item_id: id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit, qty_basis });
const version = (id: string, owner_type: string, owner_id: string, lines: unknown[], extra: Record<string, unknown> = {}) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type,
  owner_id,
  basis: 'per_unit',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: null,
  batch_stock_unit: null,
  misc_allowance_bp: 0,
  published_at: 1_700_000_000_000,
  lines,
  ...extra,
});

/**
 * naan: 100 g flour · karahi (piece): 200 g beef EP (yield 80 % → 250 g AP) · raita: 100 g yogurt · fish (g):
 * per_measure 1 000 g = 1 000 g fish · karahi (g): per_measure 1 000 g = 600 g beef AP · spicy (plain option): 5 g
 * chili · paye plate: 1 piece PAYE_COOKED, a prepared item whose batch of 10 = 2 000 g paye + 300 g ghee (R-b).
 * `beefYield: false` = beef's yield archived (test 23, P-5).
 */
function inventory(o: { beefYield?: boolean } = {}): unknown {
  return {
    items: [stock('flour'), stock('beef'), stock('yogurt'), stock('fish'), stock('chili'), stock('paye'), stock('ghee'), stock('PAYE_COOKED', 'prepared', 'piece')],
    units: [],
    prices: [],
    yields: o.beefYield === false ? [] : [{ stock_item_id: 'beef', yield_bp: 8_000 }],
    recipes: [
      version('V-NAAN', 'menu_item', FX.naan, [rline('flour', 100)]),
      version('V-KAR', 'menu_item', FX.piece, [rline('beef', 200, 'EP')]),
      version('V-RAITA', 'menu_item', FX.optionItem, [rline('yogurt', 100)]),
      version('V-FISH', 'menu_item', FX.gram, [rline('fish', 1_000)], { basis: 'per_measure', base_qty: 1_000, measure_unit: 'g' }),
      version('V-KG', 'menu_item', KX.karahiG, [rline('beef', 600)], { basis: 'per_measure', base_qty: 1_000, measure_unit: 'g' }),
      version('V-SPICY', 'modifier_option', SPICY, [rline('chili', 5)]),
      version('V-PAYE', 'menu_item', PAYE_PLATE, [rline('PAYE_COOKED', 1, 'AP', 'piece')]),
      version('V-PC', 'stock_item', 'PAYE_COOKED', [rline('paye', 2_000), rline('ghee', 300)], { basis: 'per_batch', batch_yield_qty: '10', batch_stock_unit: 'piece' }),
    ],
  };
}

/** The applied config with an `inventory` key (the memo builds the CostInputs from it, C8). */
function useInventory(inv: unknown = inventory(), base: BranchConfig = branchConfig()!): void {
  swapBranchConfig({ config: { ...base, inventory: inv } as BranchConfig, snapshotHash: 'c'.repeat(64), configVersion: base.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}

// ------------------------------------------------------------------------------------------------ cost rows

type Line = OrderCostedPayload['lines'][number];
type Over = Partial<Pick<Line, 'quantity' | 'line_cost_minor' | 'cost_status' | 'recipe_version_ids'>>;

const dayIds = () => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq`).pluck().all() as string[];
const today = () => dayIds().at(-1)!;
const placingDay = (added_seq: number) =>
  db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' AND seq < ? ORDER BY seq DESC LIMIT 1`).pluck().get(added_seq) as string;

/** The C§6.7 line of an order line as it stands, with the recipe ids of RV / OV (what b1 would cost), `over` last. */
function lineOf(order_item_id: string, over: Over = {}): Line {
  const r = db()
    .prepare('SELECT line_kind, parent_order_item_id, item_id, deal_id, sale_unit, units, return_of, added_seq, quantity, option_refs_json FROM order_lines WHERE order_item_id = ?')
    .get(order_item_id) as Omit<Line, 'order_item_id' | 'business_day_id' | 'recipe_version_ids' | 'line_cost_minor' | 'cost_status'> & { option_refs_json: string | null };
  const refs = r.option_refs_json === null ? [] : (JSON.parse(r.option_refs_json) as Array<{ option_id: string; quantity: number }>);
  const { option_refs_json: _r, ...rest } = r;
  void _r;
  const deal = r.line_kind === 'deal';
  return {
    order_item_id,
    ...rest,
    business_day_id: placingDay(r.added_seq),
    recipe_version_ids: deal
      ? { item: null, options: [], linked: [] }
      : { item: (r.item_id === null ? null : RV[r.item_id]) ?? null, options: refs.map((o) => ({ option_id: o.option_id, recipe_version_id: OV[o.option_id] ?? null, quantity: o.quantity })), linked: [] },
    line_cost_minor: 100,
    cost_status: 'costed',
    ...over,
  };
}

/** One OrderCosted for `ids` of `order_id` (default trigger bill_close), folded into sale_line_costs. */
function cost(order_id: string, ids: string[], over: Record<string, Over> = {}): void {
  writeOrderCosted(kit!.hub, {
    order_id,
    trigger: 'bill_close',
    bill_id: null,
    cost_basis: 'menu',
    config_version: branchConfig()?.config_version ?? null,
    snapshot_hash: 'c'.repeat(64),
    lines: ids.map((id) => lineOf(id, over[id])),
  });
}

/** Every line of the order (fix lines excluded), costed with RV / OV. */
function costAll(order_id: string, over: Record<string, Over> = {}): void {
  const ids = db()
    .prepare(
      `SELECT l.order_item_id FROM order_lines l WHERE l.order_id = ? AND (l.return_of IS NULL OR EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'order'
         AND e.stream_id = l.order_id AND e.event_type = 'ItemReturned' AND json_extract(e.payload, '$.replacement_order_item_id') = l.order_item_id))
       ORDER BY l.added_seq, l.order_item_id`,
    )
    .pluck()
    .all(order_id) as string[];
  cost(order_id, ids, over);
}

// ------------------------------------------------------------------------------------------------ the call

/** theoreticalUsage of `day` (default: today), with the inventory applied; asserts the 3 statements (C19). */
function usage(day: string = today(), counts: Record<string, number> = {}): TheoreticalUsage {
  if ((branchConfig() as { inventory?: unknown } | null)?.inventory === undefined) useInventory();
  const { result, statements } = meterRead(db(), () => theoreticalUsage(db(), { business_day_id: day, count_seq_by_item: new Map(Object.entries(counts)) }));
  expect(statements, '§6.4 / C19: exactly 3 statements').toBe(3);
  return result;
}

/** A fraction as a number when whole, else "num/den" (reduced). */
const fr = (f: Fraction | undefined): number | string => {
  if (f === undefined) return 0;
  const g = gcd(f.num, f.den);
  const n = f.num / g;
  const d = f.den / g;
  return d === 1n ? Number(n) : `${n}/${d}`;
};
function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x === 0n ? 1n : x;
}
/** One item's five figures and status as plain values. */
const item = (u: TheoreticalUsage, id: string) => {
  const i = u.items.get(id);
  if (i === undefined) return undefined;
  return { sold: fr(i.sold), comp: fr(i.comp), void_waste: fr(i.void_waste), staff_meal: fr(i.staff_meal), sold_after_count: fr(i.sold_after_count), status: i.status };
};
const figures = (sold: number, comp = 0, void_waste = 0, staff_meal = 0, sold_after_count = 0, status: 'costed' | 'partial' = 'costed') => ({ sold, comp, void_waste, staff_meal, sold_after_count, status });

// ------------------------------------------------------------------------------------------------ bills and events

const takeaway = (lines: Parameters<typeof appendOrder>[1]['lines']) => appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines }).order_id;
const voidLine = (order_id: string, order_item_id: string, units: number, disposition: string | null) =>
  append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemVoided', payload: { order_item_id, units, ...(disposition === null ? {} : { disposition }) } }], { actor: STAFF.manager });
const compLine = (order_id: string, order_item_id: string, units: number, comp_category?: string) =>
  append(
    kit!.hub,
    [
      {
        stream_type: 'order',
        stream_id: order_id,
        event_type: 'LineComped',
        payload: { order_item_id, units, value_minor: 0, reason_code: 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null, ...(comp_category === undefined ? {} : { comp_category }) },
      },
    ],
    { actor: STAFF.manager },
  );
const spicy = (quantity: number) => ({ options: [{ option_id: SPICY, modifier_group_id: 'M_PLAIN', name: 'Spicy', price_minor: 0, quantity, charge_minor: 0 }] });

/** The ex-tax net of every invoice of `bill_ids` from the invoice ROWS (subtotal − discount − inclusive line tax), + sale − credit. */
function invoiceRowsNet(bill_ids: string[]): number {
  const rows = db()
    .prepare(`SELECT series, prices_include_tax, subtotal_minor, discount_minor, tax_minor, doc_json FROM invoices WHERE bill_id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(bill_ids)) as Array<{ series: string; prices_include_tax: number; subtotal_minor: number; discount_minor: number; tax_minor: number; doc_json: string }>;
  let total = 0;
  for (const r of rows) {
    const sc = (JSON.parse(r.doc_json) as { service_charge: { taxes: Array<{ tax_minor: number }> } | null }).service_charge;
    const scTax = sc === null ? 0 : sc.taxes.reduce((s, t) => s + t.tax_minor, 0);
    const net = r.subtotal_minor - r.discount_minor - (r.prices_include_tax === 1 ? r.tax_minor - scTax : 0);
    total += r.series === 'sale' ? net : -net;
  }
  return total;
}
const billOf = (order_id: string) => db().prepare('SELECT bill_id FROM bill_orders WHERE order_id = ?').pluck().get(order_id) as string;

/** Tax on (16 % cash, 5 % card on 'tc-food' for naan / karahi), service charge `sc_bp`, inclusive or exclusive prices. */
function taxed(o: { inclusive: boolean; sc_bp?: number }): BranchConfig {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const billing: SnapshotBilling = SnapshotBillingSchema.parse({
    ...pk.settings,
    service_charge_bp: o.sc_bp ?? 0,
    service_charge_on: (o.sc_bp ?? 0) > 0,
    service_charge_scope: 'every_bill',
    payment_modes: [...pk.settings.payment_modes, { mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: false, is_active: true, sort_order: 1, authority_codes: [] }],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, prices_include_tax: o.inclusive, rounding_step_minor: null })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  });
  const menu = kitMenu();
  return withModeTaxRates({
    ...menu,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: menu.items.map((i) => (i.item_id === FX.naan || i.item_id === FX.piece ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing,
  });
}

/** A hub whose day is opened with `menu` (taxed or not) and the inventory applied. */
async function start(menu?: BranchConfig): Promise<Kit> {
  kit = await startKit();
  // ⚠️ [08c b1] (05 Q-2 run 2 n-11): this file writes its cost rows by hand (cost / costAll stand in for b1's bill close);
  // the real bill-close appender would cost the lines first (C4 first wins), so it is off here
  resetBillCloseAppenders();
  if (menu !== undefined) {
    // reopen the day's config with the taxed menu: same business day, the bill computes with the config in force
    swapBranchConfig({ config: menu, snapshotHash: 'e'.repeat(64), configVersion: menu.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
  }
  useInventory();
  return kit;
}

/** ⚠️ owner D-8: naan Rs 1,900 (it has a recipe) and "Water", which has none, as the Rs 150 delivery charge (`charge: null` = none set up). */
function withCharge(charge: string | null = FX.ready): void {
  const entry = currentConfigEntry()!;
  const items = entry.config.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: 190_000 } : i.item_id === FX.ready ? { ...i, price_minor: 15_000 } : i));
  const charge_item = charge === null ? null : { item_id: charge, name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' };
  const delivery = { enabled: true, default_charge_minor: 15_000, float_max_minor: 200_000, areas: [], charge_rules: [], charge_item };
  swapBranchConfig({ ...entry, config: { ...entry.config, items, delivery } as BranchConfig });
}

/** A reopened bill closed again: each split's balance paid in cash. */
async function recloseBill(bill_id: string): Promise<void> {
  const k = kit!;
  const auth = { authorization: `Bearer ${k.cashier.token}`, 'x-session-token': k.cashier.sessionToken };
  const res = await k.hub.app.inject({ method: 'GET', url: `/queries/bill?bill_id=${bill_id}`, headers: auth });
  expect(res.statusCode, res.body).toBe(200);
  const view = (res.json() as { data: BillView }).data;
  for (const s of view.splits) {
    if (s.balance_minor > 0) {
      expect((await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: s.balance_minor })).status).toBe(200);
    }
    const close = await post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: s.split_no, expected_total_minor: s.totals.as_paid.total_minor });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
  }
}

// ================================================================================================ tests

describe('[08c §6.4] theoreticalUsage — edges', () => {
  it('[08c #24] a day with no lines: items empty, coverage 10 000, revenue "0" — still 3 statements; an unknown day the same', async () => {
    await start();
    expect(usage()).toEqual({ items: new Map(), coverage_bp: 10_000, revenue_minor: '0', uncalculated: [] });
    expect(usage('NO_SUCH_DAY')).toEqual({ items: new Map(), coverage_bp: 10_000, revenue_minor: '0', uncalculated: [] });
  });
});

describe('[08c C12, C13] usage from the live ledger and void dispositions', () => {
  it('[08c #19] wastage → void_waste, other → void_waste, staff_meal → staff_meal, moved → excluded, null (unstarted) → excluded; a deal void with per-line dispositions (04 V3)', async () => {
    await start();
    const order_id = takeaway(['W', 'O', 'S', 'M', 'N', 'L'].map((k) => ({ order_item_id: `V_${k}`, item_id: FX.naan })));
    voidLine(order_id, 'V_W', 1, 'wastage');
    voidLine(order_id, 'V_O', 1, 'other');
    voidLine(order_id, 'V_S', 1, 'staff_meal');
    voidLine(order_id, 'V_M', 1, 'moved');
    voidLine(order_id, 'V_N', 1, null);
    const d = dealX2(kit!.hub, { prefix: 'VD' }); // karahi part ×2, naan part ×4
    voidLine(d.order_id, d.karahiPart, 2, 'wastage');
    voidLine(d.order_id, d.naanPart, 4, 'staff_meal');
    voidLine(d.order_id, d.deal, 2, null);
    costAll(order_id);
    costAll(d.order_id);
    const u = usage();
    // flour: 1 live naan sold; W + O wasted; S staff meal; M / N nothing; the deal's 4 naans a staff meal
    expect(item(u, 'flour')).toEqual(figures(100, 0, 200, 100 + 400));
    // beef: 2 karahi parts wasted, 250 g AP each (200 g EP at 80 %)
    expect(item(u, 'beef')).toEqual(figures(0, 0, 500, 0));
  });

  it('[08c #19] C12 per line: removed and voided units leave live; comped units count in comp; a later void takes the uncomped units first (02b §3.4)', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'U_N', item_id: FX.naan, quantity: 5 }]);
    append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemRemoved', payload: { order_item_id: 'U_N', units: 1 } }]);
    compLine(order_id, 'U_N', 1);
    voidLine(order_id, 'U_N', 1, 'wastage');
    costAll(order_id);
    expect(item(usage(), 'flour')).toEqual(figures(200, 100, 100, 0));
  });
});

describe('[08c C14] kitchen returns (usage half)', () => {
  it('[08c #16] fix → not in usage; remake → all live units in comp; the original stays sold, comped remake_quality → comp', async () => {
    await start();
    const fix = await returnedLine(kit!, 'fix', { prefix: 'FX1' });
    const remake = await returnedLine(kit!, 'remake', { prefix: 'RM1' });
    const comped = await returnedLine(kit!, 'remake', { prefix: 'RM2' });
    compLine(comped.order_id, comped.served, 1, 'remake_quality');
    for (const r of [fix, remake, comped]) costAll(r.order_id);
    // a fix is never costed (C14); even a stray cost row for it is dropped by the same EXISTS rule
    cost(fix.order_id, [fix.returned], { [fix.returned]: { recipe_version_ids: { item: 'V-KAR', options: [], linked: [] } } });
    expect(db().prepare('SELECT COUNT(*) FROM sale_line_costs WHERE order_item_id = ?').pluck().get(fix.returned)).toBe(1);
    const u = usage();
    // beef: fix original sold 250; remake original sold 250 + remake comp 250; comped original comp 250 + its remake comp 250
    expect(item(u, 'beef')).toEqual(figures(500, 750));
  });

  it('[08c #16] a remake of a weighed fish uses the original\'s grams; a remake of a karahi ×2 with a station-less linked raita costs the child line\'s quantity (M-2)', async () => {
    await start();
    const fish = await weighedGramLine(kit!, { prefix: 'RF', grams: 1_250 });
    const fishRemake = await returnedLine(kit!, 'remake', { served: { order_id: fish.order_id, line: fish.line } });
    const ks = appendOrder(kit!.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'RK_K', item_id: FX.piece, quantity: 2 },
        { order_item_id: 'RK_R', option_id: FX.option, parent_order_item_id: 'RK_K', item: { station_id: null } },
      ],
    });
    const childQty = db().prepare('SELECT quantity FROM order_lines WHERE order_item_id = ?').pluck().get('RK_R') as number;
    expect(childQty).toBe(2);
    const kr = await returnedLine(kit!, 'remake', { served: { order_id: ks.order_id, line: 'RK_K' } });
    // b1's remake line: costed from the first original (C6): its item, unit, grams; the linked child at its LINE quantity
    cost(fish.order_id, [fish.line, fishRemake.returned], {
      [fishRemake.returned]: { quantity: 1_250, recipe_version_ids: { item: 'V-FISH', options: [], linked: [] } },
    });
    cost(ks.order_id, ['RK_K', 'RK_R', kr.returned], {
      [kr.returned]: { quantity: 2, recipe_version_ids: { item: 'V-KAR', options: [], linked: [{ item_id: FX.optionItem, recipe_version_id: 'V-RAITA', quantity: childQty }] } },
    });
    const u = usage();
    expect(item(u, 'fish')).toEqual(figures(1_250, 1_250));
    expect(item(u, 'beef')).toEqual(figures(500, 500));
    // the original's raita child sold (2 × 100 g); the remake's two linked raitas in comp
    expect(item(u, 'yogurt')).toEqual(figures(200, 200));
  });

  it('[08c #16] a remake of a remake of a weighed fish: read 1 walks return_of to the FIRST original (m-1); usage at its grams', async () => {
    await start();
    const fish = await weighedGramLine(kit!, { prefix: 'RR', grams: 900 });
    const first = await returnedLine(kit!, 'remake', { served: { order_id: fish.order_id, line: fish.line } });
    const second = await returnedLine(kit!, 'remake', { served: { order_id: fish.order_id, line: first.returned } });
    const rows = readDayLines(db(), today());
    const row = (id: string) => rows.find((r) => r.order_item_id === id)!;
    // a one-step walk would stop at the first remake (its return_of is set) and find no original
    expect(row(second.returned)).toMatchObject({ is_remake: 1, orig_item_id: FX.gram, orig_sale_unit: 'g' });
    const ids = { quantity: 900, recipe_version_ids: { item: 'V-FISH', options: [], linked: [] } };
    cost(fish.order_id, [fish.line, first.returned, second.returned], { [first.returned]: ids, [second.returned]: ids });
    // the original sold; both remakes' live units in comp, each at the first original's 900 g
    expect(item(usage(), 'fish')).toEqual(figures(900, 1_800));
  });

  it('[08c #16] a remake of a g deal part: exploded with the original\'s parent deal_qty (t-3), so the part\'s plain option scales by the deal count', async () => {
    await start();
    const order_id = appendOrder(kit!.hub, {
      order_type: 'takeaway',
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'RD', deal_id: KX.gramDeal, quantity: 2 },
        { order_item_id: 'RD_P1', deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[0], item_id: KX.karahiG, parent_order_item_id: 'RD', item: spicy(1) },
        { order_item_id: 'RD_P2', deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[1], item_id: FX.naan, parent_order_item_id: 'RD' },
      ],
    }).order_id;
    const r = await returnedLine(kit!, 'remake', { served: { order_id, line: 'RD_P1' } });
    expect(readDayLines(db(), today()).find((x) => x.order_item_id === r.returned)).toMatchObject({ line_kind: 'item', orig_line_kind: 'deal_part', orig_parent_deal_quantity: 2 });
    cost(order_id, ['RD_P1', 'RD_P2', 'RD', r.returned], {
      [r.returned]: { quantity: 500, recipe_version_ids: { item: 'V-KG', options: [{ option_id: SPICY, recipe_version_id: 'V-SPICY', quantity: 1 }], linked: [] } },
    });
    const u = usage();
    // the part: 500 g → 300 g beef sold; the remake: the same in comp. chili: 2 deals × 5 g each, sold and comp
    expect(item(u, 'beef')).toEqual(figures(300, 300));
    expect(item(u, 'chili')).toEqual(figures(10, 10));
  });

  it('[08c #16] a remake whose walk does not reach its first original → partial: its own item, its items partial, uncovered (C6)', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'LO_N', item_id: FX.naan }]);
    const copy = JSON.parse(db().prepare(`SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'LO_N'`).pluck().get() as string) as Record<string, unknown>;
    append(kit!.hub, [
      { stream_type: 'order', stream_id: order_id, event_type: 'ItemAdded', payload: { ...copy, order_item_id: 'LO_R', return_of: 'LO_GONE', price_minor: 0, line_total_minor: 0 } },
      { stream_type: 'order', stream_id: order_id, event_type: 'ItemReturned', payload: { order_item_id: 'LO_GONE', mode: 'remake', replacement_order_item_id: 'LO_R' } },
    ]);
    expect(readDayLines(db(), today()).find((x) => x.order_item_id === 'LO_R')).toMatchObject({ is_remake: 1, orig_item_id: null });
    cost(order_id, ['LO_R']); // even a `costed` row: the usage read finds no original, so the line is partial here
    const u = usage();
    expect(item(u, 'flour')).toEqual(figures(0, 100, 0, 0, 0, 'partial'));
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: JSON.stringify({ item: 'V-NAAN', options: [], linked: [] }) }, { partial: true, quantityKnown: true })).toEqual({ covered: false, reason: 'partial_cost' });
  });

  it('[08c #16] a remake with no cost row is still a remake (n-6): it adds nothing and is uncovered, never read as a fix or sold', async () => {
    await start();
    const r = await returnedLine(kit!, 'remake', { prefix: 'RN' });
    cost(r.order_id, [r.served]);
    expect(item(usage(), 'beef')).toEqual(figures(250));
  });
});

describe('[08c C15, C18] revenue from the invoices', () => {
  it('[08c #17] ItemsReturned after the close: the returned units stay sold; revenue drops by the partial credit\'s net', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'RT_N', item_id: FX.naan, quantity: 3 }]);
    const { bill_id } = await closeBill(kit!, { order_id });
    const sale = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    costAll(order_id);
    const before = usage();
    expect(before.revenue_minor).toBe('9000');
    const asked = await post(kit!.hub, kit!.cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: sale, lines: [{ order_item_id: 'RT_N', units: 1 }], reason_code: 'cold' });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    const approved = await answer(kit!.hub, kit!.manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve');
    expect(approved.status, JSON.stringify(approved.error)).toBe(200);
    expect(approved.events.map((e) => e.event_type)).toContain('ItemsReturned');
    const after = usage();
    expect(after.revenue_minor).toBe('6000');
    expect(Number(after.revenue_minor)).toBe(invoiceRowsNet([bill_id]));
    expect(item(after, 'flour')).toEqual(figures(300)); // C15: cooked and served, still sold
  });

  it('[08c #18] exclusive prices: line net = base − discount; a discount; a 2-split item plan sums both invoices\' lines; Σ = the invoices\' line nets', async () => {
    await start(taxed({ inclusive: false }));
    const order_id = takeaway([
      { order_item_id: 'EX_A', item_id: FX.naan, quantity: 2 },
      { order_item_id: 'EX_B', item_id: FX.naan, quantity: 2 },
    ]);
    expect((await post(kit!.hub, kit!.manager, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' })).status).toBe(200);
    const { bill_id } = await closeBill(kit!, { order_id }, { mode: 'item', splits: [[{ order_item_id: 'EX_A', units: 1 }, { order_item_id: 'EX_B', units: 2 }], [{ order_item_id: 'EX_A', units: 1 }]] });
    expect(db().prepare(`SELECT COUNT(*) FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id)).toBe(2);
    costAll(order_id);
    const u = usage();
    // 4 naans × 3 000 = 12 000, 10 % off = 10 800 ex-tax (exclusive: the tax is on top, not revenue)
    expect(u.revenue_minor).toBe('10800');
    expect(Number(u.revenue_minor)).toBe(invoiceRowsNet([bill_id]));
    expect(u.coverage_bp).toBe(10_000);
  });

  it('[08c #18] inclusive prices: line net = base − discount − Σ tax; service charge is not line revenue', async () => {
    await start(taxed({ inclusive: true, sc_bp: 1_000 }));
    const order_id = takeaway([{ order_item_id: 'IN_A', item_id: FX.naan, quantity: 2 }]);
    const { bill_id } = await closeBill(kit!, { order_id });
    expect(db().prepare('SELECT service_charge_minor FROM invoices WHERE bill_id = ?').pluck().get(bill_id)).toBeGreaterThan(0);
    costAll(order_id);
    const u = usage();
    // 6 000 gross at 16 % inclusive (cash) → 5 172 net (6 000 − 828)
    expect(u.revenue_minor).toBe('5172');
    expect(Number(u.revenue_minor)).toBe(invoiceRowsNet([bill_id]));
  });

  it('[08c #18] a reopen (full credit + re-issue) nets to the re-issued invoice; a seating with 2 orders and 1 bill reads each line once (N-3)', async () => {
    await start();
    const s = await seatingTwoOrders(kit!, { prefix: 'R2' });
    for (const o of s.order_ids) costAll(o);
    const first = usage();
    expect(Number(first.revenue_minor)).toBe(invoiceRowsNet([s.bill_id!]));
    const reopen = await post(kit!.hub, kit!.manager, 'reopen-bill', 'ReopenBill', { bill_id: s.bill_id, reason_code: 'price_error' });
    expect(reopen.status, JSON.stringify(reopen.error)).toBe(200);
    const corrected = reopen.result!['corrections_bill_id'] as string | undefined;
    const bills = () => db().prepare('SELECT DISTINCT bill_id FROM bill_orders WHERE order_id IN (?, ?)').pluck().all(...s.order_ids) as string[];
    expect(usage().revenue_minor).toBe('0'); // reopened: no bill_orders row until the re-close (n-9)
    await recloseBill(corrected ?? s.bill_id!);
    const again = usage();
    expect(again.revenue_minor).toBe(first.revenue_minor);
    expect(Number(again.revenue_minor)).toBe(invoiceRowsNet(bills()));
  });

  it('[08c #18] a carried, part-paid bill: no revenue until its last close (n-9), its cost on the placing day', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'CP_N', item_id: FX.naan, quantity: 2 }]);
    const paid = await post(kit!.hub, kit!.cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000 });
    expect(paid.status, JSON.stringify(paid.error)).toBe(200);
    const bill_id = paid.events.find((e) => e.stream_type === 'bill')!.stream_id;
    expect((await post(kit!.hub, kit!.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' })).status).toBe(200);
    costAll(order_id);
    const day1 = today();
    expect(usage(day1)).toMatchObject({ revenue_minor: '0', coverage_bp: 10_000 });
    await nextDay(kit!);
    useInventory();
    await recloseBill(bill_id);
    expect(billOf(order_id)).toBe(bill_id);
    const u = usage(day1);
    expect(u.revenue_minor).toBe('6000');
    expect(item(u, 'flour')).toEqual(figures(200));
  });
});

describe('[08c C18] revenue with mixed-class invoices', () => {
  it('[08c #39] per-mode tax rates (cash 16 %, card 5 %, spreadLineTaxes parts): each line\'s net once, Σ = the invoice\'s line nets', async () => {
    await start(taxed({ inclusive: true }));
    const order_id = takeaway([
      { order_item_id: 'MX_A', item_id: FX.naan, quantity: 3 },
      { order_item_id: 'MX_B', item_id: FX.naan, quantity: 1 },
    ]);
    const k = kit!;
    expect((await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 5_000 })).status).toBe(200);
    expect((await post(k.hub, k.cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: 7_000 })).status).toBe(200);
    const close = await post(k.hub, k.cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: 12_000 });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const bill_id = billOf(order_id);
    const doc = JSON.parse(db().prepare('SELECT doc_json FROM invoices WHERE bill_id = ?').pluck().get(bill_id) as string) as { lines: Array<{ taxes: Array<{ payment_class: string }> }> };
    expect(new Set(doc.lines.flatMap((l) => l.taxes.map((t) => t.payment_class)))).toEqual(new Set(['cash', 'digital']));
    costAll(order_id);
    const u = usage();
    expect(Number(u.revenue_minor)).toBe(invoiceRowsNet([bill_id]));
    expect(Number(u.revenue_minor)).toBeLessThan(12_000);
    expect(item(u, 'flour')).toEqual(figures(400));
  });
});

describe('[08c C17] attribution, seq and coverage', () => {
  it('[08c #20] a line placed on D, comped and voided on D+1 → counted in D; a D+1 line → D+1', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'AT_N', item_id: FX.naan, quantity: 3 }]);
    expect((await post(kit!.hub, kit!.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' })).status).toBe(200);
    const D = today();
    await nextDay(kit!);
    useInventory();
    compLine(order_id, 'AT_N', 1);
    voidLine(order_id, 'AT_N', 1, 'wastage');
    const later = takeaway([{ order_item_id: 'AT_D1', item_id: FX.naan }]);
    costAll(order_id);
    costAll(later);
    expect(item(usage(D), 'flour')).toEqual(figures(100, 100, 100));
    expect(item(usage(), 'flour')).toEqual(figures(100));
  });

  it('[08c #20] two business days on one date (close → reopen → close) are two line sets; a line added between D\'s close and D+1\'s open is D\'s (n-5)', async () => {
    await start();
    const a = takeaway([{ order_item_id: 'TD_A', item_id: FX.naan }]);
    await closeBill(kit!, { order_id: a });
    const D1 = today();
    expect((await closeBusinessDay(kit!)).status).toBe(200);
    // between D1's close and the next open (refused by SubmitOrder today): a raw ItemAdded of a second naan line on
    // a's order stream, a copy of TD_A's with its own id and quantity 2
    const copy = JSON.parse(db().prepare(`SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'TD_A'`).pluck().get() as string) as Record<string, unknown>;
    append(kit!.hub, [{ stream_type: 'order', stream_id: a, event_type: 'ItemAdded', payload: { ...copy, order_item_id: 'TD_B', quantity: 2 } }]);
    const between = a;
    openDay(kit!.hub, { menu: kitMenu(), stock: KIT_STOCK }); // same date: a second business day
    const D2 = today();
    expect(D2).not.toBe(D1);
    useInventory();
    const c = takeaway([{ order_item_id: 'TD_C', item_id: FX.naan, quantity: 4 }]);
    expect(db().prepare('SELECT units FROM order_lines WHERE order_item_id = ?').pluck().get('TD_B')).toBe(2);
    for (const o of [between, c]) costAll(o);
    expect(item(usage(D1), 'flour')).toEqual(figures(300));
    expect(item(usage(D2), 'flour')).toEqual(figures(400));
  });

  it('[08c #20] duplicate ItemAdded: a second copy of a line on another order of the same bill → usage and revenue once (N-2)', async () => {
    await start();
    const s = await seatingTwoOrders(kit!, { prefix: 'DU', close: false });
    const first = db().prepare('SELECT order_item_id FROM order_lines WHERE order_id = ? ORDER BY added_seq LIMIT 1').pluck().get(s.order_ids[0]) as string;
    const copy = db().prepare(`SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = ?`).pluck().get(first) as string;
    append(kit!.hub, [{ stream_type: 'order', stream_id: s.order_ids[1], event_type: 'ItemAdded', payload: { ...(JSON.parse(copy) as Record<string, unknown>), order_id: s.order_ids[1] } }]);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = ?`).pluck().get(first)).toBe(2);
    const { bill_id } = await closeBill(kit!, { seating_id: s.seating_id });
    for (const o of s.order_ids) costAll(o);
    const u = usage();
    expect(Number(u.revenue_minor)).toBe(invoiceRowsNet([bill_id]));
    // the seating: karahi + naan, then a naan — the duplicated line counted once
    expect(item(u, 'flour')).toEqual(figures(200));
    expect(item(u, 'beef')).toEqual(figures(250));
  });

  it('[08 #54, #58] used_after_count: sold, comped, wastage, staff meal and other of the lines after the count; used_after_open; the gaps by item and reason, the delivery charge never', async () => {
    await start();
    const early = takeaway([{ order_item_id: 'UA_1', item_id: FX.naan, quantity: 2 }]);
    const after_seq = db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
    const late = takeaway([{ order_item_id: 'UA_2', item_id: FX.naan, quantity: 6 }, { order_item_id: 'UA_K', item_id: FX.piece }]);
    compLine(late, 'UA_2', 1);
    voidLine(late, 'UA_2', 1, 'wastage');
    voidLine(late, 'UA_2', 1, 'staff_meal');
    voidLine(late, 'UA_2', 1, null); // removed before it was made: not used
    costAll(early);
    costAll(late);
    useInventory(inventory({ beefYield: false }));
    const counts = new Map([['flour', after_seq], ['beef', after_seq]]);
    const run = (charge_item_id: string | null) => theoreticalUsage(db(), { business_day_id: today(), count_seq_by_item: counts, uncalculated: { after_seq, charge_item_id } });
    const u = run(null);
    expect(fr(u.items.get('flour')!.used_after_count)).toBe(500);
    expect(fr(u.items.get('flour')!.sold_after_count)).toBe(300);
    expect(u.items.get('flour')!.used_after_open).toBe(false);
    expect(u.items.get('beef')).toMatchObject({ used_after_open: true, status: 'partial' });
    expect(u.uncalculated).toMatchObject([{ id: FX.piece, unit: 'piece', qty: 1, after_count_qty: 1, reason: 'recipe_incomplete' }]);
    expect(run(FX.piece).uncalculated).toEqual([]);
    expect(usage().uncalculated).toEqual([]); // not asked for
  });

  it('[08 #58] every reason: no recipe (also as staff meal; a line only removed is not listed), an option without one, a dish by weight, an old recipe, no cost row', async () => {
    await start();
    const o = takeaway([
      { order_item_id: 'UR_1', item_id: FX.naan, quantity: 3 },
      { order_item_id: 'UR_2', item_id: FX.ready },
      { order_item_id: 'UR_3', item_id: KX.karahiG, quantity: 750 },
      { order_item_id: 'UR_4', item_id: FX.piece },
    ]);
    voidLine(o, 'UR_1', 1, 'staff_meal');
    voidLine(o, 'UR_2', 1, null);
    const none = { item: null, options: [], linked: [] };
    cost(o, ['UR_1', 'UR_2', 'UR_3'], {
      UR_1: { recipe_version_ids: none, cost_status: 'no_recipe', line_cost_minor: null },
      UR_2: { recipe_version_ids: none, cost_status: 'no_recipe', line_cost_minor: null },
      UR_3: { recipe_version_ids: { item: 'V-GONE', options: [], linked: [] } },
    });
    useInventory();
    const { uncalculated } = theoreticalUsage(db(), { business_day_id: today(), count_seq_by_item: new Map(), uncalculated: { after_seq: Number.MAX_SAFE_INTEGER, charge_item_id: null } });
    expect(uncalculated.map((d) => [d.id, d.unit, d.qty, d.reason]).sort()).toEqual(
      [
        [FX.naan, 'piece', 3, 'no_recipe'],
        [KX.karahiG, 'g', 750, 'old_recipe'],
        [FX.piece, 'piece', 1, 'recipe_incomplete'],
      ].sort(),
    );
  });

  it('[08 #58] a deal part without a recipe is listed as its own dish; a missing price is not listed', async () => {
    await start();
    const o = takeaway([
      { order_item_id: 'DP_D', deal_id: FX.deal },
      { order_item_id: 'DP_1', deal_part_id: FX.dealParts[0], parent_order_item_id: 'DP_D' },
      { order_item_id: 'DP_2', deal_part_id: FX.dealParts[1], parent_order_item_id: 'DP_D' },
      { order_item_id: 'DP_3', item_id: FX.optionItem },
    ]);
    cost(o, ['DP_D', 'DP_1', 'DP_2', 'DP_3'], {
      DP_2: { recipe_version_ids: { item: null, options: [], linked: [] }, cost_status: 'no_recipe', line_cost_minor: null },
      DP_3: { cost_status: 'partial' }, // partial only in money
    });
    useInventory();
    const { uncalculated } = theoreticalUsage(db(), { business_day_id: today(), count_seq_by_item: new Map(), uncalculated: { after_seq: Number.MAX_SAFE_INTEGER, charge_item_id: null } });
    expect(uncalculated.map((d) => [d.id, d.qty, d.reason])).toEqual([[FX.naan, 2, 'no_recipe']]);
  });

  it('[08c #21] sold_after_count: a count seq between two lines → only the later line\'s sold + comp; an item absent from the map → 0', async () => {
    await start();
    const early = takeaway([{ order_item_id: 'SC_1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'SC_K', item_id: FX.piece }]);
    const countSeq = db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
    const late = takeaway([{ order_item_id: 'SC_2', item_id: FX.naan, quantity: 3 }]);
    compLine(late, 'SC_2', 1);
    voidLine(late, 'SC_2', 1, 'wastage');
    costAll(early);
    costAll(late);
    const u = usage(today(), { flour: countSeq });
    // flour: sold 2 + 1, comp 1, void 1; after the count: the later line's sold 1 + comp 1 = 200 g
    expect(item(u, 'flour')).toEqual(figures(300, 100, 100, 0, 200));
    expect(item(u, 'beef')).toEqual(figures(250, 0, 0, 0, 0)); // beef not in the map → 0
  });

  it('[08c #21] memo key (M-4): raita ×1 and ×2 as plain options → different option usage; two g deal parts with the same grams and different deal quantities → different option usage', async () => {
    await start();
    const a = takeaway([
      { order_item_id: 'MK_1', item_id: FX.piece, item: spicy(1) },
      { order_item_id: 'MK_2', item_id: FX.piece, item: spicy(2) },
    ]);
    // the same 500 g g part with spicy ×1 under a deal ×2 and a deal ×4 (its grams pinned to 500)
    const gramDeal = (p: string, deals: number) =>
      appendOrder(kit!.hub, {
        order_type: 'takeaway',
        placed_by: STAFF.orderTaker,
        lines: [
          { order_item_id: p, deal_id: KX.gramDeal, quantity: deals },
          { order_item_id: `${p}_P1`, deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[0], item_id: KX.karahiG, parent_order_item_id: p, item: { quantity: 2 * KX.gramsPerDeal, ...spicy(1) } },
          { order_item_id: `${p}_P2`, deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[1], item_id: FX.naan, parent_order_item_id: p },
        ],
      }).order_id;
    const d2 = gramDeal('MD2', 2);
    const d4 = gramDeal('MD4', 4);
    expect(db().prepare('SELECT quantity FROM order_lines WHERE order_item_id IN (?, ?)').pluck().all('MD2_P1', 'MD4_P1')).toEqual([500, 500]);
    for (const o of [a, d2, d4]) costAll(o);
    const u = usage();
    // chili: piece karahis 5 + 10; the g parts' option × deal qty (t-3): 2 × 5 and 4 × 5 — one memo key would give 10 twice
    expect(fr(u.items.get('chili')?.sold)).toBe(5 + 10 + 10 + 20);
    expect(item(u, 'beef')).toEqual(figures(250 + 250 + 300 + 300));
  });

  it('[08c C17] a line partial only in money (cost_status partial, e.g. a missing price) keeps its exact usage and leaves item status costed; it stays uncovered', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'MP_1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'MP_2', item_id: FX.naan, quantity: 2 }]);
    await closeBill(kit!, { order_id });
    costAll(order_id, { MP_2: { cost_status: 'partial' } });
    const u = usage();
    expect(item(u, 'flour')).toEqual(figures(400));
    expect(u.coverage_bp).toBe(5_000);
  });

  it('[08c C17] lineCoverage reasons (§6.6 uncovered_top): no cost row, item recipe missing, plain option without a recipe, other partial; a deal by its parts', () => {
    const ids = (item: string | null, option: string | null = 'V-SPICY') => JSON.stringify({ item, options: [{ option_id: SPICY, recipe_version_id: option, quantity: 1 }], linked: [] });
    const ok = { partial: false, quantityKnown: true };
    expect(lineCoverage({ line_kind: 'item', cost_status: null, recipe_ids_json: null }, null)).toEqual({ covered: false, reason: 'no_cost_row' });
    expect(lineCoverage({ line_kind: 'item', cost_status: 'no_recipe', recipe_ids_json: ids(null) }, null)).toEqual({ covered: false, reason: 'item_no_recipe' });
    expect(lineCoverage({ line_kind: 'item', cost_status: 'partial', recipe_ids_json: ids('V-KAR', null) }, { partial: true, quantityKnown: true })).toEqual({ covered: false, reason: 'option_no_recipe' });
    expect(lineCoverage({ line_kind: 'item', cost_status: 'partial', recipe_ids_json: ids('V-KAR') }, ok)).toEqual({ covered: false, reason: 'partial_cost' });
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR') }, { partial: false, quantityKnown: false })).toEqual({ covered: false, reason: 'partial_cost' });
    const good = lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR') }, ok);
    expect(good).toEqual({ covered: true, reason: null });
    const deal = { line_kind: 'deal', cost_status: null, recipe_ids_json: null };
    expect(lineCoverage(deal, null, [good, good])).toEqual({ covered: true, reason: null });
    expect(lineCoverage(deal, null, [good, { covered: false, reason: 'option_no_recipe' }])).toEqual({ covered: false, reason: 'option_no_recipe' });
    expect(lineCoverage(deal, null, [])).toEqual({ covered: false, reason: 'no_cost_row' });
  });

  it('[08c C17] lineCoverage reason recipe_not_in_config (owner 2026-12-08, AD-36): a costed row naming a version (item / option / linked) gone from the applied config; tried right before partial_cost', () => {
    const ids = (item: string | null, option: string | null = 'V-SPICY', linked: string | null = null) =>
      JSON.stringify({ item, options: [{ option_id: SPICY, recipe_version_id: option, quantity: 1 }], linked: linked === null ? [] : [{ item_id: FX.naan, recipe_version_id: linked, quantity: 1 }] });
    const versions = new Set(['V-KAR', 'V-SPICY', 'V-NAAN']); // the applied config's versions
    const partial = { partial: true, quantityKnown: true };
    const gone = { covered: false, reason: 'recipe_not_in_config' } as const;
    // costed, the item's version gone → recipe_not_in_config (not partial_cost)
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-OLD') }, partial, undefined, versions)).toEqual(gone);
    // an option's or a linked child's version gone
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR', 'V-SPICY-OLD') }, partial, undefined, versions)).toEqual(gone);
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR', 'V-SPICY', 'V-NAAN-OLD') }, partial, undefined, versions)).toEqual(gone);
    // every version present, still partial (e.g. a remake whose walk failed) → partial_cost
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR') }, partial, undefined, versions)).toEqual({ covered: false, reason: 'partial_cost' });
    // a real partial cost row naming a gone version stays partial_cost (the rule is for costed rows only)
    expect(lineCoverage({ line_kind: 'item', cost_status: 'partial', recipe_ids_json: ids('V-OLD') }, partial, undefined, versions)).toEqual({ covered: false, reason: 'partial_cost' });
    // the earlier reasons win: a recipe-less option on a costed row with a gone item version → option_no_recipe
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-OLD', null) }, partial, undefined, versions)).toEqual({ covered: false, reason: 'option_no_recipe' });
    // coverage itself is unchanged (AD-36): a costed line that explodes fully is covered
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-KAR') }, { partial: false, quantityKnown: true }, undefined, versions)).toEqual({ covered: true, reason: null });
    // a deal passes its first uncovered part's reason
    expect(lineCoverage({ line_kind: 'deal', cost_status: null, recipe_ids_json: null }, null, [{ covered: true, reason: null }, gone])).toEqual(gone);
    // no versions to compare against (config null / no inventory / inputs fell back): partial_cost as before
    expect(lineCoverage({ line_kind: 'item', cost_status: 'costed', recipe_ids_json: ids('V-OLD') }, partial, undefined, new Set<string>())).toEqual({ covered: false, reason: 'partial_cost' });
  });

  it('[08c #23] theoreticalUsage: a costed line whose version is gone from the applied config stays uncovered — coverage_bp exact, unchanged (AD-36)', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'RG_1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'RG_2', item_id: FX.naan, quantity: 2 }]);
    await closeBill(kit!, { order_id });
    costAll(order_id, { RG_2: { recipe_version_ids: { item: 'V-NAAN-OLD', options: [], linked: [] } as unknown as Line['recipe_version_ids'] } });
    const u = usage();
    expect(u.coverage_bp).toBe(5_000); // two equal lines, only RG_1 covered
    expect(item(u, 'flour')).toEqual(figures(200, 0, 0, 0, 0, 'costed')); // RG_2 explodes nothing (its version is gone)
  });

  it('[08c C17] coverage by revenue: an uncosted line with revenue is uncovered; a deal is covered only when every part is', async () => {
    await start();
    const costedOrder = takeaway([{ order_item_id: 'CV_A', item_id: FX.naan, quantity: 2 }]);
    const uncosted = takeaway([{ order_item_id: 'CV_B', item_id: FX.naan, quantity: 2 }]);
    const d = dealX2(kit!.hub, { prefix: 'CVD' });
    for (const o of [costedOrder, uncosted, d.order_id]) await closeBill(kit!, { order_id: o });
    costAll(costedOrder);
    costAll(d.order_id, { [d.naanPart]: { cost_status: 'partial' } });
    const u = usage();
    expect(Number(u.revenue_minor)).toBe(invoiceRowsNet([billOf(costedOrder), billOf(uncosted), billOf(d.order_id)]));
    // only CV_A's 6 000 covered
    const total = BigInt(u.revenue_minor);
    expect(u.coverage_bp).toBe(Number((6_000n * 10_000n * 2n + total) / (2n * total)));
    expect(u.coverage_bp).toBeLessThan(9_500);
  });
});

describe('[08 #65; C17, owner D-8] the delivery charge is out of the coverage', () => {
  const none = { cost_status: 'no_recipe', line_cost_minor: 0 } as const;
  async function sold(prefix: string, lines: Array<[string, string]>): Promise<string> {
    const order_id = takeaway(lines.map(([id, item_id]) => ({ order_item_id: `${prefix}_${id}`, item_id, quantity: 1 })));
    await closeBill(kit!, { order_id });
    costAll(order_id, Object.fromEntries(lines.filter(([, i]) => RV[i] === undefined).map(([id]) => [`${prefix}_${id}`, none])));
    return order_id;
  }

  it('Rs 1,900 of food with its recipe + Rs 150 charge → 100 %, the revenue keeps the charge; without a charge item in the config → 92.68 % as before', async () => {
    await start();
    withCharge();
    await sold('DC', [['F', FX.naan], ['C', FX.ready]]);
    expect(usage()).toMatchObject({ coverage_bp: 10_000, revenue_minor: '205000' });
    withCharge(null);
    expect(usage()).toMatchObject({ coverage_bp: 9_268, revenue_minor: '205000' });
  });

  it('a dish without a recipe still counts against it, in the food alone; only a charge → 100 %', async () => {
    await start();
    withCharge();
    await sold('ONLY', [['C', FX.ready]]);
    expect(usage()).toMatchObject({ coverage_bp: 10_000, revenue_minor: '15000' });
    const order_id = takeaway([{ order_item_id: 'MIX_F', item_id: FX.naan, quantity: 1 }, { order_item_id: 'MIX_G', item_id: FX.naan, quantity: 1 }, { order_item_id: 'MIX_C', item_id: FX.ready, quantity: 1 }]);
    await closeBill(kit!, { order_id });
    costAll(order_id, { MIX_G: none, MIX_C: none });
    expect(usage()).toMatchObject({ coverage_bp: 5_000, revenue_minor: '410000' });
  });

  it('the charge given back (a credit) moves the revenue, not the coverage', async () => {
    await start();
    withCharge();
    const order_id = takeaway([{ order_item_id: 'CR_F', item_id: FX.naan, quantity: 1 }, { order_item_id: 'CR_G', item_id: FX.naan, quantity: 1 }, { order_item_id: 'CR_C', item_id: FX.ready, quantity: 1 }]);
    const { bill_id } = await closeBill(kit!, { order_id });
    costAll(order_id, { CR_G: none, CR_C: none });
    expect(usage()).toMatchObject({ coverage_bp: 5_000, revenue_minor: '395000' });
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    const asked = await post(kit!.hub, kit!.cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: 'CR_C', units: 1 }], reason_code: 'cold' });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    const approved = await answer(kit!.hub, kit!.manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve');
    expect(approved.status, JSON.stringify(approved.error)).toBe(200);
    expect(usage()).toMatchObject({ coverage_bp: 5_000, revenue_minor: '380000' });
  });
});

describe('[08c C16, C17, P-5] explosion through cooked stock, partial items (usage half)', () => {
  it('[08c #23] a paye plate drawn from PAYE-COOKED explodes to raw paye + ghee through the current batch recipe (R-b)', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'PY_1', item_id: PAYE_PLATE, quantity: 3 }]);
    costAll(order_id);
    const u = usage();
    expect(item(u, 'paye')).toEqual(figures(600));
    expect(item(u, 'ghee')).toEqual(figures(90));
    expect(u.items.has('PAYE_COOKED')).toBe(false);
  });

  it('[08c #23] a version id past the 3 kept → that line partial, coverage drops, item status unchanged (m-14)', async () => {
    await start();
    const order_id = takeaway([
      { order_item_id: 'GV_1', item_id: FX.naan, quantity: 2 },
      { order_item_id: 'GV_2', item_id: FX.naan, quantity: 2 },
    ]);
    await closeBill(kit!, { order_id });
    costAll(order_id, { GV_2: { recipe_version_ids: { item: 'V-NAAN-OLD', options: [], linked: [] } } });
    const u = usage();
    expect(item(u, 'flour')).toEqual(figures(200)); // GV_2 explodes to nothing; flour stays costed
    expect(u.coverage_bp).toBe(5_000);
  });

  it('[08c #23] beef\'s yield archived → beef in partial_items, beef\'s status partial (P-5, 08d-rc M-3); a null costed quantity marks its items partial and adds nothing (C16)', async () => {
    await start();
    const order_id = takeaway([{ order_item_id: 'PB_K', item_id: FX.piece }, { order_item_id: 'PB_N', item_id: FX.naan }]);
    const fish = takeaway([{ order_item_id: 'PB_F', item_id: FX.gram }]); // unweighed: quantity null
    voidLine(fish, 'PB_F', 1, 'wastage');
    costAll(order_id);
    cost(fish, ['PB_F'], { PB_F: { quantity: null, line_cost_minor: null, cost_status: 'partial' } });
    useInventory(inventory({ beefYield: false }));
    const u = usage();
    expect(item(u, 'beef')).toEqual(figures(0, 0, 0, 0, 0, 'partial'));
    expect(item(u, 'flour')).toEqual(figures(100));
    expect(item(u, 'fish')).toEqual(figures(0, 0, 0, 0, 0, 'partial'));
  });
});

describe('[08c C19] statement count and plan (usage half)', () => {
  it('[08c #24] 3 statements for 1 line and for 500 lines; read 1 is an order_lines_added_seq range with both bounds; reads 2 – 3 bind :order_ids (no range sub-select)', async () => {
    await start();
    takeaway([{ order_item_id: 'SQ_1', item_id: FX.naan }]);
    expect(item(usage(), 'flour')).toEqual(undefined); // no cost row yet: a line of the day, nothing exploded
    for (let o = 0; o < 5; o += 1) {
      const id = takeaway(Array.from({ length: 100 }, (_, i) => ({ order_item_id: `SQ_${o}_${i}`, item_id: FX.naan })));
      costAll(id);
    }
    // capture the SQL of the 3 statements
    const day = today();
    const seen: string[] = [];
    const prepare = db().prepare.bind(db());
    db().prepare = ((sql: string) => {
      seen.push(sql);
      return prepare(sql);
    }) as ReturnType<typeof db>["prepare"];
    const u = usage(day);
    db().prepare = prepare;
    expect(item(u, 'flour')).toEqual(figures(50_000));
    expect(seen).toHaveLength(3);
    const plan = (db().prepare(`EXPLAIN QUERY PLAN ${seen[0]!}`).all({ business_day_id: day }) as Array<{ detail: string }>).map((r) => r.detail);
    expect(plan.some((d) => /SEARCH \w+ USING INDEX order_lines_added_seq \(added_seq>\? AND added_seq<\?\)/.test(d)), plan.join('\n')).toBe(true);
    for (const sql of seen.slice(1)) {
      expect(sql).toContain('json_each(:order_ids)');
      expect(sql).not.toMatch(/added_seq/);
    }
    const plan3 = (db().prepare(`EXPLAIN QUERY PLAN ${seen[2]!}`).all({ order_ids: '[]', event_types: '["ItemVoided"]' }) as Array<{ detail: string }>).map((r) => r.detail);
    expect(plan3.some((d) => /SEARCH events USING INDEX events_stream \(stream_type=\? AND stream_id=\?\)/.test(d)), plan3.join('\n')).toBe(true);
  });
});
