import { expect, test, type Page } from '@playwright/test';
import { AREAS, d, deliveryFile, deliveryTab, escapeRe, keyOf, PEOPLE, Person, placeDelivery, screen, tr, VIEWPORT } from './12-delivery-shared';

// 12 DELIVERY END TO END · file b: the board (12 v1.5 §8 "Delivery — Board", frames Board_1280, BoardPicked,
// LoadCheck_1280, SendUndo, RidersToday, DeliveryOut, CameBackWhy, CameBack, ChangeAddress, StripSend; §10 tests 9, 14,
// 16, 17, 34, 75, 77, 79; owner 2026-12-20, CLAUDE.md pipeline 9). The landscape-tablet project runs it (a tablet at the
// dispatch counter) on its OWN fresh hub. Each step's order is placed and cooked through commands (the call is file a's);
// the dispatch, the road and the return go through the screens. Rider settle (#8) is not built: the flows end at
// Delivered / came back / out again.
// HOW TO ADD A STEP: append a test here while this file runs under ~3 min on CI (tools/ci/e2e-timings.json,
// tablet-landscape); when it is full, start 12-delivery-d (this header + deliveryFile('tablet-landscape')) and add it to
// tools/ci/e2e-timings.json after its first CI run (`12-` is in the lane set of tools/ci/e2e-shard.mjs). A step needing
// an earlier step's state goes into that step's file, or builds it through the screens / commands (never written to the
// DB). Helpers go into 12-delivery-shared.ts.
// FAIL FIRST: a round's new steps take its flag — `const DL_<ROUND>_FAIL_FIRST = process.env['DL_<ROUND>_FAIL_FIRST'] === '1';`
// and `test.fail(DL_<ROUND>_FAIL_FIRST, '<ids>: fails on the base (fail first)')` as the step's first line; the plain run
// is the gate.

deliveryFile('tablet-landscape');

const bag = (page: Page, order_id: string) => page.locator(`.dl-rdy .dl-bag[data-order="${order_id}"]`);
const lane = (page: Page, staff_id: string) => page.locator(`.dl-lane[data-rider="${staff_id}"]`);
const drawer = (page: Page) => page.locator('section.tk-drawer');

/** Riders → mark a rider in for the day (DR-15 #15); 12-Q45: only marked-in riders get a Send button */
async function markIn(page: Page, who: 'rider' | 'rider2'): Promise<void> {
  await page.locator('[data-open="riders"]').click();
  const row = page.locator(`li[data-rider="${PEOPLE[who].staff_id}"]`);
  await expect(row).toHaveAttribute('data-state', 'not_in');
  await row.getByRole('button', { name: tr('dl.riders.mark_in') }).click();
  await expect(row).toHaveAttribute('data-state', 'free');
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
}

/** pick the bag → the rider's Send → the load check → Send: the trip is out after the 5 s undo */
async function sendWith(page: Page, order_id: string, who: 'rider' | 'rider2', label: string): Promise<void> {
  await bag(page, order_id).click();
  await expect(bag(page, order_id)).toHaveAttribute('aria-pressed', 'true');
  await lane(page, PEOPLE[who].staff_id).getByRole('button', { name: tr('dl.board.send_with_one', { name: PEOPLE[who].name }) }).click();
  const load = page.getByRole('dialog', { name: tr('dl.load.title', { name: PEOPLE[who].name }) });
  await expect(load.locator(`.dl-bag[data-order="${order_id}"]`)).toContainText(label);
  await load.getByRole('button', { name: tr('dl.load.send', { name: PEOPLE[who].name }) }).click();
}

test('[12 v1.5 §8 b1 · tests 9, 34, 75, 79] mark a rider in → a Ready bag → pick → Send → load check → Undo once → Send → on the road → Delivered', async ({ browser, request }) => {
  const owner = new Person('owner', d.counter).open();
  const order_id = await placeDelivery(request, owner, { phone: '03007770001', name: 'Hina', area_id: AREAS.lake.area_id, address: 'House 1, Street 2' });
  await d.ready(order_id);
  const label = keyOf(order_id).token_label;
  const s = await screen(browser, d.tablet, 'owner', VIEWPORT['tablet-landscape']);
  try {
    const page = s.page;
    await deliveryTab(page);
    await expect(bag(page, order_id)).toContainText(label);
    // nobody is in yet: no rider lane offers a Send
    await expect(lane(page, PEOPLE.rider.staff_id)).toHaveCount(0);
    await markIn(page, 'rider');
    await expect(lane(page, PEOPLE.rider.staff_id)).toBeVisible();
    // Send, then Undo inside the 5 s: nothing is dispatched, the bag is back on Ready
    await sendWith(page, order_id, 'rider', label);
    await page.getByRole('button', { name: tr('dl.send.undo') }).click();
    await expect(bag(page, order_id)).toBeVisible();
    expect(keyOf(order_id).state).toBe('waiting');
    // Send again and let the 5 s pass: DispatchTrip #2 goes, the bag is on Bilal's lane
    await sendWith(page, order_id, 'rider', label);
    await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
    const stop = lane(page, PEOPLE.rider.staff_id).locator('.dl-stop', { hasText: label });
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(drawer(page)).toBeVisible();
    // on the road: what cannot be done says why (frame DeliveryOut)
    await expect(drawer(page).locator('[data-dd="address"] [data-why="out"]')).toBeVisible();
    await drawer(page).locator('[data-dd="delivered"]').click();
    await expect.poll(() => keyOf(order_id).state, { timeout: 10_000 }).toBe('delivered');
  } finally {
    await s.context.close();
  }
});

