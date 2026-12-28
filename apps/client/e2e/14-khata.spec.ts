import { expect, test, type Page } from '@playwright/test';
import { hubBilling } from '../../hub/src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { answer, post } from '../../hub/test/billing/fixtures';
import { sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 14 v0.3 §9, T-18: the khata on the screens of docs/design/08e/phase-7/, on the file's OWN fresh hub: a delivery with
// each way of paying, a payment under and over the limit, the statement, its paper and its text, and the Cash desk.
// Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const RS = 100;
const SUPPLIERS = [
  { supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true },
  { supplier_id: 'AV', name: 'Ali Vegetables', cadence: 'daily', late_after_days: 2, active: true },
];
let kit: SheetKit;
let baseURL = '';
let page: Page;
let n = 0;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const row = (id: string) => page.locator(`[data-supplier="${id}"]`);
/** what the page says, without the marks that keep figures in place */
const says = (sel: string, text: string) => expect.poll(async () => plain((await page.locator(sel).allInnerTexts()).join(' ')).replace(/\s+/g, ' ')).toContain(text);
const drawer = () => kit.hub.deps.db.prepare(`SELECT expected_cash_minor FROM shifts WHERE staff_id = 'S_MGR' AND state = 'open'`).pluck().get() as number;

async function open(hash: string, lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate((h) => (window.location.hash = h), hash);
}
async function openSupplier(id: string, lang: Lang = 'en'): Promise<void> {
  await open('#/suppliers', lang);
  await row(id).click();
  await expect(page.locator('[data-balance]')).toBeVisible();
}
/** the page at the three sizes in both languages, measured as the inventory pages are */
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
async function receive(supplier: string, qty: string, price: string, settle?: string, isNew = false): Promise<void> {
  await open('#/inventory');
  await button('inventory.action.receive').click();
  await box('supplier').fill(supplier);
  await page.locator('[data-supplier-pick] li button', { hasText: supplier }).click();
  if (isNew) await page.locator('.dlg .btn--primary').click(); // "New supplier: …" is added at once (P-19)
  await box('search.0').fill('Flour');
  await page.locator('[data-picker="0"] [data-pick]', { hasText: 'Flour' }).click();
  await box('qty.0').fill(qty);
  await box('price.0').fill(price);
  if (settle !== undefined) await page.locator(`[name="settle"][value="${settle}"]`).check();
  if (settle === 'owner') await box('paid-note').fill('cash at the shop');
  await button('inventory.save').click();
  await expect(page.locator('.inv__count')).toBeVisible();
}
const asked = () => kit.hub.deps.db.prepare(`SELECT alert_id FROM alerts WHERE kind = 'petty_cash' AND state = 'open'`).pluck().get() as string;

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  ({ kit, baseURL } = await on.station({ ...inv, prices: [], items: inv.items.map((x) => ({ ...x, must_weigh_on_receipt: false, track_piece_count: false, ...(x['stock_item_id'] === SX.beef ? { name: 'Flour' } : {}) })) }));
  // below the limit, so nobody is asked
  for (let i = 0; i < 8; i += 1) {
    const cash = await post(kit.hub, kit.manager, 'record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 5_000 * RS, category_id: 'other' }, `kh-cash-${i}`);
    expect(cash.result, JSON.stringify(cash.error)).not.toHaveProperty('pending');
  }
  expect(drawer()).toBe(40_000 * RS);
  const entry = currentConfigEntry()!;
  const { settings, jurisdiction, tax_profiles } = hubBilling(entry.config);
  const billing = { ...settings, petty_cash_limit_minor: 10_000 * RS, jurisdiction, tax_profiles: tax_profiles.map((t) => ({ tax_class_id: t.tax_profile_id, name: t.tax_profile_id, taxes: t.taxes })) };
  swapBranchConfig({ ...entry, config: { ...entry.config, billing: billing as never, suppliers: SUPPLIERS as never } });
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Khata tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['cashier', 'inventory', 'suppliers'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[T-18; P-10] a delivery with each way of paying: the debt, the drawer and the mark for the Cash desk', async () => {
  const before = drawer();
  await receive('Karim Traders', '100', '22,000');
  await receive('Ali Vegetables', '10', '2,200', 'owner');
  expect(drawer(), 'the owner paid: the drawer does not move').toBe(before);
  await receive('Ali Vegetables', '20', '4,400', 'counter');
  await expect.poll(drawer, 'paid with the same tap: the payment follows the delivery').toBe(before - 4_400 * RS);
  await receive('New Gas Shop', '5', '1,100', 'later', true);
  await open('#/suppliers');
  await says('[data-supplier="KT"]', 'Rs 22,000');
  await says('.inv', 'New Gas Shop');
  await everywhere('35-list', (lang) => open('#/suppliers', lang).then(() => expect(row('KT')).toBeVisible()));
});

test('[T-18; P-22, P-24, P-25] under the limit it is paid; over it, it asks, and pays only when approved', async () => {
  const before = drawer();
  const pay = async (amount: string) => {
    await page.locator('[data-balance]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
    await page.locator('[data-form="pay"] input[name="source"][value="counter"]').check();
    await page.locator('[data-form="pay"] input[name="amount"]').first().fill(amount);
  };
  await openSupplier('KT');
  await pay('6,000');
  await page.locator('[data-form="pay"]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).last().click();
  await says('.inv', 'Paid Rs 6,000 to Karim Traders.');
  expect(drawer()).toBe(before - 6_000 * RS);
  await says('[data-balance]', 'Rs 16,000');
  await pay('5,000');
  await expect(page.locator('[data-form="pay"]')).toContainText(tr('en', 'kh.pay.will_ask'));
  await button('kh.pay.ask').click();
  await expect(page.locator('[data-waiting]')).toBeVisible();
  expect(drawer(), 'nothing is paid before the answer').toBe(before - 6_000 * RS);
  const got = await answer(kit.hub, kit.owner, asked(), 'approve');
  expect(got.status, JSON.stringify(got.error)).toBe(200);
  await openSupplier('KT');
  await says('[data-balance]', 'Rs 11,000');
  await expect(page.locator('[data-waiting]')).toHaveCount(0);
  expect(drawer()).toBe(before - 11_000 * RS);
});

test('[T-18; P-26 – P-29] the statement adds up, line by line, at every size; its text and its paper', async () => {
  await everywhere('36-statement', (lang) => openSupplier('KT', lang));
  await openSupplier('KT');
  for (const figure of ['22,000', '16,000', '11,000']) await says('.inv', figure);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await button('kh.copy').click();
  const text = plain(await box('statement').inputValue());
  expect(text).toContain('Karim Traders');
  expect(text).toContain('11,000');
  await page.locator('input[name="copy_lang"][value="ur"]').check();
  await expect(box('statement')).toHaveAttribute('dir', 'rtl');
  await everywhere('44-copy', async (lang) => {
    await openSupplier('KT', lang);
    await button('kh.copy', lang).click();
    await expect(box('statement')).toBeVisible();
  });
  await openSupplier('KT');
  await button('kh.print').click();
  await expect(page.locator('.kh-paper')).toContainText(tr('en', 'billing.report.not_printed')); // this hub has no printer; the paper itself is commands.int.test.ts's [P-42]
});

test('[T-18; P-21, P-30] the Cash desk pays what is marked, and takes its own payment back', async () => {
  const receipt = kit.hub.deps.db.prepare(`SELECT bill_id FROM supplier_lines WHERE supplier_id = 'KT' AND bill_id IS NOT NULL LIMIT 1`).pluck().get() as string;
  const mark = await post(kit.hub, kit.manager, 'mark-supplier-bill', 'MarkSupplierBill', { bill_id: receipt, to_pay: true }, `kh-${(n += 1)}`);
  expect(mark.status, JSON.stringify(mark.error)).toBe(200);
  const before = drawer();
  const desk = page.locator('[data-desk-suppliers]');
  await everywhere('41-desk', async (lang) => {
    await open('#/bills', lang);
    await expect(desk.locator('[data-supplier="KT"]')).toBeVisible();
  });
  await open('#/bills');
  await says('[data-desk-suppliers] [data-supplier="KT"]', 'Rs 11,000');
  await desk.locator('[data-supplier="KT"]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
  await page.locator('.dlg input[name="amount"]').first().fill('1,000');
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
  await says('[data-desk-suppliers]', 'Paid Rs 1,000 to Karim Traders.');
  expect(drawer()).toBe(before - 1_000 * RS);
  await page.getByRole('button', { name: new RegExp(`^${tr('en', 'billing.desk.paid_my_shift')}`) }).click();
  await desk.locator('[data-entry]').filter({ hasText: '1,000' }).getByRole('button', { name: tr('en', 'kh.undo.go'), exact: true }).click();
  await page.locator('.dlg [name="note"]').fill('wrong amount');
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'kh.undo.go'), exact: true }).click();
  await says('[data-desk-suppliers]', 'The entry is undone.');
  expect(drawer()).toBe(before);
});

test('[T-17; P-35 – P-38] "Settle up": the difference in words, put right there, agreed; a later entry is marked', async () => {
  const today = kit.business_date;
  const settle = async (lang: Lang = 'en') => {
    await openSupplier('KT', lang);
    await button('kh.agree', lang).click();
    await box('up_to').fill(today);
    await box('claimed').fill('13,200');
    await expect(page.locator('[data-difference]')).toBeVisible();
  };
  await everywhere('47-settle', settle);
  await settle();
  await expect(page.locator('[data-ours]')).toHaveAttribute('data-ours', String(11_000 * RS));
  await says('[data-difference]', 'They say Rs 2,200 more.');
  await button('kh.add_bill').click();
  await box('what').fill('Gas cylinder');
  await box('amount').fill('2,200');
  await button('kh.save').click();
  await says('[data-form="settle"]', 'Both say Rs 13,200.');
  await page.locator('[data-form="settle"] .btn--primary').click();
  await expect(page.locator('[data-agreed]')).toHaveAttribute('data-agreed', today);
  await button('kh.add_bill').click();
  await box('what').fill('Charcoal');
  await box('amount').fill('900');
  await button('kh.save').click();
  await says('[data-agreed]', '1 entry was added after that: Rs 900.');
  await everywhere('47-agreed', (lang) => openSupplier('KT', lang));
  await openSupplier('KT');
  await page.locator('[data-line]').filter({ hasText: 'Agreed up to' }).getByRole('button').click();
  await button('kh.undo').click();
  await box('note').fill('they counted again');
  await page.locator('.kh-ft .btn--primary').click();
  await expect(page.locator('[data-agreed]')).toHaveCount(0);
  await says('[data-balance]', 'Rs 14,100');
});
