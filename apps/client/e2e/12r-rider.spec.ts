import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { activeSessionsOf, endSession } from '../../hub/src/auth/session-store';
import type { StandIn } from '../src/features/rider/stand-in';
import { EN } from '../src/features/rider/strings';
import { openSession, pairDevice } from '../../hub/test/helpers/test-hub';
import { AREAS, d, deliveryFile, ids, keyOf, PEOPLE, Person, plain, type Reply } from './12-delivery-shared';

// 12r §8.1, §8.2 (12r-plan 2.7): the rider's own screens in a browser, over the stand-in for RiderNative, on a REAL hub: pair
// by code, PIN, a trip, cash, came back, taps made without Wi-Fi, a tap the counter was
// faster than, the settle in cash. On its OWN delivery hub (12-delivery-shared.ts), on the kiosk project; the phone is a
// 390 × 844 context. The page (`build:rider-browser`) is served from the hub's origin by a route here: no hub serves it.
// `/health` is answered here too, in lib/health.ts's shape: the test hub registers no such route (the real boot does).
// The counter's settle screen is 12r-counter's; here it settles through #18 and #8.
// Every screen is looked at in English and Urdu, at 390 × 844 and 360 × 640: nothing scrolls sideways, no button is cut
// or out of reach. RIDER_SHOTS=<dir> keeps the pictures as files; they are attached to the report anyway.

deliveryFile('kiosk');

const DIST = fileURLToPath(new URL('../dist/rider-browser/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const SHOTS = process.env['RIDER_SHOTS'];
const SIZES = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
] as const;
type W = typeof window & { riderStandIn: StandIn };

async function openPhone(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: SIZES[0], hasTouch: true, isMobile: true });
  await context.route(`${d.baseURL}/rider/**`, (route) => {
    const path = new URL(route.request().url()).pathname.slice('/rider/'.length) || 'index.html';
    const file = join(DIST, path);
    return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' }) : route.fulfill({ status: 404 });
  });
  await context.route(`${d.baseURL}/health`, (route) =>
    route.fulfill({ json: { data: { status: 'ready', provisioned: true, hub_version: 'e2e', branch_id: d.branch_id } } }),
  );
  const page = await context.newPage();
  await page.goto(`${d.baseURL}/rider/`);
  return { context, page };
}

const at = (page: Page, name: string) => page.locator(`.rd[data-screen="${name}"]`);
const press = (page: Page, word: keyof typeof EN) => page.getByRole('button', { name: EN[word], exact: true }).click();
const row = (page: Page, order_id: string) => page.locator(`.rd [data-order="${order_id}"]`);

/** the screen in both languages at both sizes: whole, and a picture of each */
async function look(page: Page, name: string, info: TestInfo): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await page.evaluate((l) => (window as W).riderStandIn.setLanguage(l), lang);
    await expect(page.locator('.rd')).toHaveAttribute('lang', lang);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.evaluate(() => document.fonts.ready);
      const shot = await page.screenshot();
      const file = `${name}_${size.width}_${lang}`;
      await info.attach(file, { body: shot, contentType: 'image/png' });
      if (SHOTS !== undefined) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: join(SHOTS, `${file}.png`) });
      }
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        const label = (el: Element) => `${el.className || el.tagName}: ${(el.textContent ?? '').trim().slice(0, 40)}`;
        const [w, h] = [window.innerWidth, window.innerHeight];
        for (const el of document.querySelectorAll<HTMLElement>('.rd, .rd *')) {
          if (el.closest('svg') !== null || el.classList.contains('sr')) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.left < -0.5 || r.right > w + 0.5)) out.push(`sideways ${label(el)}`);
          if (el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== 'inline') out.push(`cut ${label(el)}`);
        }
        const money = document.querySelector('.rd .dl-stopc__m')?.getBoundingClientRect();
        if (money !== undefined && money.bottom > document.querySelector('.rd .dl-raf')!.getBoundingClientRect().top + 0.5) out.push('the money is not on the screen');
        // what he presses is on the screen without scrolling, and big enough for a thumb
        for (const b of document.querySelectorAll<HTMLElement>('.rd > :is(.dl-apf, .dl-raf, .rd-undo, .dl-ph) button')) {
          const r = b.getBoundingClientRect();
          if (r.top < 0 || r.bottom > h + 0.5) out.push(`out of reach ${label(b)}`);
          if (r.height < 44) out.push(`small ${label(b)} ${r.height}`);
        }
        return out;
      });
      expect(wrong, file).toEqual([]);
    }
  }
  await page.setViewportSize(SIZES[0]);
  await page.evaluate(() => (window as W).riderStandIn.setLanguage('en'));
}

