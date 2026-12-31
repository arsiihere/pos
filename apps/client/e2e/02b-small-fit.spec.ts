import { expect, test, type Page } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { loadDeviceMaps } from '../../hub/src/kds/device-roles';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, floorOf, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import { Api } from './03b-qa23-support';
import { tr } from './02a-support';
import * as ui from './helpers/dine-ui';

// 02b v1.0.73 LF-3 (QA N-1) and 03b v1.0.53 LF-3 (QA M-7): long words stay inside their box.
// Fail first: "Drinks first?" was cut at 1316 x 898, the kitchen's "not started" lines wrote over each other.

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);
test.use({ actionTimeout: 10_000 });
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'one hub; the sizes are set here');
});
let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

test('[02b LF-3] "Drinks first?": both answers stand whole inside the order, each size, English and Urdu', async ({ browser }) => {
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => (i.item_id === itemId('Raita') ? { ...i, is_ready_item: true } : i)) }) });
  for (const lang of ['en', 'ur'] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1316, height: 898 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, 'T1', floorOf('T1'));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    for (const name of ['Chicken Tikka', 'Raita']) {
      await s.page.getByPlaceholder(tr(lang, 'menu.search')).fill(name);
      await s.page.locator(`.mi[aria-label="${name}"]`).first().click();
      const d = s.page.locator('.dlg[role="dialog"]');
      if (await d.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await d.locator('.btn--primary, .tk-btn--primary').last().click();
      await expect(d).toHaveCount(0);
    }
    await s.page.getByPlaceholder(tr(lang, 'menu.search')).fill('');
    const ask = s.page.locator('.dn-ask');
    await expect(ask.getByRole('button')).toHaveCount(2);
    for (const [width, height] of [[1316, 898], [1280, 800], [1000, 528]] as const) {
      await s.page.setViewportSize({ width, height });
      await s.page.waitForTimeout(300);
      await ask.scrollIntoViewIfNeeded();
      const bad = await ask.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [...el.querySelectorAll('button')].flatMap((b) => {
          const r = b.getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(b);
          const w = words.getBoundingClientRect();
          return r.left < box.left - 0.5 || r.right > Math.min(box.right, window.innerWidth) + 0.5 || w.left < r.left - 0.5 || w.right > r.right + 0.5 || b.scrollHeight > b.clientHeight + 1 ? [`${b.textContent}: ${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(box.left)}-${Math.round(box.right)}, words ${Math.round(w.left)}-${Math.round(w.right)}`] : [];
        });
      });
      await s.page.screenshot({ path: test.info().outputPath(`ask-${lang}-${width}.png`) });
      expect(bad, `${lang} ${width} x ${height}`).toEqual([]);
      const foot = await s.page.locator('.cart__foot').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(foot, `${lang} ${width} x ${height}: Send is in view`).toBeLessThanOrEqual(height + 0.5);
    }
    await s.context.close();
  }
});

test('[03b LF-3] the kitchen\'s "not started" lines are as tall as their words, and none lies on the next', async ({ browser, request }) => {
  const LONG = { 'Chicken Tikka': 'Slow cooked mutton shank, bone marrow, whole spices, 2 naans', 'Malai Boti': 'دیسی گھی میں پکے بکرے کے پائے، ادرک اور گرم مصالحے کے ساتھ' } as Record<string, string>;
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick); // as boot-steps.ts
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => ({ ...i, name: Object.entries(LONG).find(([n]) => itemId(n) === i.item_id)?.[1] ?? i.name })) }) });
  loadDeviceMaps(g.hub.deps.db); // as the boot does: the station has a kitchen screen, so the notice goes to it
  const bilal = new Api(g, 'bilal', g.tablet1);
  const dishes = ['Chicken Tikka', 'Malai Boti', 'Chicken Tikka', 'Seekh Kabab ×6', 'Malai Boti', 'Seekh Kabab ×6', 'Chicken Tikka', 'Seekh Kabab ×6', 'Seekh Kabab ×6'];
  await bilal.command(request, 'SubmitOrder', { order_id: 'LF4', order_type: 'dine_in', open_table: { table_id: tableId('T1'), party_size: 2 }, lines: dishes.map((d, i) => ({ order_item_id: `LF4-${i}`, quantity: 1, item_id: itemId(d) })) });
  // the clock moves before the screen opens (a jump drops an open screen's line to the hub)
  const raised = () => g.hub.deps.db.prepare("SELECT COUNT(*) FROM alerts WHERE state = 'open' AND kind = 'line_not_started'").pluck().get() as number;
  for (let i = 0; i < 8 && raised() < 5; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 1_100)); // two passes of the hub's tick
  }
  expect(raised()).toBeGreaterThanOrEqual(5);
  const k = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: { width: 1316, height: 898 } });
  const lines = k.page.locator('.krow--dock .lockp__r--kds');
  await expect(lines.nth(4)).toBeVisible({ timeout: 15_000 });
  const seen = await lines.evaluateAll((all) =>
    all.map((l) => {
      const box = l.getBoundingClientRect();
      const text = [...l.children].map((c) => c.getBoundingClientRect());
      return { top: box.top, bottom: box.bottom, over: text.some((c) => c.top < box.top - 0.5 || c.bottom > box.bottom + 0.5), text: l.textContent };
    }),
  );
  await k.page.screenshot({ path: test.info().outputPath('kds-lines.png') });
  expect(seen.filter((l) => l.over).map((l) => l.text)).toEqual([]);
  for (let i = 1; i < seen.length; i += 1) expect(seen[i]!.top).toBeGreaterThanOrEqual(seen[i - 1]!.bottom);
  await k.context.close();
});

