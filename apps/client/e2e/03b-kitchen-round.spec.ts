import { expect, test } from '@playwright/test';
import { bootDineHub, floorOf, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { Api, dineOrder } from './03b-qa23-support';

// The kitchen round (03b v1.0.55), in the built client on a fresh dine hub; the kiosk project, each step at its own sizes.
// KR4-4, KR4-13 (QA KR-1): an order that comes while the Pass is open: "Press Start" and one row per dish, with no reload.
// KR4-7: the Pass turned upright and back keeps every card in column 1; Tidy shows and one tap spreads them.
// KR4-11: "Made again" on the waiter's sheet is whole beside the stage chip.
// KR4-8: a filter tapped while the Pass is scrolled down shows its first cards.
// KR4-12: the waiter's message after a hand-over is whole, in at most two lines, English and Urdu.
// To add a step: a new test with its own bootDineHub().
test.setTimeout(180_000);
test.beforeEach(() => test.skip(test.info().project.name !== 'kiosk', 'sets its own sizes'));

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

const TABLES = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
const LAND = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];
const TALL = { width: 800, height: 1280 };

test('[03b v1.0.55 KR4-4, KR4-13 · QA KR-1] an open Pass, no reload: Press Start after 2 minutes; a dish half cooking, half waiting is one row', async ({ browser, request }) => {
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: LAND[0]! });
  try {
    const page = s.page;
    await ui.signInLanded(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
    await expect(page.locator('.empty--pass')).toBeVisible({ timeout: 20_000 });
    const o = await dineOrder(request, bilal, 'T1', ['Chicken Karahi — Half']);
    const many = 'KR1-MANY';
    await bilal.command(request, 'SubmitOrder', { order_id: many, order_type: 'dine_in', open_table: { table_id: tableId('T2'), party_size: 2 }, lines: [{ order_item_id: `${many}-0`, item_id: itemId('Malai Boti'), quantity: 8 }] });
    const rows = page.locator(`article.pc[data-order="${many}"] .pl`);
    // the grill has 6 places: 6 come, 2 wait
    await expect.poll(() => Object.values(g.state().lines).filter((l) => l.order_id === many && l.fired_at !== null).length, { timeout: 15_000 }).toBe(6);
    const start = rows.locator('.btn--start').first();
    await start.click();
    await expect(rows, 'KR4-13: one row').toHaveCount(1, { timeout: 15_000 });
    await expect(rows.first()).toContainText('6 cooking, 2 waiting');
    await expect(page.locator(`[data-id="${o.ids[0]!}"]`)).not.toContainText('Press Start');
    // both clocks go on by 3 minutes: a reload would bring the fire time by the catch-up and hide the fault
    await page.evaluate((ms) => { const real = performance.now.bind(performance); performance.now = () => real() + ms; }, 3 * 60_000);
    g.minutes(3);
    await expect(page.locator(`[data-id="${o.ids[0]!}"]`), 'KR4-4').toContainText('Press Start', { timeout: 15_000 });
  } finally {
    await s.context.close();
  }
});

for (const vp of LAND)
  test(`[03b v1.0.55 KR4-7] ${vp.width}: upright and back, no card moves by itself, Tidy shows and one tap spreads them`, async ({ browser, request }) => {
    g = await bootDineHub();
    const bilal = new Api(g, 'bilal', g.tablet1);
    for (const t of TABLES.slice(0, 8)) await dineOrder(request, bilal, t, ['Chicken Karahi — Half', 'Raita']);
    g.minutes(1);
    const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp });
    try {
      const page = s.page;
      await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
      const cards = page.locator('.pslot[data-slot-key]');
      await expect(cards).toHaveCount(8, { timeout: 20_000 });
      const cols = () => cards.evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset['col'])));
      const tidy = page.locator('[data-tidy]');
      await expect.poll(async () => new Set(await cols()).size).toBe(4);
      await expect(tidy, 'nothing to tidy').toHaveCount(0);

      await page.setViewportSize(TALL);
      await expect.poll(async () => new Set(await cols()).size).toBe(1);
      await expect(tidy, 'upright: one column is all there is').toHaveCount(0);

      await page.setViewportSize(vp);
      await expect(page.locator('.pcards')).toHaveAttribute('data-cols', '4');
      await expect(tidy, 'the cards stand in one column of four').toBeVisible();
      expect(await cols(), 'no card moved by itself').toEqual(Array(8).fill(0));
      await page.screenshot({ path: test.info().outputPath(`back-${vp.width}.png`) });
      // QA KR-2: the cook is scrolled down to the last cards when they tap Tidy — the cards are in sight after it
      const list = page.locator('.pscroll');
      await list.evaluate((e) => (e.scrollTop = e.scrollHeight));
      expect(await list.evaluate((e) => e.scrollTop), 'scrolled down').toBeGreaterThan(100);
      await tidy.click();
      await expect.poll(async () => new Set(await cols()).size, { message: 'one tap spreads them' }).toBe(4);
      await expect(tidy).toHaveCount(0);
      await expect(cards.first(), 'KR-2: the first card is on the screen').toBeInViewport({ ratio: 0.9 });
      await page.screenshot({ path: test.info().outputPath(`tidy-${vp.width}.png`) });
    } finally {
      await s.context.close();
    }
  });

