import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { mapPath } from '../../hub/src/map/file';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { riderPhone } from '../../hub/test/helpers/rider-device';
import { AREAS, d, deliveryFile, deliveryTab, ids, PEOPLE, Person, placeDelivery, screen, trl, VIEWPORT, type DlDevice, type Lang, type Who } from './12-delivery-shared';
import { tinyCity } from './helpers/tiny-city';

// 12r v0.10 §3.10, §3.12, §8.3, 12-Q69 (12r-plan 6.6; frames RiderMap, RiderTrip, TripList, FindLine): where the riders
// are and were. On its OWN delivery hub, on the kiosk. The positions come over the riders' own route
// (`POST /delivery/track`), the map is a small made-up city in the hub's data folder (helpers/tiny-city.ts). MapLibre runs
// for real: under the page's own CSP, with no request to any other host.
//   1 (en) no map file: the list and the ages stand alone
//   2 (en) the live map; a rider's current trip with his stop; Find → Show on map
//   3 (en, ur) the trips of 30 days, one trip, on the manager's desk; the same on a tablet, in portrait and on a phone's width
// The pictures are attached to the report (12r-map-*).

deliveryFile('kiosk');

const RESTAURANT = { lat: 31.3712, lng: 74.2486 };
const MIN = 60_000;
let phones: Record<'rider' | 'rider2', DlDevice>;
let cashier: Person;
let seq = 0;
let bilal: { trip_id: string; orders: string[]; from: number };

/** a place in metres east and north of the restaurant */
const place = (east: number, north: number) => ({ lat: RESTAURANT.lat + north / 111_195, lng: RESTAURANT.lng + east / (111_195 * Math.cos((RESTAURANT.lat * Math.PI) / 180)) });
const ok = async (request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>) => {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
};

/** `n` deliveries out with a rider */
async function out(request: APIRequestContext, who: 'rider' | 'rider2', n: number): Promise<{ trip_id: string; orders: string[]; from: number }> {
  const orders: string[] = [];
  for (let i = 0; i < n; i++) {
    seq += 1;
    const id = await placeDelivery(request, cashier, { phone: `0300777${String(seq).padStart(4, '0')}`, name: seq === 2 ? 'Omar' : `Guest ${seq}`, area_id: AREAS.lake.area_id, address: `House ${seq}` });
    await d.ready(id);
    orders.push(id);
  }
  const trip_id = ids.next();
  await ok(request, cashier, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE[who].staff_id, order_ids: orders });
  return { trip_id, orders, from: d.hub.clock.branchNow() };
}

/** his road: [minutes after leaving, metres east, metres north], a point every 20 s on straight lines between them;
 *  'tap' = he tapped an order's outcome there */
