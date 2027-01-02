import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PutTypePricesBody, SnapshotTableQrSchema, type BranchConfig, type TypePricesData } from '@pos/events';
import { snapshotTypePrices } from '../../cloud/src/modules/type-prices/snapshot';
import { startGuestDoor } from '../../hub/src/guest';
import { branchConfig } from '../../hub/src/sync/branch-config-holder';
import { configPoller } from '../../hub/src/sync/config-poller';
import type { StubConfigCloud } from '../../hub/test/helpers/stub-config-cloud';
import { appendDeviceProfile } from '../../hub/test/helpers/test-hub';
import { floorOf, itemId, tableId } from './02-dine-fixture';
import { bilal, g, goldenService, sana, screens, tileOf } from './02-golden-service-shared';
import { AREAS, DELIVERY } from './12-delivery-shared';
import * as ui from './helpers/dine-ui';

// 20 v0.4 §8 (plan task 11): the owner sets prices by order type on the owner's page, the hub takes them, and a table,
// a takeaway, a delivery, a parked car and a guest's own phone each order at theirs; the bill and the paper say the same.
// The golden service's hub (02-golden-service-shared.ts) with delivery and the table QR on. The cloud is played here: the
// page's answers, and its saved set worked out by the cloud's own `snapshotTypePrices` (the database behind it is tested
// in apps/cloud/test). Each test sets the day's prices again (`set`), so it stands alone. Adding a step: a test of its own, its
// own table.

