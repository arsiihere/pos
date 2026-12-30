import { expect, test } from '@playwright/test';
import { AREAS, bag, d, deliveryTab, drawer, keyOf, markIn, outThenBack, Person, placeDelivery, riderAppFile, screen, tr, VIEWPORT } from './12-delivery-shared';

// 12r v0.10 §6.8 (13 v1.3 §8): the Customers page in Manager tools. It is behind the rider app's switch (12r v0.12 SW-3), so
// it has its own fresh hub with the switch on; `main`'s half of this story (blacklisted, the bag cannot go) is in 12-delivery-b.

riderAppFile('tablet-landscape');

test('[12r QA R-59; 13 B-4; 12r v0.12 SW-3] refused at the door and blacklisted: Manager tools → Customers takes him off again, with a note, and the bag can go', async ({ browser, request }) => {
  const owner = new Person('owner', d.counter).open();
  const order_id = await placeDelivery(request, owner, { phone: '03007770004', name: 'Kamran', area_id: AREAS.lake.area_id, address: 'House 2, Street 8' });
  await d.ready(order_id);
  const label = keyOf(order_id).token_label;
  const s = await screen(browser, d.managerTablet, 'manager', VIEWPORT['tablet-landscape']);
  try {
    const page = s.page;
    await deliveryTab(page);
    await markIn(page, 'rider');
    await outThenBack(page, order_id, 'rider', label, 'refused', true);
    expect(d.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'CustomerBlacklisted' AND json_extract(payload, '$.reason') = 'refused'`).pluck().get()).toBe(1);
    await drawer(page).getByRole('button', { name: tr('common.close') }).first().click();
    // R-2, ⚠️ 12 v1.6 (QA round 2 bug 33): a blacklisted number's COD bag is refused at PICK time, before Send —
    // marked "Blacklisted · pay first", not pickable, a tap opens the delivery (the hub still refuses it at Send: R-2 hub tests)
    const b = bag(page, order_id);
    await expect(b.locator('[data-blacklisted]')).toHaveText(tr('dl.board.blacklisted'), { timeout: 15_000 });
    await expect(b).not.toHaveAttribute('aria-pressed', /./);
    await b.click();
    await expect(drawer(page)).toBeVisible();
    expect(keyOf(order_id).state).toBe('came_back');
    // 12r QA R-59 (13 B-4): Manager tools → Customers takes him off again, with a note; then the bag can go
    await page.evaluate(() => (window.location.hash = '#/customers'));
    await page.locator('[name="q"]').fill('Kamran');
    await page.getByRole('button', { name: tr('cust.search'), exact: true }).click();
    await page.getByRole('button', { name: tr('cust.lift'), exact: true }).click();
    const lift = page.locator('.dlg').getByRole('button', { name: tr('cust.lift'), exact: true });
    await expect(lift).toBeDisabled();
    await page.locator('[name="lift-note"]').fill('Came and paid');
    await lift.click();
    await expect(page.getByText(tr('cust.lifted').replace('{name}', 'Kamran'))).toBeVisible();
    await expect(page.locator('[data-customer]').getByText(tr('cust.blacklisted'))).toHaveCount(0);
    await deliveryTab(page);
    await expect(bag(page, order_id)).toHaveAttribute('aria-pressed', /./, { timeout: 15_000 });
  } finally {
    await s.context.close();
  }
});