/** the rows of text in an element: the different tops of its words */
const rows = (el: Element) => {
  const words = document.createRange();
  words.selectNodeContents(el);
  return [...words.getClientRects()].filter((r) => r.width > 0).reduce<number[]>((tops, r) => (tops.some((t) => Math.abs(t - (r.top + r.height / 2)) < 12) ? tops : [...tops, r.top + r.height / 2]), []).length;
};

test('[02b LF-4] Urdu floor: a free table reads "free" and under it its seats on one row', async ({ browser }) => {
  g = await bootDineHub();
  const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1280, height: 800 }, lang: 'ur' });
  await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
  await s.page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T1'));
  const seats = s.page.locator('.dn-t--free .dn-t__n');
  await expect(seats.first()).toBeVisible();
  for (const [width, height] of [[1280, 800], [800, 1280], [1000, 528]] as const) {
    await s.page.setViewportSize({ width, height });
    await s.page.waitForTimeout(300);
    const all = await seats.evaluateAll((els) => els.map((el) => ({ text: el.textContent, wide: el.scrollWidth > el.clientWidth + 1, room: parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize) })));
    await s.page.screenshot({ path: test.info().outputPath(`floor-${width}.png`) });
    expect(all.filter((x) => x.wide || x.room < 1.7), `${width} x ${height}`).toEqual([]);
    // Urdu's letters reach far above and below their row: the two words' middles stand well apart (they touched at 28 px)
    const apart = await s.page.locator('.dn-t--free').evaluateAll((tiles) =>
      tiles.map((t) => {
        const [a, b] = ['.dn-t__st', '.dn-t__n'].map((q) => t.querySelector(q)!.getBoundingClientRect());
        return Math.round(b!.top + b!.height / 2 - (a!.top + a!.height / 2));
      }),
    );
    expect(Math.min(...apart), `${width} x ${height}: ${apart.join(', ')}`).toBeGreaterThanOrEqual(36);
    for (const el of await seats.all()) expect(await el.evaluate(rows), `${width} x ${height}`).toBe(1);
  }
  await s.context.close();
});

test('[05 PC-9] the open bill at the desk: a weight and its unit stay on one row beside the name, English and Urdu', async ({ browser, request }) => {
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  const weights = [500, 1_250, 12_250];
  await bilal.command(request, 'SubmitOrder', { order_id: 'PC9', order_type: 'dine_in', open_table: { table_id: tableId('T1'), party_size: 2 }, lines: weights.map((_, i) => ({ order_item_id: `PC9-${i}`, item_id: itemId('Fish (per kg)'), quantity: 1 })) });
  for (const [i, grams] of weights.entries()) await sana.command(request, 'SetLineWeight', { order_item_id: `PC9-${i}`, quantity: grams });
  for (const lang of ['en', 'ur'] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1316, height: 898 }, lang });
    await ui.signInLanded(s.page, PEOPLE.sana.name, PEOPLE.sana.pin); // the landing first, then the hash
    await s.page.evaluate(() => (window.location.hash = '#/bills'));
    await s.page.locator('.dk-row', { hasText: 'T1' }).first().click();
    const q = s.page.locator('.dk-ln .q');
    await expect(q).toHaveCount(3);
    await s.page.screenshot({ path: test.info().outputPath(`bill-${lang}.png`) });
    for (const el of await q.all()) {
      expect(await el.evaluate(rows), `${lang}: ${await el.textContent()}`).toBe(1);
      expect(await el.evaluate((x) => x.getBoundingClientRect().width >= x.scrollWidth - 1)).toBe(true);
    }
    await s.context.close();
  }
});

