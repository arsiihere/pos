// @vitest-environment node
import './node-dom';
import '../../hub/test/helpers/no-cloud-network'; // AD-29: the in-process hub never reaches the cloud
import type { BranchConfig, OrderCostedPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from './dom';
import { resetFiscalAdapters } from '../../hub/src/billing/fiscal/port';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { answer, appendOrder, billingDirectory, FX, post, STAFF } from '../../hub/test/billing/fixtures';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice, seedDirectory } from '../../hub/test/helpers/test-hub';
import { closeBill, closeBusinessDay, KIT_STOCK, kitMenu, startKit, type Kit } from '../../hub/test/inventory/fixtures/bills';
import { writeOrderCosted } from '../../hub/test/inventory/fixtures/order-costed';
import { append, openDay } from '../../hub/test/voids/fixtures';
import { createFoodCostApi, type FoodCostApi } from '../src/features/admin/food-cost/api';
import { FoodCostApp } from '../src/features/admin/food-cost/FoodCost';
import type { FoodCostDay } from '../src/features/admin/food-cost/types';

// 08 v1.4 Part C §6.5, §6.6 (client bullets), §8 item 4, C17, C18; 00 row H-1; test #35 (UI half) against the REAL hub
// (in apps/client/test/, not src/: S35 f keeps hub imports out of the browser tree):
// the page's transport goes to an in-process test hub (`app.inject`), so the sign-in (POST /admin/auth → the real
// `adminPermissions()`, `view-reports`) and both reads are q2's real handlers (apps/hub/src/inventory/queries/
// food-cost.ts) over real orders, bills, comps, voids and a return. Cost rows are `OrderCosted` events written through
// the hub's writer before the closes (first wins, C4), as q2's own tests do. The node environment + node-dom: under
// jsdom vite's web transform breaks the hub's `new URL(…, import.meta.url)`.

let kit: Kit | undefined;
let m: Mounted | undefined;

afterEach(async () => {
  m?.unmount();
  m = undefined;
  swapBranchConfig(null);
  resetFiscalAdapters();
  sessionStorage.clear();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
const LESS = 'O_LESS'; // "Less spicy": a plain option without a recipe

const stock = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
const rline = (id: string, qty: number) => ({ stock_item_id: id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' });
const version = (id: string, owner_id: string, lines: unknown[]) => ({
  recipe_version_id: id, status: 'published', owner_type: 'menu_item', owner_id, basis: 'per_unit', base_qty: null, measure_unit: null,
  recipe_archived: false, batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1_700_000_000_000, lines,
});
/** The inventory key + meal people on the applied snapshot; `naanRecipe: false` drops V-NAAN (a later config). */
function useConfig(o: { naanRecipe?: boolean } = {}): void {
  const base = branchConfig()!;
  const recipes = [...(o.naanRecipe === false ? [] : [version('V-NAAN', FX.naan, [rline('flour', 100)])]), version('V-KAR', FX.piece, [rline('beef', 250)])];
  const inventory = { items: [stock('flour'), stock('beef')], units: [], prices: [], yields: [], recipes };
  const meal_people = [{ meal_person_id: 'MP_ALI', name: 'Ali Bhai', active: true }];
  swapBranchConfig({ config: { ...base, inventory, meal_people } as BranchConfig, snapshotHash: 'c'.repeat(64), configVersion: base.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}

type Line = OrderCostedPayload['lines'][number];
const RV: Record<string, string> = { [FX.naan]: 'V-NAAN', [FX.piece]: 'V-KAR' };
const placingDay = (added_seq: number) => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' AND seq < ? ORDER BY seq DESC LIMIT 1`).pluck().get(added_seq) as string;

/** Every line of the order costed at 100 per unit; `partial` lines are costed partial (a recipe-less plain option, C17). */
function costAll(order_id: string, partial: string[] = []): void {
  const rows = db().prepare('SELECT order_item_id, line_kind, parent_order_item_id, item_id, deal_id, sale_unit, units, return_of, added_seq, quantity FROM order_lines WHERE order_id = ? ORDER BY added_seq').all(order_id) as Array<Omit<Line, 'business_day_id' | 'recipe_version_ids' | 'line_cost_minor' | 'cost_status'>>;
  const lines: Line[] = rows.map((r) => ({
    ...r,
    business_day_id: placingDay(r.added_seq),
    recipe_version_ids: { item: (r.item_id === null ? null : RV[r.item_id]) ?? null, options: partial.includes(r.order_item_id) ? [{ option_id: LESS, recipe_version_id: null, quantity: 1 }] : [], linked: [] },
    line_cost_minor: 100 * r.units,
    cost_status: partial.includes(r.order_item_id) ? 'partial' : 'costed',
  }));
  writeOrderCosted(kit!.hub, { order_id, trigger: 'bill_close', bill_id: null, cost_basis: 'menu', config_version: branchConfig()?.config_version ?? null, snapshot_hash: 'c'.repeat(64), lines });
}

const takeaway = (lines: Parameters<typeof appendOrder>[1]['lines']) => appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines }).order_id;
const voidLine = (order_id: string, order_item_id: string, units: number, disposition: string) =>
  append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemVoided', payload: { order_item_id, units, disposition } }], { actor: STAFF.manager });
const compLine = (order_id: string, order_item_id: string, meta: Record<string, unknown>) =>
  append(kit!.hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'LineComped', payload: { order_item_id, units: 1, value_minor: 0, note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null, ...meta } }], { actor: STAFF.manager });

/** The page's transport → the in-process hub. */
function hubFetch(input: string, init?: RequestInit): Promise<Response> {
  return kit!.hub.app
    .inject({ method: (init?.method ?? 'GET') as 'GET' | 'POST', url: input, headers: (init?.headers ?? {}) as Record<string, string>, ...(init?.body === undefined ? {} : { payload: String(init.body) }) })
    .then((res) => new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } }));
}

