import { expect, test, type Page } from '@playwright/test';
import { COUNT_NOTES } from '../src/features/desk/format';
import { AREAS, d, deliveryFile, ids, keyOf, PEOPLE, Person, placeDelivery, screen } from './12-delivery-shared';

// ⚠️ 12 v1.6 pre-pilot item 4 (owner 2026-12-22 01:03, "note-count sheet cut off"). QA (f149d0d17, kiosk 1568×711, Cash
// desk → Riders → Asad → Settle): the "Settle <rider>" sheet's Count notes had a horizontal scrollbar and its right note
// column (Rs 1,000 / 100 / 20, Coins) was cut. The count now fits the sheet: no sideways scroll, every row's − / + button
// whole inside the sheet and 48 px or more. One step on its OWN delivery hub (12-delivery-shared.ts), at the counter:
// a COD delivery is placed, cooked, dispatched and delivered through commands (the settle sheet's layout is the point),
// then the cashier opens Cash desk → Riders → Bilal → Settle at each width the counter runs at and measures the sheet.
// A layout check, no timing asserts. The 1568×711 screenshot is kept at /home/arslan/pos-manual/shots/settle-notes-fit.png
// when that folder exists (the owner's machine), and attached to the report always.
// FAIL FIRST: on the base (the default 600 px dialog) the 1568×711 sideways-scroll assert fails.

deliveryFile('kiosk');

const SIZES = [
  { width: 1568, height: 711 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

async function toDesk(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}

test('[12 v1.6 pre-pilot 4] Settle Bilal → Count notes fits the sheet at 1568×711, 1280×800, 1920×1080: no sideways scroll, every − / + inside', async ({ browser, request }, testInfo) => {
  const cashier = new Person('cashier', d.counter).open();
  expect((await cashier.command(request, 'OpenShift', { float_minor: 0, as_drawer: true })).status).toBe(200);
  const order_id = await placeDelivery(request, cashier, { phone: '03007779001', name: 'Hina', area_id: AREAS.lake.area_id, address: 'House 1, Street 2' });
  await d.ready(order_id);
  const trip_id = ids.next();
  for (const [type, payload] of [
    ['SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, present: true }],
    ['DispatchTrip', { trip_id, rider_staff_id: PEOPLE.rider.staff_id, order_ids: [order_id] }],
    ['MarkDeliveryDelivered', { order_id, trip_id }],
  ] as const) {
    const r = await cashier.command(request, type, payload);
    expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
  }
  expect(keyOf(order_id).state).toBe('delivered');

  for (const size of SIZES) {
    const s = await screen(browser, d.counter, 'cashier', size);
    try {
      const page = s.page;
      await toDesk(page);
      await page.locator(`[data-rider-row="${PEOPLE.rider.staff_id}"]`).click();
      await page.locator('[data-settle-open]').click();
      const sheet = page.locator('.dlg[role="dialog"]', { has: page.locator(`[data-settle="${PEOPLE.rider.staff_id}"]`) });
      const grid = sheet.locator('.dk-count');
      await expect(grid).toBeVisible();
      // no element of the sheet scrolls sideways
      const wide = await sheet.evaluate((root) =>
        [root, ...root.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
      );
      expect(wide, `${size.width}×${size.height}: sideways scroll`).toEqual([]);
      const box = (await sheet.boundingBox())!;
      const gridBox = (await grid.boundingBox())!;
      expect(gridBox.x, `${size.width}: grid left`).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(gridBox.x + gridBox.width, `${size.width}: grid right`).toBeLessThanOrEqual(box.x + box.width + 0.5);
      const buttons = grid.locator('.dk-cnt button');
      // Rs 5,000 … Rs 10: a − and a + per note row (Coins is typed)
      expect(await buttons.count()).toBe(COUNT_NOTES.length * 2);
      for (const b of await buttons.all()) {
        const bb = (await b.boundingBox())!;
        const at = `${size.width}×${size.height} ${await b.getAttribute('aria-label')} at ${Math.round(bb.x)}+${Math.round(bb.width)}`;
        expect(bb.x, at).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(bb.x + bb.width, at).toBeLessThanOrEqual(box.x + box.width + 0.5);
        expect(bb.width, at).toBeGreaterThanOrEqual(48);
        expect(bb.height, at).toBeGreaterThanOrEqual(48);
      }
      // every row's money is whole inside its row
      for (const row of await grid.locator('.dk-cnt').all()) {
        const rb = (await row.boundingBox())!;
        const mb = (await row.locator('.money').boundingBox())!;
        expect(mb.x + mb.width, `${size.width}: a row's money`).toBeLessThanOrEqual(rb.x + rb.width + 0.5);
      }
      if (size.width === 1568) {
        await grid.scrollIntoViewIfNeeded();
        const shot = await page.screenshot();
        await testInfo.attach('settle-notes-fit-1568x711', { body: shot, contentType: 'image/png' });
        const { existsSync, writeFileSync } = await import('node:fs');
        if (existsSync('/home/arslan/pos-manual/shots')) writeFileSync('/home/arslan/pos-manual/shots/settle-notes-fit.png', shot);
      }
    } finally {
      await s.context.close();
    }
  }
});
