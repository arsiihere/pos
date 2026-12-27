import { expect, test, type Page } from '@playwright/test';
import { swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { appendOrder, FX, STAFF } from '../../hub/test/billing/fixtures';
import { closeBill } from '../../hub/test/inventory/fixtures/bills';
import { useInventory } from '../../hub/test/inventory/fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 08 v1.4.6 §8.5 (08e S-2, S-3, S-9), test #64: any item, on the screens of docs/design/08e/phase-3/ (pictures 12 to 16),
// on the file's OWN fresh hub. Two real days: count, sell after the count, a count after the next Start day, two sheets.
// Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page. The owner app's line (E3-20) is in Recipes.test.tsx and the owner audit.

const NAMES: Record<string, string> = { [SX.beef]: 'Beef mince', [SX.ghee]: 'Ghee', [SX.paye]: 'Chicken', [SX.anday]: 'Eggs', [SX.packet]: 'Spice packet', [SX.payeCooked]: 'Kebab mix', [SX.biryani]: 'Green sauce', [SX.rice]: 'Flour' };
type Row = Record<string, unknown>;
/** the sheet kit's key; Green sauce is counted and has no recipe, a dish of 500 g Chicken has one, 200 items are not counted */
function inventory(): unknown {
  const inv = sheetInventory() as { items: Row[]; units: Row[]; prices: Row[]; recipes: Row[] };
  const meat = (inv.recipes[0]!['lines'] as Row[])[0]!;
  const flour = inv.items.find((x) => x['stock_item_id'] === SX.rice)!;
  return {
    ...inv,
    items: [
      ...inv.items.map((x) => ({
        ...x,
        name: NAMES[x['stock_item_id'] as string],
        must_weigh_on_receipt: false,
        track_piece_count: false,
        ...(x['stock_item_id'] === SX.biryani && { is_a_item: true, stock_unit: 'g' }),
      })),
      ...Array.from({ length: 199 }, (_, i) => ({ ...flour, stock_item_id: `MORE-${i}`, name: `Store item ${i + 1}` })),
    ],
    recipes: [
      inv.recipes[0]!,
      { ...inv.recipes[0]!, recipe_version_id: 'RV-DISH', owner_type: 'menu_item', owner_id: FX.optionItem, basis: 'per_unit', batch_yield_qty: null, batch_stock_unit: null, lines: [{ ...meat, stock_qty_num: '500' }] },
    ],
  };
}

let kit: SheetKit;
let baseURL = '';
let device: on.Station['device'];
let page: Page;
const open = (lang: Lang) => on.open(page, baseURL, lang);
const everywhere = (name: string, go: (lang: Lang) => Promise<void>, foot?: string) => on.everywhere(page, baseURL, name, go, foot);
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const count = (id: string) => page.locator(`[name="count.${id}"]`);
async function pick(i: number, text: string, name: string): Promise<void> {
  await page.locator(`[name="search.${i}"]`).fill(text);
  await page.locator(`[data-picker="${i}"] [data-pick]`, { hasText: name }).click();
}
async function saveCounts(counts: Record<string, string>): Promise<void> {
  for (const [id, n] of Object.entries(counts)) await count(id).fill(n);
  await page.locator('.inv__save').click();
  for (const id of Object.keys(counts)) await expect(count(id)).toHaveValue('');
}
let n = 0;
/** ordered, paid and costed */
async function sell(item_id: string, quantity: number): Promise<void> {
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `E3-${(n += 1)}`, item_id, quantity }] });
  await closeBill(kit, { order_id });
}
/** the hub's clock moved to the next noon: the person signs in again */
async function nextDay(browser: Parameters<typeof ui.screenOn>[0]): Promise<void> {
  await openNextSheetDay(kit);
  useInventory(inventory());
  await page.context().close();
  page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
  await open('en');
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
  await open('en');
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[08 #64; E3-16] receive an item that is not counted: found among 200, its last delivery is there the next time', async () => {
  await button('inventory.action.receive').click();
  await page.locator('[name="search.0"]').click();
  await expect(page.locator('[data-picker="0"] [data-pick]')).toHaveCount(205); // 5 counted + 200 more
  await expect(page.locator('.inv-pick__g')).toHaveText(tr('en', 'inventory.pick.others'));
  await pick(0, 'flo', 'Flour');
  await expect(page.locator('.inv-rr__last')).toHaveCount(0);
  await page.locator('[name="qty.0"]').fill('10');
  await page.locator('[name="price.0"]').fill('1,500');
  await button('inventory.save').click();
  await expect(page.locator('.inv__summary').first()).toHaveText('Flour 10 kg');
  await expect(page.locator(`[data-item="${SX.rice}"]`), 'it does not come into the count').toHaveCount(0);
  await everywhere(
    '14-receive',
    async (lang) => {
      await button('inventory.action.receive', lang).click();
      if (lang === 'ur') return; // the English draft is still there
      await pick(0, 'flo', 'Flour');
      await page.locator('[name="qty.0"]').fill('20');
      await expect(page.locator('.inv-rr__last')).toContainText('Last delivery: Rs 150/kg, ');
      await pick(1, 'chick', 'Chicken');
      await page.locator('[name="qty.1"]').fill('12');
    },
    '.inv-ft__s',
  );
  // the open list scrolls by itself, so the page's own wheel check does not fit here
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await open(lang);
    await button('inventory.action.receive', lang).click();
    await page.locator('[name="search.2"]').fill('i');
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await on.layout(page, `picker ${size} ${lang}`, '.inv-ft__s');
      await page.locator('[data-pick="MORE-198"]').scrollIntoViewIfNeeded();
      await expect(page.locator('[data-pick="MORE-198"]')).toBeInViewport({ ratio: 0.95 });
      await page.locator('.inv-pick__g').scrollIntoViewIfNeeded();
      await on.shot(page, `14-picker-${size}-${lang}`);
    }
  }
  await on.sizeTo(page, SIZES.tablet);
  await open('en');
  await button('inventory.action.receive').click();
  await button('common.cancel').click();
});

