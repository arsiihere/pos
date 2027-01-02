import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootDineHub, floorOf, PEOPLE, POINT, type DineHub } from './02-dine-fixture';
import { Api, dineOrder, paidToken } from './03b-qa23-support';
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

for (const lang of ['en', 'ur'] as const)
  test(`[24 §2, T-1] the waiter: a served dish has "Take back" among its actions, and stands ready again (${lang})`, async ({ browser, request }) => {
    const info = test.info().project;
    test.skip(!['kiosk', 'tablet-landscape', 'phone-390'].includes(info.name), 'the waiter: kiosk, tablet and phone');
    g = await bootDineHub();
    const bilal = new Api(g, 'bilal', g.tablet1);
    const pass = new Api(g, 'kashif', g.pass);
    const o = await dineOrder(request, bilal, 'T5', [SEEKH]);
    await expect(async () => void (await pass.command(request, 'StartItem', { order_item_id: o.ids[0]! }))).toPass({ timeout: 20_000, intervals: [500] });
    g.minutes(12);
    await pass.command(request, 'DoneItem', { order_item_id: o.ids[0]!, confirm: true });
    await bilal.command(request, 'MarkServed', { lines: [{ order_id: o.order_id, order_item_ids: o.ids }] });
    const phone = info.name === 'phone-390';
    const who = phone ? PEOPLE.imran : PEOPLE.bilal; // the phone of the fixture is the manager's
    const s = await ui.screenOn(browser, g.baseURL, phone ? g.imranPhone : g.tablet1, { viewport: info.use.viewport!, ...(lang === 'ur' ? { lang } : {}) });
    await ui.signInLanded(s.page, who.name, who.pin, phone);
    await ui.openTable(s.page, 'T5', floorOf('T5'));
    const sheet = ui.sheet(s.page);
    const back = sheet.locator('[data-take-back]');
    // a round that is served whole stands closed
    const head = sheet.locator('.rnd__h[aria-expanded="false"]').first();
    if (await head.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) await head.click();
    await sheet.getByText(SEEKH).first().click();
    await expect(back).toBeVisible({ timeout: 20_000 });
    await s.page.waitForTimeout(400);
    await s.page.screenshot({ path: shot(`26-waiter-${lang}`) });
    await back.click();
    await expect(s.page.locator('[data-tb-where]')).toHaveText(TEXT[lang].stands);
    await s.page.waitForTimeout(400);
    await s.page.screenshot({ path: shot(`26-sheet-${lang}`) });
    await s.page.locator('[data-tb-send]').click();
    await expect(s.page.locator('[data-tb-send]')).toHaveCount(0);
    await expect(back, 'it is not given out any more').toHaveCount(0);
    expect(g.hub.deps.db.prepare('SELECT served_at, taken_back_by FROM order_lines WHERE order_item_id = ?').get(o.ids[0])).toEqual({ served_at: null, taken_back_by: who.staff_id });
    await s.page.waitForTimeout(600);
    await s.page.screenshot({ path: shot(`26-after-${lang}`) });
    await s.context.close();
  });
test('[24 T-1a, T-6] a paid token taken back at the Pass an hour later: "paid" in the list, the card again, the money as it was', async ({ browser, request }) => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'one size is enough');
  g = await bootDineHub();
  const sana = new Api(g, 'sana', g.counter1);
  const pass = new Api(g, 'kashif', g.pass);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  const o = await paidToken(request, sana, [SEEKH]);
  const bill = () => sana.query<unknown>(request, `bill?order_id=${encodeURIComponent(o.order_id)}`);
  await expect(async () => void (await pass.command(request, 'StartItem', { order_item_id: o.ids[0]! }))).toPass({ timeout: 20_000, intervals: [500] });
  g.minutes(12);
  await pass.command(request, 'DoneItem', { order_item_id: o.ids[0]!, confirm: true });
  await pass.command(request, 'MarkServed', { lines: [{ order_id: o.order_id, order_item_ids: o.ids }] });
  const money = () => g.hub.deps.db.prepare("SELECT COUNT(*) FROM events WHERE stream_type IN ('bill', 'shift')").pluck().get();
  const before = [JSON.stringify(((await bill()) as { splits: unknown }).splits), money()];
  g.minutes(70);
  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: test.info().project.use.viewport! });
  await ui.signIn(s.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await s.page.locator('[data-given-out-open]').click();
  const list = s.page.locator('[data-given-out]');
  await expect(list).toContainText(/Nothing/);
  await list.getByRole('button', { name: 'Show older' }).click();
  await expect(list.locator('.tkb__r')).toContainText('paid');
  await list.locator('.tkb__r .btn').click();
  await s.page.locator('[data-tb-send]').click();
  const card = s.page.locator(`article.pc[data-order="${o.order_id}"]`);
  await expect(card.locator('[data-taken-back]')).toBeVisible({ timeout: 20_000 });
  expect([JSON.stringify(((await bill()) as { splits: unknown }).splits), money()]).toEqual(before);
  await s.context.close();
});
