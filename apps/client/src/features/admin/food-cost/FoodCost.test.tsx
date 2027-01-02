import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { fakeHub, ok, refused, STATUS, type Route } from '../kitchen-screens/test-hub';
import { createFoodCostApi } from './api';
import { FoodCostApp } from './FoodCost';
import type { FoodCostDay, FoodCostDays } from './types';

// 08 v1.4 Part C §6.5, §6.6 (client bullets), §8 item 4, C17, C18; test #35 (UI half): the hub admin Food cost page —
// a day list (newest first, closed / open), then a day detail. The query transport is mocked as the other hub admin
// page tests do (a fake hub answering by path). The side-nav entry and the home tile are the hub admin shell's
// (apps/hub/test/admin/admin-page.int.test.ts).

let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  m = mount();
});

afterEach(() => {
  m.unmount();
});

const LIST_PATH = '/admin/queries/food-cost-days';
const dayPath = (id: string) => `/admin/queries/food-cost-day?business_day_id=${id}`;

const DAYS: FoodCostDays = {
  days: [
    { business_day_id: 'BD-3', business_date: '2026-12-08', closed: false },
    { business_day_id: 'BD-2', business_date: '2026-12-07', closed: true },
    { business_day_id: 'BD-1', business_date: '2026-12-06', closed: true },
  ],
};

const DAY: FoodCostDay = {
  business_day_id: 'BD-2',
  business_date: '2026-12-07',
  closed: true,
  cost_label: 'menu',
  totals: {
    revenue_minor: '10000000',
    sold_cost_minor: 3_125_000,
    comp_cost_minor: 120_000,
    comp_by_category: { staff_meal: 45_000, owner_meal: 60_000, guest_comp: 15_000, remake_quality: 0, other: 0 },
    void_waste_cost_minor: 30_000,
    staff_meal_voided_cost_minor: 22_000,
    fc_bp: 3125,
    fc_all_bp: 3297,
    coverage_bp: 8200,
    unreliable: true,
    uncosted_lines: 4,
  },
  uncovered_top: [
    { name: 'Karahi (less spicy)', reason: 'option_no_recipe', revenue_minor: 1_240_000 },
    { name: 'Lassi', reason: 'item_no_recipe', revenue_minor: 300_000 },
    { name: 'Beef nihari', reason: 'partial_cost', revenue_minor: 200_000 },
    { name: 'Chai', reason: 'no_cost_row', revenue_minor: 50_000 },
  ],
  items: [
    { item_id: 'I-KAR', name: 'Chicken karahi', line_kind: 'item', units_sold: 12, revenue_minor: '3600000', cost_minor: 1_080_000, fc_bp: 3000, status: 'costed' },
    { deal_id: 'D-FAM', name: 'Family deal', line_kind: 'deal', units_sold: 3, revenue_minor: '900000', cost_minor: 310_000, fc_bp: 3444, status: 'partial' },
  ],
  comps: [
    { order_item_id: 'L1', name: 'Daal', units: 1, comp_category: 'staff_meal', reason_code: 'Staff meal', consumed_by_name: 'Bilal', consumed_by_kind: 'staff', cost_minor: 45_000 },
    { order_item_id: 'L2', name: 'Biryani', units: 2, comp_category: 'owner_meal', reason_code: 'Owner meal', consumed_by_name: 'Hamza Sahib', consumed_by_kind: 'meal_person', cost_minor: 60_000 },
    { order_item_id: 'L3', name: 'Kheer', units: 1, comp_category: 'guest_comp', reason_code: 'Birthday', consumed_by_name: null, consumed_by_kind: null, cost_minor: 15_000 },
  ],
  voids: [
    { name: 'Naan', units: 3, disposition: 'wastage', cost_minor: 6_000 },
    { name: 'Roti', units: 2, disposition: 'staff_meal', cost_minor: 22_000 },
    { name: 'Tikka', units: 1, disposition: 'moved', cost_minor: 0 },
  ],
  returned: [{ name: 'Seekh kebab', units: 1, reason_code: 'Too salty', cost_minor: 24_000 }],
};

function signIn(permissions: Record<string, boolean> = { 'view-reports': true }) {
  sessionStorage.setItem('admin_session_token', 'S1');
  sessionStorage.setItem('admin_staff_id', 'ST1');
  sessionStorage.setItem('admin_permissions', JSON.stringify(permissions));
}

function setup(routes: Record<string, Route | Response> = {}) {
  const hub = fakeHub({ [LIST_PATH]: ok(DAYS), [dayPath('BD-2')]: ok(DAY), 'GET /admin/queries/config-status': STATUS, ...routes });
  const api = createFoodCostApi({ fetch: hub.fetchFn, readDeviceToken: async () => 'TOK', readDeviceId: async () => 'D1', onSignedOut: () => {} });
  m.render(<FoodCostApp api={api} />);
  return hub;
}