/** A real admin sign-in of `staffId` on a listed tablet (POST /admin/auth: session + the effective permissions). */
async function signedIn(staffId: string, pin: string): Promise<{ api: FoodCostApi; reads: string[] }> {
  const tablet = pairDevice(kit!.hub, { type: 'tablet', profile: { access: 'listed', staff_ids: [staffId], screens: ['manager'] } });
  const reads: string[] = [];
  const api = createFoodCostApi({
    fetch: (url, init) => {
      if ((init?.method ?? 'GET') === 'GET') reads.push(url);
      return hubFetch(url, init);
    },
    readDeviceToken: async () => tablet.token,
    readDeviceId: async () => tablet.deviceId,
    onSignedOut: () => {},
  });
  const login = await api.login(staffId, pin);
  expect(login.ok, JSON.stringify(login)).toBe(true);
  return { api, reads };
}

/** Day D1 (closed): naans with a staff meal and an owner meal comped, two voided (wastage, staff meal), a karahi "less
 *  spicy" (no option recipe → uncovered), naans with one returned after the bill. Day D2 open with nothing sold. */
async function twoDays(o: { naanRecipe?: boolean } = {}): Promise<{ d1: string; d2: string }> {
  kit = await startKit();
  useConfig();
  const n = takeaway([
    { order_item_id: 'U3_N', item_id: FX.naan, quantity: 5 },
    { order_item_id: 'U3_V', item_id: FX.naan, quantity: 3 },
  ]);
  compLine(n, 'U3_N', { comp_category: 'staff_meal', consumed_by: STAFF.cashier, consumed_by_kind: 'staff', reason_code: 'Staff food' });
  compLine(n, 'U3_N', { comp_category: 'owner_meal', consumed_by: 'MP_ALI', consumed_by_kind: 'meal_person', reason_code: 'Owner' });
  voidLine(n, 'U3_V', 1, 'wastage');
  voidLine(n, 'U3_V', 1, 'staff_meal');
  const k = takeaway([{ order_item_id: 'U3_K', item_id: FX.piece, item: { options: [{ option_id: LESS, modifier_group_id: 'M_PLAIN', name: 'Less spicy', price_minor: 0, quantity: 1, charge_minor: 0 }] } }]);
  const r = takeaway([{ order_item_id: 'U3_R', item_id: FX.naan, quantity: 3 }]);
  costAll(n);
  costAll(k, ['U3_K']);
  costAll(r);
  for (const o of [n, k, r]) await closeBill(kit, { order_id: o });
  const sale = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = (SELECT bill_id FROM bill_orders WHERE order_id = ?) AND series = 'sale'`).pluck().get(r) as string;
  const asked = await post(kit.hub, kit.cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: sale, lines: [{ order_item_id: 'U3_R', units: 1 }], reason_code: 'cold' });
  expect(asked.status, JSON.stringify(asked.error)).toBe(200);
  expect((await answer(kit.hub, kit.manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);
  const ids = () => db().prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq`).pluck().all() as string[];
  const d1 = ids().at(-1)!;
  expect((await closeBusinessDay(kit)).status).toBe(200);
  openDay(kit.hub, { menu: kitMenu(), stock: KIT_STOCK });
  // openDay applies its own menu snapshot, without the inventory key and the meal people, so the config is applied
  // again. With `naanRecipe: false` that config has inventory but no V-NAAN: D1's costed naan rows then name a recipe
  // version the applied config no longer holds → uncovered as `recipe_not_in_config` (C17, AD-44). (With no inventory
  // key at all q2 falls back to `partial_cost`.) Without the meal people Ali Bhai's name would be gone too.
  useConfig(o);
  return { d1, d2: ids().at(-1)! };
}

