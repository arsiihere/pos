import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { riderPhone, setRiderApp } from '../../hub/test/helpers/rider-device';
import { AREAS, bag, d, riderAppFile, deliveryTab, drawer, ids, keyOf, PEOPLE, Person, placeDelivery, screen, trl, VIEWPORT, type DlDevice, type Lang } from './12-delivery-shared';

// 12r v0.10 §3.6 RC-5, RC-8, RC-9 (12r-plan 1.10; frames RiderBag_1920, RiderNoBag_1920): what the counter does with the
// outcomes a rider marks on his phone. On its OWN delivery hub (12-delivery-shared.ts), on the kiosk. The rider's phone is a
// real `rider` device: his my-trips read and his Came back go through the hub's own query and command; the trip is set up
// through commands, every answer of the counter is a tap on the screen.
//   1 (en) his Came back waits for its bag; No bag → delivered after all; the OUT stop asked, his phone named; settled exact
//   2 (en, then ur) the bag is lost: the cashier is sent to a manager, the manager writes what happened, then it settles
//   3 (ur) an OUT stop came back at the settle (#4) and is not in the money; the last one alone is only marked
//   4 (en) the board: the delivery sheet of a Came back corrects it too
// The pictures are attached to the report (12r-bag-*, 12r-nobag-*, 12r-stops-*).

riderAppFile('kiosk');

const RIDER = PEOPLE.rider;
let phone: DlDevice;
let cashier: Person;
let seq = 0;

const ok = async (request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>) => {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
};
const bagOf = (order_id: string) => d.hub.deps.db.prepare('SELECT bag FROM delivery_keys WHERE root_order_id = ?').pluck().get(order_id) as string | null;

/** `n` COD deliveries (Rs 130 each: a naan and Lake City's charge) out with Bilal; his phone has read the trip */
async function onTheRoad(request: APIRequestContext, n: number): Promise<{ trip_id: string; orders: string[]; labels: string[]; rider: Person }> {
  const orders: string[] = [];
  for (let i = 0; i < n; i++) {
    seq += 1;
    const id = await placeDelivery(request, cashier, { phone: `0300888${String(seq).padStart(4, '0')}`, name: `Guest ${seq}`, area_id: AREAS.lake.area_id, address: `House ${seq}` });
    await d.ready(id);
    orders.push(id);
  }
  const trip_id = ids.next();
  await ok(request, cashier, 'DispatchTrip', { trip_id, rider_staff_id: RIDER.staff_id, order_ids: orders });
  const rider = new Person('rider', phone).open();
  const trips = await request.get(`${d.baseURL}/queries/my-trips`, { headers: { Authorization: `Bearer ${phone.token}`, 'X-Session-Token': rider.token } });
  expect(trips.status(), await trips.text()).toBe(200);
  return { trip_id, orders, labels: orders.map((o) => keyOf(o).token_label), rider };
}

