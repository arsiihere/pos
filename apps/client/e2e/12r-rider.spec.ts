import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { activeSessionsOf, endSession } from '../../hub/src/auth/session-store';
import type { StandIn } from '../src/features/rider/stand-in';
import { EN } from '../src/features/rider/strings';
import { hubBilling } from '../../hub/src/billing/defaults';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { openSession, pairDevice } from '../../hub/test/helpers/test-hub';
import { AREAS, d, riderAppFile, ids, keyOf, PEOPLE, Person, plain, type Reply } from './12-delivery-shared';

// 12r §8.1, §8.2 (12r-plan 2.7): the rider's own screens in a browser, over the stand-in for RiderNative, on a REAL hub: pair
// by code, PIN, the rules, a trip, cash, JazzCash with its number and picture, already paid, came back, taps made without Wi-Fi, a tap the counter was
// faster than, the settle in cash. On its OWN delivery hub (12-delivery-shared.ts), on the kiosk project; the phone is a
// 390 × 844 context. The page (`build:rider-browser`) is served from the hub's origin by a route here: no hub serves it.
// The hub has cash, JazzCash and, at the door, Card (`takeWallets`). The stand-in's camera always takes the same dot.
// `/health` is answered here too, in lib/health.ts's shape: the test hub registers no such route (the real boot does).
// The counter's settle screen is 12r-counter's; here it settles through #18 and #8.
// Every screen is looked at in English and Urdu, at 390 × 844 and 360 × 640: nothing scrolls sideways, no button is cut
// or out of reach. RIDER_SHOTS=<dir> keeps the pictures as files; they are attached to the report anyway.

