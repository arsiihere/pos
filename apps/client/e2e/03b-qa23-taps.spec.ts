import { expect, test, type Locator, type Page } from '@playwright/test';
import { bootDineHub, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { cardsAsTallAsTheirDishes } from './helpers/pass-layout';
import { aim, Api, dineOrder, hitAt, paidToken, refundToken, tapAfter, type Target } from './03b-qa23-support';

// ⚠️ 03b v1.0.40 KQ23-15 / KQ23-5 (QA21-15 failed a third time in QA23: 4 of 13 timed taps missed, 2 on another order;
// lead ruling 12 Dec, the pilot gate). Every row of QA23 Part B's tap table is replayed — a hand-over, a Done, a serve, a
// card growing (Ready · Undo, the hand-over row, ~~"Tap Start first" appearing and vanishing~~ ⚠️ v1.0.43 KQ25-7: "Not started yet"), a card leaving (served on a
// tablet, handed to the customer), the Refunded banner appearing and dismissed — each followed by a tap on ANOTHER card's
// button at the point that button had BEFORE the action. The point is probed at +0, +2.5 s and +5 s after the action's
// moment (after the card is gone, for a card leaving: QA23's reflow came ~2 s later) and then tapped: 100 % must hit.
// The same on the kitchen screen with 9 cards at 1920 × 1080. On v1.0.39's code this fails (rows 2, 11, 12, the leaving
// cards and the banner). The drawn card height equals fixedCardHeight of its area (the one function, KQ23-15 (1)).

test.describe.configure({ mode: 'default' });
test.setTimeout(300_000);
test.use({ actionTimeout: 8_000 });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hubs; each screen sets its own window');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

const misses: string[] = [];
async function row(page: Page, label: string, action: () => Promise<void>, targets: Target[], moment?: () => Promise<void>): Promise<void> {
  const shot = async (when: string) => {
    if (process.env['QA23_SHOTS'] !== undefined) await page.screenshot({ path: `${process.env['QA23_SHOTS']}/${label.split(' ')[0]}-${when}.png` });
  };
  try {
    await shot('a');
    await action();
    if (moment !== undefined) await moment();
    await shot('b');
  } catch (e) {
    // an earlier miss changed what is on the screen (fail-first on old code): the row is counted as missed
    const why = `${label}: could not run (${String(e).split('\n')[0]})`;
    await shot('x');
    if (process.env['QA23_SHOTS'] !== undefined) console.log(String(e).split('\n').slice(0, 8).join('\n'));
    console.log(`MISS ${why}`);
    misses.push(why);
    await page.keyboard.press('Escape');
    return;
  }
  for (const tg of targets) {
    const m = await tapAfter(page, tg);
    if (m.length > 0) console.log(`MISS ${label}: ${m.join('; ')}`);
    else console.log(`HIT ${label} · ${tg.name}`);
    misses.push(...m.map((x) => `${label}: ${x}`));
  }
}
/** aim, or record the row as missed when its target is not there (an earlier miss changed the state) */
async function aimOr(page: Page, label: string, button: Locator, actOn?: Locator): Promise<Target> {
  try {
    // the cook sees both cards before the two taps: the one acted on and the target (the screen is not scrolled between)
    if (actOn !== undefined) await both(page, actOn, button);
    return await aim(page, label, button, actOn === undefined);
  } catch (e) {
    misses.push(`${label}: its button is not there (an earlier miss changed the state)`);
    console.log(`MISS ${label}: not there (${String(e).split('\n')[0]})`);
    return { name: label, card: '-', kind: '-', x: 1, y: 1 };
  }
}
/** scroll so that both buttons are wholly on the screen (and not under the dock); a row whose two cards cannot be seen
 * together is a mistake in this test, not a miss */
async function both(page: Page, a: Locator, b: Locator): Promise<void> {
  // ⚠️ 03b v1.0.43 KQ25-4: a toast sits in the banner strip under the grid (never over a card), so while it shows the
  // grid's window is shorter; the sign-in summary toast ("Waiting: …", raised when alerts came before the sign-in: on a
  // slow machine) goes by itself, and the cook looks at the two cards once it has
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  const shown = async (l: Locator) => {
    const r = await l.boundingBox();
    // the bottom of what the cook sees: the scroll area's (above the banner strip and the dock)
    const h = await page.evaluate(() => (document.querySelector('.pscroll')?.getBoundingClientRect().bottom ?? window.innerHeight));
    const top = await page.evaluate(() => document.querySelector('.pscroll')?.getBoundingClientRect().top ?? 0);
    return r !== null && r.y >= top && r.y + r.height <= h;
  };
  await a.scrollIntoViewIfNeeded();
  if (await shown(b)) return;
  await b.scrollIntoViewIfNeeded();
  if (!(await shown(a))) throw new Error('the acted card and the target are not on one screen');
}
/** the KDS (its grid is unchanged): the card's drawn height = --card-h, the value fixedCardHeight gave for its area (data-card-h on the grid) */
async function heightsAreTheFunction(page: Page, grid: string, card: string): Promise<void> {
  const r = await page.evaluate(
    ([gs, cs]) => {
      const el = document.querySelector<HTMLElement>(gs!);
      return { want: Number(el?.dataset['cardH'] ?? NaN), got: [...document.querySelectorAll<HTMLElement>(cs!)].map((c) => Math.round(c.getBoundingClientRect().height)) };
    },
    [grid, card],
  );
  expect.soft(Number.isFinite(r.want), 'the grid carries the computed card height').toBe(true);
  expect.soft(new Set(r.got), 'every card is drawn at the computed height').toEqual(new Set([r.want]));
}

test('[03b v1.0.40 KQ23-15, KQ23-5] the Pass at 1280 × 800: every row of QA23 Part B, then a tap on another card — 100 % hit', async ({ browser, request }) => {
  g = await bootDineHub();
  misses.length = 0;
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  const imran = new Api(g, 'imran', g.imranPhone);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // the QA's cards: two tokens, five tables, two tokens more (the last one's Kheer is tapped Ready: refunded later)
  const tk1 = await paidToken(request, sana, ['Daal Mash']);
  const tk2 = await paidToken(request, sana, ['Fresh Lime']);
  const t7 = await dineOrder(request, bilal, 'T7', ['Chicken Handi']);
  const t1 = await dineOrder(request, bilal, 'T1', ['Daal Mash']);
  const t3 = await dineOrder(request, bilal, 'T3', ['Daal Mash', 'Garlic Naan']);
  const t2 = await dineOrder(request, bilal, 'T2', ['Mint Margarita', 'Fresh Lime', 'Chicken Handi']);
  const t4 = await dineOrder(request, bilal, 'T4', ['Fresh Lime', 'Daal Mash']);
  const tk4 = await paidToken(request, sana, ['Mint Margarita']);
  const tk5 = await paidToken(request, sana, ['Kheer']);
  // everything fires (the stations have room), TK1's and T7's lines cook from the start
  for (let i = 0; i < 4; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 400));
  }
  await imran.command(request, 'StartItem', { order_item_id: tk1.ids[0] });
  await imran.command(request, 'StartItem', { order_item_id: t7.ids[0] });
  // ⚠️ 03b v1.0.48 KQ28-6 / 03a v1.2.24 LN-10: a counter line is started at its fire and done by its Ready tap — Token 5's Kheer is Ready
  await imran.command(request, 'DoneItem', { order_item_id: tk5.ids[0] });
  g.minutes(20);

  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 } });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(page.locator('article.pc')).toHaveCount(9, { timeout: 20_000 });
  await page.waitForTimeout(2_000);
  const card = (o: { order_id: string }) => page.locator(`article.pc[data-order="${o.order_id}"]`);
  const line = (o: { order_id: string }, item: string) => card(o).locator('.pl', { hasText: item });
  const btn = (o: { order_id: string }, item: string, kind: 'start' | 'done' | 'undo') => line(o, item).locator(`.btn--${kind}`);
  const foot = (o: { order_id: string }, cls: string): Locator => card(o).locator(`.pc__f .${cls}`);
  // ~~KQ23-15 (1): 6 cards fit at 1280 × 800, all at the one computed height~~ ⚠️ 03b v1.0.46 KR3-16: layout (c) — four
  // columns, each card as tall as its dishes: the first row (4 cards) is wholly on the screen
  await cardsAsTallAsTheirDishes(page); // ⚠️ 03b v1.0.46 KR3-16 (was: every card at fixedCardHeight)
  const visible = await page.evaluate(() => [...document.querySelectorAll('.pcards > .pslot > article.pc')].filter((c) => c.getBoundingClientRect().bottom <= window.innerHeight).length);
  expect.soft(visible, 'KR3-16: the first row of 4 cards fully on the screen at 1280 × 800').toBeGreaterThanOrEqual(4);

  /** a Done tap: the early ask ("Done already? Tap again") answered on the same spot */
  const done = async (b: Locator) => {
    const at = await b.boundingBox();
    // ⚠️ 03b v1.0.42 KQ24-2: an ask still up (a gate tap on this Done) covers the Done box — the finger's tap there is its
    // confirm; a locator click would be intercepted and Playwright would scroll the page to retry
    if (await page.locator('.pl__ask.btn--confirm').isVisible()) {
      await page.mouse.click(at!.x + at!.width / 2, at!.y + at!.height / 2);
      return;
    }
    await b.click();
    // ⚠️ 03b v1.0.42 KQ24-2: the ask is an overlay over the Done box, in the page layer (`.pl__ask`)
    const ask = page.locator('.pl__ask.btn--confirm');
    if (await ask.first().waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await page.mouse.click(at!.x + at!.width / 2, at!.y + at!.height / 2);
  };
  const handTo = async (o: { order_id: string }) => {
    const dlg = page.locator('[data-picker]'); // ⚠️ 03b v1.0.46 KR3-17: the waiter list is in the card
    // a tap on Hand over right after Ready (KQ21-F1) is the double tap's second: ⚠️ 03b v1.0.42 KQ24-7 it is disabled for
    // UNDO_GUARD_MS (2.5 s, tap-rule.ts) and the click waits for it; the cook taps again if the sheet did not open.
    // The wait is done first: a Playwright click that retries on a disabled button scrolls the page between its tries
    // (a different alignment each time), which a finger never does — it moved the aimed buttons (KR3-16, page scroll)
    await expect(foot(o, 'btn--hand')).toBeEnabled({ timeout: 5_000 });
    await foot(o, 'btn--hand').click();
    if (!(await dlg.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false))) await foot(o, 'btn--hand').click();
    await dlg.locator('.rcv', { hasText: PEOPLE.bilal.name }).click();
    await expect(dlg).toHaveCount(0, { timeout: 10_000 });
  };
  const gone = (o: { order_id: string }) => async () => {
    await expect(card(o)).toHaveCount(0, { timeout: 20_000 });
  };

  /** ⚠️ 03b v1.0.45 KR3-1: a Start tapped on a line not fired yet asks "Due … · Start now?" (KQ24-2): Start now; the flame */
  const started = async (l: Locator) => {
    const ok = page.locator('.dlg.pass-confirm [data-confirm="ok"]');
    if (await ok.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) await ok.click();
    await expect(l).toHaveAttribute('data-state', 'flame', { timeout: 10_000 });
  };

  // 1 · Token 1 Done, then Start on Token 2
  await row(page, '1 TK1 Done → TK2 Start', () => done(btn(tk1, 'Daal Mash', 'done')), [await aimOr(page, 'TK2 Start', btn(tk2, 'Fresh Lime', 'start'), btn(tk1, 'Daal Mash', 'done'))]);
  // 2 · Token 1 handed over (Bag ready: the Ready · Undo row), then Done on Token 2
  await row(page, '2 TK1 Bag ready → TK2 Done', () => foot(tk1, 'btn--ready').click(), [await aimOr(page, 'TK2 Done', btn(tk2, 'Fresh Lime', 'done'), foot(tk1, 'btn--ready'))]);
  // 3 · Token 2 Done, then Start on the card the QA tapped next. Token 2 is on the third row at 1280 × 800, T3 and T2 on
  // the first: the cook sees two rows at a time, so the next tap goes to a card on Token 2's screen (Token 3, T4)
  await row(page, '3 TK2 Done → TK4 Start', () => done(line(tk2, 'Fresh Lime').locator('.btn--done, .btn--confirm').first()), [await aimOr(page, 'TK4 Start', btn(tk4, 'Mint Margarita', 'start'), line(tk2, 'Fresh Lime').locator('.btn--done, .btn--confirm').first())]);
  // 4 · Token 2 handed over (Bag ready), then Start on T4
  await row(page, '4 TK2 Bag ready → T4 Start', () => foot(tk2, 'btn--ready').click(), [await aimOr(page, 'T4 Lime Start', btn(t4, 'Fresh Lime', 'start'), foot(tk2, 'btn--ready'))]);
  // 5 · T7 Done, then Start on T1
  await row(page, '5 T7 Done → T1 Start', () => done(btn(t7, 'Chicken Handi', 'done')), [await aimOr(page, 'T1 Start', btn(t1, 'Daal Mash', 'start'), btn(t7, 'Chicken Handi', 'done'))]);
  // 6 · T7 Ready to serve, then Done on T1
  await row(page, '6 T7 Ready → T1 Done', () => foot(t7, 'btn--ready').click(), [await aimOr(page, 'T1 Done', btn(t1, 'Daal Mash', 'done'), foot(t7, 'btn--ready'))]);
  // 7 · T1 Done, then Hand over on T7
  await row(page, '7 T1 Done → T7 Hand over', () => done(line(t1, 'Daal Mash').locator('.btn--done, .btn--confirm').first()), [await aimOr(page, 'T7 Hand over', foot(t7, 'btn--hand'), line(t1, 'Daal Mash').locator('.btn--done, .btn--confirm').first())]);
  // 8 · T7 handed to Bilal (the sheet T7's Hand over opened), then Ready to serve on T1
  // ⚠️ 03b v1.0.46 KR3-17: Hand over opened the waiter list in T7's foot (in its place): the next tap is Bilal's name there
  const t1Ready = await aimOr(page, 'T1 Ready', foot(t1, 'btn--ready'), card(t7).locator('[data-picker] .rcv', { hasText: PEOPLE.bilal.name }));
  await row(
    page,
    '8 T7 handed to Bilal → T1 Ready',
    async () => {
      const dlg = page.locator('[data-picker]'); // ⚠️ 03b v1.0.46 KR3-17
      await dlg.locator('.rcv', { hasText: PEOPLE.bilal.name }).click();
      await expect(dlg).toHaveCount(0, { timeout: 10_000 });
    },
    [t1Ready],
  );
  // 9 · T1 handed to Bilal, then Start on T2's Fresh Lime
  const t2Lime = await aimOr(page, 'T2 Lime Start', btn(t2, 'Fresh Lime', 'start'), foot(t1, 'btn--hand'));
  await row(page, '9 T1 handed to Bilal → T2 Start', () => handTo(t1), [t2Lime]);
  // 10 · T7 marked served on the tablet (its card leaves), then Start on T3's Naan
  const t3Naan = await aimOr(page, 'T3 Naan Start', btn(t3, 'Garlic Naan', 'start'));
  await row(page, '10 T7 served on the tablet → T3 Naan Start', () => bilal.command(request, 'MarkServed', { lines: [{ order_id: t7.order_id, order_item_ids: t7.ids }] }).then(() => undefined), [t3Naan], gone(t7));
  // — · Token 1 handed to the customer (its card leaves after the undo bar), then ~~Done~~ ⚠️ 03b v1.0.46 KR3-22 (one pill at a time, every station): Start on
  // T2's Margarita (a waiting row offers Start only, in the same end slot; KQ25-7's "Not started yet" stays for a Done
  // the hub answers "not started", unit-tested in actions/screenless.test.tsx)
  const t2Marg = await aimOr(page, 'T2 Margarita Start', btn(t2, 'Mint Margarita', 'start'), foot(tk1, 'btn--customer'));
  await row(page, '— TK1 handed to customer, left → T2 Start', () => foot(tk1, 'btn--customer').click(), [t2Marg], gone(tk1));
  await started(line(t2, 'Mint Margarita'));
  // 11 · T1 marked served, then Start on T2's Handi
  const t2Handi = await aimOr(page, 'T2 Handi Start', btn(t2, 'Chicken Handi', 'start'));
  await row(page, '11 T1 served → T2 Start', () => bilal.command(request, 'MarkServed', { lines: [{ order_id: t1.order_id, order_item_ids: t1.ids }] }).then(() => undefined), [t2Handi], gone(t1));
  // 12 · ⚠️ 03b v1.0.46 KR3-22 (one pill at a time, every station): ~~Done before Start on T4 opens "Not started yet" (KQ25-7, QA25-7)~~ — a waiting row offers
  // Start only: T4's Daal is started (its "Due … · Start now?" answered if the hub asks), then Start on T3's Daal
  const t3Start = await aimOr(page, 'T3 Daal Start', btn(t3, 'Daal Mash', 'start'), btn(t4, 'Daal Mash', 'start'));
  await row(
    page,
    '12a T4 Start → T3 Start',
    async () => {
      await btn(t4, 'Daal Mash', 'start').click();
      await started(line(t4, 'Daal Mash'));
    },
    [t3Start],
  );
  await started(line(t3, 'Daal Mash'));
  // (Token 3 and T4's Lime were started in rows 3 and 4: the taps after T4's Daal Done are their Done)
  const tk4Start = await aimOr(page, 'TK4 Done', btn(tk4, 'Mint Margarita', 'done'), line(t4, 'Daal Mash').locator('.btn--done'));
  const t4Lime = await aimOr(page, 'T4 Lime Done', btn(t4, 'Fresh Lime', 'done'), line(t4, 'Daal Mash').locator('.btn--done'));
  await row(page, '12b T4 Daal Done → TK4 Done, T4 Done', () => done(line(t4, 'Daal Mash').locator('.btn--done')), [tk4Start, t4Lime]);
  // 13 · the Refunded banner appears (Token 5's Kheer, done at the Pass, returned in full), then dismissed
  const t2LimeDone = await aimOr(page, 'T2 Lime Done', btn(t2, 'Fresh Lime', 'done'));
  const note = page.locator('[data-refunded]');
  await row(
    page,
    '13a Refunded banner appears → T2 Done',
    async () => {
      await refundToken(request, sana, imran, tk5.order_id);
      await expect(note).toBeVisible({ timeout: 20_000 });
    },
    [t2LimeDone],
    gone(tk5),
  );
  // KQ23-5: a dish already done reads "don't serve · set aside", never "don't cook"
  await expect.soft(note, 'QA23-5: a done dish is set aside').toContainText("Refunded · don't serve · set aside");
  await expect.soft(note).not.toContainText("don't cook");
  const t3NaanDone = await aimOr(page, 'T3 Naan Done', btn(t3, 'Garlic Naan', 'done'));
  await row(page, '13b Refunded banner dismissed → T3 Naan Done', () => note.getByRole('button', { name: 'OK' }).click(), [t3NaanDone]);

  // KQ23-15 (4): the slots left empty stay until the grid compacts — Tidy now
  await cardsAsTallAsTheirDishes(page); // ⚠️ 03b v1.0.46 KR3-16 (was: every card at fixedCardHeight)
  const tidy = page.getByRole('button', { name: /^Tidy/ });
  await expect(tidy).toBeEnabled();
  await tidy.click();
  await expect(page.locator('.pcards > .pc--gap')).toHaveCount(0);
  expect(misses, `every tap hit (${misses.length} missed)`).toEqual([]);
  await s.context.close();
});