const WEIGHED = 'Fish (per kg)';
const addDish = async (page: Page, lang: 'en' | 'ur', name: string) => {
  await page.getByPlaceholder(tr(lang, 'menu.search')).fill(name);
  await page.locator(`.mi[aria-label="${name}"]`).first().click();
  const d = page.locator('.dlg[role="dialog"]');
  if (await d.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await d.locator('.btn--primary, .tk-btn--primary').last().click();
  await expect(d).toHaveCount(0);
  await page.getByPlaceholder(tr(lang, 'menu.search')).fill('');
};

test('[02b LF-5] a low tablet (1000 x 528) with "Drinks first?" and "1 order not sent": a dish stays readable, Send stays in view', async ({ browser }) => {
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => (i.item_id === itemId('Raita') ? { ...i, is_ready_item: true } : i)) }) });
  for (const [lang, table] of [['en', 'T1'], ['ur', 'T2']] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1000, height: 528 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, table, floorOf(table));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    const order = s.page.url();
    await addDish(s.page, lang, 'Seekh Kabab ×6');
    await s.page.locator('.cart__foot .duo').getByRole('button', { name: tr(lang, 'cart.hold') }).click();
    await expect(s.page).not.toHaveURL(order);
    await s.page.goto(order);
    const strip = s.page.locator('[data-held-here], [data-unsent]');
    await expect(strip).toBeVisible();
    for (const name of ['Chicken Tikka', 'Raita']) await addDish(s.page, lang, name);
    const ask = s.page.locator('.cart .dn-ask');
    await expect(ask.getByRole('button')).toHaveCount(2);
    await expect(strip).toBeVisible();
    await s.page.waitForTimeout(300);
    await s.page.screenshot({ path: test.info().outputPath(`low-${lang}.png`) });
    const send = s.page.locator('.cart__foot > .btn--primary');
    /** the element's whole box is on the screen and the topmost thing at its middle */
    const reachable = (el: Element) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.top >= 0 && r.bottom <= window.innerHeight + 0.5 && top !== null && (el.contains(top) || top.contains(el));
    };
    expect(await send.evaluate(reachable), `${lang}: Send`).toBe(true);
    const dish = s.page.locator('.cart .ln').first();
    const seen = await dish.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cart = el.closest('.cart')!;
      const [top, bottom] = [cart.getBoundingClientRect().top, cart.querySelector('.cart__foot')!.getBoundingClientRect().top];
      return Math.round(Math.min(r.bottom, bottom) - Math.max(r.top, top) - r.height);
    });
    expect(seen, `${lang}: the first dish is whole above the foot`).toBeGreaterThanOrEqual(-1);
    // the question scrolls inside the panel, both answers can be tapped, and Send has not moved
    for (const b of await ask.getByRole('button').all()) {
      await b.scrollIntoViewIfNeeded();
      expect(await b.evaluate(reachable), `${lang}: ${await b.textContent()}`).toBe(true);
    }
    await s.page.screenshot({ path: test.info().outputPath(`low-${lang}-ask.png`) });
    expect(await send.evaluate(reachable), `${lang}: Send after a scroll`).toBe(true);
    await s.context.close();
  }
});

