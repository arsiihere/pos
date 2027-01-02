import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootDineHub, PEOPLE, POINT, type DineHub } from './02-dine-fixture';
import { Api, dineOrder } from './03b-qa23-support';
import * as ui from './helpers/dine-ui';

// 24 v0.3 "Take back a wrong hand-over", in the built client on a fresh dine hub, English and Urdu.
// SHOTS=<folder> also keeps the pictures.

test.setTimeout(180_000);
let g: DineHub;
test.afterEach(async () => g?.close());
const shot = (name: string): string => {
  const d = process.env['SHOTS'] ?? test.info().outputDir;
  mkdirSync(d, { recursive: true });
  return join(d, `${name}-${test.info().project.name}.png`);
};
const WIDE = ['kiosk', 'tablet-landscape', 'tablet-portrait'];
const KARAHI = 'Chicken Karahi — Half';
const SEEKH = 'Seekh Kabab ×6';
const TEXT = {
  en: { given: 'Given out', back: 'Take back', stands: /Goes back to the Pass as ready\. It stands since/, line: /Taken back \d+:\d\d.*, Kashif/ },
  ur: { given: null, back: null, stands: /./, line: /Kashif/ },
} as const;

for (const lang of ['en', 'ur'] as const)
  test(`[24 §2, T-4, T-7] the Pass: "Given out", the sheet, and the dish is on its card again, named (${lang})`, async ({ browser, request }) => {
    test.skip(!WIDE.includes(test.info().project.name), 'the Pass: kiosk and tablet');
    const vp = test.info().project.use.viewport!;
    g = await bootDineHub();
    const bilal = new Api(g, 'bilal', g.tablet1);
    const pass = new Api(g, 'kashif', g.pass);
    const o = await dineOrder(request, bilal, 'T5', [KARAHI, SEEKH]);
    // the two are planned to be ready together: the karahi fires first, the seekh some minutes after it. The hub fires on
    // its own timer, so each Start is tried until its dish is fired
    for (const id of o.ids) {
      g.minutes(12);
      await expect(async () => void (await pass.command(request, 'StartItem', { order_item_id: id }))).toPass({ timeout: 20_000, intervals: [500] });
    }
    g.minutes(12);
    for (const id of o.ids) await pass.command(request, 'DoneItem', { order_item_id: id, confirm: true });
    g.minutes(4);
    await pass.command(request, 'Handover', { order_id: o.order_id, point_id: POINT, receiver_staff_id: PEOPLE.bilal.staff_id, order_item_ids: o.ids });
    g.minutes(3);
    const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp, ...(lang === 'ur' ? { lang } : {}) });
    await ui.signIn(s.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
    const card = s.page.locator(`article.pc[data-order="${o.order_id}"]`);
    const open = s.page.locator('[data-given-out-open]');
    await expect(open).toBeVisible({ timeout: 20_000 });
    await expect(s.page.locator('[data-taken-back]')).toHaveCount(0);
    if (TEXT[lang].given !== null) await expect(open).toHaveText(TEXT[lang].given);
    await s.page.screenshot({ path: shot(`25-pass-head-${lang}`) });
    // the head's parts stay inside the screen and beside each other
    const over = await s.page.locator('.top').evaluate((top) => {
      const parts = [...top.querySelectorAll<HTMLElement>('.pfilter--bar, .pgiven, .me, .live, .btn--icon'), ...[...top.querySelectorAll<HTMLElement>('*')].filter((e) => e.children.length === 0 && e.textContent === 'Main')];
      const box = parts.filter((e) => e.offsetWidth > 0).map((e) => ({ name: e.className || 'branch', r: e.getBoundingClientRect() }));
      const out = box.filter((b) => b.r.left < 0 || b.r.right > innerWidth).map((b) => b.name);
      const on = box.flatMap((a, i) => box.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1).map((b) => `${a.name} / ${b.name}`));
      return [...out, ...on];
    });
    expect(over).toEqual([]);

    await open.click();
    const list = s.page.locator('[data-given-out]');
    await expect(list.locator('.tkb__r')).toHaveCount(2);
    await expect(list.locator('.tkb__r').first()).toContainText('Bilal');
    await s.page.waitForTimeout(400);
    await s.page.screenshot({ path: shot(`23-given-out-${lang}`) });
    await list.locator(`[data-line="${o.ids[0]}"] .btn`).click();
    await expect(s.page.locator('[data-tb-where]')).toHaveText(TEXT[lang].stands);
    await expect(s.page.locator('.dlg .ckr[aria-checked="true"]')).toHaveCount(1);
    await s.page.waitForTimeout(400);
    await s.page.screenshot({ path: shot(`24-take-back-${lang}`) });
    await s.page.locator('[data-tb-send]').click();

    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('[data-taken-back]')).toHaveText(TEXT[lang].line);
    await expect(s.page.locator('.dlg')).toHaveCount(0);
    await s.page.waitForTimeout(1_500);
    await s.page.screenshot({ path: shot(`25-pass-back-${lang}`) });
    await card.screenshot({ path: shot(`25-card-${lang}`) });
    expect(await card.evaluate((c) => [...c.querySelectorAll<HTMLElement>('.pl__back')].filter((e) => e.scrollWidth > e.clientWidth + 1).length), 'nothing of it is cut').toBe(0);
    await s.context.close();
  });