test('[03b v1.0.40 KQ23-15] the kitchen screen with 9 cards at 1920 × 1080: Start, Done, a note, a Reprint, Give me more, a card leaving, the sound row — 100 % hit', async ({ browser, request }) => {
  g = await bootDineHub();
  misses.length = 0;
  const bilal = new Api(g, 'bilal', g.tablet1);
  const ids: string[] = [];
  for (const t of ['T1', 'T2', 'T3']) ids.push(...(await dineOrder(request, bilal, t, ['Malai Boti', 'Chicken Tikka', 'Seekh Kabab ×6'])).ids);
  g.minutes(1);
  const s = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: { width: 1920, height: 1080 } });
  const page = s.page;
  const rows = page.locator('.kcards > article.kl');
  await expect(rows).toHaveCount(6, { timeout: 20_000 });
  for (let i = 0; i < 6 && (await rows.count()) < 9; i += 1) {
    await page.getByRole('button', { name: /Give me more/ }).click();
    await page.waitForTimeout(1_500);
  }
  await expect(rows).toHaveCount(9, { timeout: 10_000 });
  await page.waitForTimeout(2_000);
  await heightsAreTheFunction(page, '.kcards', '.kcards > article.kl');
  // the cards by their place when the 9 were laid out (a card that leaves takes no index with it)
  const ids9 = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-id')!));
  const byId = (x: string) => page.locator(`.kcards > article.kl[data-id="${x}"]`);
  const nth = (i: number) => byId(ids9[i]!);
  const k = (i: number, cls: string) => nth(i).locator(`.kl__acts .${cls}`).first();
  const id = async (i: number) => ids9[i]!;

  // the sound row (above the grid on v1.0.39) goes when tapped
  const sound = page.getByText('Tap to turn on sound');
  const a0 = await aimOr(page, 'card 1 Start', k(0, 'btn--start'));
  if (await sound.isVisible()) await row(page, 'K0 sound row tapped → card 1 Start', () => sound.click(), [a0]);
  else await page.mouse.click(a0.x, a0.y);
  // K1 · Start, then Start on another card
  await row(page, 'K1 card 2 Start → card 3 Start', () => k(1, 'btn--start').click(), [await aimOr(page, 'card 3 Start', k(2, 'btn--start'))]);
  // K2 · Done before its time (the ask grows in the button), then Start on another card
  const c2 = await id(1);
  await row(page, 'K2 card 2 Done (ask) → card 4 Start', () => byId(c2).locator('.kl__acts .btn--done').click(), [await aimOr(page, 'card 4 Start', k(3, 'btn--start'))]);
  // K3 · ~~(the ask ran out during K2's probes, nobody tapped it) Done, then~~ the ask confirmed: Undo shows; Start on card 5
  // ⚠️ 03b v1.0.48 KQ28-4 (QA27 #27): the ask waits 30 s (CONFIRM_MS = UNDO_DONE_MS) — after K2's ~5 s of probes it is
  // still there, and the slow second tap confirms it (was: it had run out, so Done was tapped again first)
  await row(page, 'K3 card 2 Done confirmed → card 5 Start', async () => {
    await expect(byId(c2).locator('.kl__acts .btn--confirm'), 'KQ28-4: a slow second tap still finds the ask').toBeVisible();
    await byId(c2).locator('.kl__acts .btn--confirm').click();
    await expect(byId(c2).locator('.kl__acts .btn--undo')).toBeVisible({ timeout: 10_000 });
  }, [await aimOr(page, 'card 5 Start', k(4, 'btn--start'))]);
  // K8 · a card leaves (card 2's Done passes its undo window; nobody taps), then a tap on the card after it: its slot
  // stays empty, ~~the grid compacts 8 s after the leave~~ (⚠️ 03b v1.0.42 KQ24-9: only Tidy compacts) — the probes at 0,
  // 2.5 and 5 s find card 4 where it was
  const after = await aimOr(page, 'card 4 Done', byId(await id(3)).locator('.kl__acts .btn--done'));
  await row(page, 'K8 card 2 leaves → card 4 Done', async () => undefined, [after], async () => {
    await expect(byId(c2)).toHaveCount(0, { timeout: 45_000 });
  });
  // K4 · card 6 Start (its row turns cooking, Done takes Start's place), then Start on card 7.
  // ("Tap Start first" needs a Done on a row not started: a KDS row shows no Done before Start, so that note is the
  // Pass's, row 12 above)
  const c6 = await id(5);
  await row(page, 'K4 card 6 Start → card 7 Start', () => byId(c6).locator('.kl__acts .btn--start').click(), [await aimOr(page, 'card 7 Start', k(6, 'btn--start'))]);
  // K5 · card 6 Done before its time (the ask in the button), then Start on card 8
  await row(page, 'K5 card 6 Done (ask) → card 8 Start', () => byId(c6).locator('.kl__acts .btn--done').click(), [await aimOr(page, 'card 8 Start', k(7, 'btn--start'))]);
  // K6 · Reprint (its note in the card), then Start on another card
  await row(page, 'K6 card 9 Reprint → card 9 Start', () => nth(8).locator('.kl__acts .btn', { hasText: 'Reprint' }).click(), [await aimOr(page, 'card 9 Start', k(8, 'btn--start'))]);
  // K7 · Give me more (the "pulled" notice above the grid on v1.0.39), then Done on another card
  await row(page, 'K7 Give me more → card 3 Done', () => page.getByRole('button', { name: /Give me more/ }).click(), [await aimOr(page, 'card 3 Done', k(2, 'btn--done'))]);
  expect(misses, `every tap hit (${misses.length} missed)`).toEqual([]);
  void hitAt;
  await s.context.close();
});
