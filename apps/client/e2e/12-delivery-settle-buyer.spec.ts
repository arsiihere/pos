import { expect, test } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { AREAS, d, deliveryFile, ids, keyOf, LANGS, PEOPLE, Person, placeDelivery, screen, trl } from './12-delivery-shared';

// ⚠️ 08e QA P9-75 (05 v1.0.114 BD-5): a rider brings the cash of two deliveries, both above the buyer details' amount. His
// settling asks for the details with the desk's own form, one after the other, before anything is sent; Skip on both, the
// typed cash stays, and he is settled once. It was refused with "above {threshold}" and no way on. English and Urdu, 1280.
// Then the same with the details typed for the first and Skip for the second (QA types no identity numbers): they go once, with
// their own bill, and are on no page and in no event afterwards. The settle prints no receipt of a delivery (12 S-4).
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

test('[05 v1.0.114 BD-5, B19] a rider settled with name, ID type and number typed for one delivery: sent once, with its own bill only, not shown or stored elsewhere', async ({ browser, request }) => {
  const NAME = 'Test Buyer';
  const ID = 'TEST12345'; // made up, of the test type's pattern
  const cashier = new Person('cashier', d.counter).open();
  const orders: string[] = [];
  for (const n of [1, 2]) {
    const order_id = await placeDelivery(request, cashier, { phone: `030077795${n}0`, name: `Guest ${n}`, area_id: AREAS.lake.area_id, address: `House ${n}, Street 2` });
    await d.ready(order_id);
    orders.push(order_id);
  }
  const trip_id = ids.next();
  expect((await cashier.command(request, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE.rider.staff_id, order_ids: orders })).status).toBe(200);
  for (const order_id of orders) expect((await cashier.command(request, 'MarkDeliveryDelivered', { order_id, trip_id })).status).toBe(200);
  const s = await screen(browser, d.counter, 'cashier', { width: 1280, height: 800 }, 'en');
  try {
    const page = s.page;
    const sent: string[] = [];
    page.on('request', (r) => void (r.url().endsWith('/commands/settle-rider') && sent.push(r.postData() ?? '')));
    await page.evaluate(() => (window.location.hash = '#/bills'));
    await page.locator(`[data-rider-row="${PEOPLE.rider.staff_id}"]`).click();
    await page.locator('[data-settle-open]').click();
    const sheet = page.locator(`[data-settle="${PEOPLE.rider.staff_id}"]`);
    const should = ((await sheet.locator('[data-settle-should] .money').textContent()) ?? '').replace(/\D/g, '');
    await sheet.locator('[data-settle-typed-toggle]').click();
    await sheet.locator('[data-settle-typed]').fill(should);
    await sheet.locator('[data-settle-go]').click();
    const form = page.locator('.b5-dlg');
    await expect(form.locator('.tcode')).toContainText(keyOf(orders[0]!).token_label);
    await form.locator('.b5-in input').first().fill(NAME);
    await form.getByRole('button', { name: 'NTN', exact: true }).click();
    await form.locator('.b5-in input').nth(1).fill(ID);
    await form.getByRole('button', { name: trl('en', 'billing.buyer.use') }).click();
    await expect(form.locator('.tcode')).toContainText(keyOf(orders[1]!).token_label);
    await form.getByRole('button', { name: trl('en', 'billing.buyer.refuses') }).click();
    await expect(sheet.locator('[data-settle-buyer="added"]')).toHaveCount(1);
    await expect(sheet.locator('[data-settle-buyer="waived"]')).toHaveCount(1);
    await expect(page.locator('body')).not.toContainText(ID);
    await sheet.locator('[data-settle-go]').click();
    await expect(page.locator('[data-settle-done]')).toBeVisible({ timeout: 15_000 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.split(ID)).toHaveLength(2);
    const db = d.hub.deps.db;
    expect(db.prepare('SELECT b.table_key, v.buyer_name, v.id_type, v.id_value FROM invoice_buyers v JOIN invoices i ON i.invoice_id = v.invoice_id JOIN bills b ON b.bill_id = i.bill_id').all()).toEqual([
      { table_key: `delivery:${orders[0]!}`, buyer_name: NAME, id_type: 'NTN', id_value: ID },
    ]);
    for (const text of [ID, NAME]) {
      await expect(page.locator('body')).not.toContainText(text);
      expect(db.prepare('SELECT COUNT(*) FROM events WHERE payload LIKE ?').pluck().get(`%${text}%`)).toBe(0);
    }
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(ID);
  } finally {
    await s.context.close();
  }
});
