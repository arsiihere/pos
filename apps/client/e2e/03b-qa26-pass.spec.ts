import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { Api, dineOrder, paidToken } from './03b-qa23-support';

// QA26 repro / regression (03b v1.0.44), in a browser with real scroll bars (the kiosk's; headless Chromium hides them).
// (1) QA26-2 (MAJOR, the gate): the Pass at 1568 × 711 with 7 cards; a toast and a kitchen banner come and go — the cards'
//     area never changes height, and every card's footer buttons stay where they were and as visible as they were (rows 1
//     and 2 whole). Sampled every 50 ms from before the first one until both are gone.
// (2) QA25-8: no element shows a scroll bar unless it holds more rows than fit — the Pass's "Due Rs … — customer pays at
//     counter" rows, the dock's green "handed to customer · Undo" row, the toast; the KDS cards with an option line
//     ("Medium", "Hot") at 1568 × 711, 1920 × 1080 and 1280 × 800. The KDS Now grid does not move for its own notices.
// (3) QA26-8: "Tidy · n" only when Tidy would move a card: a card that leaves from the end leaves "Tidy".
// Fail-first (run on dfc07568's client): (1) at the first sample with the banner (.pscroll 491 → 431 px, row 2's footers
// cut); (2) at the Pass bars (.pc__slot 48 in 44 on both Due rows) and the KDS bars (.kl__body 146 in 120 at 1920);
// (3) at "Tidy · 1".
// To add a step: one more sample window (`sample` … `stop`) around the event it checks, compared with `before`.

test.describe.configure({ mode: 'default' });
test.setTimeout(300_000);

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the screen sets its own window');
});

let g: DineHub;
let real: Browser | null = null;
test.afterEach(async () => {
  await real?.close();
  real = null;
  await g?.close();
});

const VIEW = { width: 1568, height: 711 };

/** the cards' area and every card's footer buttons: their boxes and how much of each the area shows */
// ⚠️ 03b v1.0.45 KR3-4 / KR3-1 / KR3-3: a card's buttons — the foot has a button only when it can act, Reprint is the
// printer icon in the head, Start / Done are pills on the rows — all measured (was the footer's buttons only)
const footers = (page: Page) =>
  page.evaluate(() => {
    const area = document.querySelector('main.pass .pscroll')!.getBoundingClientRect();
    const r = (b: DOMRect) => ({ x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) });
    const shown = (b: DOMRect) => {
      const h = Math.max(0, Math.min(b.bottom, area.bottom) - Math.max(b.top, area.top));
      return b.height === 0 ? 0 : Math.round((h / b.height) * 100);
    };
    return {
      area: r(area),
      cards: [...document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')].map((c) => ({
        id: c.getAttribute('data-order')!,
        buttons: [...c.querySelectorAll<HTMLElement>('.pc__f button, button.pc__rp, .pl button')].map((b) => ({ ...r(b.getBoundingClientRect()), shown: shown(b.getBoundingClientRect()) })),
      })),
    };
  });

/** samples `footers` every 50 ms in the page, with what the band shows, until `stop` */
async function sample(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __qa26: unknown[]; __qa26t: number };
    w.__qa26 = [];
    const take = () => {
      const area = document.querySelector('main.pass .pscroll')!.getBoundingClientRect();
      const r = (b: DOMRect) => ({ x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) });
      const shown = (b: DOMRect) => {
        const h = Math.max(0, Math.min(b.bottom, area.bottom) - Math.max(b.top, area.top));
        return b.height === 0 ? 0 : Math.round((h / b.height) * 100);
      };
      w.__qa26.push({
        banner: document.querySelectorAll('.abns > .abn').length > 0,
        toast: document.querySelector('.toast') !== null,
        area: r(area),
        cards: [...document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')].map((c) => ({
          id: c.getAttribute('data-order')!,
          buttons: [...c.querySelectorAll<HTMLElement>('.pc__f button, button.pc__rp, .pl button')].map((b) => ({ ...r(b.getBoundingClientRect()), shown: shown(b.getBoundingClientRect()) })),
        })),
      });
    };
    take();
    w.__qa26t = window.setInterval(take, 50);
  });
}
async function stop(page: Page): Promise<Array<Awaited<ReturnType<typeof footers>> & { banner: boolean; toast: boolean }>> {
  return page.evaluate(() => {
    const w = window as unknown as { __qa26: unknown[]; __qa26t: number };
    window.clearInterval(w.__qa26t);
    return w.__qa26 as never;
  });
}

