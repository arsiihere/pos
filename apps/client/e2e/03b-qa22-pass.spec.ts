import { expect, test, type Locator, type Page } from '@playwright/test';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 03b v1.0.38 KQ22-15 (QA21-15 NOT FIXED in QA22, the top Friday risk): on the Pass no button moves under a finger.
// The QA's cases on a dine hub of its own (Kashif on the Pass tablet, Bilal on Tablet 1), in the QA's window (1568×711):
//   (a) "Token 5 handed over, then Token 6's Done": T3 leaves the Pass (served on Tablet 1); T6, the next card, sat
//       under T3's row and the grid closed up ~1 s later, so a tap a moment later hit empty space. Now the gap stays,
//       and the grid settles only once nobody has tapped for 1.5 s: T6's Start, tapped 1.1 s after T3 left, is hit, and
//       its Done, tapped 1.1 s after that, too.
//   ⚠️ Changed by 03b v1.0.40 KQ23-15: the hold is no timer to tune any more: the gap stays ~~until nobody has tapped
//       for 8 s (TIDY_IDLE_MS) or~~ ⚠️ v1.0.42 KQ24-9: until the cook taps Tidy (never by itself); the checks below.
//   (b) "T2 Ready growing": Ready to serve adds the Ready band to a card; the card under it (next row) keeps its buttons
//       where they were while the finger keeps working.

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const VIEW = { width: 1568, height: 711 };
let g: DineHub;
let pass: ui.Screen;
let tablet: ui.Screen;

test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
  tablet = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: VIEW });
  await ui.signIn(tablet.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  // four cards, in this order: T3, T4, T5 on the first row, T6 (two lines, the tallest) alone on the second
  for (const [table, items] of [['T3', [['Chicken Handi', 1]]], ['T4', [['Garlic Naan', 3]]], ['T5', [['Fresh Lime', 1]]], ['T6', [['Chicken Handi', 1], ['Garlic Naan', 1]]]] as const) {
    await ui.openTable(tablet.page, table, floorOf(table));
    await ui.startRound(tablet.page);
    for (const [item, qty] of items) await ui.addItem(tablet.page, item, qty);
    await ui.send(tablet.page);
    g.minutes(0.1);
  }
  pass = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: VIEW });
  await ui.signIn(pass.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(pass.page.locator('article.pc')).toHaveCount(4, { timeout: 20_000 });
});
test.afterAll(async () => {
  await pass?.context.close();
  await tablet?.context.close();
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the QA window is set per screen');
});

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** what a finger at (x, y) would hit: the card's number and the button's label, or null */
const hit = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(([x, y]) => {
    const b = document.elementFromPoint(x!, y!)?.closest('button');
    if (b === null || b === undefined) return null;
    return `${b.closest('article.pc')?.querySelector('.pc__n')?.textContent?.trim() ?? '?'} · ${(b.textContent ?? '').replace(/\s+/g, ' ').trim()}`;
  }, [p.x, p.y]);
