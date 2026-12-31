import { expect, test, type Page } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { AREAS, d, deliveryFile, deliveryTab, ids, LANGS, PEOPLE, Person, placeDelivery, screen, trl } from './12-delivery-shared';

// ⚠️ 05 v1.0.114 BD-6 (08e QA P9-81): "Rs 88," for Rs 88,260 on the order's tile in "Load the bag". No amount of five or six
// figures is cut on the delivery board, its bag and settle sheets, the desk's list and, at 1280, its pay column (the desk
// has no layout held upright); at 1280, 800 and 390, English and Urdu. Pay first: 12-delivery-pay-panel; the takings: 05-buyer-places. Amounts only, no names or words.
// A new step: open one more sheet in the loop and measure it with `whole`.

deliveryFile('kiosk');
const SIZES = [
  { width: 1280, height: 800 },
  { width: 800, height: 1280 },
  { width: 390, height: 844 },
] as const;
const NAAN = [8_816_000, 15_462_900]; // with Rs 100 for the way: Rs 88,260 and Rs 154,729
const ready: string[] = [];
const takeaways: string[] = [];

/** every amount on the page (or in `at`) of five figures and more that a box cuts, or that nobody can slide into view */
async function whole(page: Page, what: string, at = 'body'): Promise<void> {
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath(`amount-${what}.png`) });
  const seen = await page.locator(at).last().evaluate((root) => {
    const all: string[] = [];
    const cut: string[] = [];
    /** inside every box it can be slid in, up and down */
    const slid = (from: Element, y: number): boolean => {
      for (let el: Element | null = from; el !== null; el = el.parentElement) {
        const b = el.getBoundingClientRect();
        if (getComputedStyle(el).overflowY !== 'visible' && (y < b.top || y > b.bottom)) return false;
      }
      return true;
    };
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const text = n.textContent ?? '';
      if (!/\d{2,3},\d{3}/.test(text) || n.parentElement === null || !n.parentElement.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width === 0) continue;
      all.push(text);
      // nothing lies over it (a part of the page that is slid away does not count)
      const y = r.top + r.height / 2;
      for (const x of [r.left + 2, r.right - 2]) {
        const hit = document.elementFromPoint(x, y);
        const card = hit?.closest('.dl-bag, .dl-load > div, .dk-row, button');
        if (hit !== null && card != null && !card.contains(n) && root.contains(hit) && slid(n.parentElement, y)) {
          cut.push(`${text} under .${card.className}`);
          break;
        }
      }
      for (let el: Element | null = n.parentElement; el !== null && el !== document.documentElement; el = el.parentElement) {
        const x = getComputedStyle(el).overflowX;
        const b = el.getBoundingClientRect();
        if (x === 'auto' || x === 'scroll') break; // it can be slid into view
        if ((x === 'hidden' || x === 'clip') && el !== document.body && (r.left < b.left - 1 || r.right > b.right + 1)) {
          cut.push(`${text} in .${el.className}`);
          break;
        }
      }
    }
    return { all, cut };
  });
  expect(seen.all.length, `${what}: amounts on the page`).toBeGreaterThan(0);
  expect.soft(seen.cut, `${what}: cut amounts`).toEqual([]);
}

