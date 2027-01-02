import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { passBoxes, passPlaces } from './helpers/pass-layout';
import { Api, dineOrder, paidToken } from './03b-qa23-support';

// QA25 repro / regression (03b v1.0.43): the Pass at 1280 × 800.
// (1) QA25-1: a card leaves (its slot stays empty until Tidy); the inbox, an alert's Answer back to the Pass, and a reload:
//     every card is where it was, the gap too.
// (2) QA25-2 / QA25-8: no element of the Pass shows a scroll bar unless its content is taller than its box, and a scroll
//     bar that appears never moves a card sideways (a browser with real scroll bars: the kiosk's).
// (3) QA25-7: Done on a line not started (not fired yet) opens "Not started yet · Start and mark done / Cancel", never
//     "Start now?"; Start and mark done marks it done.
// (4) QA25-4: an alert banner and a toast sit in their own strip: no card's visible box meets them; the card height stays.
// Fail-first (run on d010ff7a's client): (1) fails at "inbox → back" (5 cards: the filter back on All, the map gone);
// (2) at the bar check (every card 408 → 403 px, the right column 10 px left); (3) at the dialog ("Due … · Start now?");
// (4) at the banner check (the stack over Token 1's lines and T5's Reprint).
// To add a step: one more `expect(await boxes(page)).toEqual(before)` after the navigation it checks.

test.describe.configure({ mode: 'default' });
test.setTimeout(240_000);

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

/** every slot of the grid, in order: a card's order id or "gap", with its drawn box (⚠️ v1.0.46 KR3-16: layout (c)) */
const boxes = (page: Page) => passBoxes(page);

/**
 * QA25-8: elements of the Pass that draw a scroll bar (arrows) without content to scroll: `overflow: scroll`, or `auto` with
 * content taller than the box by a few px only (a box sized for its content — a slot, a chip row — cut by rounding).
 */
