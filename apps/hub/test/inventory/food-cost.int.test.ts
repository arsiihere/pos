// 08 v1.4 Part C §6.5, §6.6, C17 (Q-4), C18; 00 v1.17 row H-1; C§11 task 9 (08c plan q2): the hub admin Food cost reads
// (apps/hub/src/inventory/queries/food-cost.ts). Real orders and bills through the P0.4 kit; cost rows from `OrderCosted`
// events written by the kit's writer (the appenders are b1 / b2), folded by k1's `sale_cost` projection. Every call goes
// over HTTP on `/admin/queries/…` in an admin session and is metered on the query db handle (statementCounter): the days
// list 1 statement, the day 5 (§6.5, §6.6). Test #29.
import type { BranchConfig, OrderCostedPayload } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentDirectory } from '../../src/auth/guards';
import { FOOD_COST_DAY_RETURNS_SQL, FOOD_COST_DAYS_LIMIT, foodCostDayFrom, type DayReturnRow, type FoodCostDay, type FoodCostDays } from '../../src/inventory/queries/food-cost';
import { readDayInvoiceLines, readDayLines, readDayOrderEvents } from '../../src/inventory/usage';
import { staffNamesOf } from '../../src/billing/queries/reports';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, appendOrder, billingDirectory, dealX2, FX, post, STAFF } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { openSession, pairDevice, seedDirectory } from '../helpers/test-hub';
import { build } from '../owner-view/fixtures';
import { append, openDay } from '../voids/fixtures';
import { closeBill, closeBusinessDay, KIT_STOCK, kitMenu, returnedLine, startKit, type Kit } from './fixtures/bills';
import { writeOrderCosted } from './fixtures/order-costed';

let kit: Kit | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;

// ------------------------------------------------------------------------------------------------ inventory key

const SPICY = 'O_SPICY'; // a plain option with a recipe (5 g chili)
const LESS = 'O_LESS'; // "Less spicy": a plain option without a recipe until `lessRecipe`
const RV: Record<string, string> = { [FX.naan]: 'V-NAAN', [FX.piece]: 'V-KAR' };
const OV: Record<string, string> = { [SPICY]: 'V-SPICY' };

const stock = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
const rline = (id: string, qty: number) => ({ stock_item_id: id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' });
const version = (id: string, owner_type: string, owner_id: string, lines: unknown[]) => ({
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
});

/** naan 100 g flour · karahi 250 g beef · spicy 5 g chili · `lessRecipe`: an EMPTY published recipe for "Less spicy" (08b B6). */
function inventory(o: { lessRecipe?: boolean } = {}): unknown {
  return {
    items: [stock('flour'), stock('beef'), stock('chili')],
    units: [],
    prices: [],
    yields: [],
    recipes: [
      version('V-NAAN', 'menu_item', FX.naan, [rline('flour', 100)]),
      version('V-KAR', 'menu_item', FX.piece, [rline('beef', 250)]),
      version('V-SPICY', 'modifier_option', SPICY, [rline('chili', 5)]),
      ...(o.lessRecipe === true ? [version('V-LESS', 'modifier_option', LESS, [])] : []),
    ],
  };
}

/** C11a: names only (never a phone); an archived person kept with active false. */
const MEAL_PEOPLE = [
  { meal_person_id: 'MP_ALI', name: 'Ali Bhai', active: true },
  { meal_person_id: 'MP_OLD', name: 'Old Friend', active: false },
];

function useConfig(o: { lessRecipe?: boolean } = {}, base: BranchConfig = branchConfig()!): void {
  swapBranchConfig({ config: { ...base, inventory: inventory(o), meal_people: MEAL_PEOPLE } as BranchConfig, snapshotHash: 'c'.repeat(64), configVersion: base.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}

// ------------------------------------------------------------------------------------------------ cost rows

type Line = OrderCostedPayload['lines'][number];
type Over = Partial<Pick<Line, 'quantity' | 'line_cost_minor' | 'cost_status' | 'recipe_version_ids'>>;

const dayIds = () => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq`).pluck().all() as string[];
const today = () => dayIds().at(-1)!;
const placingDay = (added_seq: number) => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' AND seq < ? ORDER BY seq DESC LIMIT 1`).pluck().get(added_seq) as string;

/** The C§6.7 line of an order line as it stands, recipe ids from RV / OV, cost 100 per unit unless `over`. */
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
    line_cost_minor: 100 * r.units,
    cost_status: 'costed',
    ...over,
  };
}

function cost(order_id: string, ids: string[], over: Record<string, Over> = {}): void {
  writeOrderCosted(kit!.hub, { order_id, trigger: 'bill_close', bill_id: null, cost_basis: 'menu', config_version: branchConfig()?.config_version ?? null, snapshot_hash: 'c'.repeat(64), lines: ids.map((id) => lineOf(id, over[id])) });
}
const costAll = (order_id: string, over: Record<string, Over> = {}) =>
  cost(order_id, db().prepare('SELECT order_item_id FROM order_lines WHERE order_id = ? ORDER BY added_seq, order_item_id').pluck().all(order_id) as string[], over);

// ------------------------------------------------------------------------------------------------ events

const takeaway = (lines: Parameters<typeof appendOrder>[1]['lines']) => appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines }).order_id;
const voidLine = (order_id: string, order_item_id: string, units: number, disposition: string | null) =>
  append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemVoided', payload: { order_item_id, units, ...(disposition === null ? {} : { disposition }) } }], { actor: STAFF.manager });
function compLine(order_id: string, order_item_id: string, units: number, o: { comp_category?: string; consumed_by?: string; consumed_by_kind?: string; reason_code?: string } = {}): void {
  const { reason_code, ...meta } = o;
  append(
    kit!.hub,
    [{ stream_type: 'order', stream_id: order_id, event_type: 'LineComped', payload: { order_item_id, units, value_minor: 0, reason_code: reason_code ?? 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null, ...meta } }],
    { actor: STAFF.manager },
  );
}
const opts = (...ids: string[]) => ({ options: ids.map((option_id) => ({ option_id, modifier_group_id: 'M_PLAIN', name: option_id === LESS ? 'Less spicy' : 'Spicy', price_minor: 0, quantity: 1, charge_minor: 0 })) });

