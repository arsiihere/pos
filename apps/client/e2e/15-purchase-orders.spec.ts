import { expect, test, type Page } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 15 v0.3 §9, T-20: the orders on the screens of docs/design/08e/phase-8/ (48 – 54), on the file's OWN fresh hub: the
// weekly count, an order split over two suppliers and sent, its change, its day, what will not come. No order moves
// stock or money. Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const SUPPLIERS = [
  { supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true },
  { supplier_id: 'BF', name: 'Bilal Foods', cadence: 'daily', late_after_days: null, active: true },
];
let kit: SheetKit;
let baseURL = '';
let page: Page;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const says = (sel: string, text: string) => expect.poll(async () => plain((await page.locator(sel).allInnerTexts()).join(' ')).replace(/\s+/g, ' ')).toContain(text);
const db = () => kit.hub.deps.db;
const rows = () => db().prepare('SELECT order_no, supplier_id, version, due_date FROM purchase_orders ORDER BY order_no').all();
const money = () => [db().prepare('SELECT COUNT(*) FROM inventory_moves').pluck().get(), db().prepare('SELECT COUNT(*) FROM supplier_bills').pluck().get()];

async function open(lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate(() => (window.location.hash = '#/inventory'));
  await expect(page.locator('[data-row="orders"]')).toBeVisible();
}
const goods = async (lang: Lang = 'en') => {
  await open(lang);
  await page.locator('[data-row="order-goods"]').click();
  await expect(page.locator('.og-plates')).toBeVisible();
};
const list = async (lang: Lang = 'en') => {
  await open(lang);
  await page.locator('[data-row="orders"]').click();
  await expect(page.locator('.og-tabs')).toBeVisible();
};
async function everywhere(name: string, go: (lang: Lang) => Promise<void>): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await go(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await on.layout(page, `${name} ${size} ${lang}`);
      await on.shot(page, `${name}-${size}-${lang}`);
    }
  }
  await on.sizeTo(page, SIZES.tablet);
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  let weekday = 1;
  const items = () => inv.items.map((x) => (x['stock_item_id'] === SX.rice ? { ...x, count_weekday: weekday } : x));
  ({ kit, baseURL } = await on.station({ ...inv, items: items() }));
  weekday = new Date(`${kit.business_date}T00:00:00Z`).getUTCDay() || 7;
  const entry = currentConfigEntry()!;
  const ordering = {
    items: [
      { stock_item_id: SX.beef, stock_unit: 'g', min_qty: 5_000, max_qty: 24_000, suppliers: [{ supplier_id: 'KT', lead_days: 1 }, { supplier_id: 'BF', lead_days: 1, pack_qty: 5_000 }] },
      { stock_item_id: SX.rice, stock_unit: 'g', min_qty: 10_000, max_qty: 50_000, suppliers: [{ supplier_id: 'KT', lead_days: 1 }] },
    ],
  };
  swapBranchConfig({ ...entry, config: { ...entry.config, inventory: { ...inv, items: items() }, ordering, suppliers: SUPPLIERS } as never });
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Order tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['inventory'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[T-20; O-2] the item of this weekday is counted in kg under the daily ones; the order then knows it', async () => {
  await everywhere('54-count', async (lang) => {
    await open(lang);
    await expect(page.locator('.inv-wk')).toBeVisible();
  });
  await open();
  await says('.inv-wk', 'Never counted.');
  await box(`count.${SX.rice}`).fill('48');
  await page.locator('.inv__savebar .btn--primary').click();
  await expect.poll(() => db().prepare('SELECT qty_stock_units FROM inventory_counts WHERE stock_item_id = ?').pluck().get(SX.rice)).toBe(48_000);
  await says('.inv-wk', 'saved by Manager'); // answered before the page goes, else the entry waits as "Not confirmed yet"
  await goods();
  await button('po.look').click();
  await says(`[data-item="${SX.rice}"]`, '48 kg');
});

test('[T-20; O-4 – O-9] what is there is typed, split over two suppliers and sent; no stock and no debt moves', async () => {
  const before = money();
  await goods();
  await box(`there.${SX.beef}`).fill('0');
  await says(`[data-look="${SX.beef}"]`, 'Order 24 kg');
  await everywhere('48-order', goods);
  await goods();
  const item = async (lang: Lang = 'en') => {
    await goods(lang);
    await page.locator(`[data-look="${SX.beef}"] .inv-link`).click();
    await expect(box('qty.0')).toBeVisible();
  };
  await item();
  await box('qty.0').fill('12');
  await button('po.change').click();
  await box('rate.0').fill('1,700');
  await page.getByRole('button', { name: `+ ${tr('en', 'po.another')}`, exact: true }).click();
  await box('supplier').selectOption('BF');
  await box('qty.1').fill('12');
  await says('[data-from="BF"]', '5 kg packs: 15 kg');
  await everywhere('50-item', item);
  await item();
  await page.locator('[data-from="BF"] .kh-btns .btn').nth(1).click();
  await button('po.done').click();
  const see = async (lang: Lang = 'en') => {
    await goods(lang);
    await button('po.see', lang).click();
    await expect(page.locator('[data-card="KT"]')).toBeVisible();
  };
  await everywhere('51-send', see);
  await see();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await page.locator('[data-card="KT"]').getByRole('button', { name: tr('en', 'po.copy'), exact: true }).click();
  await says('[data-card="KT"]', 'is on the way');
  await expect(page.locator('[data-card="KT"] [name="order_text"]')).toHaveValue(/12 kg/);
  await page.locator('[data-card="BF"]').getByRole('button', { name: tr('en', 'po.phone'), exact: true }).click();
  await says('[data-card="BF"]', 'is on the way');
  await button('po.finish').click();
  await expect(page.locator('[data-order]')).toHaveCount(2);
  expect(rows()).toMatchObject([{ order_no: 1, supplier_id: 'KT', version: 1 }, { order_no: 2, supplier_id: 'BF', version: 1 }]);
  expect(money()).toEqual(before);
});