/** out with a rider, then back: open the stop on his lane → Came back → reason (and the manager's blacklist tick) */
async function outThenBack(page: Page, order_id: string, who: 'rider' | 'rider2', label: string, reason: string, blacklist: boolean): Promise<void> {
  await sendWith(page, order_id, who, label);
  await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
  await lane(page, PEOPLE[who].staff_id).locator('.dl-stop', { hasText: label }).click();
  await drawer(page).locator('[data-dd="came_back"]').click();
  const why = page.locator('.dd-sheet--came_back');
  await why.locator(`[data-reason="${reason}"]`).click();
  if (blacklist) await why.locator('[data-dd-blacklist]').check();
  await why.locator('[data-dd-go]').click();
  await expect.poll(() => keyOf(order_id).state, { timeout: 10_000 }).toBe('came_back');
  await expect(drawer(page).locator(`[data-came-back="${reason}"]`)).toBeVisible();
}

test('[12 v1.5 §8 b2 · tests 14, 16, 17] came back (customer not found) → change the address in the drawer → send again', async ({ browser, request }) => {
  const owner = new Person('owner', d.counter).open();
  const order_id = await placeDelivery(request, owner, { phone: '03007770002', name: 'Faisal', area_id: AREAS.lake.area_id, address: 'Wrong house 9' });
  await d.ready(order_id);
  const label = keyOf(order_id).token_label;
  const s = await screen(browser, d.tablet, 'owner', VIEWPORT['tablet-landscape']);
  try {
    const page = s.page;
    await deliveryTab(page);
    await markIn(page, 'rider2');
    await outThenBack(page, order_id, 'rider2', label, 'customer_not_found', false);
    // the came-back bag is first on Ready
    await expect(page.locator('.dl-g--back .dl-bag', { hasText: label })).toBeVisible();
    // frame CameBack: change the address from the open drawer
    await drawer(page).locator('[data-dd="address"]').click();
    const addr = page.locator('.dd-sheet--address');
    await addr.locator('[data-dd-text]').fill('House 11, Street 4');
    await addr.locator('[data-dd-go]').click();
    await expect.poll(() => keyOf(order_id).address_text, { timeout: 10_000 }).toBe('House 11, Street 4');
    await expect(addr).toHaveCount(0);
    await drawer(page).getByRole('button', { name: tr('common.close') }).first().click();
    await expect(drawer(page)).toHaveCount(0);
    // send it again with Usman
    await sendWith(page, order_id, 'rider2', label);
    await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
  } finally {
    await s.context.close();
  }
});

test('[12 v1.5 §8 b2b · tests 14, 60; DR-16; R-2] refused at the door: the manager ticks blacklist on his own tablet → the number is blacklisted, and the bag cannot go out again for cash', async ({ browser, request }) => {
  const owner = new Person('owner', d.counter).open();
  const order_id = await placeDelivery(request, owner, { phone: '03007770004', name: 'Kamran', area_id: AREAS.lake.area_id, address: 'House 2, Street 8' });
  await d.ready(order_id);
  const label = keyOf(order_id).token_label;
  const s = await screen(browser, d.managerTablet, 'manager', VIEWPORT['tablet-landscape']);
  try {
    const page = s.page;
    await deliveryTab(page);
    // Usman is still out with b2's bag: Bilal (in since b1, his trip delivered) takes this one
    await outThenBack(page, order_id, 'rider', label, 'refused', true);
    expect(d.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'CustomerBlacklisted' AND json_extract(payload, '$.reason') = 'refused'`).pluck().get()).toBe(1);
    await drawer(page).getByRole('button', { name: tr('common.close') }).first().click();
    // R-2: a blacklisted number's COD bag is refused at Send, with its reason
    await sendWith(page, order_id, 'rider', label);
    await expect(page.getByText(tr('dl.send.refused', { token: label, reason: tr('dl.send.reason.cod_blacklisted') }))).toBeVisible({ timeout: 15_000 });
    expect(keyOf(order_id).state).toBe('came_back');
  } finally {
    await s.context.close();
  }
});

test('[12 v1.5 §8 b3 · test 77] the Takeaway screen\'s delivery strip → Send bags without leaving the takeaway order', async ({ browser, request }) => {
  const owner = new Person('owner', d.counter).open();
  const order_id = await placeDelivery(request, owner, { phone: '03007770003', name: 'Nadia', area_id: AREAS.old.area_id, address: 'Flat 3, Block B' });
  await d.ready(order_id);
  const label = keyOf(order_id).token_label;
  // the canvas draws the strip on the counter kiosk (frames TakeawayStrip, StripSend at 1920): the cashier's own screen
  const s = await screen(browser, d.counter, 'owner', VIEWPORT.kiosk);
  try {
    const page = s.page;
    await page.goto(`${d.baseURL}/staff/?lang=en#/takeaway`);
    const strip = page.locator('[data-dl-strip]');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText(PEOPLE.rider.name);
    await strip.getByRole('button', { name: new RegExp(escapeRe(tr('dl.strip.send'))) }).click();
    const sheet = page.locator('.dl.dl-s--board');
    await expect(sheet.locator(`.dl-bag[data-order="${order_id}"]`)).toContainText(label);
    await sendWith(page, order_id, 'rider', label);
    await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
  } finally {
    await s.context.close();
  }
});
