import { expect, test, type TestInfo } from '@playwright/test';
import { hub, rushOff, shiftOpen, signInOn } from './02b-support';
import { closeAll, screen, t1Run, t1RunsHere, type Lang } from './t1-support';

// ⚠️ 05 v1.0.79 QA18 (docs/reviews/00-qa18.md, lead rulings 10 Dec 2026), desk rows proven on the real screen.
// QA18-7 (MINOR; QA17-20 partly open): on the Urdu counter the key-hint card still put تقسیم a line above its S key
// (QA17's test read the line height only). Each hint's words now sit beside their key: the label's text box and the key
// chip share their middle (measured on the drawn text, not the line box).

test('[05 v1.0.79 QA18-7] Urdu counter: every key hint sits beside its key (تقسیم beside S), never a line above', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 180_000);
  test.skip(info.project.name !== 'kiosk', 'the counter (Windows kiosk) layout');
  const lang: Lang = 'ur';
  t1Run('bag', info, lang);
  const c = await screen(browser, { width: 1568, height: 711 }); // QA18's viewport
  try {
    await rushOff(c.page);
    await signInOn(c.page, hub().kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c.page, lang);
    await c.page.evaluate(() => (window.location.hash = '#/bills'));
    await expect(c.page.locator('.dk-keys')).toBeVisible({ timeout: 15_000 });
    const rows = await c.page.locator('.dk-keys').evaluate((box) =>
      [...box.querySelectorAll(':scope > .dk-x-contents')].map((row) => {
        const kbd = row.querySelector('.tk-kbd')!.getBoundingClientRect();
        const label = row.querySelector(':scope > span:last-child')!;
        const r = document.createRange();
        r.selectNodeContents(label);
        const text = [...r.getClientRects()];
        const top = Math.min(...text.map((x) => x.top));
        const bottom = Math.max(...text.map((x) => x.bottom));
        return { label: label.textContent ?? '', lines: new Set(text.map((x) => Math.round(x.top))).size, dy: Math.round((top + bottom) / 2 - (kbd.top + kbd.bottom) / 2) };
      }),
    );
    const split = rows.find((x) => x.label === 'تقسیم');
    expect(split, 'the S hint is on the card').toBeDefined();
    for (const x of rows) {
      expect.soft(x.lines, `"${x.label}" on one line`).toBe(1);
      expect.soft(Math.abs(x.dy), `"${x.label}" beside its key (middle ${x.dy} px off)`).toBeLessThanOrEqual(4);
    }
  } finally {
    await closeAll(info, lang, c);
  }
});