const dayRows = () => [...m!.container.querySelectorAll<HTMLElement>('[data-day]')];
const cell = (name: string) => m!.container.querySelector<HTMLElement>(`[data-total="${name}"]`)?.textContent ?? '';
const section = (name: string) => m!.container.querySelector<HTMLElement>(`[data-section="${name}"]`);

async function render(api: FoodCostApi): Promise<void> {
  m = mount();
  m.render(<FoodCostApp api={api} />);
  await flush(8);
}
async function openDayRow(id: string): Promise<void> {
  m!.click(dayRows().find((r) => r.dataset['day'] === id));
  await flush(8);
}

describe('hub admin Food cost on the real hub (08 C§6.5, §6.6, §8 item 4; H-1; test #35 UI half)', () => {
  it('[08c #35] a Manager (view-reports allowed): list newest first with Open / Closed; the closed day reads "Menu cost", "Sales (by order day)" + note, Unreliable with the "Why not covered" list, comps by Kind with eater names, voids, staff meals voided / comped, returned', async () => {
    const { d1, d2 } = await twoDays();
    const { api, reads } = await signedIn(STAFF.manager, PIN.b);
    expect(api.canViewReports()).toBe(true);
    await render(api);
    expect(dayRows().map((r) => r.dataset['day'])).toEqual([d2, d1]);
    expect(dayRows()[0]!.textContent).toContain('Open');
    expect(dayRows()[1]!.textContent).toContain('Closed');

    await openDayRow(d1);
    // Pinned (not read back from the payload). D1: 7 naans sold (U3_N 5 − 2 comped = 3, U3_V 3 − 2 voided = 1, U3_R 3,
    // one returned after the bill), covered; one karahi, its "Less spicy" option without a recipe → partial → uncovered
    // at 120 000 minor; coverage 2 000 bp. Costs: 100 per unit; sold 7 + 1 = 800; comps 100 + 100; void waste 100;
    // staff meal voided 100. (Revenue is the kit menu's, not pinned.)
    const real = (await api.day(d1)) as { ok: true; data: FoodCostDay };
    expect(real.data.totals).toMatchObject({
      sold_cost_minor: 800,
      comp_cost_minor: 200,
      comp_by_category: { staff_meal: 100, owner_meal: 100, guest_comp: 0, remake_quality: 0, other: 0 },
      void_waste_cost_minor: 100,
      staff_meal_voided_cost_minor: 100,
      coverage_bp: 2_000,
      unreliable: true,
      uncosted_lines: 0,
    });
    expect(typeof real.data.totals.revenue_minor).toBe('string'); // AD-39
    expect(real.data.uncovered_top).toEqual([{ name: 'Chicken Karahi', reason: 'option_no_recipe', revenue_minor: 120_000 }]);
    expect(m!.text()).not.toContain('Day still open');
    expect(cell('sales')).toContain('Sales (by order day)');
    expect(m!.text()).toContain('Can differ from the day report when a bill was carried, reopened or returned on another day; a bill still open on a later day adds its sales when it closes.');
    for (const name of ['sold', 'comps', 'void_waste']) expect(cell(name)).toContain('Menu cost');
    expect(cell('sold')).toContain('Rs 8');
    expect(cell('fc')).toMatch(/\d %/);
    expect(cell('coverage')).toContain('20 %');
    expect(m!.text()).toContain('Unreliable — recipes cover 20 % of sales');
    expect([...(section('why')?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual(['Chicken Karahi — option has no recipe — Rs 1,200']);

    const kinds = [...(section('comps')?.querySelectorAll<HTMLElement>('[data-kind]') ?? [])];
    expect(kinds.map((k) => k.dataset['kind'])).toEqual(['staff_meal', 'owner_meal']);
    expect(kinds[0]!.textContent).toContain('Staff meal');
    expect(kinds[0]!.textContent).toContain('Cashier');
    expect(kinds[1]!.textContent).toContain('Owner meal');
    expect(kinds[1]!.textContent).toContain('Ali Bhai');
    expect([...(section('voids')?.querySelectorAll<HTMLElement>('[data-disposition]') ?? [])].map((g) => g.dataset['disposition'])).toEqual(['wastage', 'staff_meal']);
    expect(cell('staff_meals_voided')).toContain('Staff meals — voided');
    expect(cell('staff_meals_voided')).toContain('Rs 1');
    expect(cell('staff_meals_comped')).toContain('Staff meals — comped');
    expect(section('returned')?.textContent).toContain('Returned after the bill');
    expect(section('returned')?.textContent).toContain('Cold / not fresh'); // billing.return_reason.cold
    expect(section('items')?.textContent).toContain('Partial'); // the karahi
    expect(reads.filter((u) => u.includes('food-cost'))).toEqual(['/admin/queries/food-cost-days', `/admin/queries/food-cost-day?business_day_id=${d1}`, `/admin/queries/food-cost-day?business_day_id=${d1}`]);
  });

  it('[08c #35] [AD-44] a later config with inventory but without the naan\'s recipe version: "Why not covered" names the naans "recipe changed or missing in the current config, usage not counted"', async () => {
    const { d1 } = await twoDays({ naanRecipe: false });
    const { api } = await signedIn(STAFF.manager, PIN.b);
    await render(api);
    await openDayRow(d1);
    const real = (await api.day(d1)) as { ok: true; data: FoodCostDay };
    // pinned: karahi 120 000 (option without a recipe), the naans 30 000 (their costed rows name V-NAAN, gone); nothing covered
    expect(real.data.uncovered_top).toEqual([
      { name: 'Chicken Karahi', reason: 'option_no_recipe', revenue_minor: 120_000 },
      { name: 'Naan', reason: 'recipe_not_in_config', revenue_minor: 30_000 },
    ]);
    expect(real.data.totals.coverage_bp).toBe(0);
    expect([...(section('why')?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual([
      'Chicken Karahi — option has no recipe — Rs 1,200',
      'Naan — recipe changed or missing in the current config, usage not counted — Rs 300',
    ]);
    expect(m!.text()).toContain('Unreliable — recipes cover 0 % of sales');
  });

  it('[08c #35] the open day with no sales: "Day still open — figures will change", FC % "—" (revenue 0), no Unreliable mark', async () => {
    const { d2 } = await twoDays();
    const { api } = await signedIn(STAFF.manager, PIN.b);
    await render(api);
    await openDayRow(d2);
    expect(m!.text()).toContain('Day still open — figures will change');
    expect(cell('fc')).toContain('—');
    expect(cell('fc_all')).toContain('—');
    expect(cell('sales')).toContain('Rs 0');
    expect(m!.text()).not.toContain('Unreliable');
  });

  it('[08c #35] [00 H-1] an admin whose sign-in says view-reports false: the page says so and reads nothing (the hub would answer 403)', async () => {
    kit = await startKit();
    const dir = await billingDirectory({ directory_version: 2 }); // a newer version than startKit's, so it applies
    for (const s of dir.staff) if (s.staff_id === STAFF.manager) s.denied_permissions = ['view-reports'];
    await seedDirectory(kit.hub, dir);
    const { api, reads } = await signedIn(STAFF.manager, PIN.b);
    expect(api.canViewReports()).toBe(false);
    await render(api);
    expect(reads.filter((u) => u.includes('food-cost'))).toEqual([]);
    expect(m!.text()).toContain('You can’t see reports');
    const refused = await api.days();
    expect(refused).toMatchObject({ ok: false, error: { status: 403, code: 'PERMISSION_DENIED' } });
  });
});
