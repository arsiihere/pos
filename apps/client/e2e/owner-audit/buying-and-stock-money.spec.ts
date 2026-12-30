import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// 15 v0.4 S-13 to S-15 (T-30, the owner app's half; pictures 72 to 75): what each supplier really cost, Money in stock and
// "Enough for how many days?", at this config's four sizes, English and Urdu: nothing cut, nothing wider than the screen,
// no text under 14 px, every tap target 44 px high. `BUYING_SHOTS=<folder>` also saves the pictures.

/** 28 Dec 2026, 16:10 in the branch (UTC+5) */
const NOW = Date.UTC(2026, 11, 28, 11, 10);
const from = (supplier_id: string, name: string, more: object) => ({ supplier_id, name, deliveries: 1, unpriced: 0, came_qty: 0, rate_minor: null, real_rate_minor: null, bad_charged_qty: 0, bad_not_charged_qty: 0, last: null, orders: 0, short: 0, late: 0, no_answer: 0, ...more });
const last = (business_date: string, rate_minor: number) => ({ business_date, rate_minor });
const PRICES = {
  can_edit_tenant: true, branch_id: 'B1', as_of: NOW, earlier_hub: false, alert_bp: 500, unpriced_receipts: 0, purchases: null, items: [], branch_rates: [],
  buying: [
    { stock_item_id: 'I1', name: 'Chicken', stock_unit: 'g', no_supplier: 0, suppliers: [
      from('S1', 'Azam Store', { deliveries: 2, came_qty: 10_000, rate_minor: 180_000, real_rate_minor: 180_000, last: last('2026-12-26', 187_500), orders: 2 }),
      from('S2', 'Bilal Store', { came_qty: 6_000, rate_minor: 200_000, real_rate_minor: 200_000, last: last('2026-12-22', 200_000), orders: 1 }),
      from('S3', 'Cheema Store', { came_qty: 4_000, rate_minor: 170_000, real_rate_minor: 226_667, bad_charged_qty: 1_000, last: last('2026-12-24', 170_000), orders: 3, short: 1, late: 1 }),
    ] },
    { stock_item_id: 'I2', name: 'Onion', stock_unit: 'g', no_supplier: 2, suppliers: [
      from('S1', 'Azam Store Wholesale and Retail Market Branch', { deliveries: 4, unpriced: 1, came_qty: 80_000, rate_minor: 12_000, real_rate_minor: 12_000, bad_not_charged_qty: 2_000, last: last('2026-12-27', 12_500), no_answer: 1 }),
      from('S2', 'Bilal Store', { deliveries: 0, orders: 3, short: 3 }),
    ] },
    { stock_item_id: 'I3', name: 'Rice', stock_unit: 'g', no_supplier: 0, suppliers: [from('S1', 'Azam Store', {}), from('S2', 'Bilal Store', {})] },
  ],
};
const row = (stock_item_id: string, name: string, more: object) => ({ stock_item_id, name, stock_unit: 'g', there: 0, counted: '2026-12-26', use: 'known', days: null, per_day: null, more_used: false, limit: null, too_much: 0, too_much_minor: null, all_minor: null, rate: null, ...more });
const MONEY = {
  branch_id: 'B1', at: Date.UTC(2026, 11, 28, 11), utc_offset_ms: 18_000_000, not_live_since: null, dishes_left_out: 2, sum_minor: 8_700_000, sum_unpriced: 0, sum_maybe_less_minor: 0, limited: 23,
  above: [
    row('I4', 'Mutton', { there: 60_000, days: 10, per_day: 6_000, limit: { days: 3 }, too_much: 42_000, too_much_minor: 8_400_000, rate: last('2026-12-26', 200_000) }),
    row('I5', 'Oil', { stock_unit: 'ml', there: 26_000, days: 13, per_day: 2_000, limit: { max: 20_000 }, too_much: 6_000, too_much_minor: 300_000, rate: last('2026-12-20', 50_000) }),
  ],
  no_limit: [
    row('I3', 'Rice', { there: 100_000, days: 20, per_day: 5_000, all_minor: 3_000_000 }),
    row('I6', 'Tissue', { stock_unit: 'piece', there: 60, use: 'not_known', all_minor: 120_000 }),
    ...Array.from({ length: 10 }, (_, n) => row(`N${n}`, `Item ${n + 1}`, { there: 1_000, use: 'few_days' })),
  ],
  not_known: (['never', 'old', 'unit', 'below', 'never'] as const).map((why, n) => ({ stock_item_id: `K${n}`, name: `Goods ${n + 1}`, why })),
};
const NOTHING_ABOVE = { ...MONEY, sum_minor: null, above: [] };
const ITEM = { stock_item_id: 'I3', name: 'Rice', kind: 'ingredient', code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false, count_weekday: 1, must_weigh_on_receipt: false, track_piece_count: false, carries_over: false, archived_at: null, created_at: 1, version: 'v', branches: [], drawers: [], menu_cost: null };
const ORDERING = { stock_item_id: 'I3', branch_id: 'B1', stock_unit: 'g', typed_unit: null, unit_changed: false, min_qty: null, max_qty: null, safety_bp: null, keep_days: null, suppliers: [], not_listed: [], version: 'o1' };