riderAppFile('kiosk');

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
        for (const el of document.querySelectorAll<HTMLElement>('.rd .dl-stopc__t bdi')) if (el.scrollHeight > el.clientHeight + 1 && !(el.textContent ?? '').includes('Siddiqui')) out.push(`the name is cut below ${el.scrollHeight}>${el.clientHeight}`); // QA R-49
        // QA R-82: Nastaliq letters stand out above their line: the title's highest one is inside the bar
        for (const b of document.querySelectorAll<HTMLElement>('.rd .dl-ph b')) {
          const mark = b.insertBefore(Object.assign(document.createElement('i'), { style: 'display:inline-block;width:0;height:0' }), b.firstChild);
          const line = mark.getBoundingClientRect().bottom;
          mark.remove();
          const pen = document.createElement('canvas').getContext('2d')!;
          const s = getComputedStyle(b);
          pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
          const room = line - pen.measureText(b.textContent ?? '').actualBoundingBoxAscent - b.closest('.dl-ph')!.getBoundingClientRect().top;
          if (room < 2) out.push(`the title's letters are cut above by ${(2 - room).toFixed(1)} ${label(b)}`);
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

/**
 * ⚠️ 12r v0.12 RT-4 (QA R-62): Android's letters at 200 %: every text twice as big, the boxes as they are; at 360 × 640 in both
 * languages. Nothing is cut or over another thing, and all he must read or type into stands before the buttons.
 * ⚠️ QA R-100: as Android does it: the page first takes its form for big letters, then every size of that form is doubled; and
 * each big amount is also looked at as Rs 174,000.
 */
async function bigLetters(page: Page, name: string, info: TestInfo, must: readonly string[] = []): Promise<void> {
  await page.setViewportSize(SIZES[1]);
  for (const lang of ['en', 'ur'] as const) {
    await page.evaluate((l) => (window as W).riderStandIn.setLanguage(l), lang);
    await expect(page.locator('.rd')).toHaveAttribute('lang', lang);
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>('.rd, .rd *').forEach((el) => !el.classList.contains('rd-probe') && (el.style.fontSize = ''));
      document.querySelector<HTMLElement>('.rd-probe')!.style.setProperty('font-size', '200px', 'important');
    });
    await expect(page.locator('.rd')).toHaveAttribute('data-letters', 'big');
    await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.rd, .rd *')].filter((el) => el.closest('svg') === null && !el.classList.contains('rd-probe'));
      const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize));
      all.forEach((el, i) => el.style.setProperty('font-size', `${sizes[i]! * 2}px`, 'important'));
    });
    const file = `${name}_letters200_${lang}`;
    for (const [part, y] of [['a', 0], ['b', 1e6]] as const) {
      await page.evaluate((to) => document.querySelector('.rd')!.scrollTo(0, to), y);
      const shot = await page.screenshot();
      await info.attach(`${file}_${part}`, { body: shot, contentType: 'image/png' });
      if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, `${file}_${part}.png`) });
    }
    const wrong = await page.evaluate((sel) => {
      const out: string[] = [];
      const w = window.innerWidth;
      const label = (el: Element) => `${el.className || el.tagName}: ${(el.textContent ?? '').trim().slice(0, 40)}`;
      for (const el of document.querySelectorAll<HTMLElement>('.rd, .rd *')) {
        if (el.closest('svg') !== null || el.classList.contains('sr') || el.classList.contains('rd-probe')) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.left < -0.5 || r.right > w + 0.5)) out.push(`sideways ${label(el)}`);
        if (el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== 'inline') out.push(`cut ${label(el)}`);
      }
      for (const el of document.querySelectorAll<HTMLElement>('.rd :is(.dl-hand, .dl-stopc__m) .money')) {
        const digits = [...el.querySelectorAll('*'), el].flatMap((x) => [...x.childNodes]).find((x) => x.nodeType === 3 && /\d/.test(x.nodeValue ?? ''));
        if (digits === undefined) { out.push(`no digits ${label(el)}`); continue; }
        const was = digits.nodeValue!;
        const box = el.parentElement!;
        for (const amount of ['1,740', '17,400', '174,000']) {
          digits.nodeValue = was.replace(/[\d,]+/, amount);
          const all = document.createRange();
          all.selectNodeContents(el);
          const [a, b, css] = [all.getBoundingClientRect(), box.getBoundingClientRect(), getComputedStyle(box)];
          if (a.left < b.left + parseFloat(css.paddingLeft) - 0.5 || a.right > b.right - parseFloat(css.paddingRight) + 0.5) out.push(`the amount runs out: ${el.textContent} in ${box.className || box.tagName}, ${Math.round(a.width)} wide`);
        }
        digits.nodeValue = was;
      }
      const foot = document.querySelector('.rd > :is(.dl-raf, .dl-apf)')?.getBoundingClientRect();
      for (const s of sel) {
        const el = document.querySelector(`.rd ${s}`);
        if (el === null) out.push(`not there ${s}`);
        else if (foot !== undefined && el.getBoundingClientRect().bottom > foot.top + 0.5) out.push(`behind the buttons ${s}`);
      }
      return out;
    }, must);
    expect(wrong, file).toEqual([]);
  }
  await page.evaluate(() => document.querySelectorAll<HTMLElement>('.rd, .rd *').forEach((el) => (el.style.fontSize = '')));
  await expect(page.locator('.rd')).not.toHaveAttribute('data-letters', 'big');
  await page.setViewportSize(SIZES[0]);
  await page.evaluate(() => (window as W).riderStandIn.setLanguage('en'));
}

/** JazzCash and Card beside cash, the card at the door too (DP-1) */
function takeWallets(): void {
  const cfg = branchConfig()!;
  const { settings, jurisdiction } = hubBilling(cfg);
  const cash = settings.payment_modes.find((m) => m.payment_class === 'cash')!;
  const digital = (mode_id: string, name: string, kind: 'wallet' | 'card', sort_order: number) => ({ mode_id, name, kind, payment_class: 'digital' as const, reference_required: true, is_active: true, sort_order, authority_codes: [], tax_rate_bp: 0 });
  const billing = { ...cfg.billing!, ...settings, jurisdiction, payment_modes: [cash, digital('jazzcash', 'JazzCash', 'wallet', 1), digital('card', 'Card', 'card', 2)] };
  swapBranchConfig({ config: { ...cfg, billing, delivery: { ...cfg.delivery!, door_card_enabled: true } }, snapshotHash: 'd'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: d.hub.clock.branchNow() });
}
const doorPayment = (order_id: string) =>
  d.hub.deps.db
    .prepare('SELECT x.door_payment_id AS id, x.state, x.mode_id, x.shown_minor, p.reference, p.photo_at IS NOT NULL AS photo FROM delivery_door_payments x LEFT JOIN door_payment_proofs p USING (door_payment_id) WHERE x.root_order_id = ?')
    .get(order_id) as { id: string; state: string; mode_id: string; shown_minor: number; reference: string | null; photo: 0 | 1 };