/** what the band shows that meets a card's visible box, a filter tab, Tidy, or (the alert stack) a dock item */
const covered = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect();
    const meet = (a: DOMRect, b: { left: number; top: number; right: number; bottom: number }) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const area = box(document.querySelector('main.pass .pscroll')!);
    const floats = ['.abns', '.toast', '.staff__warn'].map((s) => document.querySelector(s)).filter((e): e is Element => e !== null && e.childElementCount + (e.textContent ?? '').trim().length > 0);
    const out: string[] = [];
    // ⚠️ 03b v1.0.45 KR3-11: the dock's items sit in the band's end lane, the toast (and the shell's warning row) over them
    // while it lasts, as over the warning row (KQ26-2); the alert stack never meets them. KR3-12: Tidy is in the strip.
    for (const c of document.querySelectorAll('.pcards > .pslot > article.pc, .pdock__items > *, [data-tidy], .pfilter button')) {
      const b = box(c);
      const inArea = c.matches('article.pc') ? { left: Math.max(b.left, area.left), top: Math.max(b.top, area.top), right: Math.min(b.right, area.right), bottom: Math.min(b.bottom, area.bottom) } : b;
      if (inArea.bottom <= inArea.top) continue;
      const dockItem = c.parentElement?.matches('.pdock__items') === true;
      for (const f of floats) {
        if (dockItem && !f.matches('.abns')) continue;
        if (meet(box(f), inArea)) out.push(`${f.className.split(' ')[0]} over ${c.getAttribute('data-order') ?? c.className}`);
      }
    }
    return out;
  });

/**
 * ⚠️ QA25-8: every element that DRAWS a scroll bar (its bar takes room: real bars) while it scrolls, unless it holds more
 * rows than fit — the cards' area (more cards than slots), a card's lines area with 2 or more lines, a KDS card's body
 * with 2 or more items, a slot / dock with 2 or more rows. Everything else (a single Due row, a single dock row, a KDS card
 * with one item and its option, the toast, the band) is a stray bar with mini arrows.
 */