async function open(page: Page, lang: string, hash: string, money: object = MONEY) {
  const puts: unknown[] = [];
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1'] }));
  });
  await page.route('**/v1/**', (route) => {
    const request = route.request();
    const p = new URL(request.url()).pathname;
    if (request.method() === 'PUT') puts.push(request.postDataJSON());
    const data =
      p === '/v1/admin/branches' ? { branches: [{ branch_id: 'B1', name: 'Main', status: 'active' }] }
      : p === '/v1/admin/delivery-prices' ? PRICES
      : p === '/v1/admin/stock-money' ? money
      : p === '/v1/admin/stock-items' ? { can_edit_tenant: true, stock_items: [ITEM] }
      : p === '/v1/admin/stock-items/I3' ? { stock_item: ITEM }
      : p.endsWith('/ordering') ? { ordering: ORDERING }
      : p.endsWith('/stations') ? { stations: [] }
      : null;
    const body = data === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {}, request_id: 'R' } } : { data };
    return route.fulfill({ status: data === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`/owner/?lang=${lang}${hash}`);
  return puts;
}

/** what is wrong with the look of `selector` */
const faults = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth} px wide`);
    for (const box of document.querySelectorAll<HTMLElement>('.pos-content')) if (box.scrollWidth > box.clientWidth + 1) out.push('content scrolls sideways');
    for (const root of document.querySelectorAll<HTMLElement>(sel)) {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        const says = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
        const r = el.getBoundingClientRect();
        const what = (el.textContent ?? '').slice(0, 40);
        if (says && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`small: ${what}`);
        if (r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1)) out.push(`outside: ${what}`);
        if (el.matches('button, a') && r.height < 44) out.push(`tap ${r.height}: ${what}`);
      }
    }
    return out;
  }, selector);

for (const lang of ['en', 'ur'] as const) {
  const shot = async (page: Page, project: string, name: string) => {
    const dir = process.env['BUYING_SHOTS'];
    if (dir === undefined) return;
    mkdirSync(dir, { recursive: true });
    // the shell scrolls inside the window: a window as high as the page shows all of it
    const size = page.viewportSize()!;
    const height = await page.locator('.pos-content').first().evaluate((el) => el.scrollHeight + 160);
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
    await page.screenshot({ path: `${dir}/${name}-${project}-${lang}.png` });
    await page.setViewportSize(size);
  };
  const pick = (en: string, ur: string) => (lang === 'en' ? en : ur);

  test(`S-13 what each supplier really cost · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/delivery-prices');
    const part = page.locator('[data-part="buying"]');
    await expect(part.locator('h2')).toHaveText(pick('What each supplier really cost', 'کس سپلائر کا مال اصل میں کتنے کا پڑا'));
    await expect(part.locator('[data-from]')).toHaveCount(3);
    await expect(part.locator('[data-from="S3"]')).toContainText('2,267');
    expect(await faults(page, '[data-part="buying"]')).toEqual([]);
    await shot(page, info.project.name, 's13');
    await part.locator('[data-bought="I2"] button').click();
    await expect(part.locator('h3')).toBeFocused();
    await expect(part.locator('h3')).toBeInViewport();
    await expect(part.locator('h3')).toContainText('Onion');
    await expect(part.locator('[data-from="S2"]')).toContainText(pick('No rate yet', 'ابھی ریٹ نہیں'));
    expect(await faults(page, '[data-part="buying"]')).toEqual([]);
    await shot(page, info.project.name, 's13-onion');
  });

  test(`S-14 money in stock, and to the limit · ${lang}`, async ({ page }, info) => {
    const puts = await open(page, lang, '#/stock-money');
    await expect(page.locator('[data-part="above"] .sm-sum')).toContainText('87,000');
    await expect(page.locator('[data-part="no_limit"] [data-item]')).toHaveCount(2);
    expect(await faults(page, '.sm')).toEqual([]);
    await shot(page, info.project.name, 's14');
    await page.locator('.sm-more').click();
    await expect(page.locator('[data-part="no_limit"] [data-item]')).toHaveCount(12);
    await page.locator('[data-part="not_known"] button').click();
    await expect(page.locator('.sm-why li')).toHaveCount(5);
    expect(await faults(page, '.sm')).toEqual([]);

    // S-15: "Set a limit" opens the item at its field; the days go to the cloud
    await page.locator('[data-item="I3"] a').click();
    const days = page.locator('input[name="keep_days"]');
    await expect(days).toBeFocused();
    await expect(days).toBeInViewport();
    await expect(page.locator('[data-keep-help]')).toContainText(pick('It changes no order.', 'آرڈر پر کوئی اثر نہیں۔'));
    expect(await faults(page, '[data-part="limits"]')).toEqual([]);
    await days.fill('3');
    await shot(page, info.project.name, 's15');
    await page.locator('input[name="max_qty"]').fill('20');
    await expect(page.locator('[data-keep-help]')).toContainText(pick('“At most” counts here', 'والی حد چلے گی'));
    await page.locator('input[name="max_qty"]').fill('');
    await page.getByRole('button', { name: pick('Save', 'محفوظ کریں'), exact: true }).click();
    await expect.poll(() => puts).toEqual([expect.objectContaining({ keep_days: 3, max_qty: null })]);
  });

  test(`S-14 nothing above the limits · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/stock-money', NOTHING_ABOVE);
    await expect(page.locator('.sm-ok')).toContainText('23');
    expect(await faults(page, '.sm')).toEqual([]);
    await shot(page, info.project.name, 's14-nothing');
  });
}
