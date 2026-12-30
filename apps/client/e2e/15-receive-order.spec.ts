import { expect, test, type Page } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { post } from '../../hub/test/billing/fixtures';
import { sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 15 v0.3 §9, T-20 (Receive with an order, 08e Phase 8B): the screens of docs/design/08e/phase-8/ (56, 57, 58, 63, 64)
// on the file's OWN fresh hub: the receiver writes the weight himself (O-18a), the bill beside the order (O-19), bad
// goods (O-26), the rest (O-24), "Is this order N?" (O-23), somebody was first (O-22), the branch setting. Run by one
// project (tablet-landscape), which sets the three sizes itself, in English and Urdu. `INV_SHOTS=<folder>` saves the pages.

const SUPPLIERS = [{ supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true }];
const NAMES: Record<string, string> = { [SX.beef]: 'Chicken', [SX.rice]: 'Onion' };
let kit: SheetKit;
let baseURL = '';
let page: Page;
let n = 0;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const textOf = async (sel: string) => plain((await page.locator(sel).allInnerTexts()).join(' '));
const says = (sel: string, text: string) => expect.poll(() => textOf(sel)).toContain(text);
const db = () => kit.hub.deps.db;
const last = (id: string) => db().prepare('SELECT last_seq FROM purchase_orders WHERE order_id = ?').pluck().get(id) as number;
async function send(route: string, type: string, payload: object): Promise<void> {
  kit.hub.clock.advance(1_000);
  const r = await post(kit.hub, kit.manager, route, type, payload as never, `ro-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
}
const line = (id: string, i: number, item: string, kg: number, rate: number) => ({ order_line_id: `${id}-${i}`, stock_item_id: item, stock_unit: 'g', qty: kg * 1000, proposed_qty: null, rate_minor: rate * 100, rate_per: 'kg' });
const order = (order_id: string, ...lines: ReturnType<typeof line>[]) =>
  send('send-purchase-order', 'SendPurchaseOrder', { order_id, supplier_id: 'KT', due_date: kit.business_date, lines, as_of_seq: db().prepare('SELECT MAX(seq) FROM events').pluck().get(), by: 'phone', confirm_changed: true });
/** `[arrived, closed_reason]` of each line; all of it came = open no more, without a reason */
const linesOf = (id: string) => db().prepare('SELECT arrived, closed_reason FROM purchase_order_lines WHERE order_id = ? ORDER BY order_line_id').raw().all(id);
const newest = () => JSON.parse(db().prepare(`SELECT payload FROM events WHERE event_type = 'GoodsReceived' ORDER BY seq DESC LIMIT 1`).pluck().get() as string) as { lines: Array<Record<string, unknown>> } & Record<string, unknown>;

async function open(lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate(() => (window.location.hash = '#/inventory'));
  await expect(page.locator('[data-row="orders"]')).toBeVisible();
}
/** what a visit left in the kept form is dropped with Cancel, so that each starts alike */
const came = async (lang: Lang = 'en') => {
  await open(lang);
  await page.locator('[data-came-order] button').first().click();
  await expect(page.locator('.og-recv')).toBeVisible();
};
/** the answer has reached the screen: a page left before that opens with "Not confirmed yet", and no other form */
const saved = () => expect(page.getByText(/^Saved\b/).first()).toBeVisible();
const weigh = async (i: number, kg: string) => {
  await box(`qty.${i}`).fill(kg);
  await box(`qty.${i}`).blur();
};
async function everywhere(name: string, go: (lang: Lang) => Promise<void>, end: () => Promise<void> = async () => {}): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await go(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await on.layout(page, `${name} ${size} ${lang}`);
      await on.shot(page, `${name}-${size}-${lang}`);
    }
    await on.sizeTo(page, SIZES.tablet);
    await end();
  }
}
const cancel = async () => {
  await page.locator('.og-recv__x').click();
  await expect(page.locator('.og-recv')).toHaveCount(0);
};
const fills = (on_: boolean) => {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, engine_settings: { ...entry.config.engine_settings, receive_prefilled: on_ } } });
};

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  ({ kit, baseURL } = await on.station({ ...inv, items: inv.items.map((x) => ({ ...x, must_weigh_on_receipt: false, ...(NAMES[x['stock_item_id'] as string] === undefined ? {} : { name: NAMES[x['stock_item_id'] as string] }) })) }));
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, suppliers: SUPPLIERS } as never });
  await order('A', line('A', 1, SX.beef, 12, 1_700), line('A', 2, SX.rice, 10, 150));
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['inventory'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[T-20; O-18, O-18a] the ordered weight is nowhere before a weight is written; then the difference and the rest', async () => {
  await open();
  await says('[data-came-order]', 'Chicken, Onion · today');
  expect(await textOf('.inv-pg')).not.toMatch(/12 kg|10 kg/);
  await everywhere('63-empty', came, cancel);
  await came();
  expect(await textOf('.inv-pg--order')).not.toMatch(/12|10 kg/);
  await weigh(0, '11');
  await says(`[data-item="${SX.beef}"]`, 'ordered 12 kg');
  await says(`[data-item="${SX.beef}"]`, '1 kg less');
  expect(await textOf(`[data-item="${SX.rice}"]`)).not.toMatch(/ordered/);
  await button('po.recv.later').click();
  await expect(page.locator('.og-box.is-bad')).toHaveCount(1);
  expect(linesOf('A')).toEqual([[0, null], [0, null]]);
  await cancel();
  await everywhere(
    '63-typed',
    async (lang) => {
      await came(lang);
      await weigh(0, '11');
      await weigh(1, '10');
      await expect(page.locator('[data-rest]')).toBeVisible();
    },
    cancel,
  );
});

test('[T-20; O-19, O-24] the bill beside the order, the rest on another day; stock, bill and order hold it', async () => {
  const bill = async (lang: Lang = 'en') => {
    await came(lang);
    await weigh(0, '11');
    await weigh(1, '10');
    await page.locator('[data-bill-now]').click();
    await box('rate.0').fill('1,750');
    await box('rate.1').fill('150');
    await box('rate.1').blur();
  };
  await everywhere('64-bill', bill, async () => {
    await page.locator('[data-no-bill]').click();
    await cancel();
  });
  // on a phone the bill opens below the screen: the tap brings its head into view, under the bar (QA P8B-13)
  await came();
  await on.sizeTo(page, SIZES.phone);
  await weigh(0, '11');
  await weigh(1, '10');
  await page.locator('[data-bill-now]').click();
  await expect
    .poll(() =>
      page.locator('[data-bill-card]').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const over = document.elementFromPoint(r.left + r.width / 2, r.top + 12);
        return r.top >= 0 && r.top < window.innerHeight / 2 && over !== null && el.contains(over);
      }),
    )
    .toBe(true);
  await page.locator('[data-no-bill]').click();
  await cancel();
  await on.sizeTo(page, SIZES.tablet);
  // typed and tapped at once: the first tap works (QA P8B-07), and the next keys do not go into the weight (QA P8B-15)
  await came();
  await weigh(0, '11');
  await box('qty.1').click();
  await page.keyboard.type('10');
  await page.locator('[data-add]').click();
  await expect(box('qty.1')).not.toBeFocused();
  await page.keyboard.type('5');
  await expect(box('qty.1')).toHaveValue('10');
  await says(`[data-item="${SX.rice}"]`, 'ordered 10 kg');
  await cancel();
  await bill();
  await says('[data-difference]', '1 kg less. Rs 50 per kg dearer: a difference of Rs 550');
  await page.locator('[data-rest] button').click();
  await page.locator('.dlg input[name="rest"][value="day"]').check({ force: true });
  await on.shot(page, '57-rest-tablet-en');
  await page.locator('[data-rest-done]').click();
  await box('total').fill('20,750');
  await page.locator('[data-bill-card] .btn--primary').click();
  await expect.poll(() => linesOf('A')).toEqual([[11_000, null], [10_000, null]]);
  await saved();
  expect(newest()['bill_total_minor']).toBe('2075000');
  await expect(page.locator('.og-recv')).toHaveCount(0);
  expect(db().prepare('SELECT due_date FROM purchase_orders WHERE order_id = ?').pluck().get('A')).not.toBe(kit.business_date);
});

test('[T-20; O-26, O-27] bad goods: only the good is stock; all bad closes the order', async () => {
  await order('B', line('B', 1, SX.beef, 4, 1_700));
  const bad = async (lang: Lang = 'en') => {
    await came(lang);
    await page.locator('[data-bad]').click();
    await box('bad-came').fill('4');
    await box('bad-back').fill('1');
  };
  await everywhere('58-bad', bad, async () => {
    await page.locator('.dlg').getByRole('button').first().click();
    await cancel();
  });
  await bad();
  await says('.dlg', '3 kg goes into the stock.');
  await says('.dlg', 'Bill Rs 6,800. The good goods cost Rs 2,267 per kg.');
  await page.locator('[data-bad-done]').click();
  await page.locator('[data-rest] button').click();
  await page.locator('.dlg input[name="rest"][value="close"]').check({ force: true });
  await page.locator('.dlg input[name="rest_why"][value="was_bad"]').check({ force: true });
  await page.locator('[data-rest-done]').click();
  await button('po.recv.later').click();
  await expect.poll(() => linesOf('B')).toEqual([[3_000, 'was_bad']]);
  await saved();
  expect(newest()['refused']).toMatchObject([{ stock_item_id: SX.beef, charged: false }]);
  await order('C', line('C', 1, SX.beef, 5, 1_700));
  await came();
  await page.locator('[data-bad]').click();
  await box('bad-came').fill('5');
  await box('bad-back').fill('5');
  await page.locator('[data-bad-done]').click();
  await on.shot(page, '58-all-bad-tablet-en');
  await button('po.bad.close').click();
  await page.locator('.dlg .btn--primary').click();
  await expect.poll(() => linesOf('C')).toEqual([[0, 'was_bad']]);
  await saved();
});

test('[T-20; O-22, O-23] goods of an open order are asked about; somebody who was first is named', async () => {
  await order('D', line('D', 1, SX.beef, 12, 1_700));
  const typed = async (kg: string) => {
    await open();
    await button('inventory.action.receive').first().click();
    await box('supplier').focus();
    await page.locator('[data-pick="KT"]').click();
    await box('search.0').focus();
    await page.locator(`[data-picker="0"] [data-pick="${SX.beef}"]`).click();
    await box('qty.0').fill(kg);
    await page.locator('.inv-ft .btn--primary').click();
  };
  await typed('12');
  // the rest of the first order is still open: two to choose from; then only one is left
  await says('.dlg', 'Which order is this?');
  await expect(page.locator('.dlg [data-is-order]')).toHaveCount(2);
  await on.shot(page, '57-which-tablet-en');
  await page.keyboard.press('Escape');
  // QA P8B-38: the second of a double tap lands on the other order, on the page under the sheet
  await box('qty.0').fill('5');
  await box('qty.0').blur();
  await page.locator('.inv-ft .btn--primary').click();
  await expect(page.locator('.dlg [data-is-order]')).toHaveCount(2);
  const middle = async (sel: string) => {
    const b = (await page.locator(sel).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  const picked = page.locator('[data-order-picks] [aria-pressed="true"]');
  await page.mouse.click(...(await middle('.dlg [data-is-order="4"]')));
  await page.mouse.click(...(await middle('[data-pick-order="1"]')));
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(picked).toHaveCount(1);
  await picked.click(); // taken out again: nobody said whose they are
  await expect(picked).toHaveCount(0);
  await box('qty.0').fill('12');
  await box('qty.0').blur();
  await send('receive-goods', 'ReceiveGoods', { supplier_id: 'KT', settle: 'later', lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, qty_den: 1 }], purchase: { orders: [{ order_id: 'A', seen_seq: last('A') }] } });
  await page.locator('.inv-ft .btn--primary').click();
  await says('.dlg', 'Is this order');
  await on.shot(page, '57-is-it-tablet-en');
  await page.locator('.dlg .btn--primary').click();
  await expect.poll(() => linesOf('D')).toEqual([[12_000, null]]);
  await saved();
  await order('E', line('E', 1, SX.beef, 12, 1_700));
  await came();
  await weigh(0, '7');
  await send('receive-goods', 'ReceiveGoods', { supplier_id: 'KT', settle: 'later', lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 5, qty_den: 1 }], purchase: { orders: [{ order_id: 'E', seen_seq: last('E') }] } });
  await button('po.recv.later').click();
  await says('.og-recv__ft', 'wrote 5 kg of order');
  await says('.og-recv__ft', 'Yours is not saved yet.');
  await on.shot(page, '57-was-first-tablet-en');
  await expect(box('qty.0')).toHaveValue('7');
  await button('po.recv.later').click();
  await expect.poll(() => linesOf('E')).toEqual([[12_000, null]]);
  await saved();
});

test('[T-20; O-18a] the branch setting fills the ordered weights in', async () => {
  await order('F', line('F', 1, SX.beef, 12, 1_700));
  fills(true);
  try {
    await open();
    await says('[data-came-order]', 'Chicken 12 kg · today');
    await everywhere('56-filled', came, cancel);
    await came();
    await expect(box('qty.0')).toHaveValue('12');
    await button('po.recv.later').click();
    await expect.poll(() => linesOf('F')).toEqual([[12_000, null]]);
  await saved();
  } finally {
    fills(false);
  }
});
