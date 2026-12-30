import type { InventoryDayResponse, PurchaseOrderWire } from '@pos/events';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { InventoryScreen } from '../inventory/InventoryScreen';
import { ALLOW, dayView, fakeHub, KEEPER, ok, setValue, shellFor } from '../inventory/test-fixtures';
import { ShellContext } from '../staff/shell/hooks';
import { order } from './test-fixtures';

// 15 v0.3 O-2, §8 S-1, S-6 (picture 54) on the Inventory page: the items counted once a week, and the ways to the orders.
// The day of the fixture, 9 Dec 2026, is a Wednesday (3).

let m: Mounted;
let hub: ReturnType<typeof fakeHub>;
beforeEach(() => {
  localStorage.clear();
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const weekly = (id: string, name: string, count_weekday: number, last = true): InventoryDayResponse['weekly_items'][number] =>
  ({ stock_item_id: id, name, stock_unit: 'g', units: [{ unit_name: 'kg', num: '1000', den: '1' }, { unit_name: 'g', num: '1', den: '1' }], count_weekday, count: null, last_count: last ? { business_date: '2026-12-02', qty_stock_units: 50_000 } : null }) as never;
async function open(items: InventoryDayResponse['weekly_items'], perms: string[] = [], orders: PurchaseOrderWire[] = []) {
  hub = fakeHub({ day: [ok(dayView({ weekly_items: items }))] });
  const api = { query: async (path: string) => ok(path === '/queries/forms' ? { left_out: 0, forms: [] } : { today: '2026-12-09', orders }) };
  m.render(
    <ShellContext.Provider value={{ ...shellFor({ ...KEEPER, ...Object.fromEntries(perms.map((p) => [p, ALLOW])) }), api } as never}>
      <InventoryScreen api={hub.api} />
    </ShellContext.Provider>,
  );
  await flush(8);
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

it('[15 S-6] on its weekday an item stands under the daily ones with its last count; saved with them, not in "N of M"', async () => {
  await open([weekly('RICE', 'Rice', 3), weekly('SALT', 'Salt', 3, false), weekly('SUGAR', 'Sugar', 5)]);
  const wk = $('.inv-wk')!;
  expect(wk.textContent).toContain('last counted on 2 Dec: 50 kg');
  expect(wk.querySelectorAll('.inv-crs > li')).toHaveLength(2);
  expect(m.container.textContent).toContain('2 of 4 counted');
  setValue($('[name="count.RICE"]'), '48');
  m.click([...m.container.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Save counts'))!);
  await flush(8);
  expect(hub.sent('count')).toMatchObject([{ entries: [{ stock_item_id: 'RICE', qty: { qty_num: 48, unit_name: 'kg' } }] }]);
});

it('[QA P8A-33] counted today for the first time: "Never counted." goes', async () => {
  const count = { qty_stock_units: 3_000, is_estimated: false, counted_by_name: 'Hamza', counted_at: Date.UTC(2026, 11, 9, 7, 9) };
  await open([{ ...weekly('SALT', 'Salt', 3, false), count } as never, weekly('SUGAR', 'Sugar', 3, false)]);
  expect($('[data-item="SALT"]')!.textContent).toContain('3 kg');
  expect($('[data-item="SALT"]')!.textContent).not.toContain('Never counted.');
  expect($('[data-item="SUGAR"]')!.textContent).toContain('Never counted.');
});
it('[QA P8A-26] in Urdu the units of the count rows are Urdu, as in picture 54', async () => {
  setLanguage('ur');
  await open([weekly('RICE', 'Rice', 3)]);
  expect($('.inv-wk')!.textContent).toContain('پچھلی گنتی 2 دسمبر: 50 کلو');
  expect([...$('[name="count-unit.RICE"]')!.querySelectorAll('option')].map((x) => [x.value, x.textContent])).toEqual([['kg', 'کلو'], ['g', 'گرام']]);
  for (const x of m.container.querySelectorAll('.inv-cr__u')) expect(x.textContent).not.toMatch(/[a-zA-Z]/);
});

it('[15 S-6] another weekly item is picked and counted on any day', async () => {
  await open([weekly('SUGAR', 'Sugar', 5)]);
  expect($('[name="count.SUGAR"]')).toBeNull();
  setValue($('[name="weekly-more"]'), 'SUGAR');
  expect($('[name="count.SUGAR"]')).not.toBeNull();
  expect($('[name="weekly-more"]')).toBeNull();
});

it('[15 S-1] the rows of the orders: late is said; who may only receive sees the orders; who may neither sees none', async () => {
  await open([], ['order-stock'], [order(41), order(37, { late: true })]);
  expect($('[data-row="order-goods"]')).not.toBeNull();
  expect($('[data-row="orders"]')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toBe('Orders on the way: 1, late: 1');
  m.unmount();
  m = mount();
  await open([]);
  expect($('[data-row="order-goods"]')).toBeNull();
  expect($('[data-row="orders"]')).not.toBeNull();
});