test('[02b LF-6, LF-7] weights on the waiter\'s tablet: one row in "Sent" and in the table\'s sheet; the card\'s badge says kg beside the name', async ({ browser }) => {
  g = await bootDineHub();
  for (const [lang, table] of [['en', 'T1'], ['ur', 'T2']] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1316, height: 898 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, table, floorOf(table));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    const card = s.page.locator(`.mi[aria-label="${WEIGHED}"]`).first();
    for (const kg of ['0.5', '1.25', '12.25']) {
      await s.page.getByPlaceholder(tr(lang, 'menu.search')).fill(WEIGHED);
      await card.click();
      const d = s.page.locator('.dlg[role="dialog"]');
      await expect(d).toBeVisible();
      await d.locator('[role="radiogroup"] button').first().click(); // "Enter weight now"
      for (const k of kg) await d.locator('.wpad').getByRole('button', { name: k, exact: true }).click();
      await d.locator('.btn--primary, .tk-btn--primary').last().click();
      await expect(d).toHaveCount(0);
    }
    const badge = card.locator('.qty');
    await s.page.screenshot({ path: test.info().outputPath(`badge-${lang}.png`) });
    await expect.soft(badge).toHaveText(`14 ${tr(lang, 'quantity.kg')}`);
    expect.soft(await badge.evaluate(rows), `${lang}: the badge is one row`).toBe(1);
    // the badge lies on no letter of the name
    const over = await card.evaluate((el) => {
      const b = el.querySelector('.qty')!.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(el.querySelector('.mi__name')!);
      return [...words.getClientRects()].some((r) => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom);
    });
    expect.soft(over, `${lang}: the badge covers the name`).toBe(false);
    const inOrder = s.page.locator('.cart .ln .ln__q');
    await expect(inOrder).toHaveCount(3);
    for (const el of await inOrder.all()) expect.soft(await el.evaluate(rows), `${lang} order: ${await el.textContent()}`).toBe(1);
    await s.page.locator('.cart__foot > .btn--primary').click();
    const sent = s.page.locator('.slines .sl .q');
    await expect(sent).toHaveCount(3);
    await s.page.screenshot({ path: test.info().outputPath(`sent-${lang}.png`) });
    for (const el of await sent.all()) expect.soft(await el.evaluate(rows), `${lang} Sent: ${await el.textContent()}`).toBe(1);
    await s.page.locator('.dlg[role="dialog"] .acts .btn--primary').click();
    await ui.openTable(s.page, table, floorOf(table));
    const inSheet = ui.sheet(s.page).locator('.ol .ol__q');
    await expect(inSheet).toHaveCount(3);
    await s.page.screenshot({ path: test.info().outputPath(`sheet-${lang}.png`) });
    for (const el of await inSheet.all()) {
      expect.soft(await el.evaluate(rows), `${lang} sheet: ${await el.textContent()}`).toBe(1);
      expect.soft(await el.evaluate((x) => x.getBoundingClientRect().width >= x.scrollWidth - 1)).toBe(true);
    }
    await s.context.close();
  }
});

test('[02b LF-8] the order with "Drinks first?" at 1280 x 800 and 1000 x 528: a whole dish stands above the foot, Send in view, English and Urdu', async ({ browser }) => {
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => (i.item_id === itemId('Raita') ? { ...i, is_ready_item: true } : i)) }) });
  for (const [lang, table] of [['en', 'T1'], ['ur', 'T2']] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1280, height: 800 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, table, floorOf(table));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    for (const name of ['Chicken Tikka', 'Raita', 'Seekh Kabab ×6', 'Malai Boti']) await addDish(s.page, lang, name);
    await expect(s.page.locator('.cart .dn-ask').getByRole('button')).toHaveCount(2);
    for (const [width, height] of [[1280, 800], [1000, 528], [1280, 800]] as const) {
      await s.page.setViewportSize({ width, height });
      await s.page.waitForTimeout(400);
      await s.page.screenshot({ path: test.info().outputPath(`dish-${lang}-${width}.png`) });
      const at = await s.page.locator('.cart').evaluate((cart) => {
        const box = (q: string) => cart.querySelector(q)!.getBoundingClientRect();
        const list = box('.lines');
        const [top, bottom] = [Math.max(cart.getBoundingClientRect().top, list.top), box('.cart__foot').top];
        const whole = [...cart.querySelectorAll('.ln')].map((l) => l.getBoundingClientRect()).filter((r) => r.top >= top - 1 && r.bottom <= bottom + 1).length;
        return { whole, send: box('.cart__foot > .btn--primary').bottom };
      });
      expect.soft(at.whole, `${lang} ${width} x ${height}: whole dishes in view`).toBeGreaterThanOrEqual(1);
      expect.soft(at.send, `${lang} ${width} x ${height}: Send`).toBeLessThanOrEqual(height + 0.5);
    }
    await s.context.close();
  }
});