const strayBars = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => {
        const cs = getComputedStyle(el);
        const gutter = el.offsetWidth - el.clientWidth - (parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth));
        const scrolls = el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;
        if (!(gutter > 0 && scrolls && el.getBoundingClientRect().height > 0)) return false;
        const rows = [...el.children].filter((c) => c.getBoundingClientRect().height > 0).length;
        if (el.matches('.pscroll')) return false;
        if (el.matches('.pc__ls')) return el.querySelectorAll('.pl').length < 2;
        if (el.matches('.kl__body')) return el.querySelectorAll('.kl__it').length < 2;
        if (el.matches('.pc__slot, .pdock__items, .kl__slot')) return rows < 2;
        return true;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`),
  );

test('[03b v1.0.44 KQ26-2] QA26-2 gate: a toast and a kitchen banner come and go on the Pass (7 cards, 1568 × 711): the cards\' area never resizes, every card\'s footer buttons stay visible and in place', async ({ request }) => {
  real = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  g = await bootDineHub();
  // 03a EF-2: the not-started tick, as boot registers it (the test hub registers only the fires ticks)
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick);
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // the Handi filled by a paid takeaway first (its card is the 7th), so no dine-in line fires by itself
  await paidToken(request, sana, ['Chicken Handi', 'Chicken Handi', 'Chicken Handi', 'Chicken Handi']);
  const orders: Array<{ order_id: string; ids: string[] }> = [];
  for (const t of ['T2', 'T3', 'T4', 'T5', 'T6', 'T7']) orders.push(await dineOrder(request, bilal, t, ['Chicken Handi']));

  const s = await ui.screenOn(real, g.baseURL, g.pass, { viewport: VIEW });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(page.locator('article.pc')).toHaveCount(7, { timeout: 20_000 });
  await page.waitForTimeout(1_000);
  const before = await footers(page);
  expect(before.cards.length).toBe(7);
  // rows 1 and 2 (the first 6 slots) whole, footers included; the 7th card is in row 3 (the area scrolls to it)
  for (const c of before.cards.slice(0, 6)) {
    expect(c.buttons.length, `${c.id} has buttons`).toBeGreaterThan(0);
    for (const b of c.buttons) expect(b.shown, `${c.id}: footer button whole before anything shows`).toBe(100);
  }
  expect(await strayBars(page)).toEqual([]);

  await sample(page);
  // a toast (Reprint on the token's card, in row 3: clicked without scrolling the area, so every box measured stays put),
  // then a kitchen banner (nobody starts the Handi for minutes)
  await page.locator('.pcards > .pslot > article.pc .pc__rp').first().dispatchEvent('click');
  await expect(page.locator('.toast')).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 30 && (await page.locator('.abns > .abn').count()) === 0; i += 1) {
    g.minutes(1);
    await page.waitForTimeout(400);
  }
  await expect(page.locator('.abns > .abn').first()).toBeVisible({ timeout: 10_000 });
  expect(await covered(page), 'QA26-2: no banner or toast over a card, a tab, the dock or Tidy').toEqual([]);
  expect(await strayBars(page), 'QA25-8: no stray bar in the band').toEqual([]);
  // both go (the toast after its time, the banner after its own)
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('.abns > .abn')).toHaveCount(0, { timeout: 30_000 });
  await page.waitForTimeout(300);
  const samples = await stop(page);

  expect(samples.some((x) => x.toast), 'a sample with the toast').toBe(true);
  expect(samples.some((x) => x.banner), 'a sample with the banner').toBe(true);
  const at = (x: (typeof samples)[number]) => `${x.banner ? 'banner' : ''}${x.toast ? ' toast' : ''}`;
  for (const x of samples) {
    expect(x.area, `QA26-2: the cards' area never resizes (${at(x)})`).toEqual(before.area);
    for (const c of before.cards) {
      const now = x.cards.find((y) => y.id === c.id);
      expect(now?.buttons, `QA26-2: ${c.id}'s footer buttons in place and as visible (${at(x)})`).toEqual(c.buttons);
    }
  }

  // QA26-8: T7, the last card, leaves (removed by its waiter: never fired, the Handi is full) — a gap after the last card
  // moves nothing: ⚠️ 03b v1.0.45 KR3-12 no Tidy at all (was "Tidy", off, in the dock); with a gap, "Tidy · n" in the strip
  // (on the Dine-in chip: the paid token sorts after the tables on All)
  await page.getByRole('button', { name: /^Dine-in/ }).click();
  await expect(page.locator('article.pc')).toHaveCount(6, { timeout: 10_000 });
  const tidy = page.locator('.pstrip--r3 [data-tidy]');
  await expect(tidy).toHaveCount(0);
  const t7 = orders.at(-1)!;
  expect(await page.locator('.pcards > *').last().locator('article.pc').getAttribute('data-order'), 'T7 is the last card').toBe(t7.order_id); // ⚠️ v1.0.46 KR3-16: in its place (.pslot)
  const map = await bilal.query<{ floors: Array<{ zones: Array<{ tables: Array<{ name: string; seating_id: string | null }> }> }> }>(request, 'table-map');
  const seating_id = map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === 'T7')!.seating_id!;
  await bilal.command(request, 'RemoveItems', { order_id: t7.order_id, seating_id, lines: [{ order_item_id: t7.ids[0]! }] });
  await expect(page.locator(`article.pc[data-order="${t7.order_id}"]`)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(tidy, 'QA26-8: nothing would move').toHaveCount(0);
  // the card before it leaves too: still nothing would move
  const t6 = orders.at(-2)!;
  const seat6 = map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === 'T6')!.seating_id!;
  await bilal.command(request, 'RemoveItems', { order_id: t6.order_id, seating_id: seat6, lines: [{ order_item_id: t6.ids[0]! }] });
  await expect(page.locator(`article.pc[data-order="${t6.order_id}"]`)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(tidy, 'QA26-8: nothing would move').toHaveCount(0);
  // a card in the middle leaves: the cards after it would move up — now Tidy counts them
  const t3 = orders[1]!;
  const seat3 = map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === 'T3')!.seating_id!;
  await bilal.command(request, 'RemoveItems', { order_id: t3.order_id, seating_id: seat3, lines: [{ order_item_id: t3.ids[0]! }] });
  await expect(page.locator(`article.pc[data-order="${t3.order_id}"]`)).toHaveCount(0, { timeout: 10_000 });
  await expect(tidy).toHaveText(/^Tidy · [1-9]/, { timeout: 5_000 });
  await expect(tidy).toBeEnabled();
});