async function typePin(page: Page, pin: string): Promise<void> {
  for (const c of pin) await page.locator('.tk-keypad').getByRole('button', { name: c, exact: true }).click();
  await press(page, 'pin_ok');
}

async function command(request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>): Promise<Reply> {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
  return r;
}

test('[12r §8.1, G1-4, G1-5] a rider’s trip on his phone: code, PIN, cash, came back, no Wi-Fi, the counter was faster, settled in cash', async ({ browser, request }, info) => {
  test.setTimeout(420_000);
  const cashier = new Person('cashier', d.tablet).open();
  await command(request, new Person('cashier', d.counter).open(), 'OpenShift', { float_minor: 0, as_drawer: true });
  const { context, page } = await openPhone(browser);
  const online = (on: boolean) => page.evaluate((x) => (window as W).riderStandIn.setOnline(x), on);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    // ---- the address, the code
    await expect(at(page, 'address')).toBeVisible();
    await page.locator('#addr').fill('192 168');
    await press(page, 'addr_go');
    await expect(page.getByRole('alert')).toHaveText(EN.why_bad_address);
    await look(page, 'address-wrong', info);
    await page.locator('#addr').fill('192.168.1.20');
    await look(page, 'address', info);
    await press(page, 'addr_go');
    await expect(at(page, 'code')).toBeVisible();
    await look(page, 'code', info);

    // the manager approves it as a rider phone of two people
    const code = plain((await page.locator('.rd-code').textContent()) ?? '').replace(/\s/g, '');
    const request_id = d.hub.deps.db.prepare('SELECT request_id FROM pair_requests WHERE display_code = ?').pluck().get(code) as string;
    const admin = pairDevice(d.hub, { type: 'tablet', name: 'Admin' });
    const session = openSession(d.hub, { kind: 'admin', staffId: PEOPLE.owner.staff_id, deviceId: admin.deviceId });
    const approved = await request.post(`${d.baseURL}/admin/commands/approve-pairing-request`, {
      headers: { Authorization: `Bearer ${admin.token}`, 'X-Admin-Session': session.token },
      data: {
        command_id: ids.next(), tenant_id: d.tenant_id, branch_id: d.branch_id, command_type: 'ApprovePairingRequest', occurred_at: d.hub.clock.branchNow(), actor_id: PEOPLE.owner.staff_id, device_id: admin.deviceId,
        payload: { request_id, display_code: code, device_type: 'rider', device_name: 'Restaurant phone 1', access: 'listed', staff_ids: [PEOPLE.rider.staff_id, PEOPLE.rider2.staff_id] },
      },
    });
    expect(approved.status(), await approved.text()).toBe(200);

    // ---- once: the phone's own settings
    await expect(at(page, 'first_run')).toBeVisible();
    await page.locator('[data-setting="notifications"]').getByRole('button').click();
    await expect(page.locator('[data-setting="notifications"]')).toContainText(EN.first_done);
    await look(page, 'first-run', info);
    await press(page, 'first_go');

    // ---- PIN: a wrong one, then the phone is still with Usman
    await expect(at(page, 'pin')).toBeVisible();
    await page.getByRole('button', { name: PEOPLE.rider.name }).click();
    await page.locator('.tk-keypad').getByRole('button', { name: '1', exact: true }).click();
    await look(page, 'pin', info);
    await typePin(page, '111');
    await expect(page.getByRole('alert')).toHaveText(EN.pin_wrong);
    await look(page, 'pin-wrong', info);
    const device_id = d.hub.deps.db.prepare("SELECT device_id FROM devices WHERE device_type = 'rider'").pluck().get() as string;
    openSession(d.hub, { kind: 'staff', staffId: PEOPLE.rider2.staff_id, deviceId: device_id });
    await typePin(page, PEOPLE.rider.pin);
    await expect(page.locator('.rd-take')).toContainText(`${PEOPLE.rider2.name} is signed in on this phone`);
    await look(page, 'take-over', info);
    await page.getByRole('button', { name: `Yes, I am ${PEOPLE.rider.name}` }).click();

    await expect(at(page, 'no_trip')).toBeVisible();
    await look(page, 'no-trip', info);
    await page.locator('[data-setting="battery"]').click();
    await expect(page.locator('[data-setting="battery"]')).toHaveCount(0);

    // ---- the counter sends four orders (its board is 12-delivery's)
    const orders: string[] = [];
    const place = async (name: string, o: { address: string; landmark?: string; note?: string; pays_with_minor?: number }) => {
      const order_id = ids.next();
      await command(request, cashier, 'SubmitOrder', {
        order_id, order_type: 'delivery', lines: [{ order_item_id: `DL_${order_id.slice(-10)}`, item_id: 'I_NAAN', quantity: 2 }],
        delivery: { phone: `0300777${String(orders.length).padStart(4, '0')}`, customer_name: name, pay_plan: 'cod', area_id: AREAS.lake.area_id, address_text: o.address, ...(o.landmark === undefined ? {} : { landmark: o.landmark }), ...(o.note === undefined ? {} : { note: o.note }), ...(o.pays_with_minor === undefined ? {} : { pays_with_minor: o.pays_with_minor }) },
      });
      await d.ready(order_id);
      orders.push(order_id);
      return order_id;
    };
    const omar = await place('Omar', { address: 'Tower 2, Flat 504', landmark: 'Lift on the left', note: 'Call at the gate', pays_with_minor: 50_000 });
    const long = await place('Muhammad Abdul Rehman Siddiqui', {
      address: 'House 143-B, Street 17, Block C2, near the water filtration plant, Lake City Meadows Extension',
      landmark: 'Black gate opposite the pharmacy, the second bell from the top',
      note: 'The guard will ask for the order number, call from the main gate and wait there please',
    });
    const refused = await place('Hina', { address: 'House 9' });
    const faster = await place('Sara', { address: 'House 12' });
    const trip_id = ids.next();
    await command(request, cashier, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, present: true });
    await command(request, cashier, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE.rider.staff_id, order_ids: orders });

    // ---- his trip comes by itself
    await expect(at(page, 'list')).toBeVisible();
    await expect(page.locator('.rd [data-state="out"]')).toHaveCount(4);
    await look(page, 'list', info);
    await row(page, long).click();
    await expect(at(page, 'stop')).toContainText('Muhammad Abdul Rehman Siddiqui');
    await look(page, 'stop-long', info);
    await press(page, 'back');
    await row(page, omar).click();
    await expect(page.locator('.dl-stopc__a')).toContainText('Lift on the left, Call at the gate');
    await look(page, 'stop', info);

    // ---- on the road: no Wi-Fi. Cash, undone once, then kept
    await online(false);
    await press(page, 'delivered');
    await expect(at(page, 'cash')).toBeVisible();
    await look(page, 'cash', info);
    await press(page, 'cash_no');
    await look(page, 'cash-something-else', info);
    await press(page, 'tell_ok');
    await expect(row(page, omar)).toHaveAttribute('data-state', 'out');
    await row(page, omar).click();
    await press(page, 'delivered');
    await press(page, 'cash_yes');
    await expect(row(page, omar)).toHaveAttribute('data-state', 'delivered_here');
    await look(page, 'saved-undo', info);
    await press(page, 'undo');
    await expect(row(page, omar)).toHaveAttribute('data-state', 'out');
    await row(page, omar).click();
    await press(page, 'delivered');
    await press(page, 'cash_yes');

    await row(page, refused).click();
    await press(page, 'could_not');
    await expect(page.getByRole('button', { name: EN.why_save })).toBeDisabled();
    await page.locator('[data-reason="other"]').click();
    await page.locator('#note').fill('Gate closed, guard sent me back');
    await look(page, 'what-happened', info);
    await press(page, 'why_save');
    for (const id of [long, faster]) {
      await row(page, id).click();
      await press(page, 'delivered');
      await press(page, 'cash_yes');
    }
    await expect(at(page, 'finished')).toBeVisible();
    await expect(page.locator('.rd-undo')).toBeVisible();
    await look(page, 'finished-undo', info);
    await expect(page.locator('.rd-undo')).toHaveCount(0, { timeout: 15_000 });
    await look(page, 'finished-no-signal', info);

    // ---- he cannot sign out: four taps are only on this phone. A reload (the app killed) loses none
    await press(page, 'sign_out');
    await expect(at(page, 'sign_out')).toContainText('4 taps are not sent yet');
    await look(page, 'cannot-leave', info);
    await press(page, 'out_stay');
    expect(orders.map((o) => keyOf(o).state)).toEqual(orders.map(() => 'out'));
    // meanwhile the counter marked Sara's order Came back
    await command(request, cashier, 'MarkDeliveryCameBack', { order_id: faster, trip_id, came_back_id: ids.next(), reason: 'refused' });

    // ---- back at the restaurant: the taps go by themselves
    await page.reload();
    await expect(at(page, 'notice')).toBeVisible({ timeout: 20_000 });
    await expect(at(page, 'notice')).toContainText(`${keyOf(faster).token_label}: the counter marked it Came back`);
    await look(page, 'please-read', info);
    await press(page, 'read_ok');
    expect(orders.map((o) => keyOf(o).state)).toEqual(['delivered', 'delivered', 'came_back', 'came_back']);
    const said = d.hub.deps.db.prepare('SELECT rider_said FROM delivery_keys WHERE root_order_id = ?').pluck().get(omar);
    expect(said).toBe('cash');
    await expect(at(page, 'finished')).toBeVisible();
    // he brings the cash of three: Sara's too, though the counter marked hers Came back; only Hina's bag
    const due = 160;
    await expect(page.locator('.dl-hand .money')).toHaveText(`Rs ${due * 3}`);
    await expect(page.locator('.dl-note--pf')).toContainText(`Bring 1 bag back${keyOf(refused).token_label}`);
    await look(page, 'finished', info);

    // ---- the session ends on the hub: his trip stays open, the PIN is asked on the staff Wi-Fi
    d.hub.deps.writer.run((tx) => {
      for (const x of activeSessionsOf(tx.db, { deviceId: device_id, kind: 'staff' })) endSession(tx, x, 'logout', null, null, device_id);
    });
    await expect(page.locator('.dl-note--pf', { hasText: EN.pin_get })).toBeVisible({ timeout: 15_000 });
    await look(page, 'pin-needed', info);
    await page.locator('.dl-note--pf', { hasText: EN.pin_get }).click();
    await typePin(page, PEOPLE.rider.pin);
    await expect(at(page, 'finished')).toBeVisible();
    await expect(page.locator('.dl-note--pf', { hasText: EN.pin_get })).toHaveCount(0);

    // ---- the counter: the bag is here, the cash is exact
    await command(request, cashier, 'ConfirmBag', { order_id: refused, trip_id, here: true });
    const settled = await command(request, new Person('cashier', d.counter).open(), 'SettleRider', {
      settlement_id: ids.next(), attempt_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, order_ids: [omar, long], trip_ids: [], given_minor: due * 2 * 100, mode_id: 'cash',
    });
    expect(settled.body.data?.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect([omar, long].map((o) => keyOf(o).state)).toEqual(['settled', 'settled']);

    // ---- nothing left on the phone; he signs out
    await expect(at(page, 'no_trip')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Omar|Tower 2|0300777/);
    await press(page, 'sign_out');
    await expect(at(page, 'pin')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
