import { expect, test } from '@playwright/test';
import { floorOf, PEOPLE, STATIONS, tableId } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, EXPECT, g, Reply, tileOf, bilal, owais, screens, imranOnPhone, minutes, tileSaysAsked, askedOnDesk, freeTable, anyFrom, openFree } from './02-golden-service-shared';

// THE GOLDEN SERVICE · chunk b: golden 6 – 10 (10 hands over the T12 food golden 9 (c) left on the Pass: same chunk). The story, the rules and every helper are 02-golden-service-shared.ts's.
// ⚠️ owner 2026-12-09 (CI speed): the one long golden service file is split into chunks (02-golden-service-a … -f) that run
// in parallel CI shards. Each chunk boots its OWN fresh dine-in hub (goldenService()): no chunk reads another's state or
// depends on file order. Every test, assertion and title is the golden service's, unchanged.
// HOW TO ADD A GOLDEN STEP: append it to the last chunk while that chunk runs under ~3 min on CI (tools/ci/e2e-timings.json,
// tablet-landscape); when it is full, start the next letter (this header + goldenService()) and add the file to
// tools/ci/e2e-timings.json after its first CI run (02-golden is in the lane set of tools/ci/e2e-shard.mjs). A step that
// needs an earlier step's state goes into that step's chunk, or builds the state itself through the screens / commands
// (never written to the DB). New helpers go into 02-golden-service-shared.ts.
// FAIL FIRST (the golden day's QA process): a QA round's new steps take its flag, as the golden day's (GD_QA16_FAIL_FIRST,
// GD_QA17_FAIL_FIRST): `const QA18_FAIL_FIRST = process.env['GD_QA18_FAIL_FIRST'] === '1';` in the chunk and
// `test.fail(QA18_FAIL_FIRST, '<ids>: fails on the base (fail first)')` as the step's first line; the plain run is the gate.

goldenService();

// ------------------------------------------------------------------------------------------------ 6. Call waiter across teams

test('[golden service 6 · D1-41, D1-11] T9 (Owais\'s): Call waiter from Bilal\'s tablet reaches the holder; the alert names the table', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t2, 'T9', floorOf('T9'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Fresh Lime', 1);
  await ui.send(t2);
  const since = g.now();
  await ui.openTable(t1, 'T9', floorOf('T9'));
  const toast = await ui.callWaiter(t1);
  await ui.dismiss(t1);
  const calls = g.alerts(since).filter((a) => a.kind === 'call_waiter');
  expect.soft(calls.length, `one call (${toast})`).toBe(1);
  expect.soft(calls[0]?.staff, 'D1-41: to the holder').toContain(owais.staff_id);
  expect.soft(calls[0]?.values['table_label'], 'D1-11: names the table').toBe('T9');
  void request;
});

// ------------------------------------------------------------------------------------------------ 7. another waiter's locked table

