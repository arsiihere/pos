import { expect, test, type Page } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import { passPlaces } from './helpers/pass-layout';
import * as ui from './helpers/dine-ui';

// ⚠️ 03b v1.0.34 (QA19 lane P): the Pass, with the QA's steps on a dine hub of its own (Kashif on the Pass tablet, Bilal
// on Tablet 1, the kitchen's not-started tick running), in the QA's window (1568×711):
//   KQ19-6  (QA19-6 MAJOR): Leave T4's naan and T3's handi unstarted for 2 min. Pass › Inbox › "T4 · Not started" ›
//           Answer → the Pass, T4's card glowing with Start / Done; never "This item is no longer open" or "Open this on
//           a device with Dine in". The same for T3 from the Pass itself.
//   KQ19-10 (QA19-10): a line past its cook time needs one tap on Done; a double tap on Done leaves it done (the Undo
//           that appears in Done's place ignores taps for 1 s).
//   KQ19-9  (QA19-9): (a) an alert card arriving on the Pass never re-flows the grid (3 columns stay, no card moves);
//           (b) a card served on a tablet keeps its gap for 1 s (the cards after it don't move under the finger).
//           ⚠️ Changed by 03b v1.0.40 KQ23-15: the gap now stays ~~until 8 s with no tap (or Tidy)~~, not 1 s; ⚠️ v1.0.42
//           KQ24-9: until Tidy, never by itself.

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const VIEW = { width: 1568, height: 711 };
let g: DineHub;
let pass: ui.Screen;
let tablet: ui.Screen;

test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
  // 03a EF-2: the not-started tick, as boot registers it (the test hub registers only the fires ticks)
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick);
  tablet = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: VIEW });
  await ui.signIn(tablet.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  // three tables, in this order on the Pass: T3 (Handi, no kitchen screen: the Pass starts it), T4 (3 Garlic Naan,
  // Tandoor), T5 (Fresh Lime, Drinks)
  for (const [table, item, qty] of [['T3', 'Chicken Handi', 1], ['T4', 'Garlic Naan', 3], ['T5', 'Fresh Lime', 1]] as const) {
    await ui.openTable(tablet.page, table, floorOf(table));
    await ui.startRound(tablet.page);
    await ui.addItem(tablet.page, item, qty);
    await ui.send(tablet.page);
    g.minutes(0.1);
  }
  pass = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: VIEW });
  await ui.signIn(pass.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(pass.page.locator('article.pc')).toHaveCount(3, { timeout: 20_000 });
});
test.afterAll(async () => {
  await pass?.context.close();
  await tablet?.context.close();
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the QA window is set per screen');
});

const cardOf = (page: Page, table: string) => ui.passCard(page, table);
const NOT_OPEN = /no longer open|Open this on a device/;