async function openSettle(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await page.locator(`[data-rider-row="${RIDER.staff_id}"]`).click();
  await page.locator('[data-settle-open]').click();
  await expect(page.locator(`[data-settle="${RIDER.staff_id}"]`)).toBeVisible();
}
const settle = (page: Page) => page.locator(`[data-settle="${RIDER.staff_id}"]`);
const go = (page: Page) => settle(page).locator('[data-settle-go]');
const need = (page: Page, text: string) => expect(settle(page).locator('[data-settle-need]')).toHaveText(text);
/** QA R-92: a bill of that settle, reopened by the manager: it opens from To pay at every tap, and stays */
async function reopenAndTapTwice(request: APIRequestContext, page: Page, order_id: string, label: string): Promise<void> {
  const bill_id = d.hub.deps.db.prepare('SELECT bill_id FROM bills WHERE table_key = ?').pluck().get(`delivery:${order_id}`) as string;
  await ok(request, new Person('manager', d.managerKiosk).open(), 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' });
  const row = page.locator('.dk-row:not([data-rider-row])').filter({ hasText: label }).first();
  for (const n of [1, 2]) {
    await row.click();
    await expect(page.locator('.dk-pay [data-payment]'), `tap ${n}`).toHaveCount(1);
    await page.waitForTimeout(700); // it was let go again within a moment
    await expect(page.locator('.dk-pay [data-payment]'), `tap ${n}, a moment later`).toHaveCount(1);
  }
}
async function count(page: Page, rupees: string): Promise<void> {
  await settle(page).locator('[data-settle-typed-toggle]').click();
  await settle(page).locator('[data-settle-typed]').fill(rupees);
}
/** nothing in the sheet is cut or scrolls sideways; the picture goes to the report */
async function looksWhole(page: Page, info: TestInfo, name: string): Promise<void> {
  const wide = await settle(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('.dl-bagrow *, .dl-ask *, .dl-ask')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
  );
  expect(wide, name).toEqual([]);
  for (const b of await settle(page).locator('.dl-ask button').all()) expect((await b.boundingBox())!.height, `${name}: ${await b.textContent()}`).toBeGreaterThanOrEqual(48);
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

test.beforeAll(async ({ playwright }) => {
  if (test.info().project.name !== 'kiosk') return;
  const p = riderPhone(d.hub, [RIDER.staff_id]);
  phone = { token: p.token, device_id: p.deviceId, device_type: 'rider' };
  cashier = new Person('cashier', d.tablet).open();
  const request = await playwright.request.newContext();
  await ok(request, new Person('cashier', d.counter).open(), 'OpenShift', { float_minor: 0, as_drawer: true });
  await ok(request, cashier, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: RIDER.staff_id, present: true });
  await request.dispose();
});

test('[RC-5, RC-8, RC-9] his phone marks one Came back: the bag is asked, it was delivered after all; the stop still OUT is asked; then the exact settle', async ({ browser, request }, info) => {
  const t = await onTheRoad(request, 2);
  const [a, b] = t.orders as [string, string];
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    // QA R-57: the bill of one of his orders is open behind the settle
    await page.evaluate(() => (window.location.hash = '#/bills'));
    await page.locator('.dk-row:not([data-rider-row])').filter({ hasText: t.labels[1]!.replace(/^D/, '') }).first().click();
    await expect(page.locator('.dk-row.is-sel')).toHaveCount(1);
    await openSettle(page);
    await expect(settle(page).locator('[data-settle-phone]')).toHaveText(trl('en', 'ds.phone_has', { name: RIDER.name }));
    // QA R-48: she counts notes; no row moves when the amount is short, nor when it is complete
    for (const size of [{ width: 1316, height: 898 }, { width: 1568, height: 711 }, { width: 800, height: 1280 }]) {
      await page.setViewportSize(size);
      const plus = (n: number) => settle(page).locator('.dk-cnt').nth(n).getByLabel('+', { exact: true });
      await plus(5).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const tops = () => settle(page).locator('.dk-cnt').evaluateAll((rows) => rows.map((x) => Math.round(x.getBoundingClientRect().top)));
      const before = await tops();
      for (const n of [3, 3, 4, 6]) {
        await plus(n).click();
        expect(await tops(), `${size.width} after note ${n}`).toEqual(before);
      }
      await info.attach(`12r-r48-${size.width}`, { body: await page.screenshot(process.env['R60_PIC'] ? { path: `${process.env['R60_PIC']}/r48-${size.width}.png` } : {}), contentType: 'image/png' });
      for (const n of [3, 3, 4, 6]) await settle(page).locator('.dk-cnt').nth(n).getByLabel('−', { exact: true }).click();
      expect(await tops(), `${size.width} at none`).toEqual(before);
    }
    await page.setViewportSize(VIEWPORT.kiosk);
    await count(page, '260');
    await need(page, trl('en', 'ds.need.stops'));

    // his phone sends the tap that was waiting on it: the bag question comes up by itself, what she typed stays
    await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id: a, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'refused' });
    const row = settle(page).locator(`[data-bag-row="${a}"]`);
    await expect(row).toContainText(trl('en', 'ds.bag.q', { d: t.labels[0]! }));
    await expect(row).toContainText(trl('en', 'ds.bag.by', { name: RIDER.name }));
    await expect(settle(page).locator('[data-settle-typed]')).toHaveValue('260');
    await need(page, trl('en', 'ds.need.bags'));
    await expect(go(page)).toHaveAttribute('aria-disabled', 'true');
    await looksWhole(page, info, '12r-bag-1920-en');

    await row.locator('[data-bag="none"]').click();
    await need(page, trl('en', 'ds.need.bag_open', { d: t.labels[0]! }));
    await looksWhole(page, info, '12r-nobag-1920-en');
    await row.locator('[data-bag="after_all"]').click();
    await expect(settle(page).locator(`[data-settle-row="${a}"]`)).toBeVisible();
    expect(keyOf(a).state).toBe('delivered');

    await settle(page).locator(`[data-settle-row="${b}"] [data-settle-stop="delivered"]`).click();
    await expect(settle(page).locator('[data-settle-should]')).toContainText('260');
    await go(page).click();
    await expect(page.locator('[data-settle-done]')).toBeVisible();
    expect([keyOf(a).state, keyOf(b).state]).toEqual(['settled', 'settled']);
    // her own settle: nobody else took the bill, so no red words; it is let go
    await expect(page.locator('.dk-x-toast')).toContainText(trl('en', 'ds.settled_with', { name: RIDER.name }));
    await expect(page.locator('[data-paid-elsewhere]')).toHaveCount(0);
    await expect(page.locator('.dk-row.is-sel')).toHaveCount(0);
    await page.locator('[data-settle-done]').getByRole('button').last().click();
    await reopenAndTapTwice(request, page, b, t.labels[1]!);
  } finally {
    await context.close();
  }
});

