import { expect, test, type Page } from '@playwright/test';
import { AREAS, d, deliveryFile, deliveryTab, LANGS, Person, placeDelivery, screen } from './12-delivery-shared';

// ⚠️ 12 v1.6 §8 (QA P9-45, P9-55): the board in every window it is opened in. A counter narrower than the three kiosk
// columns (1280 × 800) had "Ready to go" 14 px wide between the kitchen and the road, so a ready bag could not be seen or
// sent; on a phone the tools row was wider than the screen: New order out of sight, Areas cut, the cards cut at the side.
// Its own delivery hub; one delivery is ready (cooked through the kitchen fixture). No timing asserts.

deliveryFile('kiosk');

const cut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.dl .dl-tools > *, .dl .dl-tabs > *, .dl .dl-bag, .dl .dl-k')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${el.className} ${Math.round(r.left)}–${Math.round(r.right)}`);
    }
    return out;
  });

let order_id = '';
test('setup: one delivery cooked and ready to go', async ({ request }) => {
  const cashier = new Person('cashier', d.managerKiosk).open();
  order_id = await placeDelivery(request, cashier, { phone: '03007770001', name: 'Width One', area_id: AREAS.lake.area_id, address: 'House 1, Street 9' });
  await d.ready(order_id);
});

for (const lang of LANGS)
  test(`[12 v1.6 §8; QA P9-45, P9-55] the counter's board at 1280 × 800, 800 × 1280 and 390 × 844 (${lang}): the ready bag in full, New order in reach`, async ({ browser }, info) => {
    for (const [w, h] of [[1280, 800], [800, 1280], [390, 844]] as const) {
      const at = `${w} × ${h}`;
      const s = await screen(browser, d.counter, 'cashier', { width: w, height: h }, lang);
      try {
        const page = s.page;
        await deliveryTab(page, lang);
        const bag = page.locator(`.dl-rdy .dl-bag[data-order="${order_id}"]`);
        await expect(bag).toBeVisible();
        await info.attach(`board-${w}-${lang}`, { body: await page.screenshot({ path: info.outputPath(`board-${w}-${lang}.png`) }), contentType: 'image/png' });
        await expect.soft(page.locator('.dl-tools .tk-btn--primary'), `${at}: New order`).toBeInViewport({ ratio: 1 });
        await bag.evaluate((b) => b.scrollIntoView({ block: 'end' }));
        await expect.soft(bag, `${at}: the ready bag is not cut by its column`).toBeInViewport({ ratio: 0.99 });
        expect.soft((await bag.boundingBox())!.width, `${at}: the ready bag`).toBeGreaterThanOrEqual(150);
        const over = await bag.evaluate((b) => {
          const open = (b.closest('.dl-bagw') ?? b).querySelector('.dl-bag__open')?.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(b.querySelector('.dl-ph')!);
          const phone = range.getBoundingClientRect();
          return open !== undefined && open.left < phone.right && open.right > phone.left && open.top < phone.bottom && open.bottom > phone.top;
        });
        expect.soft(over, `${at}: the Open button lies on the caller's number`).toBe(false);
        expect.soft(await cut(page), `${at}: cut at the side`).toEqual([]);
      } finally {
        await s.context.close();
      }
    }
  });

for (const lang of LANGS)
  test(`[12 v1.6 §8; QA P9-55] the order's drawer on a phone and a held tablet (${lang}): its head in full, the close cross in reach`, async ({ browser }, info) => {
    for (const [w, h] of [[390, 844], [800, 1280]] as const) {
      const at = `${w} × ${h}`;
      const s = await screen(browser, d.counter, 'cashier', { width: w, height: h }, lang);
      try {
        const page = s.page;
        await deliveryTab(page, lang);
        await page.locator('.dl-rdy .dl-bag__open').first().click();
        const head = page.locator('section.tk-drawer').first();
        await expect(head).toBeVisible();
        await info.attach(`drawer-${w}-${lang}`, { body: await page.screenshot({ path: info.outputPath(`board-drawer-${w}-${lang}.png`) }), contentType: 'image/png' });
        // contrast of the ink on the nearest painted ground (WCAG: 4.5 for the line, 3 for the cross)
        const ratio = (sel: string) =>
          head.locator(sel).first().evaluate((el) => {
            const rgb = (c: string) => {
              const m = /^rgba?\(([^)]+)\)/.exec(c);
              if (m === null) throw new Error(`colour ${c}`);
              return m[1]!.split(/[ ,/]+/).map(Number);
            };
            const lum = (c: number[]) => {
              const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
              return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
            };
            let ground = [255, 255, 255];
            const over: number[][] = [];
            for (let e: Element | null = el; e; e = e.parentElement) {
              const c = rgb(getComputedStyle(e).backgroundColor);
              over.push(c);
              if ((c[3] ?? 1) === 1) break;
            }
            for (const c of over.reverse()) ground = ground.map((g, k) => c[k]! * (c[3] ?? 1) + g * (1 - (c[3] ?? 1)));
            const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(ground)].sort((x, y) => y - x) as [number, number];
            return (a + 0.05) / (b + 0.05);
          });
        expect.soft(await ratio('.tk-tv__who small'), `${at}: who took it, on the red head`).toBeGreaterThanOrEqual(4.5);
        expect.soft(await ratio('.tk-x'), `${at}: the close cross`).toBeGreaterThanOrEqual(3);
        await expect(head.locator('.tk-x').first()).toBeInViewport({ ratio: 1 });
      } finally {
        await s.context.close();
      }
    }
  });