/** Σ ex-tax line net of `order_item_id` over its sale − credit invoices (no tax in the kit menu): an independent revenue. */
function netOf(order_item_id: string): number {
  const rows = db().prepare(`SELECT i.series, json_extract(j.value, '$.base_minor') AS b, json_extract(j.value, '$.discount_minor') AS d FROM invoices i, json_each(i.doc_json, '$.lines') j WHERE json_extract(j.value, '$.order_item_id') = ?`).all(order_item_id) as Array<{ series: string; b: number; d: number }>;
  return rows.reduce((s, r) => s + (r.series === 'credit' ? -1 : 1) * (r.b - (r.d ?? 0)), 0);
}

// ------------------------------------------------------------------------------------------------ the admin reads

let counter: ReturnType<typeof statementCounter> | undefined;

/** GET /admin/queries/<resource> in an admin session of `staffId` (default the Manager); statements on the query db. */
async function adminGet<T = unknown>(resource: string, o: { staffId?: string } = {}): Promise<{ status: number; data: T; error: unknown; statements: number }> {
  const hub = kit!.hub;
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'admin', staffId: o.staffId ?? STAFF.manager, deviceId: device.deviceId });
  counter ??= statementCounter(hub.deps.readDb);
  counter.reset();
  const res = await hub.app.inject({ method: 'GET', url: `/admin/queries/${resource}`, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
  const statements = counter.count;
  const body = res.json() as { data: T; error?: unknown };
  return { status: res.statusCode, data: body.data, error: body.error, statements };
}

async function day(id: string = today()): Promise<FoodCostDay> {
  const r = await adminGet<FoodCostDay>(`food-cost-day?business_day_id=${id}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  expect(r.statements, '§6.6: 5 statements, fixed').toBe(5);
  return r.data;
}

async function start(): Promise<Kit> {
  counter = undefined;
  kit = await startKit();
  useConfig();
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

/** billingDirectory() + S_ADM (hub admin, no view-reports) and S_VRA (hub admin, view-reports `requires_approval`). */
async function withApprovalRole(): Promise<void> {
  const base = await billingDirectory({ directory_version: 50 });
  const pin = base.staff[0]!.pin_hash;
  const admin = { permission: 'access-hub-admin', grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' } as const;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  await seedDirectory(kit!.hub, {
    ...base,
    roles: [
      ...base.roles,
      { role_id: 'R_ADM', name: 'Admin only', session_idle_ttl_ms: 300_000, permissions: [admin] },
      { role_id: 'R_VRA', name: 'Reports with approval', session_idle_ttl_ms: 300_000, permissions: [admin, { permission: 'view-reports', grant_type: 'requires_approval', approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' }] },
    ],
    staff: [...base.staff, person('S_ADM', 'R_ADM'), person('S_VRA', 'R_VRA')],
  } as typeof base);
}

// ================================================================================================ tests

describe('[08c §6.5] GET /admin/queries/food-cost-days', () => {
  it('[08c #29] close / reopen / close on one date → 2 rows, newest first, closed flags; 1 statement; at most 62 days', async () => {
    await start();
    const D1 = today();
    const date = (kit!.hub.deps.state.get() as { business_day: { business_date: string } }).business_day.business_date;
    expect((await closeBusinessDay(kit!)).status).toBe(200);
    openDay(kit!.hub, { menu: kitMenu(), stock: KIT_STOCK }); // the same date: a second business day, still open
    const D2 = today();
    const r = await adminGet<FoodCostDays>('food-cost-days');
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.statements, '§6.5: 1 statement').toBe(1);
    expect(r.data).toEqual({
      days: [
        { business_day_id: D2, business_date: date, closed: false },
        { business_day_id: D1, business_date: date, closed: true },
      ],
    });
    // 70 more opens (raw, the hub stream): only the newest 62, newest first, still 1 statement
    const branch = kit!.hub.deps.config.provisioned!.branch_id;
    for (let i = 0; i < 70; i += 1) {
      const d = `2030-01-${String((i % 28) + 1).padStart(2, '0')}`;
      append(kit!.hub, [{ stream_type: 'hub', stream_id: branch, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
      append(kit!.hub, [{ stream_type: 'hub', stream_id: branch, event_type: 'BusinessDayOpened', payload: { business_date: d, units: {} } }], { actor: STAFF.manager });
    }
    const many = await adminGet<FoodCostDays>('food-cost-days');
    expect(many.statements).toBe(1);
    expect(many.data.days).toHaveLength(FOOD_COST_DAYS_LIMIT);
    expect(FOOD_COST_DAYS_LIMIT).toBe(62);
    const ids = dayIds();
    expect(many.data.days.map((d) => d.business_day_id)).toEqual(ids.slice(-62).reverse());
    expect(many.data.days[0]!.closed).toBe(false);
    expect(many.data.days.slice(1).every((d) => d.closed)).toBe(true);
  });
});

describe('[08c §6.6] GET /admin/queries/food-cost-day', () => {
  it('[08c #29] totals, FC % and FC % all, comps by category with eater names (staff from staff_names, meal people from the snapshot, archived too), voids, returned, staff meals voided / comped as two cells; 5 statements', async () => {
    await start();
    // FC_N: 5 naans at 100 each; comped: 1 staff meal (the Cashier ate), 1 owner meal (Ali Bhai), 1 owner meal (Old Friend, archived)
    const n = takeaway([{ order_item_id: 'FC_N', item_id: FX.naan, quantity: 5 }]);
    compLine(n, 'FC_N', 1, { comp_category: 'staff_meal', consumed_by: STAFF.cashier, consumed_by_kind: 'staff', reason_code: 'Staff food' });
    compLine(n, 'FC_N', 1, { comp_category: 'owner_meal', consumed_by: 'MP_ALI', consumed_by_kind: 'meal_person', reason_code: 'Owner' });
    compLine(n, 'FC_N', 1, { comp_category: 'owner_meal', consumed_by: 'MP_OLD', consumed_by_kind: 'meal_person', reason_code: 'Owner' });
    // FC_V: 3 naans voided — wastage, staff_meal, moved
    const v = takeaway([{ order_item_id: 'FC_V', item_id: FX.naan, quantity: 3 }]);
    voidLine(v, 'FC_V', 1, 'wastage');
    voidLine(v, 'FC_V', 1, 'staff_meal');
    voidLine(v, 'FC_V', 1, 'moved');
    // FC_R: 3 naans billed, 1 returned after the bill (C15)
    const r = takeaway([{ order_item_id: 'FC_R', item_id: FX.naan, quantity: 3 }]);
    for (const o of [n, v, r]) costAll(o); // before the closes: a cost row is first-wins (C4), so b1's appender skips them
    for (const o of [n, r]) await closeBill(kit!, { order_id: o });
    const sale = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = (SELECT bill_id FROM bill_orders WHERE order_id = ?) AND series = 'sale'`).pluck().get(r) as string;
    const asked = await post(kit!.hub, kit!.cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: sale, lines: [{ order_item_id: 'FC_R', units: 1 }], reason_code: 'cold' });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    expect((await answer(kit!.hub, kit!.manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);

    const revenue = netOf('FC_N') + netOf('FC_R');
    expect(netOf('FC_R')).toBe(2 * 3_000); // 3 billed − 1 credited
    const bp = (c: number) => Math.round((c * 10_000) / revenue); // positive: half away from zero = Math.round
    const cashierName = db().prepare('SELECT display_name FROM staff_names WHERE staff_id = ?').pluck().get(STAFF.cashier) as string;
    const d = await day();
    expect(d.business_day_id).toBe(today());
    expect(d.closed).toBe(false);
    expect(d.cost_label).toBe('menu');
    // sold: FC_N 2 + FC_R 3 (a return stays sold) = 500; comp 300; void waste 100; staff meal voided 100; moved nothing
    expect(d.totals).toEqual({
      revenue_minor: String(revenue), // a decimal string (§6.4's form; u3 reads number | string)
      sold_cost_minor: 500,
      comp_cost_minor: 300,
      comp_by_category: { staff_meal: 100, owner_meal: 200, guest_comp: 0, remake_quality: 0, other: 0 },
      void_waste_cost_minor: 100,
      staff_meal_voided_cost_minor: 100,
      fc_bp: bp(500),
      fc_all_bp: bp(500 + 300 + 100 + 100),
      coverage_bp: 10_000,
      unreliable: false,
      uncosted_lines: 0,
    });
    expect(d.uncovered_top).toEqual([]);
    expect(d.items).toEqual([{ item_id: FX.naan, name: 'Naan', line_kind: 'item', units_sold: 5, revenue_minor: String(revenue), cost_minor: 500, fc_bp: bp(500), status: 'costed' }]);
    expect(d.comps).toEqual([
      { order_item_id: 'FC_N', name: 'Naan', units: 1, comp_category: 'staff_meal', reason_code: 'Staff food', consumed_by_name: cashierName, consumed_by_kind: 'staff', cost_minor: 100 },
      { order_item_id: 'FC_N', name: 'Naan', units: 1, comp_category: 'owner_meal', reason_code: 'Owner', consumed_by_name: 'Ali Bhai', consumed_by_kind: 'meal_person', cost_minor: 100 },
      { order_item_id: 'FC_N', name: 'Naan', units: 1, comp_category: 'owner_meal', reason_code: 'Owner', consumed_by_name: 'Old Friend', consumed_by_kind: 'meal_person', cost_minor: 100 },
    ]);
    expect(d.voids).toEqual([
      { name: 'Naan', units: 1, disposition: 'wastage', cost_minor: 100 },
      { name: 'Naan', units: 1, disposition: 'staff_meal', cost_minor: 100 },
      { name: 'Naan', units: 1, disposition: 'moved', cost_minor: 100 },
    ]);
    expect(d.returned).toEqual([{ name: 'Naan', units: 1, reason_code: 'cold', cost_minor: 100 }]);
    // C11a / §7: no phone anywhere (the snapshot carries none; nothing adds one)
    expect(JSON.stringify(d)).not.toMatch(/phone/);
  });

  it('[07 §3.3, C-16, N-6] foodCostDayFrom(config, reads 1–4, staffNames) = the Food cost page\'s day, on a day with a comp (staff eater), voids and a return; a superset of staff names changes nothing; empty reads → an empty day, no throw', async () => {
    await start();
    const n = takeaway([{ order_item_id: 'FD_N', item_id: FX.naan, quantity: 3 }]);
    compLine(n, 'FD_N', 1, { comp_category: 'staff_meal', consumed_by: STAFF.cashier, consumed_by_kind: 'staff', reason_code: 'Staff food' });
    const v = takeaway([{ order_item_id: 'FD_V', item_id: FX.naan, quantity: 2 }]);
    voidLine(v, 'FD_V', 1, 'wastage');
    const r = takeaway([{ order_item_id: 'FD_R', item_id: FX.naan, quantity: 2 }]);
    for (const o of [n, v, r]) costAll(o);
    for (const o of [n, r]) await closeBill(kit!, { order_id: o });
    const sale = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = (SELECT bill_id FROM bill_orders WHERE order_id = ?) AND series = 'sale'`).pluck().get(r) as string;
    const asked = await post(kit!.hub, kit!.cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: sale, lines: [{ order_item_id: 'FD_R', units: 1 }], reason_code: 'cold' });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    expect((await answer(kit!.hub, kit!.manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);

    const page = await day();
    const id = today();
    const lines = readDayLines(db(), id);
    const orderIds = [...new Set(lines.map((l) => l.order_id))];
    const invoiceLines = readDayInvoiceLines(db(), orderIds);
    const events = readDayOrderEvents(db(), orderIds, ['ItemVoided', 'LineComped']);
    const dayRows = db().prepare(FOOD_COST_DAY_RETURNS_SQL).all({ business_day_id: id, bill_ids: JSON.stringify([...new Set(invoiceLines.map((i) => i.bill_id))]) }) as DayReturnRow[];
    const allStaff = db().prepare('SELECT staff_id FROM staff_names').pluck().all() as string[]; // 07's read 13: a superset
    expect(foodCostDayFrom(branchConfig(), { lines, invoiceLines, events, dayRows }, staffNamesOf(db(), allStaff))).toEqual(page);
    expect(page.comps[0]!.consumed_by_name).not.toBeNull(); // the eater's name reached both

    const empty = foodCostDayFrom(branchConfig(), { lines: [], invoiceLines: [], events: [], dayRows: [] }, {});
    expect(empty.items).toEqual([]);
    expect(empty.comps).toEqual([]);
  });

  it('[08c #29] statement 4 reads the returns by bill_returns_bill; an older LineComped without the 08c fields reads as other, no eater (#27)', async () => {
    await start();
    const plan = (db().prepare(`EXPLAIN QUERY PLAN ${FOOD_COST_DAY_RETURNS_SQL}`).all({ business_day_id: today(), bill_ids: '["B1"]' }) as Array<{ detail: string }>).map((p) => p.detail).join('\n');
    expect(plan).toMatch(/bill_returns_bill/);
    const n = takeaway([{ order_item_id: 'OL_N', item_id: FX.naan, quantity: 2 }]);
    compLine(n, 'OL_N', 1);
    costAll(n);
    const d = await day();
    expect(d.comps).toEqual([{ order_item_id: 'OL_N', name: 'Naan', units: 1, comp_category: 'other', reason_code: 'quality', consumed_by_name: null, consumed_by_kind: null, cost_minor: 100 }]);
    expect(d.totals.comp_by_category.other).toBe(100);
    // the day still open and nothing billed: revenue 0 → FC % "—" (null), coverage 10 000
    expect(d.totals).toMatchObject({ revenue_minor: '0', fc_bp: null, fc_all_bp: null, coverage_bp: 10_000 });
  });

  it('[08c #29] deal rows (M-7): one items[] row with the deal\'s revenue and its parts\' cost, no part rows; a deal comp → one comps[] row with the parts\' comp cost', async () => {
    await start();
    const dl = dealX2(kit!.hub, { prefix: 'FD' }); // header ×2, karahi part ×2, naan part ×4
    compLine(dl.order_id, dl.deal, 1, { comp_category: 'guest_comp', reason_code: 'Guest' });
    compLine(dl.order_id, dl.karahiPart, 1, { comp_category: 'guest_comp', reason_code: 'Guest' });
    compLine(dl.order_id, dl.naanPart, 2, { comp_category: 'guest_comp', reason_code: 'Guest' });
    // the header's dealCost (informational, never summed, C1) 9 999; karahi part 400 each, naan part 100 each
    costAll(dl.order_id, { [dl.deal]: { line_cost_minor: 9_999 }, [dl.karahiPart]: { line_cost_minor: 800 } });
    await closeBill(kit!, { order_id: dl.order_id });
    const revenue = netOf(dl.deal);
    expect(revenue).toBeGreaterThan(0);
    const d = await day();
    expect(d.items).toEqual([{ deal_id: FX.deal, name: 'Karahi combo', line_kind: 'deal', units_sold: 1, revenue_minor: String(revenue), cost_minor: 600, fc_bp: Math.round((600 * 10_000) / revenue), status: 'costed' }]);
    expect(d.comps).toEqual([{ order_item_id: dl.deal, name: 'Karahi combo', units: 1, comp_category: 'guest_comp', reason_code: 'Guest', consumed_by_name: null, consumed_by_kind: null, cost_minor: 600 }]);
    expect(d.totals).toMatchObject({ revenue_minor: String(revenue), sold_cost_minor: 600, comp_cost_minor: 600, comp_by_category: { staff_meal: 0, owner_meal: 0, guest_comp: 600, remake_quality: 0, other: 0 }, coverage_bp: 10_000 });
  });

  it('[20 P-16] a dish by order type, only when the branch has prices by order type: the parts add up to the row, in the same 5 statements', async () => {
    await start();
    const t1 = takeaway([{ order_item_id: 'BT_T', item_id: FX.naan, quantity: 2 }]);
    const p1 = appendOrder(kit!.hub, { order_type: 'parking', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'BT_P', item_id: FX.naan, quantity: 3 }] }).order_id;
    const dl = dealX2(kit!.hub, { prefix: 'BT' });
    for (const o of [t1, p1, dl.order_id]) costAll(o);
    for (const o of [t1, p1, dl.order_id]) await closeBill(kit!, { order_id: o });
    const plain = await day();
    expect(plain.items.some((i) => 'by_type' in i)).toBe(false);

    useConfig({}, { ...branchConfig()!, type_prices: { parking: { items: { [FX.naan]: 5_000 } } } } as BranchConfig);
    const d = await day(); // `day` holds the call to 5 statements
    const naan = d.items.find((i) => 'item_id' in i && i.item_id === FX.naan)!;
    expect(naan.by_type).toEqual([
      { order_type: 'takeaway', sold: 2, sales_minor: String(netOf('BT_T')), cost_minor: 200 },
      { order_type: 'parking', sold: 3, sales_minor: String(netOf('BT_P')), cost_minor: 300 },
    ]);
    for (const row of d.items) {
      expect(row.by_type!.reduce((n, x) => n + x.sold, 0)).toBe(row.units_sold);
      expect(row.by_type!.reduce((n, x) => n + BigInt(x.sales_minor), 0n).toString()).toBe(row.revenue_minor);
      expect(row.by_type!.reduce((n, x) => n + x.cost_minor!, 0)).toBe(row.cost_minor);
    }
    const bare = d.items.map(({ by_type: _by, ...row }) => (void _by, row));
    expect({ ...d, items: bare }).toEqual(plain);
  });

  it('[07 v0.9.8 §22 Q-19] a removed deal and a voided deal (header + parts, as the cascade writes them) are never sold: no deal row, no part units in any item row', async () => {
    await start();
    const removed = dealX2(kit!.hub, { prefix: 'RD' }); // header ×2, karahi part ×2, naan part ×4
    const voided = dealX2(kit!.hub, { prefix: 'VD' });
    const n = takeaway([{ order_item_id: 'Q19_N', item_id: FX.naan, quantity: 3 }]); // 3 naan really sold
    // 02b ledger cascade: one ItemRemoved / ItemVoided per line, the header and each part
    const cascade = (o: { order_id: string; deal: string; karahiPart: string; naanPart: string }, event_type: 'ItemRemoved' | 'ItemVoided') =>
      append(
        kit!.hub,
        [
          [o.deal, 2],
          [o.karahiPart, 2],
          [o.naanPart, 4],
        ].map(([order_item_id, units]) => ({ stream_type: 'order', stream_id: o.order_id, event_type, payload: { order_item_id, units, ...(event_type === 'ItemVoided' ? { disposition: 'wastage' } : {}) } })),
        { actor: STAFF.manager },
      );
    // the deal removed by the real command (02b planRemove cascades to its parts); the void as planVoid writes it
    const r = await post(kit!.hub, kit!.manager, 'remove-items', 'RemoveItems', { order_id: removed.order_id, lines: [{ order_item_id: removed.deal }] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(db().prepare('SELECT order_item_id, removed_units FROM order_lines WHERE order_id = ? ORDER BY order_item_id').all(removed.order_id)).toEqual([
      { order_item_id: removed.deal, removed_units: 2 },
      { order_item_id: removed.karahiPart, removed_units: 2 },
      { order_item_id: removed.naanPart, removed_units: 4 },
    ]);
    cascade(voided, 'ItemVoided');
    for (const o of [removed.order_id, voided.order_id, n]) costAll(o);
    await closeBill(kit!, { order_id: n });
    const d = await day();
    expect(d.items.find((i) => 'deal_id' in i)).toBeUndefined();
    expect(d.items.map((i) => [i.name, i.units_sold])).toEqual([['Naan', 3]]);
    expect(d.totals.sold_cost_minor).toBe(300); // the takeaway's 3 naan only
  });

  it('[08c #29] uncovered_top (Q-4): a karahi with "Less spicy" (no option recipe) → option_no_recipe; after an empty recipe is published for it → covered; the ten largest, grouped by item, with the first reason', async () => {
    await start();
    const k = takeaway([{ order_item_id: 'UC_K', item_id: FX.piece, item: opts(LESS) }]);
    const n = takeaway([{ order_item_id: 'UC_N', item_id: FX.naan, quantity: 2 }]);
    const s = takeaway([{ order_item_id: 'UC_S', item_id: FX.piece, item: opts(SPICY) }]);
    costAll(k, { UC_K: { cost_status: 'partial' } }); // plateCost: a recipe-less plain option makes the line partial (C17)
    costAll(s);
    for (const o of [k, n, s]) await closeBill(kit!, { order_id: o });
    // UC_N: no cost row — its costing failed (C2a); dropped here in case a bill-close appender costed it
    db().prepare('DELETE FROM sale_line_costs WHERE order_item_id = ?').run('UC_N');
    const before = await day();
    expect(before.totals.uncosted_lines).toBe(1);
    expect(before.uncovered_top).toEqual([
      { name: 'Chicken Karahi', reason: 'option_no_recipe', revenue_minor: netOf('UC_K') },
      { name: 'Naan', reason: 'no_cost_row', revenue_minor: netOf('UC_N') },
    ].sort((a, b) => b.revenue_minor - a.revenue_minor));
    expect(before.totals.unreliable).toBe(true);
    expect(before.items.find((i) => 'item_id' in i && i.item_id === FX.piece)?.status).toBe('partial');

    // an empty recipe for "Less spicy" is published; a karahi costed under it is covered
    useConfig({ lessRecipe: true });
    OV[LESS] = 'V-LESS';
    try {
      const k2 = takeaway([{ order_item_id: 'UC_K2', item_id: FX.piece, item: opts(LESS) }]);
      costAll(k2);
      await closeBill(kit!, { order_id: k2 });
    } finally {
      delete OV[LESS];
    }
    const after = await day();
    expect(after.uncovered_top.map((u) => [u.name, u.reason, u.revenue_minor])).toEqual(
      [
        ['Chicken Karahi', 'option_no_recipe', netOf('UC_K')], // only the first karahi: UC_K2 is covered
        ['Naan', 'no_cost_row', netOf('UC_N')],
      ].sort((a, b) => (b[2] as number) - (a[2] as number)),
    );
  });

  it('[08 #65; C17, owner D-8] the delivery charge: not in the percentage nor in "Why not covered"; its row, the revenue and FC % as before; the owner view\'s day takes the same', async () => {
    await start();
    withCharge();
    const order_id = takeaway([{ order_item_id: 'DC_F', item_id: FX.naan, quantity: 1 }, { order_item_id: 'DC_C', item_id: FX.ready, quantity: 1 }]);
    costAll(order_id, { DC_F: { line_cost_minor: 41_000 }, DC_C: { cost_status: 'no_recipe', line_cost_minor: 0 } });
    await closeBill(kit!, { order_id });
    const chargeRow = (d: FoodCostDay) => d.items.find((i) => 'item_id' in i && i.item_id === FX.ready);

    withCharge(null);
    const before = await day();
    expect(before.totals).toMatchObject({ coverage_bp: 9_268, unreliable: true, revenue_minor: '205000', fc_bp: 2_000 });
    expect(before.uncovered_top).toEqual([{ name: 'Water', reason: 'item_no_recipe', revenue_minor: 15_000 }]);

    withCharge();
    const after = await day();
    expect(after.totals).toEqual({ ...before.totals, coverage_bp: 10_000, unreliable: false });
    expect(after.uncovered_top).toEqual([]);
    expect(chargeRow(after)).toMatchObject({ status: 'no_recipe', revenue_minor: '15000' });
    expect(after.items).toEqual(before.items);
    const { doc } = await build(kit!.hub, today());
    expect(doc.sums.items_meta).toMatchObject({ coverage_bp: 10_000, revenue_minor: 205_000 });
  });

  it('[08c #29] comps[] trimmed by a later void latest-first (02b §3.4: a void takes comped units last; compCategoriesOf\'s rule), a row kept at 0 units; Σ comps[] cost = comp_cost_minor', async () => {
    await start();
    const n = takeaway([{ order_item_id: 'TR_N', item_id: FX.naan, quantity: 3 }]);
    compLine(n, 'TR_N', 1, { comp_category: 'guest_comp', reason_code: 'Guest' });
    compLine(n, 'TR_N', 1, { comp_category: 'staff_meal', consumed_by: STAFF.cashier, consumed_by_kind: 'staff', reason_code: 'Staff food' });
    voidLine(n, 'TR_N', 2, 'wastage'); // takes the 1 uncomped unit, then 1 comped unit: 1 comped unit left
    costAll(n);
    const d = await day();
    expect(d.comps.map((c) => [c.comp_category, c.units, c.cost_minor])).toEqual([
      ['guest_comp', 1, 100], // the earliest comp kept
      ['staff_meal', 0, 0], // the latest trimmed to 0, still listed
    ]);
    expect(d.totals.comp_cost_minor).toBe(100);
    expect(d.comps.reduce((sum, c) => sum + (c.cost_minor ?? 0), 0)).toBe(d.totals.comp_cost_minor);
    expect(d.totals.comp_by_category).toMatchObject({ guest_comp: 100, staff_meal: 0 });
  });

  it('[08c #29] a remake\'s live units land in comp category remake_quality (C14); the original stays sold', async () => {
    await start();
    const r = await returnedLine(kit!, 'remake', { prefix: 'RQ' });
    costAll(r.order_id);
    const d = await day();
    expect(d.totals).toMatchObject({ comp_cost_minor: 100, comp_by_category: { staff_meal: 0, owner_meal: 0, guest_comp: 0, remake_quality: 100, other: 0 }, sold_cost_minor: 100 });
    expect(d.comps).toEqual([]); // no LineComped: a remake is a comp by C14, not a comps[] row
  });

  it('[08c #29] uncovered_top precedence (§6.6): one item\'s lines with different reasons → no_cost_row before item_no_recipe before option_no_recipe before partial_cost', async () => {
    await start();
    // a third synthetic menu item (a naan clone) so each adjacent pair of the precedence has its own group
    const base = branchConfig()!;
    const naan = base.items.find((i) => i.item_id === FX.naan)!;
    useConfig({}, { ...base, items: [...base.items, { ...naan, item_id: 'I_PR', name: 'Paratha', sort_order: 130 }] });
    const ids = { item: null, options: [], linked: [] } as unknown as Line['recipe_version_ids'];
    const onr = (item: string) => ({ item, options: [{ option_id: LESS, recipe_version_id: null, quantity: 1 }], linked: [] }) as unknown as Line['recipe_version_ids'];
    const one = (order_item_id: string, item_id: string, over: Over | null) => {
      const o = takeaway([{ order_item_id, item_id }]);
      if (over !== null) costAll(o, { [order_item_id]: over });
      return o;
    };
    const orders = [
      // Karahi: no_cost_row + item_no_recipe → no_cost_row
      one('PR_K1', FX.piece, null),
      one('PR_K2', FX.piece, { cost_status: 'no_recipe', line_cost_minor: null, recipe_version_ids: ids }),
      // Naan: item_no_recipe + option_no_recipe → item_no_recipe
      one('PR_N1', FX.naan, { cost_status: 'partial', recipe_version_ids: onr('V-NAAN') }),
      one('PR_N2', FX.naan, { cost_status: 'no_recipe', line_cost_minor: null, recipe_version_ids: ids }),
      // Paratha: partial_cost + option_no_recipe → option_no_recipe
      one('PR_P1', 'I_PR', { cost_status: 'partial', recipe_version_ids: { item: 'V-NAAN', options: [], linked: [] } as unknown as Line['recipe_version_ids'] }),
      one('PR_P2', 'I_PR', { cost_status: 'partial', recipe_version_ids: onr('V-NAAN') }),
    ];
    for (const o of orders) await closeBill(kit!, { order_id: o });
    db().prepare('DELETE FROM sale_line_costs WHERE order_item_id = ?').run('PR_K1'); // no cost row (C2a)
    const d = await day();
    expect(Object.fromEntries(d.uncovered_top.map((u) => [u.name, u.reason]))).toEqual({
      'Chicken Karahi': 'no_cost_row',
      Naan: 'item_no_recipe',
      Paratha: 'option_no_recipe',
    });
  });

  it('[08c #29] uncovered_top reason recipe_not_in_config (owner 2026-12-08): a costed line whose recipe version is gone from the applied config (republished past the kept versions); a real partial stays partial_cost; coverage_bp and item status unchanged (AD-36)', async () => {
    await start();
    const base = branchConfig()!;
    const naan = base.items.find((i) => i.item_id === FX.naan)!;
    useConfig({}, { ...base, items: [...base.items, { ...naan, item_id: 'I_PR', name: 'Paratha', sort_order: 130 }, { ...naan, item_id: 'I_KU', name: 'Kulcha', sort_order: 131 }] });
    const old = { item: 'V-NAAN-1', options: [], linked: [] } as unknown as Line['recipe_version_ids']; // a superseded version no longer in the snapshot
    const live = { item: 'V-NAAN', options: [], linked: [] } as unknown as Line['recipe_version_ids']; // the clones' live version
    const one = (order_item_id: string, item_id: string, over: Over) => {
      const o = takeaway([{ order_item_id, item_id }]);
      costAll(o, { [order_item_id]: over });
      return o;
    };
    const orders = [
      one('RN_N', FX.naan, { recipe_version_ids: old }), // costed under V-NAAN-1 → recipe_not_in_config
      one('RN_K', FX.piece, {}), // costed under V-KAR (present) → covered
      one('RN_P1', 'I_PR', { recipe_version_ids: old }), // Paratha: recipe_not_in_config + partial_cost → recipe_not_in_config
      one('RN_P2', 'I_PR', { cost_status: 'partial', recipe_version_ids: live }),
      one('RN_Q', 'I_KU', { cost_status: 'partial', recipe_version_ids: live }), // Kulcha: a real partial (its version present) → partial_cost
    ];
    for (const o of orders) await closeBill(kit!, { order_id: o });
    const d = await day();
    expect(Object.fromEntries(d.uncovered_top.map((u) => [u.name, [u.reason, u.revenue_minor]]))).toEqual({
      Naan: ['recipe_not_in_config', netOf('RN_N')],
      Paratha: ['recipe_not_in_config', netOf('RN_P1') + netOf('RN_P2')],
      Kulcha: ['partial_cost', netOf('RN_Q')],
    });
    // AD-36 stands: only the karahi is covered; the exact bp, independent of the reason
    const total = ['RN_N', 'RN_K', 'RN_P1', 'RN_P2', 'RN_Q'].reduce((s, id) => s + netOf(id), 0);
    expect(d.totals.coverage_bp).toBe(Math.round((netOf('RN_K') * 10_000) / total));
    expect(d.totals.coverage_bp).toBeLessThan(10_000);
    const statusOf = (id: string) => d.items.find((i) => 'item_id' in i && i.item_id === id)?.status;
    expect([statusOf(FX.naan), statusOf(FX.piece), statusOf('I_PR'), statusOf('I_KU')]).toEqual(['partial', 'costed', 'partial', 'partial']);
  });

  it('[08c #29] sale_cost.recipe_not_in_config (owner 2026-12-08 (b)): one warn line per food-cost-day request that finds such lines — business_day_id, line count, capped distinct version ids; no names; none for an all-covered day, none on 403; 5 statements', async () => {
    await start();
    await withApprovalRole();
    const logged = () => kit!.hub.logs().split('\n').filter((l) => l.includes('sale_cost.recipe_not_in_config'));
    const k = takeaway([{ order_item_id: 'RL_K', item_id: FX.piece }]);
    costAll(k);
    await closeBill(kit!, { order_id: k });
    expect((await day()).totals.coverage_bp).toBe(10_000);
    expect(logged(), 'an all-covered day logs nothing').toEqual([]);

    const base = branchConfig()!;
    const naan = base.items.find((i) => i.item_id === FX.naan)!;
    useConfig({}, { ...base, items: [...base.items, { ...naan, item_id: 'I_PR', name: 'Paratha', sort_order: 130 }] });
    const gone = (v: string) => ({ recipe_version_ids: { item: v, options: [], linked: [] } as unknown as Line['recipe_version_ids'] });
    const n = takeaway([{ order_item_id: 'RL_N', item_id: FX.naan }]);
    costAll(n, { RL_N: gone('V-NAAN-1') });
    const p = takeaway([{ order_item_id: 'RL_P1', item_id: 'I_PR' }, { order_item_id: 'RL_P2', item_id: 'I_PR' }]);
    costAll(p, { RL_P1: gone('V-NAAN-1'), RL_P2: gone('V-NAAN-0') });
    for (const o of [n, p]) await closeBill(kit!, { order_id: o });
    // a fix line (C14) whose cost row names a gone version: dropped like every fix line, never counted
    const fx = await returnedLine(kit!, 'fix', { prefix: 'RLF' });
    cost(fx.order_id, [fx.served, fx.returned], { [fx.returned]: gone('V-FIX-GONE') });

    const denied = await adminGet(`food-cost-day?business_day_id=${today()}`, { staffId: 'S_ADM' });
    expect(denied.status).toBe(403);
    expect(denied.statements, 'refused before any read').toBe(0);
    expect(logged(), 'a refused request reads nothing and logs nothing').toEqual([]);
    const unknown = await adminGet('food-cost-day?business_day_id=NO_SUCH_DAY');
    expect(unknown.status).toBe(404);
    expect(unknown.statements, '404 after statement 4').toBe(4);
    expect(logged(), 'an unknown day logs nothing').toEqual([]);

    const d = await day(); // asserts 5 statements
    expect(d.uncovered_top.map((u) => u.reason)).toEqual(['recipe_not_in_config', 'recipe_not_in_config']);
    const lines = logged();
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(line).toMatchObject({ level: 40, msg: 'sale_cost.recipe_not_in_config', business_day_id: today(), count: 3, recipe_version_ids: ['V-NAAN-0', 'V-NAAN-1'] });
    expect(lines[0]).not.toMatch(/Naan"|Paratha|Chicken/); // ids only (§7, C11a)
  });

  it('[08c #29] sale_cost.recipe_not_in_config: more than 20 distinct gone versions → the first 20 sorted, the full line count; a throwing logger leaves the answer intact (200, the same body)', async () => {
    await start();
    const logged = () => kit!.hub.logs().split('\n').filter((l) => l.includes('sale_cost.recipe_not_in_config'));
    const ids = Array.from({ length: 21 }, (_, i) => `CAP_${String(i).padStart(2, '0')}`);
    const o = takeaway(ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan })));
    const vid = (i: number) => `V-GONE-${String(20 - i).padStart(2, '0')}`; // written in reverse order
    costAll(o, Object.fromEntries(ids.map((id, i) => [id, { recipe_version_ids: { item: vid(i), options: [], linked: [] } as unknown as Line['recipe_version_ids'] }])));
    await closeBill(kit!, { order_id: o });
    const normal = await day();
    const lines = logged();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ count: 21, recipe_version_ids: Array.from({ length: 20 }, (_, i) => `V-GONE-${String(i).padStart(2, '0')}`) });

    vi.spyOn(kit!.hub.app.log, 'warn').mockImplementation(() => {
      throw new Error('logger down');
    });
    const r = await adminGet<FoodCostDay>(`food-cost-day?business_day_id=${today()}`);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.data).toEqual(normal);
    expect(r.statements).toBe(5);
  });

  it('[08c #29] recipe_not_in_config only with versions to compare against: a config with no inventory versions (null / empty / inputs fell back) → partial_cost as before, no log', async () => {
    await start();
    const logged = () => kit!.hub.logs().split('\n').filter((l) => l.includes('sale_cost.recipe_not_in_config'));
    const k = takeaway([{ order_item_id: 'NV_K', item_id: FX.piece }]);
    costAll(k);
    await closeBill(kit!, { order_id: k });
    const base = branchConfig()!;
    const { inventory: _inv, ...bare } = base as BranchConfig & { inventory?: unknown };
    void _inv;
    swapBranchConfig({ config: bare as BranchConfig, snapshotHash: 'd'.repeat(64), configVersion: base.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
    const d = await day();
    expect(d.uncovered_top).toEqual([{ name: 'Chicken Karahi', reason: 'partial_cost', revenue_minor: netOf('NV_K') }]);
    expect(d.totals.coverage_bp).toBe(0);
    expect(logged()).toEqual([]);
  });

  it('[08c #29] recipe_not_in_config counts only uncovered lines: a stored option recipe id for an option not on the line (not in option_refs) does not uncover it — covered, no reason, no log', async () => {
    await start();
    const logged = () => kit!.hub.logs().split('\n').filter((l) => l.includes('sale_cost.recipe_not_in_config'));
    const k = takeaway([{ order_item_id: 'XO_K', item_id: FX.piece }]); // no options on the line
    costAll(k, { XO_K: { recipe_version_ids: { item: 'V-KAR', options: [{ option_id: SPICY, recipe_version_id: 'V-SPICY-OLD', quantity: 1 }], linked: [] } as unknown as Line['recipe_version_ids'] } });
    await closeBill(kit!, { order_id: k });
    const d = await day();
    expect(d.totals.coverage_bp).toBe(10_000);
    expect(d.uncovered_top).toEqual([]);
    expect(logged()).toEqual([]);
  });

  it('[08c #29] uncovered_top: more than ten uncovered items → exactly the ten largest revenues; a tie by name, plain code-unit order', async () => {
    await start();
    // 12 synthetic menu items (naan clones), uncosted: prices 1 000 … 10 000, and two at 12 000 named 'Xa' / 'XB'
    // (code-unit order puts 'XB' first; a locale compare would put 'Xa' first)
    const base = branchConfig()!;
    const naan = base.items.find((i) => i.item_id === FX.naan)!;
    const extra = [
      ...Array.from({ length: 10 }, (_, i) => ({ ...naan, item_id: `I_X${i + 1}`, name: `X${String(i + 1).padStart(2, '0')}`, sort_order: 100 + i, price_minor: (i + 1) * 1_000 })),
      { ...naan, item_id: 'I_XA', name: 'Xa', sort_order: 120, price_minor: 12_000 },
      { ...naan, item_id: 'I_XB', name: 'XB', sort_order: 121, price_minor: 12_000 },
    ];
    useConfig({}, { ...base, items: [...base.items, ...extra] });
    const orders = extra.map((it, i) => takeaway([{ order_item_id: `TOP_${i}`, item_id: it.item_id }]));
    for (const o of orders) await closeBill(kit!, { order_id: o });
    db().prepare(`DELETE FROM sale_line_costs WHERE order_item_id LIKE 'TOP\\_%' ESCAPE '\\'`).run(); // uncosted (C2a), whatever an appender did
    const d = await day();
    expect(d.uncovered_top).toHaveLength(10);
    expect(d.uncovered_top.map((u) => [u.name, u.reason, u.revenue_minor])).toEqual([
      ['XB', 'no_cost_row', 12_000],
      ['Xa', 'no_cost_row', 12_000],
      ...[10, 9, 8, 7, 6, 5, 4, 3].map((k) => [`X${String(k).padStart(2, '0')}`, 'no_cost_row', k * 1_000]),
    ]);
  });

  it('[08c #29] missing id → 400 with issues; unknown id → 404 BUSINESS_DAY_NOT_FOUND; open day → closed false, a closed day → true', async () => {
    await start();
    const missing = await adminGet('food-cost-day');
    expect(missing.status).toBe(400);
    expect(missing.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'business_day_id' }] } });
    const unknown = await adminGet('food-cost-day?business_day_id=NO_SUCH_DAY');
    expect(unknown.status).toBe(404);
    expect(unknown.error).toMatchObject({ code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: 'NO_SUCH_DAY' } });
    const D1 = today();
    expect((await day(D1)).closed).toBe(false);
    expect((await closeBusinessDay(kit!)).status).toBe(200);
    expect((await day(D1)).closed).toBe(true);
  });
});

describe('[00 H-1] view-reports on the admin Food cost reads and in the admin permissions', () => {

  it('[08c #29] no view-reports → 403 on both resources; a requires_approval grant is served (a read cannot be approved)', async () => {
    await start();
    await withApprovalRole();
    for (const resource of ['food-cost-days', `food-cost-day?business_day_id=${today()}`]) {
      const denied = await adminGet(resource, { staffId: 'S_ADM' });
      expect(denied.status, resource).toBe(403);
      expect(denied.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'view-reports' } });
      expect(denied.statements, `${resource}: refused before any read`).toBe(0);
      expect((await adminGet(resource, { staffId: 'S_VRA' })).status, resource).toBe(200);
      expect((await adminGet(resource, { staffId: STAFF.manager })).status, resource).toBe(200);
    }
  });

  it('[00 H-1] adminPermissions(): view-reports true for allowed and requires_approval, false for not_granted; the other four keys unchanged', async () => {
    await start();
    await withApprovalRole();
    const dir = currentDirectory(kit!.hub.app);
    expect(dir.adminPermissions(STAFF.manager)['view-reports']).toBe(true);
    expect(dir.adminPermissions('S_VRA')['view-reports']).toBe(true);
    expect(dir.adminPermissions('S_ADM')['view-reports']).toBe(false);
    expect(Object.keys(dir.adminPermissions(STAFF.manager)).sort()).toEqual(['close-business-day', 'manage-devices', 'manage-fiscal-settings', 'manage-staff', 'view-reports']);
  });
});