test('[RC-8] the bag is lost: the cashier is sent to a manager; the manager writes what happened, then the rest settles', async ({ browser, request }, info) => {
  const t = await onTheRoad(request, 2);
  const [a, b] = t.orders as [string, string];
  await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id: a, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'customer_not_found' });
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: b, trip_id: t.trip_id });
  const row = (page: Page) => page.locator(`[data-bag-row="${a}"]`);

  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await openSettle(c.page);
    await row(c.page).locator('[data-bag="none"]').click();
    await row(c.page).locator('[data-bag="lost"]').click();
    await expect(row(c.page)).toContainText(trl('en', 'ds.bag.manager'));
    await expect(row(c.page).locator('[data-bag-note]')).toHaveCount(0);
  } finally {
    await c.context.close();
  }

  const m = await screen(browser, d.managerKiosk, 'manager', VIEWPORT.kiosk, 'ur');
  try {
    await m.page.evaluate(() => (window.location.hash = '#/bills'));
    await m.page.locator(`[data-rider-row="${RIDER.staff_id}"]`).click(); // the question is on his sheet too, before Settle
    await row(m.page).locator('[data-bag="none"]').click();
    await row(m.page).locator('[data-bag="lost"]').click();
    await row(m.page).locator('[data-bag-note]').fill('The bike fell');
    await info.attach('12r-lost-1920-ur', { body: await m.page.screenshot(), contentType: 'image/png' });
    await row(m.page).locator('[data-bag="lost_go"]').click();
    await expect(row(m.page)).toContainText(trl('ur', 'ds.bag.is_lost'));
  } finally {
    await m.context.close();
  }
  expect([keyOf(a).state, bagOf(a)]).toEqual(['came_back', 'missing']);
  expect(d.hub.deps.db.prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'bag_note'").pluck().get(a)).toBe('The bike fell');

  const again = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await openSettle(again.page);
    // QA R-70: a full count by notes goes straight to the result, a window of its own size that is seen at once
    await again.page.setViewportSize({ width: 1316, height: 898 });
    const plus = (n: number) => settle(again.page).locator('.dk-cnt').nth(n).getByLabel('+', { exact: true });
    for (const n of [3, 5, 6]) await plus(n).click();
    await expect(settle(again.page).locator('[data-settle-should]')).toContainText('130');
    await go(again.page).click();
    const done = again.page.locator('[data-settle-done]');
    await expect(done).toBeVisible();
    await expect(done.getByRole('heading').first()).toBeInViewport({ ratio: 1 });
    const own = await done.evaluate((el) => ({ free: el.closest('.dlg')!.getBoundingClientRect().height - el.getBoundingClientRect().height, held: el.closest('.dlg')!.hasAttribute('data-held') }));
    expect(own.held).toBe(false);
    expect(own.free).toBeLessThan(80);
    await info.attach('12r-r70-done', { body: await again.page.screenshot(process.env['R60_PIC'] ? { path: `${process.env['R60_PIC']}/r70.png` } : {}), contentType: 'image/png' });
    expect([keyOf(a).state, keyOf(b).state]).toEqual(['came_back', 'settled']);
  } finally {
    await again.context.close();
  }
});

