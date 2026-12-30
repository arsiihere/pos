import { expect, test, type Page } from '@playwright/test';
import { addTo, AREAS, d, deliveryFile, deliveryTab, drawer, keyOf, lane, LANGS, markIn, menuTile, newDelivery, newestAlert, orderOf, outThenBack, panel, PEOPLE, Person, placeDelivery, plain, screen, sendButton, sendWith, trl, VIEWPORT, type Lang } from './12-delivery-shared';

// 12 DELIVERY END TO END · file c: the whole delivery in both languages (12 v1.5 §10 test 78 / E1: "call → board → send →
// delivered / came back → change address → cancel (kiosk, en + ur)"; review F-m13; D-5 / test 18 cancel with an
// addition; owner 2026-12-20, CLAUDE.md pipeline 9). The kiosk project runs it on its OWN fresh hub; each language runs
// the same steps (en with Bilal, ur with Usman — a rider stays marked in for the day). Rider settle (#8) is not built:
// the journey ends at Delivered.
// HOW TO ADD A STEP: append a test here while this file runs under ~3 min on CI (tools/ci/e2e-timings.json, kiosk; this
// file goes in after its first CI run); when it is full, start 12-delivery-d (this header + deliveryFile('kiosk')). A
// step needing an earlier step's state goes into that step's file, or builds it through the screens / commands (never
// written to the DB). Helpers go into 12-delivery-shared.ts.
// FAIL FIRST: a round's new steps take its flag — `const DL_<ROUND>_FAIL_FIRST = process.env['DL_<ROUND>_FAIL_FIRST'] === '1';`
// and `test.fail(DL_<ROUND>_FAIL_FIRST, '<ids>: fails on the base (fail first)')` as the step's first line; the plain run
// is the gate.
const DL_C1_FAIL_FIRST = process.env['DL_C1_FAIL_FIRST'] === '1';

deliveryFile('kiosk');

const RIDER: Record<Lang, 'rider' | 'rider2'> = { en: 'rider', ur: 'rider2' };
const CALLER: Record<Lang, { phone: string; name: string; address: string }> = {
  en: { phone: '03008880001', name: 'Sadia', address: 'House 4, Street 7' },
  ur: { phone: '03008880002', name: 'Imran', address: 'House 6, Street 3' },
};

/** the sent card's D-label (frame OrderSent), read without its words so it works in either language */
async function sentLabel(page: Page): Promise<string> {
  const token = page.locator('[role="dialog"] .token', { has: page.locator('#send-t') });
  await expect(token.locator('b.num')).toHaveText(/D\d+/);
  return plain((await token.locator('b.num').textContent()) ?? '').trim();
}