test('[08 #64; E3-15] count a count-only item: its tag and why; then food is sold after the count', async () => {
  const sauce = page.locator(`[data-item="${SX.biryani}"]`);
  await expect(page.locator('.inv__only')).toHaveCount(1);
  await expect(sauce.locator('.inv__only')).toHaveText('Counted, no shortage calculation');
  await saveCounts({ [SX.paye]: '20', [SX.beef]: '9', [SX.ghee]: '8', [SX.packet]: '2', [SX.payeCooked]: '14' });
  await expect(page.locator('.inv__progress')).toHaveText('5 of 7 counted');
  await everywhere('12-count', async () => {
    await sauce.locator('.inv__name').click();
    await expect(sauce.locator('.inv__onlywhy')).toBeVisible();
  });
  await sell(FX.optionItem, 10); // 5 kg of Chicken
  await sell(FX.naan, 1); // no recipe
  await closeSheetDay(kit);
});

test('[08 #64; E3-15, E3-17] the count after the next Start day is an estimate; the sheet closes without the count-only item', async ({ browser }) => {
  await nextDay(browser);
  const lastNight = () => page.locator('.inv__count button', { hasText: /\(.*\d.*\)/ }).first().click();
  await everywhere('13-late-count', async () => {
    await lastNight();
    await expect(page.locator('.inv__late')).toBeVisible();
  });
  await everywhere('15-close', async () => {
    await page.locator('.inv__closeopen').click();
    await expect(page.locator('.inv__missingnames')).toContainText('Eggs');
    await expect(page.locator('.inv__notneeded')).toContainText('Green sauce');
  });
  await page.locator('.inv__closeopen').click();
  await expect(page.locator('.inv__missingnames')).toHaveText('Not counted yet: Eggs.');
  await page.locator('.inv__countmissing').click();
  await saveCounts({ [SX.anday]: '70' });
  await button('inventory.back_today').click();
  await page.locator('.inv__closeopen').click();
  await expect(page.locator('.inv__notneeded b')).toHaveText('Not counted, the sheet can still close: Green sauce.');
  await page.locator('.inv__closebtn').click();
  await expect(page.locator('.inv__closed')).toBeVisible();
  await expect(page.locator(`[data-sheet-item="${SX.anday}"]`)).toContainText('Counted after the new day started.');
});

test('[08 #64; E3-18, E3-19] the second sheet: the range in words, why, and the box of what is in no calculation', async ({ browser }) => {
  await open('en');
  await sell(FX.optionItem, 22); // 11 kg of Chicken
  await sell(FX.naan, 1); // little enough: the money the recipes cover stays high
  // 20 kg counted, 5 kg used after it: the opening is 15 to 20 kg (and what is in the Kebab mix), 4 kg are left: 11 to 16 kg used
  await saveCounts({ [SX.paye]: '4', [SX.beef]: '9', [SX.ghee]: '8', [SX.anday]: '60', [SX.packet]: '2', [SX.payeCooked]: '14', [SX.biryani]: '3000' });
  await expect(page.locator('.inv__progress')).toHaveText('7 of 7 counted');
  await closeSheetDay(kit);
  await open('en');
  await page.locator('.inv__closeopen').click();
  await page.locator('.inv__closebtn').click();
  const chicken = page.locator(`[data-sheet-item="${SX.paye}"]`);
  await expect(chicken.locator('.inv__words')).toHaveText('Up to 5 kg more used than the recipes say, Rs 6,000');
  await expect(chicken.locator('.inv__opening b')).toHaveText('17.8 – 22.8 kg'); // and the 2.8 kg in 14 Kebab mix
  await expect(chicken).toContainText('5 kg was used after the last count, so the opening is not certain.');
  await expect(chicken).toContainText('May be one of the items in "Not in this calculation".');
  await expect(page.locator(`[data-sheet-item="${SX.anday}"] .inv__words`)).toContainText('About 10 pieces more used than the recipes say, Rs ');
  await expect(page.locator('[data-left-out]')).toHaveText(['Naan × 1 (no recipe)', 'Green sauce 3 kg (no recipe)', 'Used after the last count: Naan × 1 (no recipe)']);
  await nextDay(browser);
  await everywhere('16-sheet', async () => {
    await page.locator('.inv__showsheets').click();
    await page.locator('.inv__sheetbtn').first().click();
    await expect(page.locator('.inv-lo')).toBeVisible();
  });
});