test('[03b v1.0.44 KQ26-8b, KQ26-8, KQ26-2] QA25-8: no scroll bar where nothing overflows (Pass Due rows, the dock\'s handed row, the toast; KDS cards with an option line) at 1568 × 711 with real bars; QA26-8: no "Tidy · n" when nothing would move; the KDS grid stays for its notices', async ({ request }) => {
  real = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // two pay-later tokens (their Due rows), a paid token of counter Kheer (handed to the customer from the Pass), and the
  // Karahi lines with an option line: T5 Medium, T6 Hot + a Mutton Karahi (no option)
  for (let i = 0; i < 2; i += 1) await sana.command(request, 'SubmitOrder', { order_id: `QA26-PL${i}`, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `QA26-PL${i}-0`, item_id: itemId('Chicken Tikka'), quantity: 1 }] });
  const kheer = await paidToken(request, sana, ['Kheer']);
  const opt = (id: string) => [{ option_id: id, quantity: 1 }];
  await bilal.command(request, 'SubmitOrder', { order_id: 'QA26-T5', order_type: 'dine_in', open_table: { table_id: tableId('T5'), party_size: 2 }, lines: [{ order_item_id: 'QA26-T5-0', item_id: itemId('Chicken Karahi — Half'), quantity: 1, options: opt('GM_SPICE_MEDIUM') }] });
  await bilal.command(request, 'SubmitOrder', {
    order_id: 'QA26-T6',
    order_type: 'dine_in',
    open_table: { table_id: tableId('T6'), party_size: 2 },
    lines: [
      { order_item_id: 'QA26-T6-0', item_id: itemId('Chicken Karahi — Half'), quantity: 1, options: opt('GM_SPICE_HOT') },
      { order_item_id: 'QA26-T6-1', item_id: itemId('Mutton Karahi — Half'), quantity: 1 },
    ],
  });
  g.minutes(1);

  // ---- the Pass
  const s = await ui.screenOn(real, g.baseURL, g.pass, { viewport: VIEW });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(page.locator('article.pc')).toHaveCount(5, { timeout: 20_000 });
  await expect(page.locator('[data-due]')).toHaveCount(2, { timeout: 10_000 }); // ⚠️ 03b v1.0.45 KR3-4: the Due panel at the foot (was the Due row in the strip)
  await page.waitForTimeout(800);
  expect(await strayBars(page), 'QA25-8: the Due rows').toEqual([]);

  // the Kheer token: done, bag ready, handed to the customer → the dock's green "handed to customer · Undo" row
  const card = page.locator(`article.pc[data-order="${kheer.order_id}"]`);
  // ⚠️ 03b v1.0.48 KQ28-6 (was: a counter line is done at fire, straight to Bag ready): the Pass person taps Ready first
  await card.locator('.pl', { hasText: 'Kheer' }).getByRole('button', { name: 'Ready', exact: true }).click({ timeout: 10_000 });
  await expect(card.locator('.pc__f .btn--ready')).toBeEnabled({ timeout: 10_000 });
  await card.locator('.pc__f .btn--ready').click({ timeout: 10_000 });
  await expect(card.locator('.pc__f .btn--customer')).toBeEnabled({ timeout: 10_000 });
  await card.locator('.pc__f .btn--customer').click({ timeout: 10_000 });
  await expect(page.locator('.pdock .pass-undo')).toBeVisible({ timeout: 10_000 });
  // and a toast in the band
  await page.locator('.pcards > .pslot > article.pc .pc__rp').first().click({ timeout: 10_000 });
  await expect(page.locator('.toast')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  expect(await strayBars(page), 'QA25-8: the dock\'s handed row and the toast').toEqual([]);


  // ---- the KDS (Karahi): the cards with an option line, at three screen sizes
  for (const vp of [VIEW, { width: 1920, height: 1080 }, { width: 1280, height: 800 }]) {
    const k = await ui.screenOn(real, g.baseURL, g.kds.karahi, { path: '/kds/', viewport: vp });
    const kp = k.page;
    await expect(kp.locator('.kcards > article.kl')).toHaveCount(3, { timeout: 20_000 });
    await expect(kp.locator('.kl__opts')).toHaveCount(2);
    await kp.waitForTimeout(800);
    expect(await strayBars(kp), `QA25-8: KDS ${vp.width} × ${vp.height}`).toEqual([]);
    // the option line is on the card, not under a scroll
    for (const o of await kp.locator('.kl__opts').all()) {
      const inBody = await o.evaluate((el) => {
        const b = el.closest('.kl__body')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.top >= b.top && r.bottom <= b.bottom + 0.5;
      });
      expect(inBody, `QA25-8: "${await o.textContent()}" whole at ${vp.width}`).toBe(true);
    }
    if (vp.width === 1920) {
      // the KDS Now grid does not move for its own notices (Give me more's load notice in the Next column)
      const grid = () => kp.evaluate(() => [...document.querySelectorAll('.kcards, .kcards > article.kl .kl__acts .btn')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)].join(','); }));
      const was = await grid();
      await kp.getByRole('button', { name: /Give me more/ }).click();
      for (let i = 0; i < 10; i += 1) {
        expect(await grid(), 'QA26-2: the KDS grid stays').toEqual(was);
        await kp.waitForTimeout(150);
      }
    }
    await k.context.close();
  }

});
