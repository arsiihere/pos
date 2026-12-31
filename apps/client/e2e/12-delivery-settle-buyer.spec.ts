import { expect, test } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { AREAS, d, deliveryFile, ids, keyOf, LANGS, PEOPLE, Person, placeDelivery, screen, trl } from './12-delivery-shared';

// ⚠️ 08e QA P9-75 (05 v1.0.114 BD-5): a rider brings the cash of two deliveries, both above the buyer details' amount. His
// settling asks for the details with the desk's own form, one after the other, before anything is sent; Skip on both, the
// typed cash stays, and he is settled once. It was refused with "above {threshold}" and no way on. English and Urdu, 1280.
// A new step: a further rider's settle at the end of the loop, its orders made by `delivered`.

deliveryFile('kiosk');

for (const [i, lang] of LANGS.entries())
  test(`[05 v1.0.114 BD-5; QA P9-75] settle a rider with bills above the amount (${lang}): the form with Skip, the count stays, settled once`, async ({ browser, request }) => {
    const cashier = new Person('cashier', d.counter).open();
    if (i === 0) {
      const entry = currentConfigEntry()!;
      const c = entry.config;
      const b = c.billing!;
      swapBranchConfig({ ...entry, config: { ...c, billing: { ...b, jurisdiction: { ...b.jurisdiction, rules: b.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { threshold_minor: 100, accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' }] } })) } } } });
      expect((await cashier.command(request, 'OpenShift', { float_minor: 0, as_drawer: true })).status).toBe(200);
      expect((await cashier.command(request, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, present: true })).status).toBe(200);
    }
    const orders: string[] = [];
    for (const n of [1, 2]) {
      const order_id = await placeDelivery(request, cashier, { phone: `030077792${i}${n}`, name: `Guest ${n}`, area_id: AREAS.lake.area_id, address: `House ${n}, Street 2` });
      await d.ready(order_id);
      orders.push(order_id);
    }
    const trip_id = ids.next();
    expect((await cashier.command(request, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE.rider.staff_id, order_ids: orders })).status).toBe(200);
    for (const order_id of orders) expect((await cashier.command(request, 'MarkDeliveryDelivered', { order_id, trip_id })).status).toBe(200);

    const paidBefore = d.hub.deps.db.prepare("SELECT COALESCE(SUM(json_extract(payload, '$.amount_minor')), 0) FROM events WHERE event_type = 'PaymentAdded'").pluck().get() as number;
    const s = await screen(browser, d.counter, 'cashier', { width: 1280, height: 800 }, lang);
    try {
      const page = s.page;
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await page.locator(`[data-rider-row="${PEOPLE.rider.staff_id}"]`).click();
      await page.locator('[data-settle-open]').click();
      const sheet = page.locator(`[data-settle="${PEOPLE.rider.staff_id}"]`);
      await expect(sheet.locator('[data-settle-buyer="needed"]')).toHaveCount(2);
      const should = Number(((await sheet.locator('[data-settle-should] .money').textContent()) ?? '').replace(/\D/g, ''));
      await sheet.locator('[data-settle-typed-toggle]').click();
      await sheet.locator('[data-settle-typed]').fill(String(should));
      await expect(sheet.locator('[data-settle-buyer="needed"]').first()).toContainText('Rs 1');
      await page.screenshot({ path: test.info().outputPath(`settle-need-${lang}.png`) });
      await sheet.locator('[data-settle-go]').click();
      for (const order_id of orders) {
        await expect(page.locator('.b5-dlg .tcode')).toContainText(keyOf(order_id).token_label);
        await page.screenshot({ path: test.info().outputPath(`settle-form-${lang}.png`) });
        await page.locator('.b5-dlg').getByRole('button', { name: trl(lang, 'billing.buyer.refuses') }).click();
      }
      await expect(sheet.locator('[data-settle-buyer="waived"]')).toHaveCount(2);
      await expect(sheet.locator('[data-settle-typed]')).toHaveValue(String(should));
      await page.screenshot({ path: test.info().outputPath(`settle-skipped-${lang}.png`) });
      await sheet.locator('[data-settle-go]').click();
      await expect(page.locator('[data-settle-done]')).toBeVisible({ timeout: 15_000 });
      for (const order_id of orders) expect(keyOf(order_id).state).toBe('settled');
      const paid = d.hub.deps.db.prepare("SELECT COALESCE(SUM(json_extract(payload, '$.amount_minor')), 0) FROM events WHERE event_type = 'PaymentAdded'").pluck().get() as number;
      expect(paid - paidBefore).toBe(should * 100);
    } finally {
      await s.context.close();
    }
  });