async function typePin(page: Page, pin: string): Promise<void> {
  for (const c of pin) await page.locator('.tk-keypad').getByRole('button', { name: c, exact: true }).click();
  await press(page, 'pin_ok');
}

async function command(request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>): Promise<Reply> {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
  return r;
}

test('[12r §8.1, G1-4, G1-5] a rider’s trip on his phone: code, PIN, cash, JazzCash, came back, no Wi-Fi, the counter was faster, settled in cash', async ({ browser, request }, info) => {
  test.setTimeout(420_000);
  takeWallets();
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
    await bigLetters(page, 'pin', info);
    await typePin(page, '111');
    await expect(page.getByRole('alert')).toHaveText(EN.pin_wrong);
    await look(page, 'pin-wrong', info);
    const device_id = d.hub.deps.db.prepare("SELECT device_id FROM devices WHERE device_type = 'rider'").pluck().get() as string;
    openSession(d.hub, { kind: 'staff', staffId: PEOPLE.rider2.staff_id, deviceId: device_id });
    await typePin(page, PEOPLE.rider.pin);
    await expect(page.locator('.rd-take')).toContainText(`${PEOPLE.rider2.name} is signed in on this phone`);
    await look(page, 'take-over', info);
    await page.getByRole('button', { name: `Yes, I am ${PEOPLE.rider.name}` }).click();

    // ---- the rules, once per person and phone (DP-15)
    await expect(at(page, 'rules')).toContainText('Read once, Bilal');
    await look(page, 'rules', info);
    await press(page, 'rules_ok');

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
    await bigLetters(page, 'list', info);
    await row(page, long).click();
    await expect(at(page, 'stop')).toContainText('Muhammad Abdul Rehman Siddiqui');
    await look(page, 'stop-long', info);
    await bigLetters(page, 'stop-long', info, ['.dl-stopc__a p', '.dl-stopc__m']);
    await press(page, 'back');
    await row(page, omar).click();
    await expect(page.locator('.dl-stopc__a')).toContainText('Lift on the left, Call at the gate');
    await look(page, 'stop', info);
    // QA R-49: a name of 38 letters on the smallest phone: two lines at most, the address and the landmark are whole in view
    await page.setViewportSize(SIZES[1]);
    for (const lang of ['ur', 'en'] as const) {
      await page.evaluate((l) => (window as W).riderStandIn.setLanguage(l), lang);
      await expect(page.locator('.rd')).toHaveAttribute('lang', lang);
      const seen = await page.evaluate(() => {
        const name = document.querySelector<HTMLElement>('.rd .dl-stopc__t bdi')!;
        const was = name.firstChild!.nodeValue;
        name.firstChild!.nodeValue = 'Muhammad Abdulrahman Siddiqui Chaudhry';
        const box = document.querySelector('.rd .dl-stopc__a')!.getBoundingClientRect();
        const out = {
          lines: Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight)),
          hidden: [...document.querySelectorAll('.rd .dl-stopc__a :is(b, p)')].filter((p) => p.getBoundingClientRect().bottom > box.bottom + 1).map((p) => p.textContent),
        };
        name.firstChild!.nodeValue = was;
        return out;
      });
      expect(seen, lang).toEqual({ lines: 2, hidden: [] });
    }
    await page.setViewportSize(SIZES[0]);
    await bigLetters(page, 'stop', info, ['.dl-stopc__a p', '.dl-stopc__m']);

    const cash = () => page.locator('[data-mode="cash"]').click();
    // ---- the owner switches the location on: told once, and never in the way (GT-6 – GT-8)
    const cfg = branchConfig()!;
    swapBranchConfig({ config: { ...cfg, delivery: { ...cfg.delivery!, rider_tracking_enabled: true, branch_lat: 31.52, branch_lng: 74.36 } }, snapshotHash: 'c'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: d.hub.clock.branchNow() });
    await expect(at(page, 'location')).toContainText(EN.loc_title, { timeout: 15_000 });
    await look(page, 'location', info);
    await press(page, 'rules_ok');
    await expect(at(page, 'stop')).toBeVisible();
    await press(page, 'back');
    await expect(page.locator('.rd-locoff')).toHaveCount(0); // Android asked, he allowed
    await page.evaluate(() => (window as W).riderStandIn.locationOff());
    await expect(page.locator('.rd-locoff')).toContainText(EN.loc_off);
    await look(page, 'location-off', info);
    await page.locator('.rd-locoff').click();
    await expect(page.locator('.rd-locoff')).toHaveCount(0);
    // the chunk apps/rider makes (TrackerTest.aChunkAsTheHubReadsIt), under the device token alone
    const token = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('rider-stand-in')!) as { pairing: { device_token: string } }).pairing.device_token);
    const t = d.hub.clock.branchNow();
    const track = await request.post(`${d.baseURL}/delivery/track`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { chunks: [{ chunk_id: ids.next(), trip_id, staff_id: PEOPLE.rider.staff_id, points: [{ t, lat: 31.52041, lng: 74.35871, acc: 12, spd: 4.3, mock: true, tap: 'C1' }, { t, lat: 31.52, lng: 74.36, acc: 8 }], gaps: [{ from: t, to: t + 5_000, reason: 'no_gps' }] }] },
    });
    expect(await track.json()).toMatchObject({ data: { chunks: [{ result: 'stored' }] } });
    expect(JSON.parse(d.hub.deps.db.prepare('SELECT points_json FROM rider_track_chunks WHERE trip_id = ?').pluck().get(trip_id) as string)).toMatchObject({ points: [{ lat: 31.52041, tap: 'C1' }, { lat: 31.52 }], gaps: [{ reason: 'no_gps' }] });
    await row(page, omar).click();

    // ---- on the road: no Wi-Fi. Cash, undone once, then kept
    await online(false);
    // QA R-75: a double tap does what one tap does: "Back" of the next page lies under the finger
    await expect(page.locator('.rd[data-fresh]')).toHaveCount(0);
    const delivered = (await page.getByRole('button', { name: EN.delivered, exact: true }).boundingBox())!;
    for (let i = 0; i < 2; i++) await page.mouse.click(delivered.x + delivered.width / 2, delivered.y + delivered.height / 2);
    await page.waitForTimeout(500);
    await expect(page.locator('.rd')).toHaveAttribute('data-screen', /^(cash|paid)$/);
    await expect(page.locator('[data-mode]')).toHaveText([/^Cash/, /^JazzCash/, /^Card/]);
    await look(page, 'paid', info);
    await bigLetters(page, 'paid', info, ['.rd-ways .money']);
    await cash();
    await expect(at(page, 'cash')).toBeVisible();
    await look(page, 'cash', info);
    await bigLetters(page, 'cash', info, ['.dl-hand .money']);
    await press(page, 'cash_no');
    await expect(at(page, 'paid')).toBeVisible();
    await cash();
    await press(page, 'cash_yes');
    await expect(row(page, omar)).toHaveAttribute('data-state', 'delivered_here');
    await look(page, 'saved-undo', info);
    await press(page, 'undo');
    await expect(row(page, omar)).toHaveAttribute('data-state', 'out');
    await row(page, omar).click();
    await press(page, 'delivered');
    await cash();
    await press(page, 'cash_yes');

    // JazzCash: its number and a picture; Android ends the app behind the camera, and both are still there
    await row(page, long).click();
    await press(page, 'delivered');
    await page.locator('[data-mode="card"]').click();
    await look(page, 'number-card', info);
    await press(page, 'back');
    await page.locator('[data-mode="jazzcash"]').click();
    await page.locator('#number').fill('0412 7788 31');
    await press(page, 'num_pick');
    await expect(page.locator('[data-photo]')).toBeVisible();
    await press(page, 'num_remove');
    await expect(page.locator('[data-photo]')).toHaveCount(0);
    await press(page, 'num_take');
    await expect(page.locator('[data-photo]')).toBeVisible();
    await page.reload();
    await online(false);
    await expect(at(page, 'number')).toBeVisible();
    await expect(page.locator('#number')).toHaveValue('0412 7788 31');
    await expect(page.locator('[data-photo]')).toBeVisible();
    await look(page, 'number', info);
    await bigLetters(page, 'number', info, ['.dl-hand .money', '#number']);
    await press(page, 'num_save');
    await expect(row(page, long)).toContainText('Delivered, JazzCash Rs 160');

    await row(page, refused).click();
    await press(page, 'could_not');
    await expect(page.getByRole('button', { name: EN.why_save })).toBeDisabled();
    await page.locator('[data-reason="other"]').click();
    await page.locator('#note').fill('Gate closed, guard sent me back');
    await look(page, 'what-happened', info);
    await bigLetters(page, 'what-happened', info, ['#note']);
    await press(page, 'why_save');
    await row(page, faster).click();
    await press(page, 'delivered');
    await cash();
    await press(page, 'cash_yes');
    await expect(at(page, 'finished')).toBeVisible();
    await expect(page.locator('.rd-undo')).toBeVisible();
    await look(page, 'finished-undo', info);
    await expect(page.locator('.rd-undo')).toHaveCount(0, { timeout: 15_000 });
    await look(page, 'finished-no-signal', info);
    await bigLetters(page, 'finished-no-signal', info, ['.dl-hand .money']);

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
    expect(doorPayment(long)).toMatchObject({ state: 'live', mode_id: 'jazzcash', shown_minor: 16_000, reference: '0412 7788 31' });
    await expect.poll(() => doorPayment(long).photo, { timeout: 15_000 }).toBe(1);
    // he brings the cash of two: Sara's too, though the counter marked hers Came back; JazzCash is not cash; only Hina's bag
    const due = 160;
    await expect(page.locator('.dl-hand .money')).toHaveText(`Rs ${due * 2}`);
    await expect(page.locator(`[data-not-cash="${long}"]`)).toHaveText(`${keyOf(long).token_label} JazzCashRs ${due}`);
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

    // ---- Hina's order goes out again: this time he had already paid
    await command(request, cashier, 'DispatchTrip', { trip_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, order_ids: [refused] });
    await row(page, refused).and(page.locator('[data-state="out"]')).click({ timeout: 15_000 });
    await press(page, 'delivered');
    await expect(page.locator('.dl-ph')).toContainText('Sent again');
    await look(page, 'paid-again', info);
    await page.getByRole('button', { name: EN.paid_already }).click();
    await expect.poll(() => keyOf(refused).state, { timeout: 20_000 }).toBe('delivered');
    expect(d.hub.deps.db.prepare('SELECT rider_said FROM delivery_keys WHERE root_order_id = ?').pluck().get(refused)).toBe('already_paid');

    // ---- the counter settles the cash and leaves JazzCash for later (DP-14)
    const settled = await command(request, new Person('cashier', d.counter).open(), 'SettleRider', {
      settlement_id: ids.next(), attempt_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, order_ids: [omar, refused], trip_ids: [], given_minor: due * 2 * 100, mode_id: 'cash',
    });
    expect(settled.body.data?.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect([omar, refused, long].map((o) => keyOf(o).state)).toEqual(['settled', 'settled', 'delivered']);
    await expect(page.locator(`[data-not-cash="${long}"]`)).toContainText(`${keyOf(long).token_label}: the counter is checking the payment`, { timeout: 15_000 });
    await look(page, 'check-later', info);
    await command(request, new Person('cashier', d.counter).open(), 'SettleRider', {
      settlement_id: ids.next(), attempt_id: ids.next(), rider_staff_id: PEOPLE.rider.staff_id, order_ids: [long], trip_ids: [], given_minor: 0, mode_id: 'cash',
      door_paid: [{ order_id: long, mode_id: 'jazzcash', reference: '0412 7788 31', door_payment_id: doorPayment(long).id }], door_payments_seen: [doorPayment(long).id],
    });
    expect(keyOf(long).state).toBe('settled');

    // ---- nothing left on the phone; he signs out
    await expect(at(page, 'no_trip')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Omar|Tower 2|0300777|0412/);
    // ---- R-24 (§3.7a): cash the counter gave back to him, also without a trip
    await page.route('**/queries/my-trips', async (route) => {
      const r = await route.fetch();
      const body = (await r.json()) as { data?: Record<string, unknown> };
      const back = (token_label: string, days: number) => ({ token_label, cash_minor: 174_000, at: (body.data!['now_ms'] as number) - days * 86_400_000, by_name: 'Sana' });
      await route.fulfill({ response: r, json: body.data === undefined ? body : { ...body, data: { ...body.data, returned: [back('D26', 0), back('D7 2026-12-28', 2)] } } });
    });
    await expect(page.locator('[data-returned]')).toHaveCount(2, { timeout: 20_000 });
    await look(page, 'returned', info);
    await page.unroute('**/queries/my-trips');
    await press(page, 'sign_out');
    await expect(at(page, 'pin')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