const NAAN = 'Garlic Naan'; // Rs 120
const LIME = 'Fresh Lime'; // Rs 200
const rs = (rupees: number) => new RegExp(`Rs[\\s\\u2066-\\u2069]*${rupees.toLocaleString('en-US')}(?![\\d,])`);
const CODE = 'AAAAAAAAAAA3';
const OWNER = 'http://localhost:4791';
const DIST = fileURLToPath(new URL('../dist/owner/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

let server: Awaited<ReturnType<typeof startGuestDoor>> = null;
let door = '';
let ticking: ReturnType<typeof setInterval> | undefined;
const opened: BrowserContext[] = [];

goldenService({
  menu: (m) =>
    ({
      ...m,
      delivery: { ...DELIVERY, charge_item: { ...DELIVERY.charge_item, tax_class_id: m.tax_classes[0]!.tax_class_id } },
      table_qr: SnapshotTableQrSchema.parse({ enabled: true, shortcuts: [], note_chips: [] }),
    }) as BranchConfig,
});
test.beforeAll(async ({ request }, info) => {
  void request;
  if (info.project.name !== 'tablet-landscape') return;
  g.hub.deps.deliveryBillingReady = () => true;
  appendDeviceProfile(g.hub, g.counter1.device_id, { access: 'everyone', screens: ['dine_in', 'takeaway', 'parking', 'cashier', 'manager', 'delivery'] });
  g.hub.deps.writer.run((tx) =>
    void tx.append([{ stream_type: 'table', stream_id: tableId('T3'), event_type: 'TableQrCodeSet', schema_version: 1, payload: { table_id: tableId('T3'), code: CODE, by_staff_id: 'S_IMRAN' }, occurred_at: g.now(), actor_id: 'S_IMRAN', device_id: 'hub-admin' }] as never),
  );
  const port = 20_000 + ((process.pid + 7_001) % 20_000);
  g.hub.deps.ownIPv4 = ['127.0.0.1'];
  g.hub.deps.config.guest = { enabled: true, address: '127.0.0.1', port };
  server = await startGuestDoor(g.hub.app, g.hub.deps);
  expect(server, 'the guest door is open').not.toBeNull();
  door = `http://127.0.0.1:${port}`;
  ticking = setInterval(() => g.hub.clock.advance(250), 250);
});
test.afterAll(async () => {
  clearInterval(ticking);
  for (const c of opened) await c.close().catch(() => undefined);
});

// ------------------------------------------------------------------------------------------------ the owner's side

const stored = { version: 1, percents: [] as TypePricesData['percents'], fixed: [] as TypePricesData['fixed'] };

function pageData(): TypePricesData {
  const c = branchConfig()!;
  return {
    branch_id: 'B1',
    version: `v${stored.version}`,
    currency_code: 'PKR',
    categories: c.categories.map(({ category_id, name }) => ({ category_id, name })),
    percents: stored.percents,
    fixed: stored.fixed,
    things: [
      ...c.items.map((i) => ({ kind: 'item' as const, ref_id: i.item_id, category_id: i.category_id, name: i.name, size: null, per: i.sale_unit, menu_minor: i.price_minor, follows_item_id: null })),
      ...c.modifier_groups.flatMap((group) => group.options.map((o) => ({ kind: 'option' as const, ref_id: o.option_id, category_id: null, name: o.name, size: null, per: 'piece' as const, menu_minor: o.price_minor, follows_item_id: null }))),
    ],
    surcharges: [],
    sleeping: [],
    hub_ready: true,
  };
}

/** the hub polls the cloud: the saved set as the snapshot carries it */
async function hubPolls(): Promise<void> {
  const { type_prices: _old, ...menu } = branchConfig()!;
  void _old;
  const type_prices = snapshotTypePrices(stored, { items: menu.items, options: menu.modifier_groups.flatMap((x) => x.options.map((o) => ({ ...o, follows_item_id: null }))), deals: [] }, 'PKR');
  const cloud = g.hub.deps.configClient as StubConfigCloud;
  const provisioned = g.hub.deps.config.provisioned!;
  provisioned.confirmed_at ??= g.now();
  cloud.respondWithSnapshot({ ...menu, ...(type_prices === undefined ? {} : { type_prices }), config_version: menu.config_version + 1 } as unknown as Record<string, unknown>);
  const result = await configPoller(g.hub.app).pollOnce();
  cloud.next = { kind: 'offline' };
  expect(result.outcome, JSON.stringify(result)).toBe('applied');
}

/** the day's prices: dine-in +25 %, takeaway −10 %, delivery +10 % with garlic naan at Rs 150, parking +5 % */
async function set(o: { dine_in?: number; naan?: number } = {}): Promise<void> {
  stored.percents = ([['dine_in', o.dine_in ?? 2_500], ['takeaway', -1_000], ['delivery', 1_000], ['parking', 500]] as const).map(([order_type, percent_bp]) => ({ order_type, category_id: null, percent_bp }));
  stored.fixed = [{ order_type: 'delivery', kind: 'item', ref_id: itemId(NAAN), price_minor: o.naan ?? 15_000 }];
  await hubPolls();
}

async function ownerPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1'] }));
  });
  await page.route(`${OWNER}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/v1/')) {
      let data: unknown = null;
      if (path === '/v1/admin/branches') data = { branches: [{ branch_id: 'B1', name: 'Saddar Branch', status: 'active' }] };
      if (path === '/v1/admin/type-prices') {
        if (request.method() === 'PUT') {
          const body = PutTypePricesBody.parse(request.postDataJSON());
          expect(body.version).toBe(`v${stored.version}`);
          Object.assign(stored, { percents: body.percents, fixed: body.fixed, version: stored.version + 1 });
          data = { branch_id: 'B1', version: `v${stored.version}` };
        } else data = pageData();
      }
      return route.fulfill({ status: data === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(data === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'e2e', details: {} } } : { data }) });
    }
    const asked = join(DIST, path.replace(/^\/owner\//, ''));
    const file = extname(asked) !== '' && existsSync(asked) ? asked : join(DIST, 'index.html');
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: await readFile(file) });
  });
  await page.goto(`${OWNER}/owner/?lang=en#/type-prices`);
  await expect(page.locator(`[data-row="item|${itemId(NAAN)}"]`)).toBeVisible();
  return page;
}
const saveAll = async (page: Page) => {
  await page.getByRole('button', { name: 'Check and save' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

// ------------------------------------------------------------------------------------------------ the floor's side

/** the order's dishes, without the delivery charge */
const sumOf = (order_id: string): number => g.hub.deps.db.prepare('SELECT SUM(line_total_minor) FROM order_lines WHERE order_id = ? AND item_id <> ?').pluck().get(order_id, DELIVERY.charge_item.item_id) as number;
const newest = (type: string) => Object.values(g.state().orders).filter((o) => o.order_type === type).at(-1)!;
const hash = (page: Page, to: string) => page.evaluate((h) => void (window.location.hash = h), to);
const cart = (page: Page) => page.locator('.cart').filter({ visible: true }).first();

test('[20 §5, §8] the owner sets a percentage per type and one fixed price, checks, saves; the hub takes them', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  opened.push(context);
  const page = await ownerPage(context);
  await page.locator('input[name="percent|delivery|"]').fill('10');
  await page.locator('input[name="percent|parking|"]').fill('5');
  await page.locator('input[name="percent|takeaway|"]').fill('-10');
  await page.locator('input[name="percent|dine_in|"]').fill('25');
  await page.locator(`[data-cell="delivery|item|${itemId(NAAN)}"]`).click();
  await page.locator('input[name="fixed_price"]').fill('150');
  await page.getByRole('button', { name: 'Use this price' }).click();
  await expect(page.locator(`[data-cell="delivery|item|${itemId(LIME)}"]`)).toContainText('220');
  await saveAll(page);
  expect(stored.fixed).toEqual([{ order_type: 'delivery', kind: 'item', ref_id: itemId(NAAN), price_minor: 15_000 }]);
  await hubPolls();
  const lime = itemId(LIME);
  const now = branchConfig()!.type_prices!;
  expect([now.dine_in, now.takeaway, now.delivery, now.parking].map((x) => x!.items![lime])).toEqual([25_000, 18_000, 22_000, 21_000]);
  expect(now.delivery!.items![itemId(NAAN)]).toBe(15_000);
});

test('[20 P-3, P-12, §5] a table: its label and prices, the slip without prices, the bill and its paper', async ({ request }) => {
  await set();
  const page = screens['tablet1']!.page;
  await ui.openTable(page, 'T1', floorOf('T1'));
  await ui.startRound(page);
  await expect(page.locator('[data-type-prices]').filter({ visible: true })).toHaveText(/Dine-in prices/);
  await ui.addItem(page, LIME, 2);
  await expect(cart(page)).toContainText(rs(500));
  const mark = g.mark();
  await ui.send(page);
  await expect.poll(async () => (await tileOf(request, bilal, 'T1')).state).toBe('ORDERED');
  expect(sumOf(newest('dine_in').order_id)).toBe(50_000);
  await expect.poll(() => g.slips(mark).filter((s) => s.kind === 'kitchen').length).toBeGreaterThan(0);
  expect(g.slips(mark).map((s) => s.text).join('\n')).not.toContain('Rs');
  const seating_id = (await tileOf(request, bilal, 'T1')).seating_id!;
  const paper = g.mark();
  const printed = await sana.command(request, 'PrintCheckBill', { bill_ref: { seating_id } });
  expect(printed.status, JSON.stringify(printed.body)).toBe(200);
  await expect.poll(() => g.slips(paper).map((s) => s.text).join('\n')).toMatch(/Fresh Lime[\s\S]*500/);
});

test('[20 P-3] a takeaway at the counter, at takeaway prices', async () => {
  await set();
  const page = screens['counter1']!.page;
  await hash(page, '#/takeaway');
  await expect(page.locator('[data-type-prices]').filter({ visible: true })).toHaveText(/Takeaway prices/);
  await tap(page, 'Drinks', LIME);
  await expect(cart(page)).toContainText(rs(180));
  await page.getByRole('button', { name: /^Send · pay later/ }).first().click();
  await expect.poll(() => newest('takeaway')?.order_id).toBeDefined();
  expect(sumOf(newest('takeaway').order_id)).toBe(18_000);
  await page.keyboard.press('Escape');
});

test('[20 P-3] a parked car, at parking prices', async () => {
  await set();
  const page = screens['tablet1']!.page;
  await hash(page, `#/tables?floor=${floorOf('T1')}`);
  await page.locator('main.map, main.dn-floor').getByRole('button', { name: 'New order' }).click();
  const d = page.locator('[role="dialog"]').last();
  await d.locator('.bchip', { hasText: 'Parking' }).click();
  await d.locator('input.inp--plate').fill('LEA 20');
  await d.locator('.bchip', { hasText: 'Sedan' }).click();
  await d.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/#\/order\/parking\//);
  await expect(page.locator('[data-type-prices]').filter({ visible: true })).toHaveText(/Parking prices/);
  await ui.addItem(page, LIME);
  await expect(cart(page)).toContainText(rs(210));
  await ui.send(page);
  await expect.poll(() => newest('parking')?.order_id).toBeDefined();
  expect(sumOf(newest('parking').order_id)).toBe(21_000);
});

/** the counter's menu opens one category at a time */
async function tap(page: Page, category: string, item: string): Promise<void> {
  await page.locator('.cats button, .pills button', { hasText: category }).filter({ visible: true }).first().click();
  await page.locator(`.mi[aria-label="${item}"]`).click();
}
async function fillDelivery(page: Page, phone: string): Promise<void> {
  await hash(page, '#/delivery');
  await page.getByRole('button', { name: 'New order' }).first().click();
  await expect(page.locator('[data-delivery-panel=""]')).toBeVisible();
  await expect(page.locator('[data-type-prices]').filter({ visible: true })).toHaveText(/Delivery prices/);
  await tap(page, 'Tandoor', NAAN);
  await page.locator('input[name="delivery_phone"]').fill(phone);
  await page.locator('input[name="delivery_name"]').fill('Ahmed Raza');
  await page.locator('[data-delivery-panel]').getByRole('radio', { name: 'New address' }).check();
  await page.locator('select[name="delivery_area"]').selectOption(AREAS.old.area_id);
  await page.locator('input[name="delivery_address_text"]').fill('House 9, Lane 2');
}
/** the screen does not hear of new prices (as a tablet whose line to the hub stands still for a moment) */
const deaf = (page: Page) => page.route('**/queries/branch-config*', (r) => r.abort());
const hears = (page: Page) => page.unroute('**/queries/branch-config*');

test('[20 P-4, P-12] a delivery at the fixed price; the price changed while the cart stood open: the person is told', async () => {
  await set();
  const page = screens['counter1']!.page;
  await fillDelivery(page, '03001112233');
  await expect(cart(page)).toContainText(rs(150));
  await deaf(page);
  await set({ naan: 17_000 });
  await page.locator('.cart').getByRole('button', { name: /^Send/ }).click();
  await expect(page.getByText(/Prices were changed\. This round on .* is .*170.*, not .*150/)).toBeVisible();
  await hears(page);
  expect(sumOf(newest('delivery').order_id)).toBe(17_000);
});

test('[20 P-12] a round of a tablet with older prices: "Prices were changed"', async ({ request }) => {
  await set();
  const page = screens['tablet1']!.page;
  await ui.openTable(page, 'T2', floorOf('T2'));
  await ui.startRound(page);
  await ui.addItem(page, LIME);
  await expect(cart(page)).toContainText(rs(250));
  // the tablet does not hear of the new prices before it sends
  await deaf(page);
  await set({ dine_in: 5_000 });
  await ui.send(page);
  await expect(page.getByText(/Prices were changed\. This round on .*T2.* is .*300.*, not .*250/)).toBeVisible();
  await hears(page);
  await expect.poll(async () => (await tileOf(request, bilal, 'T2')).state).toBe('ORDERED');
  expect(sumOf(newest('dine_in').order_id)).toBe(30_000);
});

test('[20 P-13] a guest’s own phone at the table: the dine-in price', async ({ browser }) => {
  await set();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });
  opened.push(context);
  const page = await context.newPage();
  await page.goto(`${door}/q/${CODE}`);
  await page.getByLabel('Your name').fill('Ali');
  await page.getByRole('button', { name: 'Open the menu' }).click();
  const card = page.locator('.gq__card', { has: page.getByRole('heading', { name: LIME, exact: true }) });
  await expect(card).toContainText(/(?<![\d,])250(?!\d)/);
});