const idleBars = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main.pass *, .pu .abns *, .pu .toast')]
      .filter((el) => {
        const cs = getComputedStyle(el);
        if (cs.overflowY === 'scroll' || cs.overflowX === 'scroll') return el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth;
        const auto = (v: string) => v === 'auto' || v === 'overlay';
        const overY = el.scrollHeight - el.clientHeight;
        const overX = el.scrollWidth - el.clientWidth;
        return (auto(cs.overflowY) && overY > 0 && overY <= 4) || (auto(cs.overflowX) && overX > 0 && overX <= 4);
      })
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`),
  );

test('[03b v1.0.43 KQ25-1, KQ25-2, KQ25-8] the Pass slot map survives the inbox, an Answer and a reload; no idle scroll bar; no sideways shift', async ({ request }) => {
  // the kiosk's and the tablet's real scroll bars: headless Chromium hides them by default (`--hide-scrollbars`), and a
  // hidden bar takes no room — QA25-2 (a sideways shift) and QA25-8 (arrows on a box that does not scroll) never show there
  real = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const browser = real;
  g = await bootDineHub();
  // 03a EF-2: the not-started tick, as boot registers it (the test hub registers only the fires ticks)
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick);
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  // the Handi filled by a paid takeaway first, so no dine-in line fires by itself (each stays removable: never printed)
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  await paidToken(request, sana, ['Chicken Handi', 'Chicken Handi', 'Chicken Handi', 'Chicken Handi']);
  const tables = ['T2', 'T3', 'T4', 'T5', 'T6'];
  const orders: Array<{ order_id: string; ids: string[] }> = [];
  for (const t of tables) orders.push(await dineOrder(request, bilal, t, ['Chicken Handi']));

  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 } });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await page.getByRole('button', { name: /^Dine-in/ }).click();
  await expect(page.locator('article.pc')).toHaveCount(5, { timeout: 20_000 });
  await page.waitForTimeout(1_000);

  // T3 removed by its waiter: its card leaves, its slot stays empty (KQ24-9) — the map is now not the true order
  const map = await bilal.query<{ floors: Array<{ zones: Array<{ tables: Array<{ name: string; seating_id: string | null }> }> }> }>(request, 'table-map');
  const seating_id = map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === 'T3')!.seating_id!;
  await bilal.command(request, 'RemoveItems', { order_id: orders[1]!.order_id, seating_id, lines: [{ order_item_id: orders[1]!.ids[0]! }] });
  await expect(page.locator(`article.pc[data-order="${orders[1]!.order_id}"]`)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(1);
  const before = await boxes(page);
  expect(before.map((b) => b.id)).toEqual([orders[0]!.order_id, 'gap', ...orders.slice(2).map((o) => o.order_id)]);
  expect(await idleBars(page), 'QA25-8: no scroll bar on a box that does not overflow').toEqual([]);

  // ⚠️ 03b v1.0.55 KR4-7: a waiting row's time leaves (its name then fits one line): no card moves
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet(); // the page's own policy allows no <style>
    sheet.replaceSync('body.no-times .pl__mk[data-mark="next_round"] { display: none !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  await expect(page.locator('article.pc .pl__mk[data-mark="next_round"]').first()).toBeVisible();
  await page.evaluate(() => document.body.classList.add('no-times'));
  await page.waitForTimeout(1_200);
  expect(await boxes(page), 'KR4-7: the time leaves its row, every card where it was').toEqual(before);
  await page.evaluate(() => document.body.classList.remove('no-times'));
  await page.waitForTimeout(1_200);
  expect(await boxes(page)).toEqual(before);

  // (1) the inbox, then back to the Pass (the way QA25 went: the shell's Inbox, then an alert's Answer / the Pass tab)
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  await expect(page.locator('main.pass')).toHaveCount(0);
  await page.evaluate(() => (window.location.hash = '#/pass'));
  await expect(page.locator('article.pc')).toHaveCount(4, { timeout: 10_000 });
  expect(await boxes(page), 'QA25-1: inbox → back, every card where it was').toEqual(before);
  // an Answer lands on #/pass?focus=order:… (01d §3.13.5): the same screen, the same slots
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  await expect(page.locator('main.pass')).toHaveCount(0);
  await page.evaluate((id) => (window.location.hash = `#/pass?focus=order:${id}`), orders[2]!.order_id);
  await expect(page.locator('article.pc')).toHaveCount(4, { timeout: 10_000 });
  expect(await boxes(page), 'QA25-1: Answer → the Pass, every card where it was').toEqual(before);
  // the filter is kept too (the slot map's scope): Dine-in still pressed
  await expect(page.getByRole('button', { name: /^Dine-in/ })).toHaveAttribute('aria-pressed', 'true');

  // a reload (the tablet restarted the page): this device's map, read back
  await page.reload();
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(page.locator('article.pc')).toHaveCount(4, { timeout: 20_000 });
  await page.waitForTimeout(500);
  expect(await boxes(page), 'QA25-1: a reload, every card where it was').toEqual(before);

  // (2) QA25-2: a scroll bar appears on the grid (more cards than fit): no card moves sideways
  // ⚠️ 03b v1.0.46 KR3-16: cards are as tall as their dishes, so 3 one-dish cards no longer fill the screen — orders of 5
  // dishes (one column each) are added until the page scrolls (at most T7–T12)
  const more: Array<{ order_id: string; ids: string[] }> = [];
  const overflows = () =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('main.pass .pscroll')!;
      return el.scrollHeight > el.clientHeight;
    });
  for (const t of ['T7', 'T8', 'T9', 'T10', 'T11', 'T12']) {
    more.push(await dineOrder(request, bilal, t, ['Chicken Handi', 'Daal Mash', 'Daal Mash', 'Daal Mash', 'Daal Mash']));
    await expect(page.locator('article.pc')).toHaveCount(4 + more.length, { timeout: 10_000 });
    await page.waitForTimeout(300);
    if (await overflows()) break;
  }
  expect(await overflows(), 'the grid now overflows').toBe(true);
  const after = await boxes(page);
  // the new cards fill the gap first, then go after the last slot (KQ24-9); every card already there keeps its box
  const kept = (xs: typeof before) => xs.filter((b) => b.id !== 'gap' && before.some((y) => y.id === b.id));
  expect(kept(after), 'QA25-2: no sideways shift when the bar appears').toEqual(kept(before));
  expect(await idleBars(page)).toEqual([]);

  // (3) QA25-7: T7's Handi — not started, not fired yet (the Handi is full). ⚠️ 03b v1.0.46 KR3-22 (one pill at a time, every station): a waiting row offers
  // Start only (no Done, so no "Not started yet" ask from the row: KQ25-7's ask stays for a Done the hub answers "not
  // started", unit-tested in actions/screenless.test.tsx); its Start asks "Due … · Start now?", then Done marks it done
  const t7 = page.locator(`.pl[data-id="${more[0]!.ids[0]!}"]`);
  await t7.scrollIntoViewIfNeeded();
  await expect(t7.locator('.btn--done')).toHaveCount(0);
  await t7.locator('.btn--start').click();
  const dlg = page.locator('.dlg.pass-confirm');
  await expect(dlg).toBeVisible({ timeout: 8_000 });
  await expect(dlg).toContainText('Start now?');
  await expect(dlg.locator('h2')).not.toHaveText('Not started yet');
  await dlg.locator('[data-confirm="ok"]').click();
  await expect(dlg).toHaveCount(0);
  await expect(t7).toHaveAttribute('data-state', 'flame', { timeout: 10_000 });
  await t7.locator('.btn--done').click();
  // its ticket has not printed (the test hub's printer does not answer): "Not printed yet · Mark done anyway?" (KQ17-2)
  if (await dlg.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) {
    await expect(dlg.locator('h2')).toHaveText('Not printed yet');
    await dlg.locator('[data-confirm="ok"]').click();
  }
  // this soon after Start: "Done already? Tap again" (KQ2-3), the overlay over the Done box; its tap confirms
  const ask = page.locator('.pl__ask.btn--confirm');
  if (await ask.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) await ask.click();
  await expect(t7.locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => (g.state().lines[more[0]!.ids[0]!] as unknown as { stage: string } | undefined)?.stage, { timeout: 10_000 }).toBe('done');

  // (4) QA25-4: nobody starts the rest for minutes: the kitchen notices reach the Pass as banners
  // ⚠️ 03b v1.0.46 KR3-16 / KR3-21: ~~the one card height~~ — every card's place in the grid (a band that opens above the
  // dock only shortens the page's scroll view; it moves no card and changes no card's size)
  const placesBefore = await passPlaces(page);
  for (let i = 0; i < 30 && (await page.locator('.abns > *').count()) === 0; i += 1) {
    g.minutes(1);
    await page.waitForTimeout(400);
  }
  await expect(page.locator('.abns > *').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  const covered = await page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect();
    const meet = (a: DOMRect, b: { left: number; top: number; right: number; bottom: number }) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const area = box(document.querySelector('main.pass .pscroll')!);
    const floats = ['.abns', '.toast', '.staff__warn'].map((s) => document.querySelector(s)).filter((e): e is Element => e !== null && e.childElementCount + (e.textContent ?? '').trim().length > 0);
    const out: string[] = [];
    for (const c of document.querySelectorAll('.pcards > .pslot > article.pc, [data-tidy], .pfilter button')) {
      const b = box(c);
      const inArea = c.matches('article.pc') ? { left: Math.max(b.left, area.left), top: Math.max(b.top, area.top), right: Math.min(b.right, area.right), bottom: Math.min(b.bottom, area.bottom) } : b;
      if (inArea.bottom <= inArea.top) continue; // scrolled out of view
      for (const f of floats) if (meet(box(f), inArea)) out.push(`${f.className.split(' ')[0]} over ${c.getAttribute('data-order') ?? c.className}`);
    }
    return out;
  });
  expect(covered, 'QA25-4: no banner or toast over a card, a tab or Tidy').toEqual([]);
  expect(await passPlaces(page), 'QA25-4, KR3-21: no card moves or resizes for the band').toEqual(placesBefore);
});
