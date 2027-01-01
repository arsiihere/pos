import { expect, test } from '@playwright/test';
import { bootGoldenHub, PEOPLE, type GoldenHub } from './golden-fixture';
import { lineIds, Person } from './05-manager-qa24-shared';
import * as ui from './helpers/dine-ui';

// ⚠️ 05 v1.0.117 RL-1 (rider QA R-99): the Cash desk on its smallest window (1280 × 800), English and Urdu, on its own
// golden hub: five bills wait and the drawer is over its limit. The "To pay" list shows bills, the limit's line reads as
// a sentence. A new step: a test of its own at the end.

test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);
let g: GoldenHub;
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
  const sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 10_500_000, as_drawer: true });
  for (let i = 1; i <= 5; i++) {
    const order_id = `D1280-${i}-${process.pid}`;
    await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Chicken Karahi — Full', i]]) });
  }
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

for (const lang of ['en', 'ur'] as const)
  test(`[05 v1.0.117 RL-1] the Cash desk at 1280 × 800 (${lang}): bills stand in "To pay", the drawer's limit line is a sentence`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1280, height: 800 }, lang });
    try {
      const page = s.page;
      await ui.signInLanded(page, PEOPLE.sana.name, PEOPLE.sana.pin);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await expect(page.locator('.dk-row')).toHaveCount(5, { timeout: 15_000 });
      const limit = page.locator('.tk-banner', { has: page.locator('.tk-btn--primary') }).first();
      // opening a bill draws the limit's line anew at another place: list and line are read in one go, once the same line
      // has stood at the same place for ten frames (read apart, the line measured could be the one just taken away)
      const measure = () =>
        page.evaluate(
          () =>
            new Promise<{ list: number; rows: number; width: number; lines: number }>((done, fail) => {
              let frames = 0; // at most 600, about ten seconds
              let was: Element | null = null;
              let place = '';
              let still = 0;
              const frame = () => {
                const line = [...document.querySelectorAll('.tk-banner')].find((b) => b.querySelector('.tk-btn--primary') !== null)?.querySelector(':scope > span') ?? null;
                const list = document.querySelector('.dk-list');
                const at = line === null || list === null ? '' : [line, list].map((e) => JSON.stringify(e.getBoundingClientRect())).join();
                still = line !== null && list !== null && line === was && at === place ? still + 1 : 0;
                [was, place] = [line, at];
                if (still >= 10) {
                  const r = line!.getBoundingClientRect();
                  const box = list!.getBoundingClientRect();
                  done({
                    list: Math.round(box.height),
                    rows: [...list!.querySelectorAll('.dk-row')].filter((x) => x.getBoundingClientRect().top >= box.top - 1 && x.getBoundingClientRect().bottom <= box.bottom + 1).length,
                    width: Math.round(r.width),
                    lines: Math.round(r.height / parseFloat(getComputedStyle(line!).lineHeight)),
                  });
                } else if ((frames += 1) > 600) fail(new Error(`the limit's line never stood still: ${at === '' ? 'not on the page' : at}`));
                else requestAnimationFrame(frame);
              };
              frame();
            }),
        );
      const look = async (what: string) => {
        await expect(limit).toBeVisible();
        const out = await measure();
        test.info().annotations.push({ type: what, description: JSON.stringify(out) });
        await page.screenshot({ path: test.info().outputPath(`${what}-${lang}.png`) });
        expect(out.rows, `${what} ${JSON.stringify(out)}`).toBeGreaterThanOrEqual(lang === 'ur' ? 2 : 3); // Urdu lines are taller
        expect(out.list).toBeGreaterThan(300);
        expect(out.lines, `${what} ${JSON.stringify(out)}`).toBeLessThanOrEqual(3);
      };
      await look('idle');
      await page.locator('.dk-row').first().click();
      await expect(page.locator('.dk-bill .dk-idle'), 'the bill is open').toHaveCount(0, { timeout: 15_000 }); // the methods stand there before it too
      await expect(page.locator('.dk-pay .dk-method').first()).toBeVisible({ timeout: 15_000 });
      await look('bill');
    } finally {
      await s.context.close();
    }
  });
