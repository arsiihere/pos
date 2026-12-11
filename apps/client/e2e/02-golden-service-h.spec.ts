import { expect, test, type Page } from '@playwright/test';
import { floorOf, itemId, PEOPLE, tableId } from './02-dine-fixture';
import { netOf, type Net } from './helpers/net';
import * as ui from './helpers/dine-ui';
import { goldenService, g, tileOf, bilal, owais, sana, screens, minutes, openFree, payAtHub, ordersOn } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk h: the QA19 steps (lane-05/orders-qa19-fix). The story, the rules and every helper are
// 02-golden-service-shared.ts's; this chunk boots its OWN fresh dine-in hub (goldenService()).
// FAIL FIRST: `GD_QA19_FAIL_FIRST=1` marks each QA19 step `test.fail` (they fail on the base); the plain run is the gate.
// `GD_QA23_FAIL_FIRST=1` does the same for the QA23 step (golden service 36). A new step goes into the last chunk while
// it runs under ~3 min on CI, else into a new chunk (README of 02-golden-service-shared.ts).

goldenService();
const QA19_FAIL_FIRST = process.env['GD_QA19_FAIL_FIRST'] === '1';
const QA23_FAIL_FIRST = process.env['GD_QA23_FAIL_FIRST'] === '1';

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
    await pass.locator('.dlg[role="dialog"] .rcv', { hasText: 'Bilal' }).click();
    await expect(pass.locator('.dlg[role="dialog"] .rcvs')).toHaveCount(0);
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
  await pass.locator('.dlg[role="dialog"] .rcv', { hasText: 'Bilal' }).click();
  await expect(pass.locator('.dlg[role="dialog"] .rcvs')).toHaveCount(0);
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
    await pass.locator('.dlg[role="dialog"] .rcv', { hasText: 'Bilal' }).click();
    await expect(pass.locator('.dlg[role="dialog"] .rcvs')).toHaveCount(0);
    await expect.poll(async () => (await tileOf(request, bilal, c.table)).handed_units, `${c.table}: round 1 handed`).toBe(c.n);
    // round 2: cooked, never readied or handed over — it stays on the Pass
    await ui.openTable(t, c.table, floorOf(c.table));
    await ui.startRound(t);
    await ui.addItem(t, c.second, 1);
    await ui.send(t);
    await minutes(1);
    await ui.cook(screens[`kds:${c.station}`]!.page, c.table, c.second);
    await expect(ui.passCard(pass, c.table).filter({ hasText: c.second }), `${c.table}: round 2 on the Pass`).toHaveCount(1);
  }
  for (const c of cases) {
    await ui.openTable(t, c.table, floorOf(c.table));
    const box = ui.sheet(t).locator('[data-promise="with_you"]');
    await expect(box, `QA23-1: ${c.table}'s box`).toContainText(`${c.n} dish`);
    await expect(box.locator('[data-ready-names]'), 'QA23-1: With you lists round 1 only').toHaveText(`${c.n} × ${c.first}`);
    await expect(ui.sheet(t).locator(`[data-at-pass-dish="${c.second}"]`), 'QA23-1: round 2 reads Ready at the Pass').toContainText(`1 × ${c.second}`);
    await expect(ui.sheet(t).locator('[data-at-pass]'), 'QA23-1: under "Ready at the Pass"').toContainText('Ready at the Pass');
    const serveAll = ui.sheet(t).locator('[data-serve-all]');
    await expect(serveAll, 'QA23-1: Served all covers only what was handed over').toHaveText(`Served all ${c.n} to ${c.table}`);
    await serveAll.click();
    await expect.poll(async () => (await tileOf(request, bilal, c.table)).handed_units, `${c.table}: round 1 served`).toBe(0);
    // the Pass still holds round 2, and the hub never served it
    await expect(ui.passCard(pass, c.table).filter({ hasText: c.second }), `QA23-1: ${c.table}'s round 2 is still on the Pass`).toHaveCount(1);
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
  await expect(tile.locator('[data-unsent-tile]'), 'QA19-34: the tile').toHaveText('1 order not sent');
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
  await expect(tile.locator('[data-unsent-tile]'), 'nothing waits any more').toHaveCount(0);
});