test('[golden service 7 · D1-8] T3 (Bilal\'s, seated, locked): Owais cannot clean it; a manager with force-release-table-lock can', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t1, 'T3', floorOf('T3'));
  // ⚠️ 02a v1.1.14 DN-6: Take order books nothing until the first Send; Seat now seats T3 with no order
  await ui.seatOnly(t1);
  const tile = await tileOf(request, owais, 'T3');
  expect(tile.seating_id, 'T3 is seated').not.toBeNull();
  // ⚠️ 02a v1.1.16 DN-23: on Owais's tablet Guests left is greyed "Bilal's table" — a tap says why and sends nothing
  await ui.openTable(t2, 'T3', floorOf('T3'));
  let cleans = 0;
  const count = (r: { method(): string; url(): string }) => {
    if (r.method() === 'POST' && r.url().endsWith('/commands/clean-table')) cleans += 1;
  };
  t2.on('request', count);
  const row = await ui.moreRow(t2, 'guests_left');
  await expect.soft(row, 'D1-8: greyed on another\'s table').toHaveAttribute('aria-disabled', 'true');
  await expect.soft(row.locator('small')).toHaveText('Bilal’s table');
  await row.click({ force: true }); // aria-disabled: a tap still says why
  await expect.soft(t2.locator('.toast, [role="status"]', { hasText: 'Bilal’s table' }).first(), 'D1-8: the tap says why').toBeVisible();
  await t2.waitForTimeout(800);
  t2.off('request', count);
  expect.soft(cleans, 'D1-8: nothing sent from the greyed row').toBe(0);
  await ui.dismiss(t2);
  // the hub refuses it all the same (a stale screen, another client)
  const r = await owais.command(request, 'CleanTable', { table_id: tile.table_id, seating_id: tile.seating_id });
  expect.soft(r.status, 'D1-8: refused').toBe(409);
  expect.soft(r.body.error?.code).toBe('TABLE_NOT_YOURS');
  expect.soft((await tileOf(request, owais, 'T3')).state, 'D1-8: still seated').toBe('SEATED');

  // ⚠️ 02a v1.1.16 DN-27 (review H-11): Imran (manager) is ordering at T3 on his phone; Bilal's Guests left → Clean anyway
  // → 409 TABLE_NOT_YOURS { locked_by Imran } → the plain message by the refusal's ids; nothing else changes
  // ⚠️ 02a v1.1.22 DN-71 (QA16-14): Seat now gave Bilal's lock back at once — nobody is ordering, nothing to let go of
  await expect.poll(async () => (await tileOf(request, owais, 'T3')).lock ?? null, { message: 'DN-71: Seat now holds no lock' }).toBeNull();
  const imran = imranOnPhone();
  await expect.poll(async () => (await imran.command(request, 'OpenTable', { table_id: tile.table_id, seating_id: tile.seating_id })).status, { message: 'Imran takes the free lock' }).toBe(200);
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T3'));
  await expect(t1.locator('section.tv[role="dialog"]')).toHaveCount(0);
  await ui.openTable(t1, 'T3', floorOf('T3'));
  await expect(t1.locator('section.tv[role="dialog"]')).toContainText('Imran');
  const answer = t1.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith('/commands/clean-table'));
  await ui.markClean(t1);
  const reply = await answer;
  expect.soft(reply.status(), 'D1-8: the holder under another\'s lock → refused').toBe(409);
  const err = ((await reply.json()) as Reply['body']).error;
  expect.soft(err?.code).toBe('TABLE_NOT_YOURS');
  expect.soft(err?.details?.['locked_by_staff_id']).toBe(PEOPLE.imran.staff_id);
  const msg = t1.locator('.dlg[role="dialog"] [data-not-yours]');
  await expect.soft(msg, 'D1-8: TABLE_NOT_YOURS named by the refusal\'s ids').toHaveText('Imran is ordering at T3 — ask Imran or a manager.');
  await t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'OK' }).click();
  await expect(msg).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T3')).state, 'D1-8: still seated').toBe('SEATED');
});

test('[golden service 8 · QA2 D2-2 / D2-17 / D2-12, 02a v1.1.17 DN-31, DN-5] the ask lives on the bill: an unpaid ask survives a round and a join and Paid clears it (T4 + T6); a new bill after Paid is never born asked (T10)', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;

  // case B (DN-5 stays): T4 asks; a new round and a join keep the ask; Paid ends it
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.askForBill(t1);
  const t4 = await tileOf(request, bilal, 'T4');
  expect.soft(t4.bill_requested_at, 'T4 asked').not.toBeNull();
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Roghni Naan', 1);
  await ui.send(t1);
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'DN-5: an unpaid ask survives a new round').not.toBeNull();
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.joinTable(t1, 'T6');
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'DN-5: an unpaid ask survives a join').not.toBeNull();
  expect.soft(await tileSaysAsked(t1, t4.table_id, floorOf('T4')), 'the tile says Bill asked').toBe(true);
  expect.soft(await askedOnDesk(request, 'T4 + T6'), 'Waiting to pay lists the asked bill').not.toBeNull();
  await ui.payAtCounter(screens['counter1']!.page, 'T4 \\+ T6'); // the helper reads the name as a regex
  await minutes(1);
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'D2-2: Paid clears the ask').toBeNull();
  expect.soft(await tileSaysAsked(t1, t4.table_id, floorOf('T4')), 'D2-12: a paid tile never shows Bill asked').toBe(false);

  // case A (D2-2 / D2-17): T10 asks, a round is on the order screen while the counter takes the money; "Start a new bill"
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Tikka', 1);
  await ui.send(t2);
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.askForBill(t2);
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Roghni Naan', 1);
  await ui.payAtCounter(screens['counter1']!.page, 'T10');
  await t2.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const notice = t2.locator('[data-held-paid]');
  await expect(notice, 'the round is refused: the bill was paid').toBeVisible({ timeout: 15_000 });
  await notice.getByRole('button', { name: 'Start a new bill' }).click();
  await expect(notice).toHaveCount(0);
  await t2.getByRole('button', { name: /^Done$/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await minutes(1);
  const t10 = await tileOf(request, owais, 'T10');
  expect.soft(t10.seating_id, 'the new bill is open on T10').not.toBeNull();
  expect.soft(t10.bill_requested_at, 'D2-2: a new bill is never born asked').toBeNull();
  expect.soft(await tileSaysAsked(t2, t10.table_id, floorOf('T10')), 'D2-17: the new bill\'s tile does not say Bill asked').toBe(false);
  expect.soft(await askedOnDesk(request, 'T10'), 'D2-0b: Waiting to pay never lists a bill nobody asked for').toBeNull();
});