const dayRows = () => [...m.container.querySelectorAll<HTMLElement>('[data-day]')];
const section = (name: string) => {
  const el = m.container.querySelector<HTMLElement>(`[data-section="${name}"]`);
  if (el === null) throw new Error(`no section ${name} in: ${m.text()}`);
  return el;
};
const cell = (name: string) => {
  const el = m.container.querySelector<HTMLElement>(`[data-total="${name}"]`);
  if (el === null) throw new Error(`no total ${name} in: ${m.text()}`);
  return el;
};

async function openDay(id: string) {
  m.click(dayRows().find((r) => r.dataset['day'] === id));
  await flush();
}

describe('hub admin Food cost (08 C§6.5, §6.6, §8 item 4; test #35 UI half)', () => {
  it('[08c #35] without an admin session the page shows the admin sign-in, titled Food cost', async () => {
    setup();
    await flush();
    expect(m.container.querySelector('.pos-appbar__title')?.textContent).toBe('Food cost');
    expect(dayRows()).toEqual([]);
  });

  it('[08c #35] [00 H-1] view-reports false, or a sign-in without the key (before H-1): the page says so and reads nothing', async () => {
    for (const permissions of [{ 'view-reports': false, 'manage-devices': true }, { 'manage-devices': true }] as Array<Record<string, boolean>>) {
      sessionStorage.clear();
      signIn(permissions);
      const hub = setup();
      await flush();
      expect(hub.reads(LIST_PATH), JSON.stringify(permissions)).toBe(0);
      expect(m.text()).toContain('You can’t see reports');
      expect(dayRows()).toEqual([]);
    }
  });

  it('[08c #35] list: food-cost-days read once, newest first as sent, each day with a Closed / Open badge', async () => {
    signIn();
    const hub = setup();
    await flush();
    expect(hub.reads(LIST_PATH)).toBe(1);
    expect(dayRows().map((r) => r.dataset['day'])).toEqual(['BD-3', 'BD-2', 'BD-1']);
    expect(dayRows()[0]!.textContent).toContain('2026-12-08');
    expect(dayRows()[0]!.textContent).toContain('Open');
    expect(dayRows()[1]!.textContent).toContain('Closed');
  });

  it('[08c #35] detail: "Sales (by order day)" with the C18 note, every money figure labelled "Menu cost", FC % and coverage', async () => {
    signIn();
    const hub = setup();
    await flush();
    await openDay('BD-2');
    expect(hub.reads(dayPath('BD-2'))).toBe(1);
    expect(cell('sales').textContent).toContain('Sales (by order day)');
    expect(cell('sales').textContent).toContain('Rs 100,000');
    expect(m.text()).toContain(
      'Can differ from the day report when a bill was carried, reopened or returned on another day; a bill still open on a later day adds its sales when it closes.',
    );
    expect(cell('sold').textContent).toContain('Menu cost');
    expect(cell('sold').textContent).toContain('Rs 31,250');
    expect(cell('comps').textContent).toContain('Menu cost');
    expect(cell('void_waste').textContent).toContain('Menu cost');
    expect(cell('fc').textContent).toContain('31.3 %');
    expect(cell('fc_all').textContent).toContain('33 %');
    expect(cell('coverage').textContent).toContain('82 %');
    expect(cell('uncosted').textContent).toContain('4');
    expect(m.text()).not.toContain('Day still open');
  });

  it('[08c #35] coverage_bp 8200 with unreliable → "Unreliable — recipes cover 82 % of sales", then the "Why not covered" list', async () => {
    signIn();
    setup();
    await flush();
    await openDay('BD-2');
    expect(m.text()).toContain('Unreliable — recipes cover 82 % of sales');
    const why = section('why');
    expect(why.textContent).toContain('Why not covered');
    expect([...why.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Karahi (less spicy) — option has no recipe — Rs 12,400',
      'Lassi — item has no recipe — Rs 3,000',
      'Beef nihari — cost is partial — Rs 2,000',
      'Chai — not costed — Rs 500',
    ]);
  });

  it('[08c #35] "—" when revenue is 0 (fc_bp and fc_all_bp null); no Unreliable mark at full coverage; open day → "Day still open — figures will change"', async () => {
    signIn();
    const open: FoodCostDay = {
      ...DAY,
      business_day_id: 'BD-3',
      business_date: '2026-12-08',
      closed: false,
      totals: { ...DAY.totals, revenue_minor: '0', sold_cost_minor: 0, fc_bp: null, fc_all_bp: null, coverage_bp: 10_000, unreliable: false, uncosted_lines: 0 },
      uncovered_top: [],
    };
    setup({ [dayPath('BD-3')]: ok(open) });
    await flush();
    await openDay('BD-3');
    expect(m.text()).toContain('Day still open — figures will change');
    expect(cell('fc').textContent).toContain('—');
    expect(cell('fc_all').textContent).toContain('—');
    expect(cell('sales').textContent).toContain('Rs 0');
    expect(m.text()).not.toContain('Unreliable');
    expect(m.container.querySelector('[data-section="why"]')).toBeNull();
  });

  it('[08c #35] items table; comps grouped by Kind with the eater name; voids by disposition; staff meals voided / comped side by side; returned after the bill', async () => {
    signIn();
    setup();
    await flush();
    await openDay('BD-2');
    const items = section('items');
    expect(items.textContent).toContain('Chicken karahi');
    expect(items.textContent).toContain('Rs 36,000');
    expect(items.textContent).toContain('Rs 10,800');
    expect(items.textContent).toContain('30 %');
    expect(items.textContent).toContain('Family deal');
    expect(items.textContent).toContain('Partial');

    const comps = section('comps');
    const groups = [...comps.querySelectorAll<HTMLElement>('[data-kind]')];
    expect(groups.map((g) => g.dataset['kind'])).toEqual(['staff_meal', 'owner_meal', 'guest_comp']);
    expect(groups[0]!.textContent).toContain('Staff meal');
    expect(groups[0]!.textContent).toContain('Bilal');
    expect(groups[1]!.textContent).toContain('Owner meal');
    expect(groups[1]!.textContent).toContain('Hamza Sahib');
    expect(groups[2]!.textContent).toContain('Guest (free)');
    expect(groups[2]!.textContent).toContain('Birthday');

    const voids = section('voids');
    expect([...voids.querySelectorAll<HTMLElement>('[data-disposition]')].map((g) => g.dataset['disposition'])).toEqual(['wastage', 'staff_meal', 'moved']);
    expect(voids.textContent).toContain('Wastage');
    expect(voids.textContent).toContain('Naan');

    const meals = section('staff_meals');
    expect(cell('staff_meals_voided').textContent).toContain('Staff meals — voided');
    expect(cell('staff_meals_voided').textContent).toContain('Rs 220');
    expect(cell('staff_meals_comped').textContent).toContain('Staff meals — comped');
    expect(cell('staff_meals_comped').textContent).toContain('Rs 450');
    expect(meals.contains(cell('staff_meals_voided')) && meals.contains(cell('staff_meals_comped'))).toBe(true);

    const returned = section('returned');
    expect(returned.textContent).toContain('Returned after the bill');
    expect(returned.textContent).toContain('Seekh kebab');
    expect(returned.textContent).toContain('Too salty');
  });

  it('[20 P-16] a dish sold at prices by order type opens into its types; a dish without them stays a plain row', async () => {
    signIn();
    const items_by_type = [
      { ...DAY.items[0]!, by_type: [{ order_type: 'dine_in' as const, sold: 10, sales_minor: '2940000', cost_minor: 900_000 }, { order_type: 'delivery' as const, sold: 2, sales_minor: '660000', cost_minor: 180_000 }] },
      DAY.items[1]!,
    ];
    setup({ [dayPath('BD-2')]: ok({ ...DAY, items: items_by_type }) });
    await flush();
    await openDay('BD-2');
    const items = section('items');
    expect(items.querySelectorAll('[data-by-type]')).toHaveLength(0);
    expect(items.querySelector('[data-item="D-FAM"]')!.tagName).toBe('DIV');
    m.click(items.querySelector<HTMLButtonElement>('button[data-item="I-KAR"]')!);
    await flush();
    const types = [...items.querySelectorAll<HTMLElement>('[data-by-type]')];
    expect(types.map((x) => x.dataset['byType'])).toEqual(['dine_in', 'delivery']);
    expect(types[1]!.textContent).toBe('Delivery2Rs 6,600Rs 1,80027.3 %');
  });

  it('[08c #35] a comp cost without a comps[] row (a remake → remake_quality, AD-39) still makes its Kind group, never "None"; a returned reason code reads by its billing label', async () => {
    signIn();
    const remake: FoodCostDay = {
      ...DAY,
      totals: { ...DAY.totals, comp_cost_minor: 45_000, comp_by_category: { staff_meal: 0, owner_meal: 0, guest_comp: 0, remake_quality: 45_000, other: 0 } },
      comps: [],
      returned: [{ name: 'Seekh kebab', units: 1, reason_code: 'cold', cost_minor: 24_000 }],
    };
    setup({ [dayPath('BD-2')]: ok(remake) });
    await flush();
    await openDay('BD-2');
    const comps = section('comps');
    expect([...comps.querySelectorAll<HTMLElement>('[data-kind]')].map((g) => g.dataset['kind'])).toEqual(['remake_quality']);
    expect(comps.textContent).toContain('Remake / quality');
    expect(comps.textContent).toContain('Rs 450');
    expect(comps.textContent).not.toContain('None');
    expect(section('returned').textContent).toContain('Cold / not fresh');
    expect(section('returned').textContent).not.toContain('cold');
  });

  it('[08c #35] "All days" goes back to the list without a new read; a refused detail shows its error', async () => {
    signIn();
    const hub = setup({ [dayPath('BD-1')]: refused(403, 'PERMISSION_DENIED', { permission: 'view-reports' }) });
    await flush();
    await openDay('BD-2');
    m.click(m.button('All days'));
    await flush();
    expect(dayRows()).toHaveLength(3);
    expect(hub.reads(LIST_PATH)).toBe(1);
    await openDay('BD-1');
    expect(m.container.querySelector('[role="alert"]')?.textContent).toContain('Could not read the food cost.');
  });
});