test('[03b v1.0.34 KQ19-6] a kitchen notice\'s Answer opens its line\'s card on the Pass, never "no longer open"', async () => {
  const page = pass.page;
  // 2 min with nobody starting: the not-started notices reach the Pass (its point)
  g.minutes(3);
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  const t4 = page.locator('[data-alert]', { has: page.locator('.tcode', { hasText: /^T4$/ }) }).first();
  await expect(t4).toBeVisible({ timeout: 20_000 });
  await t4.click();
  await expect(page).toHaveURL(/#\/pass/);
  const card = cardOf(page, 'T4');
  await expect(card).toHaveClass(/pos-glow/, { timeout: 5_000 });
  await expect(card.locator('.btn--start').first()).toBeVisible();
  await expect(page.locator('.toast', { hasText: NOT_OPEN })).toHaveCount(0);

  // T3 (Handi, a dine-in table; this device has no Dine in) from the Pass's own Inbox again
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  const t3 = page.locator('[data-alert]', { has: page.locator('.tcode', { hasText: /^T3$/ }) }).first();
  await expect(t3).toBeVisible({ timeout: 20_000 });
  await t3.click();
  await expect(page).toHaveURL(/#\/pass/);
  await expect(cardOf(page, 'T3')).toHaveClass(/pos-glow/, { timeout: 5_000 });
  await expect(page.locator('.toast', { hasText: NOT_OPEN })).toHaveCount(0);
});

test('[03b v1.0.34 KQ19-10] a double tap on Done never undoes it', async () => {
  const page = pass.page;
  const row = cardOf(page, 'T3').locator('.pl').first();
  await row.locator('.btn--start').click();
  await expect(row.locator('.btn--start')).toHaveCount(0, { timeout: 10_000 });
  // past its cook time: Done takes one tap
  g.minutes(16);
  const undos: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /UndoDone/.test(r.postData() ?? '')) undos.push(r.url());
  });
  // the QA's double tap: the second tap lands where Done was, on the Undo that has just appeared there
  const at = (await row.locator('.btn--done').boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(row.locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  const notPrinted = page.locator('.dlg[role="dialog"]', { hasText: /printed/i });
  if (await notPrinted.isVisible().catch(() => false)) throw new Error('unexpected "Not printed yet" ask');
  await expect(row.locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(row.locator('.btn--undo')).toBeVisible();
  await expect(row).toHaveAttribute('data-state', 'tick'); // ⚠️ 03b v1.0.45 KR3-1: the tick (was the green "done" chip)
  expect(undos).toEqual([]);
});

test('[03b v1.0.34 KQ19-9, v1.0.42 KQ24-9] an alert never re-flows the Pass grid; a card served on a tablet keeps its gap until Tidy', async () => {
  const page = pass.page;
  await page.evaluate(() => (window.location.hash = '#/pass'));
  // ⚠️ 03b v1.0.46 KR3-16: the places from the layout (c) grid (passPlaces: each card's box in the grid)
  const boxes = async () => (await passPlaces(page)).map(({ id, x, y, w }) => ({ id, x, y, w }));
  const cols = () => page.evaluate(() => Number(document.querySelector<HTMLElement>('.pcards')!.dataset['cols']));
  await expect(page.locator('.abns > *')).toHaveCount(0, { timeout: 15_000 });
  // ⚠️ 03b v1.0.40 KQ23-15: the earlier tests' gaps ~~would compact 8 s later, mid-check~~ (⚠️ v1.0.42 KQ24-9: stay until
  // Tidy): lay out now (Tidy)
  const tidy = page.locator('[data-tidy]');
  if (await tidy.isVisible()) await tidy.click(); // ⚠️ 03b v1.0.45 KR3-12: drawn only while something would move
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(0);
  const before = await boxes();
  expect(await cols()).toBe(4); // ⚠️ 03b v1.0.46 KR3-16: four columns (~300 px) at 1568 px (was 3 equal ones)
  // (a) T6 sent and left unstarted: 2 min later its "Not started" card arrives on the Pass
  await ui.openTable(tablet.page, 'T6', floorOf('T6'));
  await ui.startRound(tablet.page);
  await ui.addItem(tablet.page, 'Chicken Handi', 1);
  await ui.send(tablet.page);
  await expect(page.locator('article.pc')).toHaveCount(4, { timeout: 20_000 });
  const four = await boxes();
  expect(four.slice(0, before.length)).toEqual(before);
  const since = g.now();
  // T6 fires when its plan says (a free Handi later), then nobody starts it for 2 min
  const raised = () => g.alerts(since).filter((a) => a.kind === 'line_not_started').length > 0;
  for (let i = 0; i < 40 && !raised(); i += 1) {
    g.minutes(1);
    await page.waitForTimeout(250);
  }
  expect(raised()).toBe(true);
  await expect(page.locator('.abns > *').first()).toBeVisible({ timeout: 15_000 });
  expect(await cols()).toBe(4); // ⚠️ 03b v1.0.46 KR3-16: four columns (~300 px) at 1568 px (was 3 equal ones)
  expect(await boxes()).toEqual(four);

  // (b) T3 served on Tablet 1: its card leaves the Pass; the cards after it hold their places ~~for 1 s~~ (⚠️ v1.0.42 KQ24-9:
  // until Tidy — the grid never moves by itself)
  const t4Before = await cardOf(page, 'T4').boundingBox();
  await ui.openTable(tablet.page, 'T3', floorOf('T3'));
  await page.evaluate(() => {
    const w = window as unknown as { __rec: Array<{ t: number; t3: boolean; x: number; y: number }> };
    w.__rec = [];
    // the frames' own timestamps (requestAnimationFrame's argument; the page has no Clock)
    let t0: number | null = null;
    const named = (n: string) => [...document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')].find((a) => a.querySelector('.pc__n')?.textContent?.trim() === n);
    const loop = (ts: number) => {
      t0 ??= ts;
      const t4 = named('T4');
      if (t4) {
        const b = t4.getBoundingClientRect();
        w.__rec.push({ t: ts - t0, t3: named('T3') !== undefined, x: Math.round(b.left), y: Math.round(b.top) });
      }
      if (ts - t0 < 15_000) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await ui.markServed(tablet.page, 'Chicken Handi');
  await expect(cardOf(page, 'T3')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(10_000);
  const rec = await page.evaluate(() => (window as unknown as { __rec: Array<{ t: number; t3: boolean; x: number; y: number }> }).__rec);
  const gone = rec.find((r) => !r.t3)!;
  const moved = rec.find((r) => Math.abs(r.x - Math.round(t4Before!.x)) > 1 || Math.abs(r.y - Math.round(t4Before!.y)) > 1);
  expect(gone, 'T3 left the Pass').toBeDefined();
  // ⚠️ 03b v1.0.40 KQ23-15: T4 still in its place ~~for 8 s~~ after T3's card went — ⚠️ v1.0.42 KQ24-9 (QA24-9): for the
  // whole 15 s recorded (10 s after the leave): existing cards never move by themselves
  expect(moved, 'QA24-9: T4 never moves by itself').toBeUndefined();
  expect(rec.at(-1)!.t - gone.t, 'recorded well past the old 8 s').toBeGreaterThan(9_000);
  // only Tidy compacts: T4 moves into T3's place
  await page.locator('[data-tidy]').click();
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(0);
  const t4After = await cardOf(page, 'T4').boundingBox();
  expect(Math.abs(t4After!.x - t4Before!.x) + Math.abs(t4After!.y - t4Before!.y), 'Tidy closes the gap').toBeGreaterThan(1);
});