// ------------------------------------------------------------------------------------------------ 9. the bill and the table
// ⚠️ 02a v1.1.18 DN-47 – DN-51, 03b v1.0.27 KQ12-1 (QA12-1 BLOCKER, QA12-4): paying closes the bill, never the table.
test('[golden service 9 · QA12-1, QA12-4, 02a v1.1.18 DN-47 – DN-51] (a) pay while the karahi cooks → "Paid · 1 coming" → Serve → "Paid" → Start a new bill → pay → Mark clean; (b) pay with all served → "Paid" + Mark clean (Family 1 again); (c) Mark clean with 1 unserved → warning → it stays on the Pass, labelled', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  const word = (page: typeof t1) => ui.sheet(page).locator('.tv__m .st');
  const slots = async (page: typeof t1) => ui.sheet(page).locator('[data-slot]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-slot')));

  // (a) Family 1: the karahi cooks while the counter takes the money
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Karahi — Half', 1, { options: ['Hot'] });
  await ui.send(t1);
  await ui.startCooking(screens['kds:karahi']!.page, 'Family 1', 'Chicken Karahi');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  const a1 = await tileOf(request, bilal, 'Family 1');
  expect.soft(a1.state, '(a) paid is not free').toBe('NEEDS_CLEANING');
  expect.soft(a1.food_pending, '(a) food coming').toBe(true);
  expect.soft(a1.unserved_count, '(a) 1 coming').toBe(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(a) the sheet says Paid · 1 coming').toHaveText('Paid · 1 coming');
  expect.soft(await slots(t1), '(a) Start a new bill · Serve · Bill · Clean').toEqual(['add', 'serve', 'bill', 'clean']);
  await expect.soft(ui.sheet(t1).locator('button[data-slot="bill"]'), '(a) Bill greyed "Paid"').toHaveAttribute('aria-disabled', 'true');
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(a) no Mark clean on top while food is coming').toHaveCount(0);
  await expect.soft(ui.sheet(t1).getByText('Chicken Karahi — Half').first(), '(a) the round lines show').toBeVisible();
  // the karahi lands: Serve from the paid sheet
  await ui.cook(screens['kds:karahi']!.page, 'Family 1', 'Chicken Karahi');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  // ⚠️ 02a v1.1.31 DN-94 (QA23-1): Served all covers only what the Pass handed over — the Pass hands it to Bilal first
  await ui.passHandOver(screens['pass']!.page, 'Family 1', 'Bilal');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  const serve = ui.sheet(t1).locator('button[data-slot="serve"]');
  await expect(serve).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to Family 1/ }).click();
  await expect.soft(word(t1), '(a) served → Paid').toHaveText('To clean', { timeout: 15_000 }); // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): one label, was "Paid"
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(a) Paid: Mark clean on top').toHaveText('Mark clean');
  const a2 = await tileOf(request, bilal, 'Family 1');
  expect.soft([a2.state, a2.food_pending], '(a) Paid, nothing coming, no auto-close').toEqual(['NEEDS_CLEANING', false]);
  // Start a new bill: a drink on the same seating — a new bill, never born asked; the paid bill stays paid
  await ui.sheet(t1).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click();
  await expect(t1).toHaveURL(/#\/order\/dine_in\//);
  await ui.addItem(t1, 'Mint Margarita', 1);
  await ui.send(t1);
  await minutes(1);
  const a3 = await tileOf(request, bilal, 'Family 1');
  expect.soft(a3.seating_id, '(a) the same seating').toBe(a1.seating_id);
  expect.soft(a3.state, '(a) the new bill is open').not.toBe('NEEDS_CLEANING');
  expect.soft(a3.bill_requested_at, '(a) the new bill is never born "Bill asked"').toBeNull();
  // the drink comes and is served (a fired, unserved line would read "Paid · 1 coming" again after this bill)
  await ui.cook(screens['kds:drinks']!.page, 'Family 1', 'Mint Margarita');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  await ui.passHandOver(screens['pass']!.page, 'Family 1', 'Bilal'); // ⚠️ 02a v1.1.31 DN-94 (QA23-1)
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to Family 1/ }).click();
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(a) the second bill paid → Paid').toHaveText('To clean', { timeout: 15_000 }); // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): one label, was "Paid"
  await ui.markClean(t1);
  expect.soft((await tileOf(request, bilal, 'Family 1')).state, '(a) Mark clean frees it').toBe('FREE');

  // (b) Family 1 again (free after (a); T3 is still held by golden service 7): everything served, then paid → "Paid" with Mark clean on top
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.cook(screens['kds:bbq']!.page, 'Family 1', 'Chicken Tikka');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.markServed(t1, 'Chicken Tikka');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(b) Paid').toHaveText('To clean', { timeout: 15_000 }); // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): one label, was "Paid"
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(b) Mark clean is the main action').toHaveText('Mark clean');
  const cleanAnswer = t1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await ui.markClean(t1);
  expect.soft((await cleanAnswer).status(), '(b) nothing unserved → cleaned at once').toBe(200);
  expect.soft((await tileOf(request, bilal, 'Family 1')).state, '(b) free').toBe('FREE');

  // (c) T12: paid with the Seekh Kabab still on the grill → Mark clean warns; Clean anyway; it stays on the Pass, labelled
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Seekh Kabab ×6', 1);
  await ui.send(t2);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.askForBill(t2);
  await ui.payAtCounter(screens['counter1']!.page, 'T12');
  await minutes(1);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markClean(t2);
  const warn = ui.frame(t2, 'CleanWarn');
  await expect.soft(warn.locator('[role="alert"] b'), `(c) ${EXPECT.notServed(1)}`).toHaveText(EXPECT.notServed(1));
  const anyway = t2.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await warn.locator('.dn-sh__f button', { hasText: /^Clean anyway$/ }).click();
  const sentAnyway = await anyway;
  expect.soft(sentAnyway.status(), '(c) Clean anyway is accepted').toBe(200);
  expect.soft((sentAnyway.request().postDataJSON() as { payload: { unserved_ok?: boolean } }).payload.unserved_ok, '(c) with unserved_ok').toBe(true);
  await expect(warn).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T12')).state, '(c) the table is free').toBe('FREE');
  const card = ui.passCard(screens['pass']!.page, 'T12').last();
  await expect.soft(card, '(c) the Seekh Kabab stays on the Pass').toContainText('Seekh Kabab');
  await expect.soft(card.locator('[data-cleared]'), '(c) labelled "T12 · table cleared: pack or hand over"').toHaveText(EXPECT.cleared, { timeout: 15_000 });
  // the grill finishes: still handed over from the Pass, still labelled
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab');
  await expect.soft(card.locator('[data-cleared]'), '(c) still labelled once ready').toHaveText(EXPECT.cleared);
});