async function track(request: APIRequestContext, who: 'rider' | 'rider2', trip: { trip_id: string; from: number }, road: Array<[number, number, number, 'tap'?]>, gaps: Array<{ from: number; to: number; reason: string }> = []): Promise<void> {
  const points = road.slice(1).flatMap(([m1, e1, n1, tap], i) => {
    const [m0, e0, n0] = road[i]!;
    const steps = Math.max(1, Math.round((m1 - m0) * 3));
    return Array.from({ length: steps + (i === 0 ? 1 : 0) }, (_, k) => {
      const f = (i === 0 ? k : k + 1) / steps;
      return { t: Math.round(trip.from + (m0 + (m1 - m0) * f) * MIN), ...place(e0 + (e1 - e0) * f, n0 + (n1 - n0) * f), acc: 8, ...(tap === 'tap' && f === 1 ? { tap: ids.next() } : {}) };
    });
  });
  const res = await request.post(`${d.baseURL}/delivery/track`, {
    headers: { Authorization: `Bearer ${phones[who].token}` },
    data: { chunks: [{ chunk_id: ids.next(), trip_id: trip.trip_id, staff_id: PEOPLE[who].staff_id, points, gaps: gaps.map((g) => ({ ...g, from: Math.round(trip.from + g.from * MIN), to: Math.round(trip.from + g.to * MIN) })) }] },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** what the page must never do: break its CSP, or ask any other host */
function watch(page: Page): () => void {
  const wrong: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|WebGL|pmtiles|maplibre/i.test(m.text())) wrong.push(m.text());
  });
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== d.baseURL) wrong.push(`asked ${r.url()}`);
  });
  page.on('pageerror', (e) => wrong.push(e.message));
  return () => expect(wrong).toEqual([]);
}
const shot = async (page: Page, info: TestInfo, name: string) => {
  // nothing of the list is cut sideways
  const wide = await page.locator('.rm-rail, .rm-line').evaluateAll((roots) => roots.flatMap((r) => [r, ...r.querySelectorAll<HTMLElement>('*')]).filter((el) => el.scrollWidth > el.clientWidth + 1 && !['inline', 'contents'].includes(getComputedStyle(el).display) && !el.closest('.rm-seg')).map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`));
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
  expect(wide, name).toEqual([]);
};
const mapReady = async (page: Page) => {
  await expect(page.locator('[data-map="ready"]')).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
};
/** the streets are drawn: white roads over the land and the park's green, read from a picture of the map */
const drawn = (page: Page) =>
  expect
    .poll(
      async () => {
        // without the pins (their labels are white too); the page's CSP allows no injected style sheet
        const pins = (v: string) => page.locator('.rm-pin').evaluateAll((els, x) => els.forEach((el) => ((el as HTMLElement).style.visibility = x)), v);
        await pins('hidden');
        const png = (await page.locator('.rm-map__gl').screenshot()).toString('base64');
        await pins('');
        return page.evaluate(async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const c = document.createElement('canvas');
          [c.width, c.height] = [img.width, img.height];
          const g = c.getContext('2d')!;
          g.drawImage(img, 0, 0);
          const px = g.getImageData(0, 0, c.width, c.height).data;
          let [road, land] = [0, 0];
          for (let i = 0; i < px.length; i += 4) {
            if (px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255) road += 1;
            else if (px[i] === 0xe9 && px[i + 1] === 0xe4 && px[i + 2] === 0xda) land += 1;
          }
          return road > land / 100 && land > 0;
        }, png);
      },
      { message: 'the streets are drawn' },
    )
    .toBe(true);
const pin = (page: Page, id: string) => page.locator(`[data-pin="${id}"]`);
const openMap = async (page: Page, lang: Lang = 'en') => {
  await deliveryTab(page, lang);
  await page.locator('[data-seg="map"]').click();
};
const goTo = (page: Page, hash: string) => page.evaluate((h) => (window.location.hash = h), hash);

test.beforeAll(async ({ playwright }) => {
  if (test.info().project.name !== 'kiosk') return;
  // the owner's page: the restaurant's point and "See riders on trips" (01a v2.27)
  const config = branchConfig()!;
  swapBranchConfig({
    config: { ...config, delivery: { ...config.delivery!, rider_tracking_enabled: true, branch_lat: RESTAURANT.lat, branch_lng: RESTAURANT.lng } },
    snapshotHash: 'e'.repeat(64),
    configVersion: config.config_version,
    snapshotSchemaVersion: 4,
    appliedAt: d.hub.clock.branchNow(),
  });
  const phone = (who: 'rider' | 'rider2'): DlDevice => {
    const p = riderPhone(d.hub, [PEOPLE[who].staff_id]);
    return { token: p.token, device_id: p.deviceId, device_type: 'rider' };
  };
  phones = { rider: phone('rider'), rider2: phone('rider2') };
  cashier = new Person('cashier', d.tablet).open();
  const request = await playwright.request.newContext();
  await ok(request, new Person('cashier', d.counter).open(), 'OpenShift', { float_minor: 0, as_drawer: true });
  for (const who of ['rider', 'rider2'] as const) await ok(request, cashier, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE[who].staff_id, present: true });

  // Bilal: the first bag delivered after 10 min, then he stands from 14 to 26, 2 min ago
  bilal = await out(request, 'rider', 3);
  const usman = await out(request, 'rider2', 1);
  new Person('rider2', phones.rider2).open(); // §6.9: a trail is taken only from a phone its rider has signed in on
  d.minutes(10);
  await ok(request, new Person('rider', phones.rider).open(), 'MarkDeliveryDelivered', { order_id: bilal.orders[0], trip_id: bilal.trip_id });
  d.minutes(18);
  await track(request, 'rider', bilal, [[0, 0, 0], [6, 0, 1200], [10, 600, 1200, 'tap'], [14, 1800, 1200], [26, 1800, 1210]]);
  // Usman: no GPS for the last 14 min
  await track(request, 'rider2', usman, [[0, 0, 0], [7, -1000, 0], [14, -1000, 2200]], [{ from: 14, to: 27, reason: 'no_gps' }]);
  await request.dispose();
});

test('[MP-2] no map file on the hub: who is out and how old his place is, and it says why there is no map', async ({ browser }, info) => {
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const clean = watch(page);
    await openMap(page);
    await expect(page.locator('[data-map="none"]')).toHaveText(trl('en', 'dl.map.no_file'));
    await expect(page.locator('[data-list="now"] [data-trip]')).toHaveCount(2);
    await shot(page, info, '12r-map-none-1920-en');
    clean();
  } finally {
    await context.close();
  }
});

test('[GL-1, GL-2, 12-Q69] the live map, his current trip with the stop, and Find answers a call', async ({ browser }, info) => {
  const file = mapPath(d.hub.deps.config.data_dir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, tinyCity(RESTAURANT));
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const clean = watch(page);
    await deliveryTab(page);
    await page.locator('[data-seg="map"]').click();
    await mapReady(page);
    await drawn(page);
    const row = page.locator(`[data-list="now"] [data-trip="${bilal.trip_id}"]`);
    await expect(row).toContainText('2 min ago');
    await expect(row.locator('[data-stood]')).toContainText('Stopped 12 min');
    await expect(page.locator('[data-list="now"]')).toContainText('14 min ago: no GPS');
    // only places that were reported: the restaurant, two riders, the one delivered order; never the bags still out
    await expect(page.locator('[data-pin]')).toHaveCount(4);
    await expect(pin(page, bilal.orders[0]!)).toBeVisible();
    for (const id of bilal.orders.slice(1)) await expect(pin(page, id)).toHaveCount(0);
    // Bilal stands east and north of the restaurant on the screen too
    const [his, home] = [(await pin(page, bilal.trip_id).boundingBox())!, (await pin(page, 'restaurant').boundingBox())!];
    expect(his.x).toBeGreaterThan(home.x + 50);
    expect(his.y).toBeLessThan(home.y - 50);
    await shot(page, info, '12r-map-1920-en');

    await pin(page, bilal.trip_id).click(); // his pin opens his trip, as his row does
    await expect(page.locator(`[data-trail="${bilal.trip_id}"]`)).toBeVisible();
    await expect(page.locator('[data-trail] [data-row="stop"]')).toContainText('Stopped 12 min');
    await expect(page.locator('[data-trail] [data-row="delivered"]')).toHaveCount(1);
    await expect(page.locator('[data-pin^="stop-"]')).toBeVisible();
    await shot(page, info, '12r-map-trip-1920-en');

    await page.locator('[data-trips-back]').click();
    await page.locator('[data-seg="board"]').click();
    await page.locator('.dl-find input').fill('Omar');
    const line = page.locator(`[data-rider-line="${bilal.trip_id}"]`);
    await expect(line).toContainText('Bilal, 2 min ago');
    await expect(line).toContainText('Stopped 12 min');
    await shot(page, info, '12r-map-find-1920-en');
    await page.locator(`[data-found="${bilal.orders[1]}"]`).click();
    await expect(page.locator(`[data-delivery="${bilal.orders[1]}"] [data-rider-line]`)).toBeVisible();
    await shot(page, info, '12r-map-drawer-1920-en');
    await page.locator(`[data-delivery="${bilal.orders[1]}"] [data-show-map]`).click();
    await expect(page.locator('[data-list="now"] .is-sel')).toHaveAttribute('data-trip', bilal.trip_id);
    await mapReady(page);

    // he moves: the map follows by itself
    d.minutes(1);
    await track(page.request, 'rider', bilal, [[26.5, 1800, 1300], [28.9, 1800, 2400]]);
    await expect(row).toContainText(trl('en', 'dl.map.now'));
    clean();
  } finally {
    await context.close();
  }
});

for (const lang of ['en', 'ur'] as const)
  test(`[GH-1, GH-2] (${lang}) Rider trips: the list and one trip, on every width`, async ({ browser, request }, info) => {
    if (lang === 'en') {
      // Bilal's last two: one delivered, one came back; then he is home
      const rider = new Person('rider', phones.rider).open();
      d.minutes(7);
      await ok(request, rider, 'MarkDeliveryDelivered', { order_id: bilal.orders[1], trip_id: bilal.trip_id });
      d.minutes(16);
      await track(request, 'rider', bilal, [[29, 1800, 2400], [36, 2600, 2400, 'tap'], [42, 3400, 2400]], [{ from: 42, to: 50, reason: 'location_off' }]);
      await track(request, 'rider', bilal, [[50, 3400, 1400], [52, 3400, 1000, 'tap']]);
      await ok(request, rider, 'MarkDeliveryCameBack', { order_id: bilal.orders[2], trip_id: bilal.trip_id, came_back_id: ids.next(), reason: 'customer_not_found' });
    }
    const looks: Array<[string, DlDevice, Who, { width: number; height: number }]> = [
      ['1920', d.managerKiosk, 'manager', VIEWPORT.kiosk],
      ['1280', d.managerTablet, 'manager', VIEWPORT['tablet-landscape']],
      ['800', d.managerTablet, 'manager', { width: 800, height: 1280 }],
      ['390', d.managerTablet, 'manager', { width: 390, height: 844 }],
    ];
    for (const [name, device, who, viewport] of looks) {
      const { page, context } = await screen(browser, device, who, viewport, lang);
      try {
        const clean = watch(page);
        await goTo(page, '#/manager');
        await page.getByRole('button', { name: trl(lang, 'dl.trips.title') }).click();
        const rows = page.locator('[data-list="trips"] [data-trip]');
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toHaveAttribute('data-open', ''); // Usman is still out
        await shot(page, info, `12r-trips-${name}-${lang}`);
        await page.locator(`[data-list="trips"] [data-trip="${bilal.trip_id}"]`).click();
        await expect(page.locator('[data-trail] li')).not.toHaveCount(0);
        await expect(page.locator('[data-trail] [data-row="gap"]')).toContainText('8');
        await mapReady(page); // before it, the empty place of the map is swapped for the map
        await page.locator('.rm-map').scrollIntoViewIfNeeded();
        await drawn(page);
        await shot(page, info, `12r-trip-${name}-${lang}`);
        clean();
      } finally {
        await context.close();
      }
    }
    if (lang === 'ur') {
      const { page, context } = await screen(browser, d.tablet, 'cashier', VIEWPORT['tablet-landscape'], 'ur');
      try {
        await openMap(page, 'ur');
        await mapReady(page);
        await shot(page, info, '12r-map-1280-ur');
        await page.locator('[data-seg="trips"]').click();
        await expect(page.locator('[data-list="trips"] [data-trip]')).toHaveCount(2);
        await shot(page, info, '12r-map-trips-1280-ur');
      } finally {
        await context.close();
      }
    }
  });