const cancelledCount = (order_id: string): number =>
  d.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'OrderCancelled' AND json_extract(payload, '$.order_id') = ?`).pluck().get(order_id) as number;

const openVoids = (order_id: string): number =>
  d.hub.deps.db.prepare("SELECT COUNT(*) FROM alerts WHERE kind = 'void_approval' AND json_extract(values_json, '$.order_id') = ? AND state = 'open'").pluck().get(order_id) as number;

for (const lang of LANGS) {
  test(`[12 v1.5 §10 test 78 / E1 · c1 ${lang}] call → board → send → came back → change address → send again → Delivered`, async ({ browser }) => {
    const caller = CALLER[lang];
    const who = RIDER[lang];
    const s = await screen(browser, d.counter, 'owner', VIEWPORT.kiosk, lang);
    try {
      const page = s.page;
      // the call (frames OrderNewCustomer, OrderSent) on the screen's own language
      await newDelivery(page, lang);
      await menuTile(page, 'Naan').click();
      await page.locator('input[name="delivery_phone"]').fill(caller.phone);
      await expect(page.locator('[data-new-number]')).toBeVisible();
      await page.locator('input[name="delivery_name"]').fill(caller.name);
      await panel(page).getByRole('radio', { name: trl(lang, 'dl.new_address') }).check();
      await page.locator('select[name="delivery_area"]').selectOption(AREAS.lake.area_id);
      await page.locator('input[name="delivery_address_text"]').fill(caller.address);
      await sendButton(page, lang).click();
      const label = await sentLabel(page);
      const order_id = orderOf(label);
      expect(keyOf(order_id).state).toBe('waiting');
      // the board: the kitchen cooks it, the rider is marked in, the bag goes out
      await d.ready(order_id);
      await deliveryTab(page, lang);
      await markIn(page, who, lang);
      await outThenBack(page, order_id, who, label, 'customer_not_found', false, lang);
      // frame CameBack: a new address from the open drawer, then out again
      await drawer(page).locator('[data-dd="address"]').click();
      const addr = page.locator('.dd-sheet--address');
      await addr.locator('[data-dd-text]').fill(`${caller.address}, Gate 2`);
      await addr.locator('[data-dd-go]').click();
      await expect.poll(() => keyOf(order_id).address_text, { timeout: 10_000 }).toBe(`${caller.address}, Gate 2`);
      await expect(addr).toHaveCount(0);
      await drawer(page).getByRole('button', { name: trl(lang, 'common.close') }).first().click();
      await expect(drawer(page)).toHaveCount(0);
      await sendWith(page, order_id, who, label, lang);
      await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
      // Delivered from the rider's lane
      await lane(page, PEOPLE[who].staff_id).locator('.dl-stop', { hasText: label }).click();
      await drawer(page).locator('[data-dd="delivered"]').click();
      await expect.poll(() => keyOf(order_id).state, { timeout: 10_000 }).toBe('delivered');
    } finally {
      await s.context.close();
    }
  });

  test(`[12 v1.5 D-5, test 18; review F-6 · c2 ${lang}] an unpaid delivery with an addition: one Cancel takes both orders → CANCELLED`, async ({ browser, request }) => {
    test.fail(DL_C1_FAIL_FIRST, 'review F-6 / test 18: the drawer cancelled the root only (fails on the base)');
    const owner = new Person('owner', d.managerKiosk).open();
    const root = await placeDelivery(request, owner, { phone: lang === 'en' ? '03008880011' : '03008880012', name: 'Zara', area_id: AREAS.old.area_id, address: 'Flat 9, Block C' });
    const addition = await addTo(request, owner, root);
    const s = await screen(browser, d.counter, 'owner', VIEWPORT.kiosk, lang);
    try {
      const page = s.page;
      await deliveryTab(page, lang);
      // still in the kitchen: open it from its kitchen card
      await page.locator(`.dl-k[data-order="${root}"]`).click();
      await expect(drawer(page)).toBeVisible();
      await drawer(page).locator('[data-dd="cancel"]').click();
      const sheet = page.locator('.tk-remove');
      await expect(sheet).toBeVisible();
      // every live FOOD line of BOTH orders is in the one sheet (the root's food, the addition's food); ⚠️ 12 v1.6 (QA
      // bugs 12/13, CH-2 / D-5): the charge line is never offered on its own — it goes with the last food, in the same command
      const rows = sheet.locator('.tk-il[data-line]:not([data-remove-block])');
      await expect(rows).toHaveCount(2);
      for (let i = 0; i < 2; i += 1) await rows.nth(i).locator('.tk-step button').last().click();
      await sheet.locator('[data-remove-reason] .chip').first().click();
      await sheet.locator('.tk-btn--danger').click();
      await expect.poll(() => cancelledCount(root) + cancelledCount(addition), { timeout: 10_000 }).toBe(2);
      await expect.poll(() => keyOf(root).state, { timeout: 10_000 }).toBe('cancelled');
      // …and the charge line went with the food: no live unit left on any line of the root (food or charge)
      expect(d.hub.deps.db.prepare('SELECT COALESCE(SUM(units - removed_units - voided_units), 0) FROM order_lines WHERE order_id = ?').pluck().get(root)).toBe(0);
    } finally {
      await s.context.close();
    }
  });

  // ⚠️ 12r QA R-12: the dispatch serves the dishes, so the Cancel window of a delivery that just came back was empty for 30 min
  test(`[12r R-12 · c3 ${lang}] an unpaid delivery that just came back: Cancel lists its dish, the void takes the order → CANCELLED`, async ({ browser, request }) => {
    const owner = new Person('owner', d.managerKiosk).open();
    const order_id = await placeDelivery(request, owner, { phone: lang === 'en' ? '03008880021' : '03008880022', name: 'Hina', area_id: AREAS.old.area_id, address: 'Flat 2, Block A' });
    await d.ready(order_id);
    const s = await screen(browser, d.counter, 'owner', VIEWPORT.kiosk, lang);
    try {
      const page = s.page;
      await deliveryTab(page, lang);
      await outThenBack(page, order_id, RIDER[lang], keyOf(order_id).token_label, 'refused', false, lang);
      await drawer(page).locator('[data-dd="cancel"]').click();
      const sheet = page.locator('.tk-remove');
      await expect(sheet.locator('[data-line]')).toHaveCount(1);
      await test.info().attach(`12r-cancel-back-1920-${lang}`, { body: await page.screenshot(), contentType: 'image/png' });
      await sheet.locator('.tk-remove__void').click();
      await expect(sheet).toHaveCount(0);
      await page.locator('[data-disposition="wastage"]').click();
      await page.locator('.chips--r .chip').first().click();
      await page.getByRole('dialog').locator('[data-void-go], .btn--danger, .btn--primary').last().click();
      // this counter asks a manager; the order stands until the yes
      await expect.poll(() => openVoids(order_id), { timeout: 10_000 }).toBe(1);
      expect(keyOf(order_id).state).toBe('came_back');
      const manager = new Person('manager', d.managerTablet).open();
      const yes = await manager.command(request, 'AnswerRequest', { alert_id: newestAlert('void_approval'), decision: 'approve', method: 'pin', pin: PEOPLE.manager.pin });
      expect(yes.status, JSON.stringify(yes.body)).toBe(200);
      await expect.poll(() => keyOf(order_id).state, { timeout: 10_000 }).toBe('cancelled');
      expect(cancelledCount(order_id)).toBe(1);
    } finally {
      await s.context.close();
    }
  });
}