test('[05 v1.0.114 BD-6] setup: deliveries of five and six figures in the kitchen, ready and out with a rider', async ({ request }) => {
  const cashier = new Person('cashier', d.counter).open();
  expect((await cashier.command(request, 'OpenShift', { float_minor: 0, as_drawer: true })).status).toBe(200);
  for (const r of ['rider', 'rider2'] as const) expect((await cashier.command(request, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE[r].staff_id, present: true })).status).toBe(200);
  const base = currentConfigEntry()!;
  const out: string[] = [];
  let n = 0;
  for (const price of NAAN) {
    swapBranchConfig({ ...base, config: { ...base.config, items: base.config.items.map((x) => (x.name === 'Naan' ? { ...x, price_minor: price } : x)) } });
    const tk = ids.next();
    takeaways.push(tk);
    expect((await cashier.command(request, 'SubmitOrder', { order_id: tk, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `TK_${tk.slice(-10)}`, item_id: 'I_NAAN', quantity: 1 }] })).status).toBe(200);
    for (const to of ['kitchen', 'ready', 'out']) {
      n += 1;
      const order_id = await placeDelivery(request, cashier, { phone: `0300888100${n}`, name: `Guest ${n}`, area_id: AREAS.lake.area_id, address: `House ${n}, Street 2` });
      if (to !== 'kitchen') await d.ready(order_id);
      if (to === 'ready') ready.push(order_id);
      if (to === 'out') out.push(order_id);
    }
  }
  const trip_id = ids.next();
  expect((await cashier.command(request, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE.rider.staff_id, order_ids: out })).status).toBe(200);
  for (const order_id of out) expect((await cashier.command(request, 'MarkDeliveryDelivered', { order_id, trip_id })).status).toBe(200);
});

for (const lang of LANGS)
  for (const size of SIZES)
    test(`[05 v1.0.114 BD-6; QA P9-81] no amount is cut at ${size.width} (${lang}): board, load, settle and the desk`, async ({ browser }) => {
      const s = await screen(browser, d.counter, 'cashier', size, lang);
      const page = s.page;
      const shot = (x: string) => `${x}-${lang}-${size.width}`;
      try {
        await deliveryTab(page, lang);
        await expect(page.locator(`[data-order="${ready[0]!}"]`).first()).toBeAttached({ timeout: 15_000 });
        await whole(page, shot('board'));
        for (const id of ready) await page.locator(`.dl-bag[data-order="${id}"]`).first().click();
        if (size.width <= 1000) {
          // held upright the riders are a tab of their own
          await page.getByRole('button', { name: trl(lang, 'dl.board.tab.road'), exact: true }).or(page.getByRole('tab', { name: trl(lang, 'dl.board.tab.road'), exact: true })).first().click();
          await whole(page, shot('road'));
        }
        await page.locator(`[data-rider="${PEOPLE.rider2.staff_id}"] button:visible, .dl button:visible`).filter({ hasText: trl(lang, 'dl.board.send_with', { name: PEOPLE.rider2.name, n: '2' }) }).first().click();
        await expect(page.locator('.dlg.dl-load')).toBeVisible();
        await whole(page, shot('load'), '.dlg.dl-load');
        await page.locator('.dlg.dl-load').getByRole('button', { name: trl(lang, 'dl.load.send', { name: PEOPLE.rider2.name }) }).scrollIntoViewIfNeeded();
        await whole(page, shot('load-end'), '.dlg.dl-load');
        await page.locator('.dlg.dl-load .dlg__x').click();
        await page.evaluate(() => (window.location.hash = '#/bills'));
        await expect(page.locator(`[data-rider-row="${PEOPLE.rider.staff_id}"]`)).toBeVisible({ timeout: 15_000 });
        await whole(page, shot('desk'));
        await page.locator(`[data-rider-row="${PEOPLE.rider.staff_id}"]`).click();
        await expect(page.locator('.dlg')).toBeVisible();
        await whole(page, shot('rider'), '.dlg');
        await page.locator('[data-settle-open]').click();
        await page.locator('[data-settle-typed-toggle]').click();
        await page.locator('[data-settle-typed]').fill('242989');
        await whole(page, shot('settle'), '.dlg');
        await page.locator('.dlg .dlg__x').first().click();
        // the desk has no layout for a screen held upright (its bill and pay columns run out at the side): under "After the trial"
        if (size.width < 1000) return;
        for (const id of takeaways) {
          await page.locator(`.dk-row[data-row*="${id}"]`).first().click();
          await page.waitForTimeout(700); // DU-14
          await page.keyboard.press('/');
          await page.locator('.tk-notes button:visible').last().click();
          await whole(page, shot(`pay-${takeaways.indexOf(id)}`), '.dk-pay');
        }
        await whole(page, shot('bill'));
      } finally {
        await s.context.close();
      }
    });
