import { expect, test, type Page } from '@playwright/test';
import { floorOf, itemId, PEOPLE, tableId } from './02-dine-fixture';
import { netOf, type Net } from './helpers/net';
import * as ui from './helpers/dine-ui';
import { goldenService, g, tileOf, bilal, owais, sana, screens, minutes, openFree, payAtHub, ordersOn, printerAnswers, newestCard } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk h: the QA19 steps (lane-05/orders-qa19-fix). The story, the rules and every helper are
// 02-golden-service-shared.ts's; this chunk boots its OWN fresh dine-in hub (goldenService()).
// FAIL FIRST: `GD_QA19_FAIL_FIRST=1` marks each QA19 step `test.fail` (they fail on the base); the plain run is the gate.
// `GD_QA23_FAIL_FIRST=1` does the same for the QA23 step (golden service 36), `GD_QA24_FAIL_FIRST=1` for the QA24
// steps (golden service 37 – 39), `GD_QA25_FAIL_FIRST=1` for the QA25 tablet step (golden service 40). A new step goes into the last chunk while
// it runs under ~3 min on CI, else into a new chunk (README of 02-golden-service-shared.ts).

goldenService();
const QA19_FAIL_FIRST = process.env['GD_QA19_FAIL_FIRST'] === '1';
const QA23_FAIL_FIRST = process.env['GD_QA23_FAIL_FIRST'] === '1';
const QA24_FAIL_FIRST = process.env['GD_QA24_FAIL_FIRST'] === '1';
const QA25_FAIL_FIRST = process.env['GD_QA25_FAIL_FIRST'] === '1';

/** the tile's words on the floor (state word, number) */
async function tileText(page: Page, table: string): Promise<string> {
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = page.locator(`button[data-table="${tableId(table)}"]`).filter({ visible: true }).first();
  await expect(tile).toBeVisible();
  return (await tile.innerText()).replace(/\s+/g, ' ');
}
/** the tablet's own floor reads `table` seated (before a network cut: under CI load its map read can trail the hub) */
async function seatedOnTablet(page: Page, table: string): Promise<void> {
  await expect.poll(() => tileText(page, table), `the tablet sees ${table} seated`).not.toMatch(/\bFree\b/);
}
/** the open sheet's Add slot (a seated table) */
const addSlot = (page: Page) => ui.sheet(page).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first();
/** the table sheet reads `want` (or never `not`), then closes back to the floor */
async function sheetSays(page: Page, table: string, o: { want: string; not?: string[] }): Promise<void> {
  await ui.openTable(page, table, floorOf(table));
  await expect(ui.sheet(page), `${table}'s sheet`).toContainText(o.want);
  for (const n of o.not ?? []) await expect(ui.sheet(page)).not.toContainText(n);
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await expect(ui.sheet(page)).toHaveCount(0);
}

// ⚠️ QA19-4 (MAJOR, regression of QA13-1 / QA14-13; lead ruling 10 Dec): Pass › T2 › Ready to serve › Hand over › pick a
// person. After the hand-over the tile and the sheet read one state; "Food ready" counts only food really waiting (at the
// Pass). The QA saw the tile drop to "Cooking · Food 5:19 PM" while the sheet still said "2 dishes ready, take now" — on
// T1, T2 and T3 (3 of 3). Here on 3 tables, each through the screens.
test('[golden service 31 · QA19-4] after a Pass hand-over the tile and the sheet read one state, on 3 tables; Food ready counts only food at the Pass', async ({ request }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-4: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  const bbq = screens['kds:bbq']!.page;
  for (const table of ['T1', 'T2', 'T3']) {
    await openFree(t, table);
    await ui.startRound(t, 2);
    await ui.addItem(t, 'Malai Boti', 2);
    await ui.send(t);
  }
  await minutes(1);
  for (const table of ['T1', 'T2', 'T3']) {
    await ui.cook(bbq, table, 'Malai Boti');
    await ui.passReady(pass, table);
    // at the Pass: both read ready, 2 dishes
    await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table} ready at the Pass`).toBe(2);
    await expect.poll(() => tileText(t, table), `${table}: the tile reads Food ready`).toContain('Food ready');
    await sheetSays(t, table, { want: 'Food ready at the pass' });
    // Hand over › Bilal
    const card = ui.passCard(pass, table);
    await card.getByRole('button', { name: 'Hand over' }).click();
    await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
    await expect(pass.locator('[data-picker]')).toHaveCount(0);
    await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table} handed: nothing waits at the Pass`).toBe(0);
    // one state: the tile is not Food ready, and the sheet never says "take it now"
    await expect.poll(() => tileText(t, table), `QA19-4: ${table}'s tile after the hand-over`).not.toContain('Food ready');
    // ⚠️ 02a v1.1.29 DN-86 (QA21-4): handed over = "With you · serve now" on both (was "Cooking · Food 12:02")
    await expect.poll(() => tileText(t, table), `QA21-4: ${table}'s tile reads With you`).toContain('With you serve now');
    await sheetSays(t, table, { want: 'With you · serve now', not: ['Food ready at the pass', 'Take it now', 'Cooking'] });
  }
});

// ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): T1 — round 1 handed over at the Pass while round 2 still cooks. The QA saw the tile
// "Cooking · Food 12:07" and the sheet "3 of 4 ready · Take these now". Both now read "With you · 1 round cooking".
test('[golden service 35 · QA21-4] round 1 handed over while round 2 cooks: tile and sheet both "With you · 1 round cooking"', async ({ request }) => {
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  const bbq = screens['kds:bbq']!.page;
  const table = 'T4';
  await openFree(t, table);
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Malai Boti', 2);
  await ui.send(t);
  await minutes(1);
  await ui.cook(bbq, table, 'Malai Boti');
  await ui.passReady(pass, table);
  await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table} ready at the Pass`).toBe(2);
  // round 2, then the Pass hands round 1 over
  await ui.openTable(t, table, floorOf(table));
  await ui.startRound(t);
  await ui.addItem(t, 'Malai Boti', 1);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).cooking_rounds, `${table}: round 2 cooks`).toBe(1);
  const card = ui.passCard(pass, table).first();
  await card.getByRole('button', { name: 'Hand over' }).click();
  await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
  await expect(pass.locator('[data-picker]')).toHaveCount(0);
  await expect.poll(async () => (await tileOf(request, bilal, table)).handed_units, `${table}: 2 handed`).toBe(2);
  await expect.poll(() => tileText(t, table), `QA21-4: ${table}'s tile`).toContain('With you 1 round cooking');
  await sheetSays(t, table, { want: 'With you · 1 round cooking', not: ['of 3 ready', 'Take these now'] });
});

// ⚠️ 02a v1.1.31 DN-94 (QA23-1 MAJOR; lead ruling 12 Dec): T2 — round 1 handed over at the Pass, round 2 (Mutton Karahi
// Half) done but still at the Pass ("Ready to serve" never tapped). The QA saw "With you · 3 dishes" list four dishes
// (the karahi too) and "Served all 4 to T2", whose tap took BOTH cards off the Pass. T3 the same with Chicken Tikka.
// Now "With you" and "Served all" are the units the Pass handed over; the karahi reads "Ready at the Pass" and stays.
test('[golden service 36 · QA23-1] round 1 handed over, round 2 done at the Pass: With you lists round 1 only, the karahi reads Ready at the Pass, Served all n leaves it on the Pass', async ({ request }) => {
  test.fail(QA23_FAIL_FIRST, 'QA23-1: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  // T2 → T5 here (round 1 Malai Boti ×2, round 2 Mutton Karahi — Half); T3 → T6 (Seekh Kabab ×6, then Chicken Tikka)
  const cases = [
    { table: 'T5', first: 'Malai Boti', n: 2, second: 'Mutton Karahi — Half', station: 'karahi' },
    { table: 'T6', first: 'Seekh Kabab ×6', n: 1, second: 'Chicken Tikka', station: 'bbq' },
  ] as const;
  for (const c of cases) {
    await openFree(t, c.table);
    await ui.startRound(t, 2);
    await ui.addItem(t, c.first, c.n);
    await ui.send(t);
    await minutes(1);
    await ui.cook(screens['kds:bbq']!.page, c.table, c.first);
    await ui.passReady(pass, c.table);
    await ui.passCard(pass, c.table).getByRole('button', { name: 'Hand over' }).click();
    await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
    await expect(pass.locator('[data-picker]')).toHaveCount(0);
    await expect.poll(async () => (await tileOf(request, bilal, c.table)).handed_units, `${c.table}: round 1 handed`).toBe(c.n);
    // round 2: cooked, never readied or handed over — it stays on the Pass
    await ui.openTable(t, c.table, floorOf(c.table));
    await ui.startRound(t);
    await ui.addItem(t, c.second, 1);
    await ui.send(t);
    await minutes(1);
    await ui.cook(screens[`kds:${c.station}`]!.page, c.table, c.second);
    await expect(ui.passCard(pass, c.table).filter({ hasText: ui.passDish(c.second) }), `${c.table}: round 2 on the Pass`).toHaveCount(1);
  }
  for (const c of cases) {
    await ui.openTable(t, c.table, floorOf(c.table));
    // ⚠️ 02a v1.1.32 DN-98 (QA24-4): round 2 done at the Pass is Food ready (Ready tapped or not) — the box's heading, as
    // the tile; round 1 stays listed apart as With you (was: the box read With you and round 2 only "Ready at the Pass")
    const box = ui.sheet(t).locator('[data-promise="ready"]');
    await expect(box, `QA24-4: ${c.table}'s box is Food ready, the round at the Pass`).toContainText('1 dish');
    await expect(box.locator('[data-ready-names]'), 'QA24-4: Food ready names round 2').toHaveText(`1 × ${c.second}`);
    await expect(box.locator('[data-box-row="with_you"]'), 'QA23-1: With you lists round 1 only').toContainText(`${c.n} × ${c.first}`);
    expect((await tileOf(request, bilal, c.table)).ready_units, 'QA24-4: the tile counts the same dish').toBe(1);
    await expect(ui.sheet(t).locator(`[data-at-pass-dish="${c.second}"]`), 'QA23-1: round 2 reads Ready at the Pass').toContainText(`1 × ${c.second}`);
    await expect(ui.sheet(t).locator('[data-at-pass]'), 'QA23-1: under "Ready at the Pass"').toContainText('Ready at the Pass');
    const serveAll = ui.sheet(t).locator('[data-serve-all]');
    await expect(serveAll, 'QA23-1: Served all covers only what was handed over').toHaveText(`Served all ${c.n} to ${c.table}`);
    await serveAll.click();
    await expect.poll(async () => (await tileOf(request, bilal, c.table)).handed_units, `${c.table}: round 1 served`).toBe(0);
    // the Pass still holds round 2, and the hub never served it
    await expect(ui.passCard(pass, c.table).filter({ hasText: ui.passDish(c.second) }), `QA23-1: ${c.table}'s round 2 is still on the Pass`).toHaveCount(1);
    const second = g.hub.deps.db
      .prepare('SELECT served_at FROM order_lines WHERE item_id = ? AND order_id IN (SELECT value FROM json_each(?))')
      .all(itemId(c.second), JSON.stringify(ordersOn(c.table).map((o) => o.order_id))) as Array<{ served_at: number | null }>;
    expect(second, `QA23-1: ${c.table}'s ${c.second} not served`).toEqual([{ served_at: null }]);
    await expect(ui.sheet(t).locator('[data-serve-all]'), 'nothing more to serve from the sheet').toHaveCount(0);
    await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(c.table));
  }
});