test('[T-20; O-10 – O-14] the orders at every size; one is changed, moved to another day, and does not come', async () => {
  await everywhere('52-orders', list);
  await list();
  await page.locator('[data-order="1"]').click();
  await button('po.change_order').click();
  await box(`qty.${SX.beef}`).fill('15');
  await page.getByRole('button', { name: tr('en', 'po.phone'), exact: true }).click();
  // O-10: the same item was ordered from the other supplier after this version
  await says('.kh-note', 'order 2). Send this too?');
  await button('po.anyway').click();
  await expect(page.locator('.og-paper')).toBeVisible();
  expect(rows()).toMatchObject([{ order_no: 1, version: 2 }, { order_no: 2 }]);
  await everywhere('53-paper', async (lang) => {
    await list(lang);
    await page.locator('[data-order="1"]').click();
    await button('po.paper', lang).click();
    await expect(page.locator('.og-paper')).toBeVisible();
  });
  await list();
  await page.locator('[data-order="1"]').click();
  await button('po.change_day').click();
  const to = (await box('move_to').locator('option').nth(2).getAttribute('value'))!;
  await box('move_to').selectOption(to);
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'po.save'), exact: true }).click();
  await expect(page.locator('.dlg')).toHaveCount(0);
  expect(rows()).toMatchObject([{ order_no: 1, due_date: to }, { order_no: 2 }]);
  await page.locator('[data-order="2"]').click();
  await page.locator('[data-order-page="2"]').getByRole('button', { name: tr('en', 'po.it_will_not'), exact: true }).click();
  await page.locator('.dlg [value="elsewhere"]').check();
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'po.save'), exact: true }).click();
  await expect(page.locator('[data-order="2"]')).toHaveCount(0);
  await page.getByRole('tab', { name: tr('en', 'po.tab.done') }).click();
  await says('[data-order-page="2"]', tr('en', 'po.r.elsewhere'));
});

test('[T-28, T-30; O-48, O-49] one thing now: three taps; ordered a moment ago is told; without an amount the ways wait', async () => {
  const n = () => rows().length;
  const list = async (lang: Lang = 'en') => {
    await open(lang);
    await page.locator('[data-row="order-one"]').click();
    await expect(page.locator('.og-ones')).toBeVisible();
  };
  const one = async (lang: Lang = 'en', id: string = SX.rice) => {
    await list(lang);
    await page.locator(`[data-one="${id}"]`).click();
    await expect(box('one.qty')).toBeVisible();
  };
  await everywhere('76-one-list', list);
  const had = n();
  await one();
  await expect(page.locator('.og-one-from')).toContainText('Karim Traders');
  // QA P9-28: "Keep 20 pieces" looks chosen once it was tapped
  const looks = await page.locator('.og-pg').first().evaluate((host) => {
    const look = (pressed: string) => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.setAttribute('aria-pressed', pressed);
      host.append(b);
      const got = getComputedStyle(b).backgroundColor;
      b.remove();
      return got;
    };
    return [look('false'), look('true')];
  });
  expect(looks[0]).not.toBe(looks[1]);
  if ((await box('one.qty').inputValue()) === '') await box('one.qty').fill('2');
  await button('po.phone').click(); // the third tap: the row, the item, the way
  await says('[data-one="sent"]', 'is on the way');
  expect(n()).toBe(had + 1);
  await button('po.finish').click();
  await one();
  await says('[data-already]', 'is ordered already: Manager, ');
  await everywhere('77-one-item', one);
  // an item without limits, recipe or supplier
  const bare = (await (async () => (await list(), page.locator('.og-ones li:last-child button').getAttribute('data-one')))())!;
  await one('en', bare);
  await expect(button('po.copy')).toBeDisabled();
  await everywhere('77-one-bare', (lang) => one(lang, bare));
});

test('[QA P8A-07, P8A-10] a long list: the order tapped low in it stands in view; back from an item one is where one was', async () => {
  const today = kit.business_date;
  kit.hub.deps.writer.run((tx) =>
    tx.append(
      Array.from({ length: 14 }, (_, i) => ({
        stream_type: 'purchase' as const, stream_id: `LONG${i}`, event_type: 'PurchaseOrderSent', schema_version: 1, occurred_at: kit.hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1',
        payload: { order_id: `LONG${i}`, order_no: 50 + i, version: 1, supplier_id: 'KT', due_date: today, lines: [{ order_line_id: `LONG${i}-1`, stock_item_id: SX.rice, name: 'Rice', stock_unit: 'g', proposed_qty: null, qty: 1_000 }], by: 'copy', waits: false },
      })) as never,
    ),
  );
  await list();
  await page.locator('[data-order="63"]').scrollIntoViewIfNeeded();
  await page.locator('[data-order="63"]').click();
  await expect(page.locator('[data-order-page="63"] h2')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-order-page="63"]').getByRole('button', { name: tr('en', 'po.it_will_not'), exact: true })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1024, height: 600 });
  await goods();
  await button('po.look').click();
  const last = page.locator('.og-it').last();
  const id = (await last.locator('xpath=..').getAttribute('data-item'))!;
  await last.click();
  await expect(page.locator('.og-from')).toBeVisible();
  await button('po.done').click();
  await expect(page.locator(`[data-item="${id}"]`)).toBeInViewport({ ratio: 1 });
  await on.sizeTo(page, SIZES.tablet);
});