// ⚠️ 03b v1.0.28 KQ13-3 (QA13-3 MAJOR): golden 9 (c) left T12's Seekh Kabab on the Pass, labelled "table cleared"
test('[golden service 10 · QA13-3] the cleared T12\'s food handed over at the Pass is finished by the hand-over: off the Pass, served, nothing waits for a Served on a free table', async () => {
  const pass = screens['pass']!.page;
  const card = ui.passCard(pass, 'T12').last();
  await expect(card).toContainText('Seekh Kabab');
  if (!(await card.locator('.pc__rdy').isVisible())) await ui.passReady(pass, 'T12');
  await card.locator('.btn--hand').click();
  await pass.locator('.rcv', { hasText: 'Bilal' }).click();
  await expect(card, 'QA13-3: the hand-over finishes it — off the Pass').toHaveCount(0, { timeout: 15_000 });
  const kabab = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.bbq.station_id && g.state().orders[l.order_id]?.table_id === tableId('T12'));
  expect(kabab.length, 'the T12 kabab line').toBeGreaterThan(0);
  expect(kabab.every((l) => l.stage === 'served'), 'QA13-3: served by the hand-over').toBe(true);
});

// ------------------------------------------------------------------------------------------------ 30. "<name> ordering" before the first send
// (moved from the one long file, unchanged; it frees its own table with freeTable)

