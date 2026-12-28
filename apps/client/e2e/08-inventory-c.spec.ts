import { expect, test, type Page } from '@playwright/test';
import { swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { post } from '../../hub/test/billing/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import { useInventory } from '../../hub/test/inventory/fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 08 v1.4.7 §8.6 (08e S-4), test #71: closing the day reminds about the count, on the screens of
// docs/design/08e/phase-4/ (pictures 17 to 20), on the file's OWN fresh hub. Two real days.
// Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const NAMES: Record<string, string> = { [SX.beef]: 'Beef mince', [SX.ghee]: 'Ghee', [SX.paye]: 'Chicken whole', [SX.anday]: 'Eggs', [SX.packet]: 'Spice packet', [SX.payeCooked]: 'Kebab mix' };
function inventory(): unknown {
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  return { ...inv, items: inv.items.map((x) => ({ ...x, name: NAMES[x['stock_item_id'] as string] ?? x['name'], must_weigh_on_receipt: false, track_piece_count: false })) };
}
const GRAMS = { [SX.ghee]: 8_000, [SX.packet]: 200, [SX.payeCooked]: 14 };

let kit: SheetKit;
let baseURL = '';
let device: on.Station['device'];
let page: Page;
let n = 0;
/** counted on another device */
async function countElsewhere(counts: Record<string, number>): Promise<void> {
  const unit = (id: string) => (id === SX.anday || id === SX.payeCooked ? 'piece' : 'g');
  const entries = Object.entries(counts).map(([stock_item_id, q]) => ({ stock_item_id, qty: { unit_name: unit(stock_item_id), qty_num: q, qty_den: 1 }, is_estimated: false }));
  const r = await post(kit.hub, kit.storeKeeper, 'record-count', 'RecordCount', { business_day_id: kit.business_day_id, entries }, `rem-e2e-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
}
/** a fresh sign-in, on this page of the shell */
async function at(hash: string, lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Owner', PIN.a);
  await page.evaluate((h) => (window.location.hash = h), hash);
}
/** the reminder at the three sizes in both languages: whole, inside the page, its button big enough */
async function everywhere(name: string, hash: string, box: string, see: (lang: Lang) => Promise<void>): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await at(hash, lang);
    await see(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await page.locator(box).scrollIntoViewIfNeeded();
      const bad = await page.locator(box).evaluate((root) => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('the page scrolls sideways');
        for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1)) out.push(`outside: ${el.className}`);
          if (el.matches('button') && r.height < 48) out.push(`button ${Math.round(r.height)} px high`);
          if (el instanceof HTMLElement && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== 'inline') out.push(`cut: ${el.textContent}`);
        }
        return out;
      });
      expect(bad, `${name} ${size} ${lang}`).toEqual([]);
      await on.shot(page, `${name}-${size}-${lang}`);
    }
  }
  await on.sizeTo(page, SIZES.tablet);
  await at(hash);
}
const row = () => page.locator('[data-check-row="inventory"]');
const line = (where: 'start' | 'home' | 'card') => page.locator(`[data-inventory-reminder="${where}"]`);
const count = (id: string) => page.locator(`[name="count.${id}"]`);
async function saveCounts(counts: Record<string, string>): Promise<void> {
  for (const [id, q] of Object.entries(counts)) await count(id).fill(q);
  await page.locator('.inv__save').click();
  for (const id of Object.keys(counts)) await expect(count(id)).toHaveValue('');
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(120_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  ({ kit, baseURL } = await on.station(inventory()));
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Office tablet', profile: { access: 'listed', staff_ids: ['S_OWNER'], screens: ['inventory', 'manager', 'takeaway'] } });
  device = { token: d.token, device_id: d.deviceId, device_type: 'tablet' };
  page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[08 #71; E4-6, E4-7] the checklist names what is not counted; a count on another device changes the row when the page is seen again', async () => {
  await countElsewhere(GRAMS);
  await everywhere('17-day-close', '#/day-close', '[data-check-row="inventory"]', async (lang) => {
    await expect(row().locator('b')).toHaveText(tr(lang, 'inventory.remind.row'));
    await expect(row().locator('small')).toContainText(tr(lang, 'inventory.remind.not_counted', { n: '3' }));
  });
  // QA P4-03: on an upright tablet the checklist has the page's width and the figures stand under it; no button's text runs out
  for (const lang of ['ur', 'en'] as const) {
    await at('#/day-close', lang);
    await expect(page.locator('.dk-side')).toBeVisible();
    await on.sizeTo(page, SIZES.portrait);
    const seen = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      return { main: Math.round(box('.dk-main').width), under: box('.dk-side').top >= box('.dk-main').bottom, out: [...document.querySelectorAll<HTMLElement>('.dk-main button')].filter((b) => b.scrollWidth > b.clientWidth + 2).map((b) => b.textContent) };
    });
    expect(seen.main, lang).toBeGreaterThan(700);
    expect(seen, lang).toMatchObject({ under: true, out: [] });
    await on.shot(page, `17-day-close-whole-portrait-${lang}`);
    await on.sizeTo(page, SIZES.tablet);
  }
  // QA P4-08: a busy day's figures stay inside their cards (this day has sold nothing, so the sums are put in here)
  const wideFigures = () =>
    page.locator('.dk-kpi .money').evaluateAll((all) =>
      all.flatMap((m) => {
        m.textContent = 'Rs 1,234,567';
        const words = document.createRange();
        words.selectNodeContents(m);
        const [r, card] = [words.getBoundingClientRect(), m.closest('.dk-kpi')!.getBoundingClientRect()];
        return r.left < card.left + 8 || r.right > card.right - 8 ? [`figure ${Math.round(r.width)} in ${Math.round(card.width)}`] : [];
      }),
    );
  // QA P4-09: Today so far does not run sideways either
  for (const lang of ['ur', 'en'] as const) {
    await at('#/reports', lang);
    for (const size of ['phone', 'portrait'] as const) {
      await on.sizeTo(page, SIZES[size]);
      await expect(page.locator('.dk-u3-g3')).toBeVisible();
      expect([...(await wideFigures()), await page.locator('.dk-page').evaluate((x) => Math.max(0, x.scrollWidth - x.clientWidth - 1))], `reports ${size} ${lang}`).toEqual([0]);
      await on.shot(page, `17-tools-reports-${size}-${lang}`);
    }
    await on.sizeTo(page, SIZES.tablet);
  }
  // QA P4-07: with a shift open, every button on the way to the close stands whole on a phone, and nothing scrolls sideways
  // QA P4-08: the same page on an upright tablet, every tool whole
  for (const lang of ['ur', 'en'] as const) {
    await at('#/manager', lang);
    await on.sizeTo(page, SIZES.portrait);
    await expect(page.locator('.dk-tool').first()).toBeVisible();
    const cut = await page.locator('.dk-tool').evaluateAll((all) =>
      all.flatMap((x) => {
        const r = x.getBoundingClientRect();
        const inside = [...x.children].every((c) => c.getBoundingClientRect().left >= r.left && c.getBoundingClientRect().right <= r.right);
        return inside && r.left >= 0 && r.right <= window.innerWidth ? [] : [`${x.textContent} ${Math.round(r.left)}-${Math.round(r.right)}`];
      }),
    );
    expect([...cut, ...(await wideFigures())], lang).toEqual([]);
    expect(await page.locator('.dk-page').evaluate((x) => x.scrollWidth - x.clientWidth), `sideways ${lang}`).toBeLessThanOrEqual(1);
    await on.shot(page, `17-shift-open-manager-portrait-${lang}`);
    await on.sizeTo(page, SIZES.tablet);
  }
  for (const lang of ['ur', 'en'] as const)
    for (const [hash, box] of [['#/manager', '.dk-zone'], ['#/day-close', '.dk-sub']] as const) {
      await at(hash, lang);
      await on.sizeTo(page, SIZES.phone);
      await page.locator(`${box} .tk-btn`).first().scrollIntoViewIfNeeded();
      const bad = await page.evaluate((sel) => {
        const out: string[] = [];
        for (const b of document.querySelectorAll<HTMLElement>(`${sel} .tk-btn`)) {
          const [r, card] = [b.getBoundingClientRect(), b.closest(sel)!.getBoundingClientRect()];
          if (r.left < card.left || r.right > card.right || r.right > window.innerWidth || r.left < 0) out.push(`${b.textContent} ${Math.round(r.left)}-${Math.round(r.right)}`);
        }
        const wide = document.querySelector('.dk-page')!;
        if (wide.scrollWidth > wide.clientWidth + 1) out.push(`sideways ${wide.scrollWidth - wide.clientWidth}`);
        return out;
      }, box);
      expect([...bad, ...(await wideFigures())], `${hash} ${lang}`).toEqual([]);
      await on.shot(page, `17-shift-open${hash.replace('#/', '-')}-phone-${lang}`);
      await on.sizeTo(page, SIZES.tablet);
    }
  await expect(row().locator('small')).toHaveText('3 items not counted: Beef mince, Chicken whole, Eggs. Without a count, tonight and tomorrow have no shortage check.');
  await countElsewhere({ [SX.anday]: 70 });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row().locator('small')).toContainText('2 items not counted: Beef mince, Chicken whole.');
  await row().getByRole('button', { name: 'Count' }).click();
  await expect(count(SX.beef)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/inventory');
});

test('[08 #71; E4-8, E4-9] after the close: the card and the line under "Day not started"; count, close the sheet, and both are gone', async () => {
  await at('#/day-close');
  await expect(row()).toBeVisible();
  await closeSheetDay(kit);
  await at('#/day-close'); // the kit's clock moved: a fresh sign-in
  await everywhere('18-closed-count', '#/day-close', '[data-inventory-reminder="card"]', async (lang) => {
    await expect(line('card')).toContainText(tr(lang, 'inventory.remind.before_next'));
    await expect(line('start'), 'never twice on a page').toHaveCount(0);
  });
  await everywhere('19-start-day', '#/takeaway', '[data-inventory-reminder="start"]', async (lang) => {
    await expect(line('start')).toContainText(tr(lang, 'inventory.remind.not_counted', { n: '2' }));
  });
  await expect(line('start')).toContainText('Last night: 2 items not counted. Count before you start the day.');
  await line('start').getByRole('button', { name: 'Count' }).click();
  await saveCounts({ [SX.beef]: '9', [SX.paye]: '4' });
  await expect(line('start'), 'not on Inventory').toHaveCount(0);
  await at('#/day-close');
  await expect(line('card')).toContainText('Everything is counted. Close the sheet to see what is short.');
  await everywhere('18b-closed-sheet', '#/day-close', '[data-inventory-reminder="card"]', async (lang) => {
    await expect(line('card').getByRole('button')).toHaveText(tr(lang, 'inventory.close.action'));
  });
  // QA P4-06: on an upright tablet the message after Print again is as wide as its words need
  for (const lang of ['ur', 'en'] as const) {
    await at('#/day-close', lang);
    await on.sizeTo(page, SIZES.portrait);
    await page.locator('[data-day-closed-view] .row .tk-btn').last().click();
    const toast = page.locator('.toast');
    await expect(toast).toBeVisible();
    const box = await toast.evaluate((x) => ({ width: x.getBoundingClientRect().width, left: x.getBoundingClientRect().left, right: window.innerWidth - x.getBoundingClientRect().right, over: x.scrollWidth - x.clientWidth }));
    expect(box.width, lang).toBeGreaterThan(240);
    expect(Math.min(box.left, box.right), lang).toBeGreaterThanOrEqual(8);
    expect(box.over, lang).toBeLessThanOrEqual(2);
    await on.shot(page, `18-print-again-portrait-${lang}`);
    await on.sizeTo(page, SIZES.tablet);
  }
  await line('card').getByRole('button', { name: 'Close sheet' }).click();
  await page.locator('.inv__closebtn').click();
  await expect(page.locator('.inv__closed')).toBeVisible();
  await page.evaluate(() => (window.location.hash = '#/day-close'));
  await expect(page.locator('[data-day-closed-view]')).toBeVisible();
  await expect(line('card')).toHaveCount(0);
});

test('[08 #71; E4-9, E4-10] the next evening without a count: Start day works at once; then the tools home says which sheet is open, and its button opens that day', async ({ browser }) => {
  const nextDay = async () => {
    await openNextSheetDay(kit);
    useInventory(inventory());
    await page.context().close();
    page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
  };
  await nextDay();
  await at('#/manager');
  await expect(page.locator('.dk-h h1')).toBeVisible();
  await expect(line('home')).toHaveCount(0);
  // QA P4-05: ready to close, the red button's text stays inside it, at every size
  for (const s of kit.hub.deps.db.prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open'`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>) {
    const r = await post(kit.hub, s.staff_id === kit.cashier.staffId ? kit.cashier : kit.manager, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }, `rem-e2e-${(n += 1)}`);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
  }
  const red = page.locator('.dk-zone .tk-btn--danger');
  for (const lang of ['ur', 'en'] as const) {
    await at('#/day-close', lang);
    await expect(red).toBeVisible();
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await red.scrollIntoViewIfNeeded();
      const out = await red.evaluate((b) => {
        const r = b.getBoundingClientRect();
        const all = document.createRange();
        all.selectNodeContents(b);
        return [...all.getClientRects()].filter((x) => x.width > 0 && (x.left < r.left + 4 || x.right > r.right - 4)).length + (b.scrollHeight > b.clientHeight + 2 ? 1 : 0);
      });
      expect(out, `${size} ${lang}`).toBe(0);
      await on.shot(page, `17-day-close-red-${size}-${lang}`);
    }
    await on.sizeTo(page, SIZES.tablet);
  }
  await closeSheetDay(kit);
  // QA P4-04: the page that stood open turns into the closed day with its card, by itself
  await expect(page.locator('[data-day-closed-view]')).toBeVisible();
  await expect(line('card')).toContainText('6 items not counted');
  const date = kit.business_date;
  await at('#/takeaway');
  await expect(line('start')).toContainText('Last night: 6 items not counted.');
  await expect(page.locator('.tk-banners').getByRole('button', { name: 'Start day' })).toBeEnabled();
  await nextDay();
  await everywhere('20-next-day', '#/manager', '[data-inventory-reminder="home"]', async (lang) => {
    await expect(line('home')).toContainText(tr(lang, 'inventory.remind.not_counted', { n: '6' }));
  });
  await expect(line('home')).toContainText('Close it before today’s, or both days have no shortage check.');
  await line('home').getByRole('button', { name: 'Count' }).click();
  await expect(page.locator('.inv__day')).toContainText(`${Number(date.slice(8))} `);
  await expect(count(SX.beef)).toBeVisible();
});