test('[02b LF-9] the takeaway menu: a card\'s badge is whole inside its card, on no word and no icon', async ({ browser }) => {
  g = await bootDineHub();
  for (const lang of ['en', 'ur'] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1280, height: 800 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await s.page.evaluate(() => (window.location.hash = '#/takeaway'));
    const card = (name: string) => s.page.locator(`.mi--tk[aria-label="${name}"]`).first();
    const find = (name: string) => s.page.locator('.tk-ksearch input').first().fill(name);
    await find(WEIGHED);
    await card(WEIGHED).click();
    const d = s.page.locator('[role="dialog"]');
    await expect(d).toBeVisible();
    for (const k of '12.25') await d.locator('.tk-keypad').getByRole('button', { name: k, exact: true }).click();
    await d.locator('.tk-btn--primary').last().click();
    await expect(d).toHaveCount(0);
    for (const name of ['Raita', 'Raita']) {
      await find(name);
      await card(name).click();
    }
    for (const [width, height] of [[1280, 800], [800, 1280], [1920, 1080]] as const) {
      await s.page.setViewportSize({ width, height });
      for (const name of [WEIGHED, 'Raita']) {
        await find(name);
        await expect(card(name).locator('.qty')).toBeVisible();
        await s.page.waitForTimeout(200);
        await s.page.screenshot({ path: test.info().outputPath(`tk-${lang}-${width}-${name === 'Raita' ? 'count' : 'kg'}.png`) });
        const bad = await card(name).evaluate((el) => {
          const b = el.querySelector('.qty')!;
          const r = b.getBoundingClientRect();
          const list = el.closest('.items')!;
          const boxes: Array<[string, DOMRect]> = [['card', el.getBoundingClientRect()], ['list', list.getBoundingClientRect()]];
          const words = document.createRange();
          words.selectNodeContents(el.querySelector('.mi__name')!);
          const things: Array<[string, DOMRect]> = [...words.getClientRects()].map((x) => ['name', x] as [string, DOMRect]);
          const icon = el.querySelector('.tk-ph');
          if (icon !== null) things.push(['icon', icon.getBoundingClientRect()]);
          return [
            ...boxes.filter(([, x]) => r.left < x.left || r.right > x.right || r.top < x.top || r.bottom > x.bottom).map(([n]) => `outside the ${n}`),
            ...things.filter(([, x]) => x.width > 1 && r.left < x.right && x.left < r.right && r.top < x.bottom && x.top < r.bottom).map(([n]) => `on the ${n}`),
            ...(list.scrollWidth > list.clientWidth + 1 ? ['a sideways scroll bar'] : []),
          ];
        });
        expect.soft(bad, `${lang} ${width} x ${height} ${name}`).toEqual([]);
      }
    }
    await s.context.close();
  }
});

test('[02b LF-11] a notice on the dine-in order lies beside the panel, never on Send: every size, English and Urdu', async ({ browser }) => {
  g = await bootDineHub();
  for (const [lang, table] of [['en', 'T1'], ['ur', 'T2']] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1920, height: 1080 }, lang });
    await ui.signInLanded(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, table, floorOf(table));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    await addDish(s.page, lang, 'Seekh Kabab ×6');
    // the notice as the page draws it (shell/toast.tsx), with the sign-in summary's words; its place is what is tested
    await s.page.evaluate((words) => {
      const el = document.createElement('div');
      el.className = 'toast toast--warn';
      el.innerHTML = `<div>${words[0]}</div><button type="button" class="tk-btn toast__act">${words[1]}</button>`;
      document.querySelector('.pu.staff')!.append(el);
    }, [tr(lang, 'shell.signin.summary').replace('{parts}', '30'), tr(lang, 'alerts.open_inbox')]);
    for (const [width, height] of [[1920, 1080], [1316, 898], [1280, 800], [1000, 528]] as const) {
      await s.page.setViewportSize({ width, height });
      await s.page.waitForTimeout(300);
      await s.page.screenshot({ path: test.info().outputPath(`notice-${lang}-${width}.png`) });
      const at = await s.page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const n = box('.toast');
        const c = box('.osc > .cart');
        return { over: Math.min(n.right, c.right) - Math.max(n.left, c.left) > 0 && Math.min(n.bottom, c.bottom) - Math.max(n.top, c.top) > 0, seen: n.left >= 0 && n.right <= innerWidth && n.top >= 0 && n.bottom <= innerHeight };
      });
      expect(at, `${lang} ${width} x ${height}`).toEqual({ over: false, seen: true });
    }
    await s.context.close();
  }
});
