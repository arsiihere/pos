import { expect, test, type Page } from '@playwright/test';

// 08 v1.4 §8 item 4 (QA P9-37): the hub admin's "Food cost" at this config's four sizes: a date stands in one line, and
// every word of the list of days and of one day stands inside its card, on no other word.
const DAY = {
  business_day_id: 'BD-2', business_date: '2026-12-07', closed: true, cost_label: 'menu',
  totals: { revenue_minor: '1234567000', sold_cost_minor: 312_500_050, comp_cost_minor: 120_000, comp_by_category: { staff_meal: 45_000, owner_meal: 0, guest_comp: 0, remake_quality: 0, other: 0 }, void_waste_cost_minor: 30_000, staff_meal_voided_cost_minor: 22_000, fc_bp: 3125, fc_all_bp: 3297, coverage_bp: 9800, unreliable: false, uncosted_lines: 4 },
  uncovered_top: [],
  items: [
    { item_id: 'I1', name: 'Chicken karahi', line_kind: 'item', units_sold: 12, revenue_minor: '123456700', cost_minor: 1_080_000, fc_bp: 3000, status: 'costed' },
    { deal_id: 'D1', name: 'Family deal for eight people', line_kind: 'deal', units_sold: 3, revenue_minor: '900000', cost_minor: 310_000, fc_bp: 3444, status: 'partial' },
  ],
  comps: [{ order_item_id: 'L1', name: 'Daal', units: 1, comp_category: 'staff_meal', reason_code: 'Staff meal', consumed_by_name: 'Abdurrahman', consumed_by_kind: 'staff', cost_minor: 45_000 }],
  voids: [{ name: 'Naan', units: 3, disposition: 'wastage', cost_minor: 6_000 }],
  returned: [{ name: 'Seekh kebab', units: 1, reason_code: 'Too salty', cost_minor: 24_000 }],
};
const days = [{ business_day_id: 'BD-3', business_date: '2026-12-08', closed: false }, { business_day_id: 'BD-2', business_date: '2026-12-07', closed: true }];

/** words past their card, and words on each other in one row */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const row of document.querySelectorAll('.pos-list--out > *')) {
      const card = row.parentElement!.getBoundingClientRect();
      const boxes: [string, Element, DOMRect][] = [];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n !== null; n = walker.nextNode() as Text | null) {
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 2) continue;
          if (r.left < card.left - 0.5 || r.right > card.right + 0.5) out.push(`outside: ${n.data}`);
          boxes.push([n.data, n.parentElement!, new DOMRect(r.x, r.y + r.height * 0.3, r.width, r.height * 0.4)]);
        }
      }
      boxes.forEach(([a, x, p], i) => boxes.slice(i + 1).forEach(([b, y, q]) => {
        if (x !== y && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(`on each other: ${a} × ${b}`);
      }));
    }
    return [...new Set(out)];
  });

for (const lang of ['en', 'ur'] as const)
  test(`hub admin Food cost: the days and one day · ${lang}`, async ({ page }, info) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('admin_session_token', 'A1');
      sessionStorage.setItem('admin_staff_id', 'S1');
      sessionStorage.setItem('admin_permissions', '{"view-reports":true}');
    });
    await page.route('**/admin/queries/**', (route) => route.fulfill({ json: { data: route.request().url().includes('food-cost-days') ? { days } : DAY } }));
    await page.goto(`/admin/food-cost/?lang=${lang}`);
    await expect(page.locator('[data-day]')).toHaveCount(2);
    expect.soft(await page.locator('[data-day] strong').evaluateAll((all) => all.map((x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getClientRects().length; })), 'each date in one line').toEqual([1, 1]);
    expect.soft(await faults(page), 'the days').toEqual([]);
    expect.soft(await page.locator('[data-day]').first().evaluate((x, ur) => { const c = x.getBoundingClientRect(), d = x.querySelector('strong')!.getBoundingClientRect(); return Math.round(ur ? c.right - d.right : d.left - c.left); }, lang === 'ur'), 'the date begins at the start of its row').toBeLessThanOrEqual(24);
    expect.soft(await page.locator('[data-day]').first().evaluate((x) => x.parentElement!.clientWidth - x.clientWidth), 'a day is a row of the card, over its whole width').toBe(0);
    await page.screenshot({ path: info.outputPath(`days-${lang}.png`) });
    await page.locator('[data-day="BD-2"]').click();
    await expect(page.locator('[data-item]')).toHaveCount(2);
    // QA P9-47: every figure begins where its head begins: in Urdu both on the right, else it is read under the next head
    const off = await page.locator('[data-section="items"] .pos-list').evaluate((list, ur) => {
      const edge = (cell: Element) => { const r = document.createRange(); r.selectNodeContents(cell); const b = r.getBoundingClientRect(); return ur ? b.right : b.left; };
      const heads = [...list.querySelector('.pos-list__head')!.children];
      return [...list.querySelectorAll('.pos-list__row')].flatMap((row) => [...row.children].slice(1).map((cell, i) => Math.round(Math.abs(edge(cell) - edge(heads[i + 1]!)))));
    }, lang === 'ur');
    expect.soft(Math.max(...off), 'each figure under its own head').toBeLessThanOrEqual(2);
    expect.soft(await faults(page), 'one day').toEqual([]);
    // QA P9-38: the head writes the date as the list does (never turned around in Urdu), and a total's name uses the free width
    const turned = await page.locator('h1').evaluate((h) => {
      const text = document.createTreeWalker(h, NodeFilter.SHOW_TEXT).nextNode() as Text, at = text.data.indexOf('2026-12-07');
      const x = (from: number, to: number) => { const r = document.createRange(); r.setStart(text, at + from); r.setEnd(text, at + to); return r.getBoundingClientRect().left; };
      return x(0, 4) > x(8, 10);
    });
    expect.soft(turned, 'the date of the head is turned around').toBe(false);
    // a wide window keeps the columns of admin-03.css
    if (page.viewportSize()!.width <= 1000) expect.soft(await page.locator('[data-total="sales"]').evaluate((x) => x.querySelector('.pos-list__name')!.getBoundingClientRect().width / x.clientWidth), "a total's name uses the free width").toBeGreaterThan(0.4);
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 2600 });
    await page.screenshot({ path: info.outputPath(`day-${lang}.png`) });
  });