test('[RC-5] (ur) a stop that came back is marked at the settle and is not in the money; the last one alone is only marked', async ({ browser, request }, info) => {
  const lang: Lang = 'ur';
  const t = await onTheRoad(request, 2);
  const [a, b] = t.orders as [string, string];
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
  try {
    await openSettle(page);
    const stop = (id: string) => settle(page).locator(`[data-settle-row="${id}"]`);
    await stop(a).locator('[data-settle-stop="came_back"]').click();
    await need(page, trl(lang, 'ds.need.stops')); // b is not answered yet
    await stop(b).locator('[data-settle-stop="delivered"]').click();
    await need(page, trl(lang, 'ds.need.stop_reason'));
    await looksWhole(page, info, `12r-stops-1920-${lang}`);
    await stop(a).locator('[data-settle-stop-reason="wrong_address"]').click();
    await expect(settle(page).locator('[data-settle-should]')).toContainText('130');
    await count(page, '130');
    await go(page).click();
    await expect(page.locator('[data-settle-done]')).toBeVisible();
    // marked by the desk: its bag is in front of her, nothing is asked
    expect([keyOf(a).state, bagOf(a), keyOf(b).state]).toEqual(['came_back', 'here', 'settled']);
  } finally {
    await context.close();
  }

  const one = await onTheRoad(request, 1);
  const last = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
  try {
    await openSettle(last.page);
    await settle(last.page).locator('[data-settle-stop="came_back"]').click();
    await settle(last.page).locator('[data-settle-stop-reason="refused"]').click();
    await expect(go(last.page)).toHaveText(trl(lang, 'ds.save_backs', { n: '1' }));
    await go(last.page).click();
    await expect(settle(last.page)).toHaveCount(0);
    expect(keyOf(one.orders[0]!).state).toBe('came_back');
  } finally {
    await last.context.close();
  }
});

test('[RC-9] the board: a Came back opened there is corrected on the same trip', async ({ browser, request }, info) => {
  const t = await onTheRoad(request, 1);
  const id = t.orders[0]!;
  await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id: id, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'refused' });
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await deliveryTab(page);
    await expect(bag(page, id)).toBeVisible();
    await page.locator(`[data-open-bag="${id}"]`).click();
    await drawer(page).locator('[data-dd="after_all"]').click();
    await info.attach('12r-after-all-1920-en', { body: await page.screenshot(), contentType: 'image/png' });
    await page.locator('.dd-sheet--after_all [data-dd-go]').click();
    await expect.poll(() => keyOf(id).state).toBe('delivered');
    expect(d.hub.deps.db.prepare('SELECT trip_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(id)).toBe(t.trip_id);
  } finally {
    await context.close();
  }
});

// ⚠️ 12r QA R-87 (rest of R-48): what his phone sends while the settle is open never moves the row she is about to tap
test('[SW-3, SW-4; QA R-92] the app went off with a bag still waiting: the settle asks for it, the desk says nothing of an own settle, a reopened bill opens', async ({ browser, request }) => {
  const t = await onTheRoad(request, 2);
  const [a, b] = t.orders as [string, string];
  await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id: a, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'refused' });
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: b, trip_id: t.trip_id, rider_said: 'cash' });
  setRiderApp(false);
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await page.evaluate(() => (window.location.hash = '#/bills'));
    await page.locator('.dk-row:not([data-rider-row])').filter({ hasText: t.labels[1]!.replace(/^D/, '') }).first().click();
    await openSettle(page);
    await settle(page).locator(`[data-bag-row="${a}"] [data-bag="here"]`).click();
    // an order of the test before may still be with him: he brings what the settle asks for
    await count(page, /[\d,]+/.exec((await settle(page).locator('[data-settle-should]').innerText()).split('Rs')[1]!)![0].replace(',', ''));
    await go(page).click();
    await expect(page.locator('[data-settle-done]')).toBeVisible();
    await expect(page.locator('.dk-x-toast')).toHaveCount(0);
    await expect(page.locator('[data-own-settle]')).toHaveCount(0);
    await page.locator('[data-settle-done]').getByRole('button').last().click();
    await reopenAndTapTwice(request, page, b, t.labels[1]!);
  } finally {
    await context.close();
    setRiderApp(true);
  }
});