// ⚠️ 02a v1.1.25 DN-78 (QA17-7, lead ruling): "<name> ordering" before the first send — the tester's steps. Bilal opens the
// order screen on a free table (nothing sent: no seating, DN-6); Owais's tablet shows "Bilal ordering" on its tile; Owais
// taps it → "Bilal is ordering at T1 · Seat anyway?" with Cancel the default; Cancel → nothing; Seat anyway → the seat
// sheet (never blocked). Bilal leaves the order screen → the label goes on Owais's tablet, live.
test('[golden service 30 · QA17-7] Bilal starts a free table (order screen, nothing sent) → Owais sees "Bilal ordering"; Owais taps it → "Bilal is ordering at <T> · Seat anyway?" (Cancel default); Seat anyway → the seat sheet; Bilal leaves → the label goes', async ({ request }) => {
  const { table } = await freeTable(request, anyFrom(['T1', 'T2', 'T4', 'T5', 'T6', 'T7']));
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  const floor = floorOf(table);
  await openFree(t1, table);
  await ui.startRound(t1);
  await expect.poll(async () => (await tileOf(request, owais, table)).ordering?.name, 'DN-78: the hub has Bilal ordering at the free table').toBe('Bilal');
  expect((await tileOf(request, owais, table)).state, 'DN-6: nothing seated').toBe('FREE');
  await t2.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  const tileBtn = t2.getByRole('button', { name: new RegExp(`^${table}(,|$)`) }).filter({ visible: true }).first();
  await expect(tileBtn, 'QA17-7: Owais sees "Bilal ordering" on the tile').toContainText('Bilal ordering', { timeout: 15_000 });
  await tileBtn.click();
  const dlg = t2.locator('.dlg[role="dialog"]');
  await expect(dlg, 'QA17-7: Owais is asked first').toContainText(`Bilal is ordering at ${table} · Seat anyway?`);
  await expect(dlg.getByRole('button', { name: 'Cancel' }), 'QA17-7: Cancel is the default').toBeFocused();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(ui.sheet(t2)).toHaveCount(0);
  await tileBtn.click();
  await dlg.getByRole('button', { name: 'Seat anyway' }).click();
  await expect(ui.sheet(t2).locator('[data-seat-sheet]'), 'QA17-7: Seat anyway → the seat sheet (never blocked)').toBeVisible();
  await t2.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  await expect(ui.sheet(t2)).toHaveCount(0);
  // Bilal leaves the order screen (nothing sent) → the presence ends: gone on Owais's tablet, live
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  await expect(tileBtn, 'QA17-7: Bilal left → no "Bilal ordering"').not.toContainText('Bilal ordering', { timeout: 15_000 });
  expect((await tileOf(request, owais, table)).ordering ?? null, 'DN-78: the presence ended').toBeNull();
  expect((await tileOf(request, owais, table)).state).toBe('FREE');
});