for (const vp of [...LAND, TALL])
  test(`[03b v1.0.55 KR4-8] ${vp.width}: a filter tapped while scrolled down shows its first cards`, async ({ browser, request }) => {
    g = await bootDineHub();
    const bilal = new Api(g, 'bilal', g.tablet1);
    for (const t of TABLES) await dineOrder(request, bilal, t, ['Chicken Karahi — Half', 'Mutton Karahi — Half', 'Kheer', 'Raita']);
    g.minutes(1);
    const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp });
    try {
      const page = s.page;
      await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
      await expect.poll(() => page.locator('.pslot[data-slot-key]').count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(12);
      const list = page.locator('.pscroll');
      for (const f of ['dine_in', 'all']) {
        await list.evaluate((e) => (e.scrollTop = e.scrollHeight));
        expect(await list.evaluate((e) => e.scrollTop), 'scrolled down').toBeGreaterThan(100);
        await page.locator(`[data-filter="${f}"]`).first().click();
        await expect(page.locator(`[data-filter="${f}"]`).first()).toHaveAttribute('aria-pressed', 'true');
        await page.waitForTimeout(600);
        const seen = await list.evaluate((e) => {
          const box = e.getBoundingClientRect();
          const first = [...e.querySelectorAll<HTMLElement>('.pslot[data-slot-key]')].map((c) => c.getBoundingClientRect()).sort((a, b) => a.top - b.top)[0]!;
          return { top: e.scrollTop, whole: first.top >= box.top - 1 && first.top < box.top + 40 };
        });
        expect(seen, f).toEqual({ top: 0, whole: true });
      }
    } finally {
      await s.context.close();
    }
  });

for (const lang of ['en', 'ur'] as const)
  for (const vp of [...LAND, TALL])
    test(`[03b v1.0.55 KR4-12] ${lang} ${vp.width}: the waiter's message after a hand-over is whole`, async ({ browser, request }) => {
      g = await bootDineHub();
      const o = await dineOrder(request, new Api(g, 'bilal', g.tablet1), 'T10', ['Kheer']);
      g.minutes(1);
      const pass = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 } });
      const waiter = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: vp, lang });
      try {
        await ui.signIn(pass.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
        await pass.page.locator(`[data-id="${o.ids[0]!}"]`).getByRole('button', { name: 'Ready' }).click();
        await ui.signInLanded(waiter.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
        await waiter.page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T10'));
        await expect(waiter.page.locator('main').first()).toBeVisible();
        await ui.passHandOver(pass.page, 'T10', 'Bilal');
        const title = waiter.page.locator('.abn .ac__title b', { hasText: lang === 'en' ? 'Food handed to you' : 'کھانا آپ کے حوالے' });
        await expect(title).toBeVisible({ timeout: 20_000 });
        const at = await title.evaluate((b) => {
          const card = b.closest('.abn')!.getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(b);
          // a word's box cut to its line: the Nastaliq font's own box is taller than the line, with nothing drawn there
          const line = parseFloat(getComputedStyle(b).lineHeight);
          const rects = [...words.getClientRects()].map((r) => {
            const spare = Math.max(0, r.height - line) / 2;
            return { left: r.left, right: r.right, top: r.top + spare, bottom: r.bottom - spare };
          });
          const lines = new Set(rects.map((r) => Math.round(r.top / 12))).size;
          let cut = false;
          for (let e: HTMLElement | null = b as HTMLElement; e !== null && !e.classList.contains('abns'); e = e.parentElement) {
            const c = getComputedStyle(e);
            if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
            const box = e.getBoundingClientRect();
            if (rects.some((r) => r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1)) cut = true;
          }
          return { text: b.textContent, cut, lines, inside: rects.every((r) => r.bottom <= card.bottom + 1 && r.right <= card.right + 1 && r.left >= card.left - 1) };
        });
        await waiter.page.locator('.abn').first().screenshot({ path: test.info().outputPath(`handed-${lang}-${vp.width}.png`) });
        expect(at.text).toContain('T10');
        expect({ cut: at.cut, inside: at.inside }).toEqual({ cut: false, inside: true });
        expect(at.lines).toBeLessThanOrEqual(2);
      } finally {
        await pass.context.close();
        await waiter.context.close();
      }
    });

