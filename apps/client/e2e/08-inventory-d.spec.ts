import { expect, test, type Page } from '@playwright/test';
import { swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { useInventory } from '../../hub/test/inventory/fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 08 v1.4.8 §8.7 (08e S-5, S-7), test #82: the bill of a delivery, now or late, on the screens of
// docs/design/08e/phase-5/ (pictures 21 to 29), on the file's OWN fresh hub. One real day.
// Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const NAMES: Record<string, string> = { [SX.beef]: 'Ginger', [SX.ghee]: 'Ghee', [SX.paye]: 'Chicken', [SX.anday]: 'Eggs', [SX.packet]: 'Mozzarella cheese', [SX.payeCooked]: 'Kebab mix', [SX.rice]: 'Onions' };
/** the sheet kit's key without set prices, so the last delivery alone says what is usual */
function inventory(): unknown {
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  return { ...inv, prices: [], items: inv.items.map((x) => ({ ...x, name: NAMES[x['stock_item_id'] as string] ?? x['name'], must_weigh_on_receipt: false, track_piece_count: false })) };
}

let kit: SheetKit;
let baseURL = '';
let page: Page;
/** the evening of the bills */
let night: { id: string; date: string };
let device: on.Station['device'];
const open = (lang: Lang = 'en') => on.open(page, baseURL, lang);
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const state = () => page.locator('[data-bill]');
const settled = () => page.locator('.inv__settled');
async function pick(i: number, name: string, qty: string): Promise<void> {
  await box(`search.${i}`).fill(name.slice(0, 5));
  await page.locator(`[data-picker="${i}"] [data-pick]`, { hasText: name }).click();
  await box(`qty.${i}`).fill(qty);
}
/** 14 v0.3 P-19: the supplier comes from the list; a name that is not in it is added at once */
async function from(name: string, isNew = false): Promise<void> {
  await box('supplier').fill(name);
  await page.locator('[data-supplier-pick] li button', { hasText: name }).click();
  if (isNew) await page.locator('.dlg .btn--primary').click();
  await expect(page.locator('[data-supplier-pick] .inv-pick__on')).toContainText(name);
}
/** this page, as it stands, at the three sizes in one language */
async function sizes(name: string, lang: Lang, foot?: string): Promise<void> {
  for (const [size, v] of Object.entries(SIZES)) {
    await on.sizeTo(page, v);
    await on.layout(page, `${name} ${size} ${lang}`, foot);
    if ((await page.locator('.inv-dlg').count()) === 0) await on.wheel(page, `${name} ${size} ${lang}`);
    await on.shot(page, `${name}-${size}-${lang}`);
  }
  await on.sizeTo(page, SIZES.tablet);
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(120_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  ({ kit, baseURL, device } = await on.station(inventory()));
  page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
  await open();
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[08 #82; E5-13, E5-14] a bill of three items that differs, matches after one new rate, or is rounded by the seller', async () => {
  await button('inventory.action.receive').click();
  for (const [i, [name, qty, rate]] of ([['Chicken', '20', '700'], ['Onions', '10', '100'], ['Ginger', '2', '600']] as const).entries()) {
    await pick(i, name, qty);
    await box(`rate.${i}`).fill(rate);
  }
  await expect(box('price.0')).toHaveValue('14,000');
  await button('inventory.save').click();
  await expect(page.locator('.inv__count')).toBeVisible();

  await button('inventory.action.receive').click();
  await from('Al-Karim Poultry', true);
  for (const [i, [name, qty]] of ([['Chicken', '20'], ['Onions', '10'], ['Ginger', '2']] as const).entries()) await pick(i, name, qty);
  await expect(box('rate.0')).toHaveAttribute('placeholder', '700');
  await expect(box('price.0')).toHaveAttribute('placeholder', '14,000');
  await expect(state()).toHaveText(tr('en', 'inventory.bill.grey_off'));
  await box('total').fill('16,800');
  const again = async (lang: Lang) => {
    await open(lang);
    await button('inventory.action.receive', lang).click();
  };
  for (const lang of ['en', 'ur'] as const) {
    await again(lang);
    await box('rate.1').fill('');
    await expect(state()).toContainText('Rs 600');
    await sizes('21-bill-differs', lang, '.inv-ft__s');
    await box('rate.1').fill('162');
    await expect(state().getByRole('button')).toContainText('Rs 20');
    await sizes('22b-rounded', lang, '.inv-ft__s');
    await box('rate.1').fill('160');
    await expect(state()).toContainText(tr(lang, 'inventory.bill.match'));
    await sizes('22-bill-matches', lang, '.inv-ft__s');
  }
  await again('en');
  await button('inventory.save').click();
  await expect(page.locator('.inv-dlg')).toContainText('Onions was Rs 100 per kg last time'); // 60 % more: asked (E5-4)
  await page.locator('.inv-dlg').getByRole('button', { name: 'Yes, Rs 160' }).click();
  await expect(page.locator('.inv__top')).toHaveText(/^Saved\. Order \u2066\d+\u2069 was made afterwards$/); // ⚠️ Changed by 15 v0.3 O-20: goods nobody ordered make their order
});

test('[QA P5-06] a long name of an item is whole beside its rate and amount, at every size', async () => {
  await open('en');
  await button('inventory.action.receive').click();
  await pick(0, 'Mozzarella cheese', '3');
  await pick(1, 'Onions', '2');
  await sizes('p5-06-names', 'en', '.inv-ft__s');
  await open('ur');
  await button('inventory.action.receive', 'ur').click();
  await sizes('p5-06-names', 'ur', '.inv-ft__s');
  await box('qty.0').waitFor();
  await page.locator('.inv-rr__x').first().click();
  await page.locator('.inv-rr__x').first().click();
  await open('en');
});

test('[08 #82; E5-15] a rate ten times the last one is asked; "Change it" comes back to its box', async () => {
  await button('inventory.action.receive').click();
  await pick(0, 'Chicken', '20');
  await box('rate.0').fill('7,000');
  for (const lang of ['en', 'ur'] as const) {
    await open(lang);
    await button('inventory.action.receive', lang).click();
    await button('inventory.save', lang).click();
    await expect(page.locator('.inv-dlg h2')).toContainText('Rs 7,000');
    await sizes('23-sure', lang, '.inv-dlg .acts .btn--primary');
    await button('inventory.price.fix', lang).click();
    await expect(box('rate.0')).toBeFocused();
  }
  await box('rate.0').fill('710');
  await button('inventory.save').or(button('inventory.save', 'ur')).click();
  await expect(page.locator('.inv__top')).toBeVisible();
  await open();
});

test('[08 #82; E5-16, E5-17] a bill that does not match is saved with what is known, and listed; the weight corrected keeps the amount', async () => {
  await button('inventory.action.receive').click();
  await pick(0, 'Chicken', '90');
  await from('Al-Karim Poultry');
  await button('inventory.save').click();
  await expect(page.locator('.inv__top')).toHaveText(/^Saved\. Order \u2066\d+\u2069 was made afterwards\. Rate not confirmed: Chicken\. Add it under Deliveries\.$/); // ⚠️ Changed by 15 v0.3 O-20: goods nobody ordered make their order
  await button('inventory.action.receive').click();
  await from('City Vegetables', true);
  await pick(0, 'Ginger', '3');
  await box('price.0').fill('1,920');
  await pick(1, 'Onions', '10');
  await box('total').fill('5,000');
  await expect(state()).toContainText('The bill is Rs 1,480 more than the items.');
  await button('inventory.save').click();
  await on.everywhere(page, baseURL, '28-home', async () => {
    await expect(page.locator('.inv-dlrow.is-open')).toContainText('2');
  });
  await on.everywhere(page, baseURL, '24-deliveries', async () => {
    await page.locator('.inv-dlrow').click();
    await expect(page.locator('[data-receipt]')).toHaveCount(2);
  });
  await page.locator('.inv-dlrow').click();
  await expect(page.locator('[data-receipt]').nth(1)).toContainText('Rate not confirmed');
  // the weight was wrong: the amount leads
  await page.locator('[data-receipt]').nth(1).getByRole('button', { name: 'Undo' }).click();
  await box('undo-note').fill('weighed again');
  await button('inventory.undo.correct').click();
  await expect(box('price.0')).toHaveValue('1,920');
  await box('qty.0').fill('2.5');
  await expect(box('rate.0')).toHaveValue('768');
  await expect(box('price.0')).toHaveValue('1,920');
  await sizes('26-correct', 'en', '.inv-ft__s');
  await button('inventory.save').click();
  await expect(page.locator('[data-receipt]')).toHaveCount(2);
  await expect(page.locator('[data-receipt]', { hasText: 'City Vegetables' })).toContainText('Ginger 2.5 kg');
  await expect(page.locator('[data-receipt]', { hasText: 'City Vegetables' })).toContainText('Rs 1,920');
});

test('[08 #82; E5-19, E5-17] Close names what came without an amount; the sheet closes; the amount comes later and moves today\'s cost only', async ({ browser }) => {
  await open();
  const counts: Record<string, string> = { [SX.paye]: '130', [SX.beef]: '6', [SX.ghee]: '8', [SX.anday]: '70', [SX.packet]: '2', [SX.payeCooked]: '14' };
  for (const [id, q] of Object.entries(counts)) await box(`count.${id}`).fill(q);
  await page.locator('.inv__save').click();
  await expect(box(`count.${SX.paye}`)).toHaveValue('');
  night = { id: kit.business_day_id, date: kit.business_date };
  await closeSheetDay(kit);
  await on.everywhere(page, baseURL, '29-close', async () => {
    await page.locator('.inv__closeopen').click();
    await expect(page.locator('.inv__nobill')).toContainText(/Chicken (90 kg|\u206890 کلو\u2069)/); // 08 v1.4.12 W-1: in Urdu کلو
  });
  await page.locator('.inv__closeopen').click();
  // QA P5-10, picture 29: on the phone the button stands under the text, both over the full width
  await on.sizeTo(page, SIZES.phone);
  const [words, add] = await Promise.all([page.locator('.inv__nobill > div').boundingBox(), page.locator('.inv__nobill button').boundingBox()]);
  expect(add!.y).toBeGreaterThanOrEqual(words!.y + words!.height);
  expect(add!.width).toBeGreaterThan(300);
  await on.sizeTo(page, SIZES.tablet);
  await page.locator('.inv__nobill button').click();
  await expect(page.locator('.inv-form h2')).toContainText('Al-Karim Poultry');
  await page.locator('.inv-bar__back').click();
  await page.locator('.inv__closebtn').click();
  await expect(page.locator('.inv__closed')).toBeVisible();
  await expect(page.locator(`[data-sheet-item="${SX.paye}"] .inv__unpriced`)).toHaveText('Rupee value may be wrong: 90 kg had no bill amount.');
  // the next noon: the person signs in again
  await openNextSheetDay(kit);
  useInventory(inventory());
  await page.context().close();
  page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
  await open();
  await on.everywhere(page, baseURL, '25-add-amount', async (lang) => {
    await page.locator('.inv-dlrow').click();
    await page.locator('[data-receipt]', { hasText: 'Chicken' }).locator('.inv-dl__add').click();
    if (lang === 'en') await box('rate.0').fill('720');
    await expect(box('price.0')).toHaveValue('64,800');
    await expect(page.locator('.inv-form .inv-form__info')).toContainText(tr(lang, 'inventory.price.sheets'));
  }, '.inv-ft__s');
  await page.locator('.inv-dlrow').click();
  await page.locator('[data-receipt]', { hasText: 'Chicken' }).locator('.inv-dl__add').click();
  await button('inventory.save').click();
  await expect(settled()).toContainText("Saved. Today's cost of Chicken is now Rs ");
  await expect(page.locator('[data-receipt]')).toHaveCount(1);
  await button('inventory.dl.all').click();
  await expect(page.locator('[data-receipt]', { hasText: 'Rs 64,800' })).toContainText('Amount added by Owner');
});

test('[08 #82; E5-20] the refused delivery, counted that night: only its bill is saved', async () => {
  // the card S1b-10 keeps on the device; how a receive comes to it is 08-inventory.spec.ts's
  const form = { kind: 'receive', supplier: 'Al-Karim Poultry', lines: [{ stock_item_id: SX.paye, unit: 'kg', qty: '20', pieces: '', price: '14,000' }] };
  const notice = { command_id: 'E2E-REFUSED', cmd: 'receive', day: night, closed: true, staff_id: 'S_OWNER', name: 'Owner', at: 1_792_500_000_000, items: [{ id: SX.paye, name: 'Chicken', qty: '20 kg' }], form };
  await page.evaluate((v) => window.localStorage.setItem('pos.inventory.refused.branch-1', v), JSON.stringify(notice));
  const only = page.locator('.inv-un__bill');
  await on.everywhere(page, baseURL, '27-refused', async (lang) => {
    await expect(only).toHaveText(tr(lang, 'inventory.bill_only.button'));
  });
  await on.everywhere(page, baseURL, '27b-only-bill', async () => {
    await only.click();
    await expect(box('price.0')).toHaveValue('14,000');
  }, '.inv-ft__s');
  await only.click();
  // a card kept from before 14: its supplier was typed, so it is picked now (P-19)
  await button('inventory.save').click();
  await expect(page.locator('.inv-form')).toContainText(tr('en', 'kh.err.supplier'));
  await from('Al-Karim Poultry');
  await button('inventory.save').click();
  await expect(settled()).toHaveText(`Bill saved for ${Number(night.date.slice(8))} Oct.`); // the kit's night, in any time zone
  await expect(page.locator('[data-refused]')).toHaveCount(0);
});