// ⚠️ 12r QA R-48 for `main`'s own window too (owner, 1 January 2027): a tap that lands on another note changes the counted cash
for (const lang of ['en', 'ur'] as const)
  test(`[R-48, app off] (${lang}) she counts notes: no note row moves, when the amount is short, too much or complete`, async ({ browser, request }) => {
    const t = await onTheRoad(request, 2);
    setRiderApp(false);
    const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
    try {
      await openSettle(page);
      await expect(settle(page).locator('[data-settle-stop]')).toHaveCount(0); // the settle of 12 v1.7
      const plus = (n: number) => settle(page).locator('.dk-cnt').nth(n).getByRole('button').last();
      const minus = (n: number) => settle(page).locator('.dk-cnt').nth(n).getByRole('button').first();
      const tops = () => settle(page).locator('.dk-cnt').evaluateAll((rows) => rows.map((x) => Math.round(x.getBoundingClientRect().top)));
      /** from where they stood before the first note; a pixel of rounding (half pixels of a centred window) is no move, as in R-87 */
      const stay = (now: number[], was: number[], what: string) => {
        expect(now.length, what).toBe(was.length);
        expect(Math.max(...now.map((y, k) => Math.abs(y - was[k]!))), `${what}: ${was.join()} -> ${now.join()}`).toBeLessThanOrEqual(1);
      };
      for (const size of [{ width: 1280, height: 800 }, { width: 1316, height: 898 }, { width: 1920, height: 1080 }, { width: 800, height: 1280 }]) {
        await page.setViewportSize(size);
        await plus(5).evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const before = await tops();
        for (const n of [3, 3, 4, 6]) {
          await plus(n).click();
          stay(await tops(), before, `${size.width} after note ${n}`);
        }
        for (const n of [3, 3, 4, 6]) await minus(n).click();
        stay(await tops(), before, `${size.width} at none`);
      }
      await page.setViewportSize(VIEWPORT.kiosk);
      await count(page, '260');
      await go(page).click();
      const done = page.locator('[data-settle-done]');
      await expect(done).toBeVisible();
      expect(await done.evaluate((el) => el.closest('.dlg')!.hasAttribute('data-held')), 'the result is a window of its own (R-70)').toBe(false);
      expect(t.orders.map((o) => keyOf(o).state)).toEqual(['settled', 'settled']);
    } finally {
      await context.close();
      setRiderApp(true);
    }
  });

test('[R-87] his phone sends while she counts, or is about to: the note rows stay, and so does the order she tapped last', async ({ browser, request }) => {
  const t = await onTheRoad(request, 8);
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await openSettle(page);
    const note = (n: number) => settle(page).locator('.dk-cnt').nth(n);
    const top = (l: ReturnType<Page['locator']>) => l.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    /** a pixel of rounding (half pixels of a centred window) is no move */
    const stays = (now: number, was: number, what: string) => expect(Math.abs(now - was), `${what}: ${was} -> ${now}`).toBeLessThanOrEqual(1);
    let sent = 0;
    const sends = async () => {
      const order_id = t.orders[sent]!;
      sent += 1;
      // in turn: a row that changes its height where it stands, and one that goes to the top of the list
      if (sent % 2 === 1) {
        await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id, trip_id: t.trip_id, rider_said: 'cash' });
        await expect(settle(page).locator(`[data-settle-row="${order_id}"] [data-settle-stop]`)).toHaveCount(0);
      } else {
        await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'refused' });
        await expect(settle(page).locator(`[data-bag-row="${order_id}"]`)).toBeAttached();
      }
    };
    // nothing counted yet, then one note counted; a window she scrolls, one with room, and a tablet's sheet
    for (const size of [{ width: 1316, height: 898 }, { width: 1920, height: 1080 }, { width: 800, height: 1280 }]) {
      await page.setViewportSize(size);
      await note(3).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const before = await top(note(3));
      await sends();
      stays(await top(note(3)), before, `${size.width}, nothing counted`);
      await note(3).getByLabel('+', { exact: true }).click();
      await sends();
      stays(await top(note(3)), before, `${size.width}, one counted`);
      await note(3).getByLabel('−', { exact: true }).click();
    }
    // she is at the orders: the one she tapped stays
    const last = settle(page).locator(`[data-settle-row="${t.orders[7]!}"]`);
    await last.locator('[data-settle-stop="delivered"]').click();
    await last.locator('[data-settle-stop="delivered"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const row = await top(last);
    await sends();
    stays(await top(last), row, 'the order she tapped');
  } finally {
    await context.close();
  }
});