for (const lang of ['en', 'ur'] as const)
  for (const vp of [...LAND, TALL])
    test(`[03b v1.0.55 KR4-11 · QA KR-3] ${lang} ${vp.width}: made again on the waiter's sheet, nothing under the stage chip`, async ({ browser, request }) => {
      g = await bootDineHub();
      const bilal = new Api(g, 'bilal', g.tablet1);
      const pass = new Api(g, 'kashif', g.pass);
      const o = await dineOrder(request, bilal, 'T1', ['Chicken Karahi — Half']);
      const id = o.ids[0]!;
      await expect.poll(() => g.state().lines[id]!.fired_at !== null, { timeout: 15_000 }).toBe(true);
      await pass.command(request, 'StartItem', { order_item_id: id });
      await pass.command(request, 'DoneItem', { order_item_id: id, confirm: true });
      await bilal.command(request, 'MarkServed', { lines: [{ order_id: o.order_id, order_item_ids: [id] }] });
      await bilal.command(request, 'ReturnToKitchen', { order_item_id: id, return_order_item_id: `${id}-R`, mode: 'remake' });
      g.minutes(12);
      const w = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: vp, lang });
      try {
        await ui.signInLanded(w.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
        await ui.openTable(w.page, 'T1', floorOf('T1'));
        const mark = ui.sheet(w.page).locator('[data-made-again]').first();
        await expect(mark).toContainText('12', { timeout: 15_000 });
        const look = await mark.evaluate((m) => {
          const words = document.createRange();
          words.selectNodeContents(m);
          const chip = m.closest('.ol')!.querySelector('.stg')!.getBoundingClientRect();
          const box = m.getBoundingClientRect();
          const rects = [...words.getClientRects()];
          return { underChip: rects.some((r) => r.left < chip.right && r.right > chip.left && r.top < chip.bottom && r.bottom > chip.top), outside: rects.some((r) => r.left < box.left - 1 || r.right > box.right + 1) };
        });
        await w.page.screenshot({ path: test.info().outputPath(`again-${lang}-${vp.width}.png`) });
        expect(look).toEqual({ underChip: false, outside: false });
      } finally {
        await w.context.close();
      }
    });

for (const lang of ['en', 'ur'] as const)
  test(`[03b v1.0.55 KR4-7 · QA KR-10] ${lang}: Start on a waiting dish whose name wraps beside its time: nothing under it moves`, async ({ browser, request }) => {
    g = await bootDineHub();
    const bilal = new Api(g, 'bilal', g.tablet1);
    for (const t of TABLES.slice(0, 8)) await dineOrder(request, bilal, t, ['Chicken Karahi — Half', 'Seekh Kabab ×6', 'Roghni Naan']);
    const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: LAND[0]!, lang });
    try {
      const page = s.page;
      await ui.signInLanded(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
      await expect.poll(() => page.locator('.pslot[data-slot-key]').count(), { timeout: 20_000 }).toBe(8);
      await page.waitForTimeout(1_200);
      // the first card's waiting dish with the tallest name that has a row under it
      const id = await page.evaluate(() => {
        const rows = [...document.querySelectorAll<HTMLElement>('article.pc .pl[data-id]')].filter((r) => r.querySelector('.pl__mk[data-mark="next_round"]') !== null && r.querySelector('.btn--start') !== null && r.nextElementSibling !== null);
        return rows.sort((a, b) => b.querySelector<HTMLElement>('.pl__t')!.offsetHeight - a.querySelector<HTMLElement>('.pl__t')!.offsetHeight)[0]?.dataset['id'] ?? null;
      });
      expect(id, 'a waiting dish with its time').not.toBeNull();
      const places = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.pslot[data-slot-key], article.pc .pl[data-id]')].map((e) => `${e.dataset['slotKey'] ?? e.dataset['id']} ${Math.round(e.getBoundingClientRect().top)} ${Math.round(e.getBoundingClientRect().height)}`));
      const row = page.locator(`.pl[data-id="${id}"]`);
      expect(await row.locator('.pl__t').evaluate((e) => (e as HTMLElement).offsetHeight), 'its name wraps').toBeGreaterThan(34);
      const before = await places();
      await page.screenshot({ path: test.info().outputPath(`start-before-${lang}.png`) });
      await row.locator('.btn--start').click();
      await page.getByRole('button', { name: lang === 'en' ? 'Start now' : 'ابھی شروع کریں' }).click();
      await expect(row, 'started').toHaveAttribute('data-end', 'done', { timeout: 10_000 });
      await expect(row.locator('.pl__mk[data-mark="next_round"]')).toHaveCount(0);
      await page.waitForTimeout(2_500); // a height change waits for the finger's guard
      await page.screenshot({ path: test.info().outputPath(`start-after-${lang}.png`) });
      expect(await places()).toEqual(before);
    } finally {
      await s.context.close();
    }
  });