/** Owais's tablet again, this time behind the network helper (the golden tablet 2 closed first: one page per device) */
async function owaisOnNet(browser: import('@playwright/test').Browser): Promise<{ page: Page; net: Net }> {
  await screens['tablet2']?.context.close();
  let net: Net | null = null;
  const s = await ui.screenOn(browser, g.baseURL, g.tablet2, { beforeLoad: async (c) => void (net = await netOf(c)) });
  owais.token = await ui.signIn(s.page, PEOPLE.owais.name, PEOPLE.owais.pin);
  screens['tablet2'] = s;
  return { page: s.page, net: net! };
}

// ⚠️ QA19-33 (MAJOR, owner ruling; lead ruling 10 Dec): a round queued offline is never lost. T5 (here T9) has an open
// bill; the tablet is cut; T9 › Add › Halwa Puri (here Kheer) › Send ("Not sent yet · It will send when the hub is back",
// OK; the tile "Waiting to send"); the counter takes T9's payment; the tablet comes back. The hub refuses the round (the
// bill was paid): the tablet keeps it and says so — "T9's bill was paid before this round reached the kitchen · 1 × Kheer
// not sent · Start a new bill / Discard"; the tile "1 order not sent"; it sits in Held until the waiter decides; an
// Activity row records the refusal. The hub never opens the new bill by itself.
test('[golden service 32 · QA19-33] a round queued offline, its bill paid meanwhile: refused on reconnect, kept with a card, the tile and Held; never dropped', async ({ browser, request }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-33: fails on the base (fail first)');
  const { page: t, net } = await owaisOnNet(browser);
  await openFree(t, 'T9');
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Naan', 1);
  await ui.send(t);
  await expect.poll(() => ordersOn('T9').length, 'T9 has its first round').toBe(1);
  await seatedOnTablet(t, 'T9');
  // 1. the tablet off the network
  await net.cut();
  await ui.openTable(t, 'T9', floorOf('T9'));
  await expect(addSlot(t), 'T9\'s Add slot').toBeVisible({ timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Kheer', 1);
  await t.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const d = t.locator('.dlg[role="dialog"]');
  await expect(d).toContainText('Not sent yet');
  await d.getByRole('button', { name: /^(OK|Done)$/ }).first().click();
  // 2. the counter takes T9's payment
  await payAtHub(request, sana, 'T9');
  // 3. back on the network
  await net.restore();
  const card = t.getByText("T9's bill was paid before this round reached the kitchen");
  await expect(card, 'QA19-33: the refusal card').toBeVisible({ timeout: 20_000 });
  await expect(t.getByText('1 × Kheer not sent')).toBeVisible();
  await expect(t.getByRole('button', { name: 'Start a new bill on T9' })).toBeVisible();
  await expect(t.getByRole('button', { name: 'Discard' })).toBeVisible();
  // the hub never opened a new bill by itself
  expect(ordersOn('T9').length).toBe(1);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T9'));
  const tile = t.locator(`button[data-table="${tableId('T9')}"]`).filter({ visible: true }).first();
  await expect(tile, 'QA19-33: the tile').toContainText('1 order not sent');
  // 4. Held lists it until the waiter decides
  await t.evaluate(() => (window.location.hash = '#/held'));
  const held = t.locator('.lcard');
  await expect(held.locator('.lcard__h .cnt'), 'QA19-33: Held counts it').toHaveText('1');
  await expect(held, 'QA19-33: Held lists it').toContainText('1 × Kheer not sent');
  // 5. the waiter decides: a new bill on T9 (the hub opens it only now)
  await held.getByRole('button', { name: 'Start a new bill on T9' }).click();
  await expect.poll(() => ordersOn('T9').length, 'the new bill on T9, by the waiter').toBe(2);
  await expect(held.locator('.lcard__h .cnt')).toHaveText('0');
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T9'));
  await expect(tile, 'nothing waits any more').not.toContainText('order not sent');
});

// ⚠️ QA19-5 (MAJOR): T7 › Add › Halwa Puri (here Kheer) › Send with the tablet cut: "Not sent yet · It will send when the
// hub is back"; the tablet back online — the round went at once (one ticket), yet the dialog still said "Not sent yet ·
// Send again" and a card "Your table T7 was released. Your order is kept as a draft" (both false). The dialog follows
// the queued send's real result ("Sent" with its time); no released / draft card when nothing was kept.
test('[golden service 33 · QA19-5] a queued round sent on reconnect: the dialog turns to Sent; no "released · kept as a draft" card', async ({ browser }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-5: fails on the base (fail first)');
  const { page: t, net } = await owaisOnNet(browser);
  await openFree(t, 'T7');
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Naan', 1);
  await ui.send(t);
  await expect.poll(() => ordersOn('T7').length, 'T7 has its first round').toBe(1);
  await seatedOnTablet(t, 'T7');
  await net.cut();
  await ui.openTable(t, 'T7', floorOf('T7'));
  await expect(addSlot(t), 'T7\'s Add slot').toBeVisible({ timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Kheer', 1);
  await t.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const d = t.locator('.dlg[role="dialog"]');
  await expect(d).toContainText('Not sent yet');
  await net.restore();
  await expect.poll(() => ordersOn('T7').length, 'the round went once').toBe(2);
  await expect(d, 'QA19-5: the dialog says Sent').not.toContainText('Not sent yet', { timeout: 10_000 });
  await expect(d.locator('#send-t')).toHaveText(/Sent/);
  await expect(t.getByText('was released'), 'QA19-5: no released card').toHaveCount(0);
  await expect(t.getByText('kept as a draft')).toHaveCount(0);
  expect(ordersOn('T7').length, 'one round, never two').toBe(2);
});

// ⚠️ QA19-34 (MAJOR; QA14-7 half fixed): T8 › 2 guests › Paye (here Kheer) › Floor › "T8's order isn't sent" › Keep it for
// T8. The T8 tile said plain "Free", the Held button had no count, and T8 opened with an empty order. Now: the tile
// "1 order not sent", Held counts it, and opening T8 offers "1 order not sent · Resume / Discard" before an empty order.
test('[golden service 34 · QA19-34] "Keep it for T8": the tile, the Held count, and reopening T8 offers Resume / Discard', async ({ request }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-34: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  expect((await tileOf(request, bilal, 'T8')).state, 'T8 is free').toBe('FREE');
  await openFree(t, 'T8');
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Kheer', 1);
  await t.locator('.top .tk-back').click();
  const guard = t.locator('.dlg[role="dialog"]');
  await expect(guard).toContainText('T8’s order isn’t sent');
  await guard.getByRole('button', { name: 'Keep it for T8' }).click();
  await expect(t).toHaveURL(/#\/tables/);
  const tile = t.getByRole('button', { name: /^T8(,|$)/ }).filter({ visible: true }).first();
  // ⚠️ 02a v1.1.33 DN-102 (QA25T-10): a held round's tile mark is "1 held" (was "1 order not sent", now the refused / restored rounds' only)
  await expect(tile.locator('[data-held-tile]'), 'QA19-34 / QA25T-10: the tile').toHaveText('1 held');
  await expect(t.getByRole('button', { name: /^Held/ }).filter({ visible: true }).first(), 'QA19-34: Held counts it').toContainText('1');
  // reopening T8 offers the kept order before an empty one
  await openFree(t, 'T8');
  await ui.startRound(t, 2);
  const kept = t.locator('[data-held-here]');
  await expect(kept, 'QA19-34: reopening offers it').toContainText('1 order not sent');
  await kept.getByRole('button', { name: 'Resume' }).click();
  await expect(kept).toHaveCount(0);
  await expect(t.locator('.cart')).toContainText('Kheer');
  await ui.send(t);
  await expect.poll(() => ordersOn('T8').length, 'sent once, by the tap').toBe(1);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T8'));
  await expect(tile.locator('[data-held-tile], [data-unsent-tile]'), 'nothing waits any more').toHaveCount(0);
});

// ------------------------------------------------------------------------------------------------ QA24 (dine lane)

/** the floor's Needs you rows of `table` (landscape: the side column), as their text */
async function needsRows(page: Page, table: string): Promise<string[]> {
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await expect(page.locator('.dn-ny__h').filter({ visible: true }).first()).toBeVisible();
  const rows = page.locator('.dn-nyr').filter({ visible: true }).filter({ has: page.locator('.dn-code', { hasText: new RegExp(`^${table}$`) }) });
  return (await rows.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
}
/** the open sheet's header state chip */
const sheetState = (page: Page) => ui.sheet(page).locator('[data-sheet-state]');

// ⚠️ 02a v1.1.32 DN-97 / DN-98 (QA24-4 MINOR; lead ruling 12 Dec): T1 at 23:37 (here T10) — round 1 handed over to Bilal,
// round 2's Chicken Karahi done and left at the Pass ("Ready to serve" not tapped). The QA saw the tile "With you · serve
// now" while Needs you read "All your tables are fine"; after "Served all 2" the tile and the sheet header read "Cooking ·
// 6 min" though the karahi sat done at the Pass. Now Needs you lists what the tile reads (the one tileFace), and food done
// at the Pass is Food ready on the tile, the sheet and Needs you. With it QA24-11: "Served (I took it)" never covers the
// dish name ("Chicken Karahi — Half").
test('[golden service 37 · QA24-4, QA24-11] With you is in Needs you; a dish done at the Pass is Food ready (never Cooking); Served (I took it) never covers its name', async ({ request }) => {
  test.fail(QA24_FAIL_FIRST, 'QA24-4: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  const table = 'T10';
  await openFree(t, table);
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Malai Boti', 1);
  await ui.addItem(t, 'Seekh Kabab ×6', 1);
  await ui.send(t);
  await minutes(1);
  await ui.cook(screens['kds:bbq']!.page, table, 'Malai Boti');
  await ui.cook(screens['kds:bbq']!.page, table, 'Seekh Kabab ×6');
  await ui.passReady(pass, table);
  await ui.passHandOver(pass, table, 'Bilal');
  await expect.poll(async () => (await tileOf(request, bilal, table)).handed_units, `${table}: round 1 handed`).toBe(2);
  // round 2: the karahi cooked, never readied or handed over — it stays at the Pass
  await ui.openTable(t, table, floorOf(table));
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.send(t);
  await minutes(1);
  // 23:37 (the karahi still cooking): the tile reads "With you · 1 round cooking" — and so does Needs you (it was "All
  // your tables are fine")
  await expect.poll(async () => (await tileOf(request, bilal, table)).cooking_rounds, `${table}: the karahi cooks`).toBe(1);
  await expect.poll(() => tileText(t, table), `${table}'s tile`).toContain('With you 1 round cooking');
  await expect.poll(() => needsRows(t, table), 'QA24-4: Needs you lists the With you table').toEqual([expect.stringContaining('With you · 1 round cooking')]);
  // the karahi done and left at the Pass ("Ready to serve" not tapped): Food ready on the tile (a Done re-reads the map)
  // and in Needs you, the box lists round 1 as With you
  await ui.cook(screens['kds:karahi']!.page, table, 'Chicken Karahi — Half');
  await expect.poll(async () => (await tileOf(request, bilal, table)).cooking_rounds, `${table}: nothing cooks`).toBe(0);
  expect((await tileOf(request, bilal, table)).ready_units, 'QA24-4: done at the Pass = Food ready').toBe(1);
  await expect.poll(() => tileText(t, table), `QA24-4: ${table}'s tile after the Done`).toContain('Food ready');
  await expect.poll(() => needsRows(t, table), 'QA24-4: Needs you reads the tile').toEqual([expect.stringContaining('Food ready')]);
  // QA24-11: the at-the-Pass row's button never covers the dish name
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-promise="ready"] [data-box-row="with_you"]'), 'round 1 is still With you').toContainText('Malai Boti');
  const dish = ui.sheet(t).locator('[data-at-pass-dish="Chicken Karahi — Half"]');
  await expect(dish, 'the karahi reads Ready at the Pass').toBeVisible();
  const nameOf = dish.locator('[data-at-pass-name]');
  const name = await nameOf.boundingBox();
  const took = await dish.locator('[data-served-took]').boundingBox();
  expect(name, 'the dish name is drawn').not.toBeNull();
  expect(took, 'Served (I took it) is drawn').not.toBeNull();
  // apart by at least 8 px beside the name, or on a line of its own under it (QA24-11: its edge sat on "Half", 0 px apart)
  const apart = took!.x - (name!.x + name!.width) >= 8 || name!.x - (took!.x + took!.width) >= 8 || took!.y >= name!.y + name!.height;
  expect(apart, `QA24-11: the button never covers "1 × Chicken Karahi — Half" (name ${JSON.stringify(name)}, button ${JSON.stringify(took)})`).toBe(true);
  expect(await nameOf.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'QA24-11: the name is not clipped').toBe(true);
  await ui.dismiss(t);
  await ui.openTable(t, table, floorOf(table));
  // "Served all 2": round 1 served; the karahi, done at the Pass, reads Food ready on the tile, the sheet and Needs you
  await ui.sheet(t).locator('[data-serve-all]').click();
  await expect.poll(async () => (await tileOf(request, bilal, table)).handed_units, `${table}: round 1 served`).toBe(0);
  expect((await tileOf(request, bilal, table)).ready_units, 'QA24-4: the hub counts the karahi at the Pass').toBe(1);
  await expect(sheetState(t), 'QA24-4: the sheet header').toHaveAttribute('data-sheet-state', 'ready');
  await expect(sheetState(t)).toHaveText('Food ready');
  await expect.poll(() => tileText(t, table), `QA24-4: ${table}'s tile`).toContain('Food ready');
  expect(await tileText(t, table), 'QA24-4: never Cooking').not.toContain('Cooking');
  await expect.poll(() => needsRows(t, table), 'QA24-4: Needs you reads Food ready').toEqual([expect.stringContaining('Food ready')]);
  // the waiter takes it from the Pass: Eating, off Needs you
  await ui.openTable(t, table, floorOf(table));
  await ui.sheet(t).locator('[data-at-pass-dish="Chicken Karahi — Half"] [data-served-took]').click();
  await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table}: karahi served`).toBe(0);
  await expect.poll(() => needsRows(t, table), 'nothing waits on T10').toEqual([]);
});

// ⚠️ 02a v1.1.32 DN-97 (QA24-4): T3 at 23:57 (here T11) — dishes handed over while two rounds still cooked: the tile read
// "With you · 2 rounds cooking", 7 handed dishes waited, and Needs you left T3 out. Needs you's row is the tile's face.
test('[golden service 38 · QA24-4] With you while rounds still cook: the Needs you row reads what the tile reads', async ({ request }) => {
  test.fail(QA24_FAIL_FIRST, 'QA24-4: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  const table = 'T11';
  await openFree(t, table);
  await ui.startRound(t, 2);
  await ui.addItem(t, 'Malai Boti', 1);
  await ui.send(t);
  await minutes(1);
  await ui.cook(screens['kds:bbq']!.page, table, 'Malai Boti');
  await ui.passReady(pass, table);
  await ui.passHandOver(pass, table, 'Bilal');
  await expect.poll(async () => (await tileOf(request, bilal, table)).handed_units, `${table}: round 1 handed`).toBe(1);
  for (const item of ['Chicken Karahi — Half', 'Naan']) {
    await ui.openTable(t, table, floorOf(table));
    await ui.startRound(t);
    await ui.addItem(t, item, 1);
    await ui.send(t);
  }
  await expect.poll(async () => (await tileOf(request, bilal, table)).cooking_rounds, `${table}: two rounds cook`).toBe(2);
  await expect.poll(() => tileText(t, table), `${table}'s tile`).toContain('With you 2 rounds cooking');
  await expect.poll(() => needsRows(t, table), 'QA24-4: Needs you lists T11 as its tile reads').toEqual([expect.stringContaining('With you · 2 rounds cooking')]);
});

// ⚠️ 02b v1.0.61 DN-B82 (QA24-6 MINOR): T4 (here T12) — Chicken Tikka's BBQ ticket printed at once (#042), yet "Remove items"
// offered it as free ("Remove 1 of 1 · not cooking yet"); the hub then answered "Its kitchen ticket printed — this is a void
// now". The dialog asks the hub's own printed check: a printed line reads "Ticket printed · use Void", never free; an
// unprinted line of the same order stays free.
test('[golden service 39 · QA24-6] Remove items: a line whose ticket printed is never offered as free; "Ticket printed · use Void"', async () => {
  test.fail(QA24_FAIL_FIRST, 'QA24-6: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const table = 'T12';
  await openFree(t, table);
  await ui.startRound(t, 2);
  // one round: the karahi (karahi station) and the tikka (BBQ), each on its own kitchen ticket
  await ui.addItem(t, 'Mutton Karahi — Half', 1);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  await expect.poll(() => ordersOn(table).length, `${table} sent`).toBe(1);
  const jobs = () => (g.hub.deps.db.prepare(`SELECT COUNT(*) AS n FROM print_jobs WHERE kind = 'kitchen' AND order_id IN (SELECT value FROM json_each(?))`).get(JSON.stringify(ordersOn(table).map((o) => o.order_id))) as { n: number }).n;
  await expect.poll(jobs, `${table}: both tickets are queued`).toBe(2);
  printerAnswers(table, true, 'Mutton Karahi — Half'); // the karahi's ticket printed, nobody tapped Start; the tikka's waits
  await ui.openTable(t, table, floorOf(table));
  // the printed karahi: its line offers Void, never Remove
  await ui.sheet(t).getByText('Mutton Karahi — Half', { exact: true }).first().click();
  await expect(t.getByRole('button', { name: /^Void/ }).first(), 'QA24-6: a printed line is a void').toBeVisible();
  await expect(t.getByRole('button', { name: /^Remove/ }), 'QA24-6: never a free removal').toHaveCount(0);
  await ui.dismiss(t);
  // the unprinted tikka: Remove opens the dialog; the karahi row there reads "Ticket printed · use Void", not a free tick
  await ui.openTable(t, table, floorOf(table));
  await ui.sheet(t).getByText('Chicken Tikka', { exact: true }).first().click();
  await t.getByRole('button', { name: /^Remove/ }).first().click();
  const pick = t.locator('.pick');
  const karahi = pick.locator('[data-line]', { hasText: 'Mutton Karahi — Half' });
  await expect(karahi, 'QA24-6: the printed line says why').toContainText('Ticket printed · use Void');
  await expect(karahi).not.toHaveAttribute('role', 'checkbox');
  await expect(pick.locator('[data-line]', { hasText: 'Chicken Tikka' }), 'the unprinted line stays free').toContainText('not cooking yet');
  await ui.dismiss(t);
});

// ------------------------------------------------------------------------------------------- QA25 (the waiter's tablet)

// ⚠️ 02b v1.0.62 DN-B83 / DN-B84 / DN-B86, 02a v1.1.33 DN-100 / DN-102 (QA25T-2, -5, -7, -10, -18; the tablet log, 11 Dec).
// (1) QA25T-2 MAJOR: T4 (here Family 1; every hall table is taken by an earlier step) had 2 × Chai (here Kheer) in the cart, Android Back closed the app, the cold start
// showed T4 "Seat at T4" with no cart. A kill / a reload runs no unmount: the page's start holds the cart, the floor reads
// "1 held", and reopening T4 offers it back. (2) QA25T-5 MAJOR: offline, a free table's cart is kept, its bar says the
// truth and its Send turns on by itself when the hub is back (a seated table's offline round: golden service 33;
// offline a free table's sheet offers only a disabled Take order, so the cart is opened first, then the hub drops).
// (3) QA25T-7: a paid table reads "To clean" on the tile and the sheet. (4) QA25T-18: the empty cart's ring is never
// clipped by its box.
test('[golden service 40 · QA25T-2, -5, -7, -18] a killed cart comes back held; offline a free table\'s cart waits, Send turns on with the hub; paid reads To clean', async ({ browser, request }) => {
  test.fail(QA25_FAIL_FIRST, 'QA25: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  // (4) the empty cart's ring sits inside its box (QA25T-18: its top was cut off)
  await openFree(t, 'Family 1');
  await ui.startRound(t, 2);
  const lines = t.locator('.lines').filter({ visible: true }).first();
  const ring = lines.locator('.empty .ring').first();
  await expect(ring).toBeVisible();
  const [box, r] = [await lines.boundingBox(), await ring.boundingBox()];
  expect(r!.y, 'QA25T-18: the ring is not clipped at the top').toBeGreaterThanOrEqual(box!.y - 0.5);
  expect(r!.y + r!.height, 'QA25T-18: nor at the bottom').toBeLessThanOrEqual(box!.y + box!.height + 0.5);
  // (1) a cart, then the app is killed (a reload: no unmount runs)
  await ui.addItem(t, 'Kheer', 2);
  await expect(t.locator('.cart')).toContainText('Kheer');
  await t.reload();
  bilal.token = await ui.signIn(t, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('Family 1'));
  const tileF = t.locator(`button[data-table="${tableId('Family 1')}"]`).filter({ visible: true }).first();
  await expect(tileF.locator('[data-held-tile]'), 'QA25T-2: the killed cart is held, on the tile').toHaveText('1 held', { timeout: 15_000 });
  await openFree(t, 'Family 1');
  await ui.startRound(t, 2);
  const kept = t.locator('[data-held-here]');
  await expect(kept, 'QA25T-2: reopening the table offers it').toContainText('1 order not sent');
  await kept.getByRole('button', { name: 'Resume' }).click();
  await expect(t.locator('.cart')).toContainText('Kheer');
  await ui.send(t);
  await expect.poll(() => ordersOn('Family 1').length, 'Family 1 sent once').toBe(1);
  // (3) the Kheer (counter, ready at fire) served, then paid → "To clean" on the tile and the sheet (one face)
  // ⚠️ 03b v1.0.48 KQ28-1 / 02a v1.1.35 DN-105 (owner ruling 11): the Kheer waits on the Pass, done — it goes out with the
  // card's hand-over, then the waiter serves it
  const pass = screens['pass']!.page;
  const kcard = newestCard(pass, 'Family 1');
  await ui.passCounterReady(kcard, 'Kheer'); // ⚠️ 03b v1.0.48 KQ28-6: the Pass person taps Ready first
  await kcard.getByRole('button', { name: 'Hand over' }).click({ timeout: 20_000 });
  await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
  await expect(pass.locator('[data-picker]')).toHaveCount(0);
  await ui.openTable(t, 'Family 1', floorOf('Family 1'));
  await ui.sheet(t).getByRole('button', { name: /^Served all \d+ to Family 1/ }).click({ timeout: 20_000 });
  // ⚠️ 03b v1.0.48 KQ28-1 / 02a v1.1.35 DN-105: the Kheer waits at the Pass (ready_units), never the counter
  await expect.poll(async () => { const x = await tileOf(request, bilal, 'Family 1'); return (x.ready_units ?? 0) + (x.counter_ready_units ?? 0); }, 'the Kheer served').toBe(0);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('Family 1'));
  await payAtHub(request, sana, 'Family 1');
  await expect.poll(() => tileText(t, 'Family 1'), 'QA25T-7: the tile').toContain('To clean');
  await ui.openTable(t, 'Family 1', floorOf('Family 1'));
  await expect(ui.sheet(t).locator('[data-sheet-state]'), 'QA25T-7: the sheet header').toContainText('To clean');
  await ui.markClean(t);
  await expect.poll(async () => (await tileOf(request, bilal, 'Family 1')).state, 'Family 1 is free again').toBe('FREE');
  // (2) offline on a free table: the cart is kept, the bar tells the truth, Send waits for the hub
  const { page: o, net } = await owaisOnNet(browser);
  await expect.poll(() => tileText(o, 'Family 1'), 'the tablet sees Family 1 free').toMatch(/\bFree\b/);
  // the cart is open on the free table when the hub drops (offline its sheet offers only a disabled Take order)
  await openFree(o, 'Family 1');
  await ui.startRound(o, 2);
  await ui.addItem(o, 'Naan', 1);
  await net.cut();
  await expect(o.getByText('Seating a new table needs the hub · rounds on seated tables wait here'), 'QA25T-5: the bar tells the truth').toBeVisible({ timeout: 15_000 });
  const send = o.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first();
  await expect(send, 'QA25T-5: a free table cannot be seated offline').toBeDisabled();
  await net.restore();
  await expect(send, 'QA25T-5: Send turns on by itself when the hub is back').toBeEnabled({ timeout: 20_000 });
  await expect(o.locator('.cart')).toContainText('Naan');
  await send.click();
  await expect.poll(() => ordersOn('Family 1').length, 'QA25T-5: sent once, nothing lost').toBe(2);
});
