import { expect, test } from '@playwright/test';
import { bootGoldenHub, PEOPLE, type GoldenHub } from './golden-fixture';
import { lineIds, Person } from './05-manager-qa24-shared';
import * as ui from './helpers/dine-ui';

// ⚠️ 08e QA P9-72, the desk on its smallest window (1280 × 800), English and Urdu, on its own golden hub with a shift open:
// a bill of five figures keeps every way to pay (Cash, Card, QR) and its amount inside the pay column.
// A new step: a test of its own at the end, its order made through the commands.

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);
let g: GoldenHub;
const order_id = `D8E-${process.pid}`;
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
  const sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
  await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Chicken Karahi — Full', 9]]) });
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

for (const lang of ['en', 'ur'] as const)
  test(`[05 v1.0.114; QA P9-72] a bill over Rs 10,000 at 1280 (${lang}): Cash, Card and QR stand whole in the pay column`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1280, height: 800 }, lang });
    try {
      const page = s.page;
      await ui.signInLanded(page, PEOPLE.sana.name, PEOPLE.sana.pin);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await page.locator('.dk-row').first().click();
      const looks = async (what: string) => {
        await expect(page.locator('.dk-pay .dk-how--3 .dk-method')).toHaveCount(3, { timeout: 15_000 });
        // each method's amount is the hub's answer; until it is there the tile reads "—": measure the amounts, not the wait
        await expect(page.locator('.dk-pay .dk-how--3 .dk-method .money', { hasText: /\d\d,\d{3}/ })).toHaveCount(3, { timeout: 15_000 });
        const out = await page.locator('.dk-pay .dk-how--3 .dk-method').evaluateAll((els) =>
          els.map((el) => {
            const col = el.closest('.dk-pay')!.getBoundingClientRect();
            const b = el.getBoundingClientRect();
            const m = el.querySelector('.money')!.getBoundingClientRect();
            return { text: el.querySelector('.money')!.textContent ?? '', inside: b.left >= col.left && b.right <= col.right, whole: m.left >= b.left && m.right <= b.right, keyIn: [...el.querySelectorAll('.lab > *')].filter((x) => x.getBoundingClientRect().width > 0).every((x) => x.getBoundingClientRect().left >= b.left && x.getBoundingClientRect().right <= b.right) };
          }),
        );
        await page.screenshot({ path: test.info().outputPath(`pay-${what}-${lang}.png`) });
        for (const x of out) expect(x, `${what} ${JSON.stringify(x)}`).toMatchObject({ inside: true, whole: true, keyIn: true });
        expect(out.some((x) => /\d\d,\d{3}/.test(x.text)), JSON.stringify(out)).toBe(true);
      };
      await looks('pick');
      await page.locator('.dk-pay [data-method="card"]').click();
      await looks('card');
    } finally {
      await s.context.close();
    }
  });