/** cook a Pass line: Start, then Done (its confirm when early) */
async function cookOnPass(row: Locator) {
  const start = row.locator('.btn--start');
  if ((await start.count()) > 0) {
    await start.click();
    // a line not due yet asks "Due … · Start now?"
    // ⚠️ 03b v1.0.42 KQ24-2: the dialog is in the page layer, not inside the card
    const now = row.page().locator('.dlg.pass-confirm').getByRole('button', { name: 'Start now' });
    if (await now.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await now.click();
  }
  await row.locator('.btn--done').click();
  // ⚠️ 03b v1.0.42 KQ24-2: the early-Done ask is an overlay over the Done box, in the page layer (`.pl__ask`)
  const confirm = row.page().locator('.pl__ask.btn--confirm');
  if (await confirm.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await confirm.click();
  await expect(row.locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
}
/** every button on every card except `skip`'s, by card and label */
const buttons = (page: Page, skip: string) =>
  page.evaluate((skipped) => {
    const out: Record<string, { x: number; y: number }> = {};
    for (const card of document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')) {
      const n = card.querySelector('.pc__n')?.textContent?.trim() ?? '?';
      if (n === skipped) continue;
      card.querySelectorAll<HTMLElement>('button').forEach((b, i) => {
        const r = b.getBoundingClientRect();
        out[`${n} · ${i} · ${(b.textContent ?? '').replace(/\s+/g, ' ').trim()}`] = { x: Math.round(r.left), y: Math.round(r.top) };
      });
    }
    return out;
  }, skip);

test('[03b v1.0.38 KQ22-15] a card leaves: the next card\'s buttons, tapped right after, are still under the finger', async () => {
  const page = pass.page;
  const t3 = ui.passCard(page, 'T3');
  const t6 = ui.passCard(page, 'T6');
  await cookOnPass(t3.locator('.pl').first());
  // ⚠️ 03b v1.0.42 KQ24-9: ~~nobody taps: the grid settles (8 s, KQ23-15)~~ — only Tidy compacts: lay out now
  const tidy = page.locator('[data-tidy]');
  if (await tidy.isVisible()) await tidy.click(); // ⚠️ 03b v1.0.45 KR3-12: drawn only while something would move
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(0);
  const t6Start = t6.locator('.pl', { hasText: 'Chicken Handi' }).locator('.btn--start');
  // ⚠️ 03b v1.0.40 KQ23-15: at 711 px a card's lines scroll inside it; the cook brings the line into view before tapping
  await t6Start.scrollIntoViewIfNeeded();
  const startAt = await center(t6Start);
  const t6Top = (await t6.boundingBox())!.y;
  const startX = (await t6.boundingBox())!.x;

  // T3 served on Tablet 1 (no tap on the Pass): its card leaves, T6 would close up into T3's row
  await ui.openTable(tablet.page, 'T3', floorOf('T3'));
  await ui.markServed(tablet.page, 'Chicken Handi');
  await expect(t3).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.pcards > .pc--gap'), 'T3 leaves its gap').toHaveCount(1);
  // QA22: the next tap came a moment later, past v1.0.34's 1 s, and hit empty space
  await page.waitForTimeout(1_100);
  expect(await hit(page, startAt), "T6's Start is still under the finger").toBe('T6 · Start');
  await page.mouse.click(startAt.x, startAt.y);
  const t6Done = t6.locator('.pl', { hasText: 'Chicken Handi' }).locator('.btn--done');
  await expect(t6Done).toBeVisible({ timeout: 10_000 });
  const doneAt = await center(t6Done);
  // the tap pushed the settle: 1.1 s later (2.2 s after T3 left) the grid still holds, Done is where it was
  await page.waitForTimeout(1_100);
  expect(await hit(page, doneAt), "T6's Done is still under the finger").toBe('T6 · Done');
  await page.mouse.click(doneAt.x, doneAt.y);
  // ⚠️ 03b v1.0.42 KQ24-2: the ask is an overlay over the Done box, in the page layer
  const confirm = page.locator('.pl__ask.btn--confirm');
  if (await confirm.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await confirm.click();
  await expect(t6.locator('.pl', { hasText: 'Chicken Handi' }).locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
  expect((await t6.boundingBox())!.y, 'held in its row while the finger works').toBeCloseTo(t6Top, 0);

  // ~~nobody taps for 8 s (KQ23-15): the grid closes up (T6 joins the first row); not before~~ ⚠️ 03b v1.0.42 KQ24-9
  // (QA24-9): nobody taps for 12 s — the gap and T6 stay; only Tidy closes up (T6 joins the first row)
  await page.waitForTimeout(12_000);
  await expect(page.locator('.pcards > .pc--gap'), 'still held 12 s after the last tap').toHaveCount(1);
  expect((await t6.boundingBox())!.y, 'T6 never moves by itself').toBeCloseTo(t6Top, 0);
  await page.locator('[data-tidy]').click();
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(0);
  // ⚠️ 03b v1.0.46 KR3-16: Tidy packs the columns in slot order — T6 moves up to the first row, or along it to the start
  await expect
    .poll(async () => {
      const b = (await t6.boundingBox())!;
      return b.y < t6Top - 20 || Math.abs(b.x - startX) > 20;
    }, { timeout: 5_000 })
    .toBe(true);
});

test('[03b v1.0.38 KQ22-15] a card grows (Ready to serve): the card under it keeps its buttons while the finger works', async () => {
  const page = pass.page;
  // T7 on the second row, under T6 (two lines, the tallest of the first row)
  await ui.openTable(tablet.page, 'T7', floorOf('T7'));
  await ui.startRound(tablet.page);
  await ui.addItem(tablet.page, 'Chicken Handi', 1);
  await ui.send(tablet.page);
  const t6 = ui.passCard(page, 'T6');
  const t7 = ui.passCard(page, 'T7');
  await expect(t7).toHaveCount(1, { timeout: 20_000 });
  await cookOnPass(t6.locator('.pl', { hasText: 'Garlic Naan' }));
  const ready = t6.getByRole('button', { name: 'Ready to serve' });
  await expect(ready).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(2_000); // settled
  const before = await buttons(page, 'T6');
  expect(Object.keys(before).some((k) => k.startsWith('T7 · ')), 'T7 has buttons').toBe(true);

  // every line is done: one tap, no "What is ready?" (ui.passReady waits 1.5 s for that sheet: the grid would settle)
  await ready.click();
  await expect(t6.locator('.pc__rdy')).toHaveCount(1, { timeout: 10_000 });
  expect(await buttons(page, 'T6'), 'T6 grew: no other button moved').toEqual(before);
  // the finger keeps working (a tap on T7's name 1 s later): still nothing moves
  await page.waitForTimeout(1_000);
  await t7.locator('.pc__n').click();
  await page.waitForTimeout(1_000);
  expect(await buttons(page, 'T6'), '2 s after Ready, 1 s after the last tap').toEqual(before);
  // nobody taps for 1.5 s: T6 shows all it gained
  await expect.poll(() => t6.evaluate((el) => el.style.maxHeight), { timeout: 5_000 }).toBe('');
  await expect(t6.locator('.pc__rdy')).toBeVisible();
});
