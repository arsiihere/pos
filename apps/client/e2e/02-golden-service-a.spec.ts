import { expect, test } from '@playwright/test';
import { floorOf, STATIONS } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, EXPECT, g, Reply, tileOf, payAtHub, tickets, bilal, owais, sana, screens, minutes } from './02-golden-service-shared';

// THE GOLDEN SERVICE · chunk a: golden 1 – 5. The story, the rules and every helper are 02-golden-service-shared.ts's.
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

// ------------------------------------------------------------------------------------------------ 1. the golden order

test('[golden service 1 · D1-1, D1-12, D1-13, D1-17, D1-19, D1-27] T7: modifiers, multi-qty and notes → every unit cooked → Pass → Served; the tickets print "-" bullets and one ready time', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const mark = g.mark();
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Karahi — Half', 1, { options: ['Hot'], note: 'less oil, no ginger' });
  await ui.addItem(t1, 'Malai Boti', 2, { options: ['Extra chutney'] });
  await ui.addItem(t1, 'Naan', 4, { options: ['Add butter'] });
  await ui.addItem(t1, 'Fresh Lime', 2);
  await ui.addItem(t1, 'Raita', 1);
  await ui.orderNote(t1, 'Guest allergic to peanuts');
  await ui.send(t1);
  await minutes(1);

  // the karahi fires at once (the longest cook); the rest later, "food together"
  const karahi = tickets(mark, 'karahi');
  expect.soft(karahi.length, 'one Karahi ticket').toBe(1);
  expect.soft(karahi[0]!.text).toMatch(EXPECT.modLine('Hot'));
  expect.soft(karahi[0]!.text).toMatch(EXPECT.modLine('NOTE: less oil, no ginger'));
  expect.soft(karahi[0]!.text).toContain('Guest allergic to peanuts');
  expect.soft(karahi[0]!.text, 'D1-27: no "?" / "»" bullet').not.toMatch(EXPECT.badBullets);
  await ui.cook(screens['kds:karahi']!.page, 'T7', 'Chicken Karahi');

  // the rest fires as the karahi's end comes near; every unit is cooked on its station
  for (let i = 0; i < 18; i += 1) await minutes(1);
  await ui.cook(screens['kds:bbq']!.page, 'T7', 'Malai Boti');
  await ui.cook(screens['kds:tandoor']!.page, 'T7', 'Naan');
  await ui.cook(screens['kds:drinks']!.page, 'T7', 'Fresh Lime');
  for (const st of ['bbq', 'tandoor', 'drinks'] as const) {
    const t = tickets(mark, st);
    expect.soft(t.length, `one ${st} ticket`).toBe(1);
    expect.soft(t[0]!.text, `D1-27 ${st}`).not.toMatch(EXPECT.badBullets);
  }
  expect.soft(tickets(mark, 'bbq')[0]!.text).toMatch(EXPECT.modLine('Extra chutney'));
  expect.soft(tickets(mark, 'tandoor')[0]!.text).toMatch(EXPECT.modLine('Add butter'));
  // D1-17: one ready time on every ticket of the round
  const readyBy = [...new Set((['karahi', 'bbq', 'tandoor', 'drinks'] as const).map((st) => /READY BY\s+(\S+ [AP]M)/.exec(tickets(mark, st)[0]!.text)?.[1] ?? 'none'))];
  expect.soft(readyBy.length, `D1-17: one READY BY on every ticket (${readyBy.join(', ')})`).toBe(1);

  // D1-19: the counter's Raita (no screen, no printer) ~~is done the moment it fires (03a EQ1-7): never in the kitchen,
  // never late, never blocking Ready~~. ⚠️ 03a v1.2.24 LN-10 / 03b v1.0.48 KQ28-6 (owner ruling 12): it is started at its
  // fire (never in the kitchen: no Start) and the Pass person taps Ready on its row. (The tablet's "sent to kitchen" text is
  // 02b's read model: not this lane.)
  const view = await bilal.query<{ orders: Array<{ lines: Array<{ name: string; order_item_id: string }> }> }>(request, `seating-orders?seating_id=${encodeURIComponent((await tileOf(request, bilal, 'T7')).seating_id!)}`);
  const raita = view.orders.flatMap((o) => o.lines).find((l) => l.name === 'Raita');
  expect.soft(g.state().lines[raita?.order_item_id ?? '']?.stage, 'LN-10: Raita started at its fire, never waiting for a Start').toBe('cooking');

  // the Pass: every fired line done → Ready to serve; all four naans on one row
  const pass = screens['pass']!.page;
  const card = ui.passCard(pass, 'T7');
  await ui.passCounterReady(card, 'Raita'); // ⚠️ KQ28-6: the Pass person marks the counter's Raita ready
  expect.soft(g.state().lines[raita?.order_item_id ?? '']?.stage, 'KQ28-6: Raita done by its Ready tap').toMatch(/^(done|served)$/);
  await expect(card).toContainText(/Naan\s*×\s*4/); // ⚠️ 03b v1.0.26 KQ2-4 (QA2 D2-41 / D2-33): the quantity on the name line with "×" — ⚠️ v1.0.45 KR3-1: after the name ("Naan ×4")
  await ui.passReady(pass, 'T7');
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.markServed(t1, 'Naan', { allReady: true }); // ⚠️ 02a v1.1.31 DN-96 (3): the Pass's dishes ticked on purpose

  // Ask for bill on the tablet; pay at Counter 1 (cash, exact); then Mark clean → Free
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'T7');
  expect.soft((await tileOf(request, bilal, 'T7')).food_pending, 'every item served: no food pending').toBe(false);
  await ui.openTable(t1, 'T7', floorOf('T7'));
  // ⚠️ 02a v1.1.17 DN-46 (lead 2026-12-07): the open sheet turns To clean at the BillClosed frame and then stays put —
  // the same Mark clean button, no More slot, for 5 s
  const paidSheet = ui.sheet(t1);
  const markBtn = paidSheet.getByRole('button', { name: /^Mark clean/ });
  await expect(markBtn).toBeVisible({ timeout: 10_000 });
  const handle = await markBtn.elementHandle();
  await t1.waitForTimeout(5_000);
  expect(await handle!.evaluate((el) => el.isConnected), 'DN-46: the paid sheet never re-mounts').toBe(true);
  await expect(paidSheet.locator('button[data-slot="more"]')).toHaveCount(0);
  await ui.markClean(t1);
  expect.soft((await tileOf(request, bilal, 'T7')).state).toBe('FREE');

  // D1-1: nothing of T7 fires or prints again
  const after = g.mark();
  await minutes(30);
  expect.soft(g.slips(after).filter((s) => s.kind !== 'document'), 'D1-1: no ticket after Served').toEqual([]);
  for (const id of Object.keys(g.state().lines)) {
    const l = g.state().lines[id]!;
    if (l.order_id.length > 0 && ['added', 'cooking'].includes(l.stage)) expect.soft(l.stage, `D1-1: line ${id} left in the kitchen`).toBe('served');
  }
});

// ------------------------------------------------------------------------------------------------ 2. Hold → Paid

test('[golden service 2 · D1-2, D1-3] T12: a held round fired by payment reaches its station LIVE marked PAID; the paid table shows "Paid · 3 coming" and Mark clean warns while food is in the kitchen (Cancel sends nothing)', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Tikka', 1);
  await ui.send(t2);
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Chicken Tikka');
  await ui.passReady(screens['pass']!.page, 'T12');
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markServed(t2, 'Chicken Tikka');
  // round 2 is held on the bill
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Seekh Kabab ×6', 1);
  await ui.addItem(t2, 'Roghni Naan', 2);
  await ui.hold(t2);
  await ui.dismiss(t2);
  const mark = g.mark();
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.askForBill(t2);
  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): the counter's pay screen now asks first (Send now / Remove from bill; golden day
  // steps 14 + 38). This step proves the hub's own net, unchanged: a bill paid with a held round fires it marked PAID (D1-3,
  // QA12-6), so Sana pays T12 straight at the hub, the way a queued pay from a counter arrives.
  await payAtHub(request, sana, 'T12');
  await minutes(1);

  // D1-3: the held round reaches the BBQ and Tandoor screens live, marked PAID; so does the Pass
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab'), 'D1-3: held Seekh Kabab live on BBQ').toBeVisible();
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab'), 'D1-3: marked PAID').toContainText(EXPECT.paid);
  await expect.soft(ui.kdsRow(screens['kds:tandoor']!.page, 'T12', 'Roghni Naan'), 'D1-3: marked PAID').toContainText(EXPECT.paid);
  // ⚠️ 03b v1.0.45 KR3-3: the card head's type line reads "Dine-in · Paid" (was the PAID tag)
  await expect.soft(ui.passCard(screens['pass']!.page, 'T12').last().locator('.pc__ty'), 'D1-3: the Pass shows Paid').toContainText('Dine-in · Paid');
  expect.soft(tickets(mark, 'bbq').length, 'the held round prints at BBQ').toBeGreaterThan(0);

  // D1-2: paid is not free; the tile says food is coming; Mark clean is refused with the count
  const tile = await tileOf(request, owais, 'T12');
  expect.soft(tile.state, 'D1-2: a paid table with food in the kitchen is not free').not.toBe('FREE');
  expect.soft(tile.food_pending, `D1-2: ${EXPECT.paidFoodComing}`).toBe(true);
  expect.soft(tile.unserved_count, 'D1-2: Seekh Kabab + 2 Roghni Naan unserved').toBe(3);
  // ⚠️ 02a v1.1.16 DN-27 / v1.1.18 DN-49 (frame CleanWarn): Mark clean on Owais's tablet; the hub's refusal is shown
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await expect.soft(ui.sheet(t2).locator('.tv__m .st'), 'QA12-1: the sheet says Paid · 3 coming').toHaveText('Paid · 3 coming');
  // ⚠️ 02b v1.0.46 DN-B49 / 02a v1.1.18 DN-50 (QA12-6): the held round Paid fired is never silent
  await expect.soft(ui.sheet(t2).locator('[data-paid-sent]'), 'QA12-6: the sheet says the held round went with Paid').toHaveText('Held items sent: bill paid');
  await expect.soft(ui.sheet(t2).locator('[data-held-sent]').first(), 'QA12-6: its chip reads Sent').toHaveText('Sent');
  const answer = t2.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await ui.markClean(t2);
  const reply = await answer;
  const refused = { status: reply.status(), body: (await reply.json()) as Reply['body'] };
  expect.soft(refused.status, 'D1-2: clean with food pending → 409').toBe(409);
  expect.soft(refused.body.error?.code).toBe('TABLE_HAS_UNSERVED');
  expect.soft(refused.body.error?.details?.['count']).toBe(3);
  const warn = ui.frame(t2, 'CleanWarn');
  await expect.soft(warn.locator('.dn-sh__t b'), 'D1-2: the CleanWarn sheet').toHaveText('Clean T12?');
  await expect.soft(warn.locator('[role="alert"] b'), `DN-49: ${EXPECT.notServed(3)}`).toHaveText(EXPECT.notServed(3));
  await expect.soft(warn.locator('[role="alert"] small'), 'D1-2: the refusal names what is in the kitchen').toContainText('Seekh Kabab');
  await expect.soft(warn.locator('[role="alert"] small')).toContainText('Roghni Naan');
  await expect.soft(warn.locator('[data-clean-stay]')).toHaveText(`They stay on the Pass as T12 ${EXPECT.cleared}.`);
  await warn.locator('.dn-sh__f button', { hasText: /^Cancel$/ }).click();
  await expect(warn).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T12')).state, 'DN-49: Cancel sends nothing; still not free').not.toBe('FREE');

  // the kitchen finishes; served; then clean frees it
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab');
  await ui.cook(screens['kds:tandoor']!.page, 'T12', 'Roghni Naan');
  await ui.passReady(screens['pass']!.page, 'T12');
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markServed(t2, 'Seekh Kabab ×6', { allReady: true }); // "Mark 2 served": the round's two ready lines, ticked on purpose (02a v1.1.31 DN-96 (3))
  expect.soft((await tileOf(request, owais, 'T12')).food_pending, 'all served: no food pending').toBe(false);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markClean(t2);
  expect.soft((await tileOf(request, owais, 'T12')).state).toBe('FREE');
});

// ------------------------------------------------------------------------------------------------ 3. merge → split back, move

test('[golden service 3 · D1-4] T2 + T1 joined, split back ticking both of T1\'s rounds (all move); a moved party\'s KDS label follows and the station prints MOVED', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T1', floorOf('T1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Malai Boti', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T1', floorOf('T1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Mint Margarita', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.joinTable(t1, 'T1');
  await ui.dismiss(t1);
  // split back: tick T1's two rounds (rounds 2 and 3 of the joined party)
  await ui.openTable(t1, 'T2', floorOf('T2'));
  const said = await ui.splitTo(t1, 'T1', [2, 3]);
  await ui.dismiss(t1);
  const t1Tile = await tileOf(request, bilal, 'T1');
  const orders = t1Tile.seating_id === null ? [] : (await bilal.query<{ orders: unknown[] }>(request, `seating-orders?seating_id=${encodeURIComponent(t1Tile.seating_id)}`)).orders;
  expect.soft(orders.length, `D1-4: both ticked rounds moved back to T1 (said: ${said})`).toBe(2);
  // the BBQ screen labels the Malai Boti with T1 again
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T1', 'Malai Boti'), 'D1-4: the KDS label follows the split').toBeVisible();
  // ⚠️ 02a v1.1.16 DN-30 (D1-4, TQ1-6): T2's Split now offers T1 back as a split-off seating ("split off · 2 orders")
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.more(t1, 'split');
  const back = t1.locator('.dlg[role="dialog"] .mt[data-split-off]');
  await expect.soft(back, 'DN-30: the split-off seating is a Split target').toHaveCount(1);
  await expect.soft(back.locator('b')).toHaveText('T1');
  await expect.soft(back.locator('small')).toHaveText('split off · 2 orders');
  await t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Cancel' }).click();
  await expect(t1.locator('.dlg[role="dialog"]')).toHaveCount(0);

  // move: T2 → T5 with the Chicken Tikka cooking; the BBQ label follows at once and the station prints MOVED
  await ui.startCooking(screens['kds:bbq']!.page, 'T2', 'Chicken Tikka');
  const mark = g.mark();
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.moveParty(t1, 'T5');
  await minutes(1);
  const moved = g.slips(mark).filter((s) => s.station_id === STATIONS.bbq.station_id);
  expect.soft(moved.map((s) => s.text).join('\n'), 'D1-4: the station prints MOVED').toContain(EXPECT.moved('Chicken Tikka', 'T2', 'T5'));
  await expect.soft(screens['pass']!.page.locator('article.pc', { hasText: 'Chicken Tikka' }).first(), 'D1-4: the Pass label follows').toContainText('T5');
});

// ------------------------------------------------------------------------------------------------ 4. a weighed item

test('[golden service 4 · D1-9] T11: a fish added "Weigh later" shows "Weigh first" on the KDS and ticket; Served is refused until weighed; weighing reprints the line', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  const mark = g.mark();
  await ui.openTable(t2, 'T11', floorOf('T11'));
  await ui.startRound(t2);
  await ui.addWeighLater(t2, 'Fish (per kg)');
  await ui.send(t2);
  await minutes(1);
  const t = tickets(mark, 'bbq');
  expect.soft(t.map((x) => x.text).join('\n'), 'D1-9: the ticket says Weigh first').toContain(EXPECT.weighFirst);
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T11', 'Fish'), 'D1-9: the KDS says Weigh first').toContainText(EXPECT.weighFirst);
  const t11 = await tileOf(request, owais, 'T11');
  const fishView = await owais.query<{ orders: Array<{ order_id: string; lines: Array<{ name: string; order_item_id: string }> }> }>(request, `seating-orders?seating_id=${encodeURIComponent(t11.seating_id!)}`);
  const fishOrder = fishView.orders.find((o) => o.lines.some((l) => l.name === 'Fish (per kg)'))!;
  const line = { line_id: fishOrder.lines.find((l) => l.name === 'Fish (per kg)')!.order_item_id };
  // Served is refused while the weight is pending
  const early = await owais.command(request, 'MarkServed', { lines: [{ order_id: fishOrder.order_id, order_item_ids: [line.line_id] }] });
  expect.soft(early.status, `D1-9: Served refused until weighed (${JSON.stringify(early.body.error)})`).toBe(409);
  // the counter weighs it (the cashier holds set-line-weight; 02b §3.6) → the station reprints the line with the weight
  const reprint = g.mark();
  const w = await sana.command(request, 'SetLineWeight', { order_item_id: line!.line_id, quantity: 1_250 });
  expect(w.status, JSON.stringify(w.body)).toBe(200);
  await minutes(1);
  expect.soft(g.slips(reprint).filter((x) => x.station_id === STATIONS.bbq.station_id).map((x) => x.text).join('\n'), 'D1-9: the WEIGHED slip with the weight').toMatch(/1\.25\s*kg|1250\s*g/);
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T11', 'Fish'), 'D1-9: Weigh first gone').not.toContainText(EXPECT.weighFirst);
});

// ------------------------------------------------------------------------------------------------ 5. running late

test('[golden service 5 · D1-5, D1-11, D1-19] T8: running late only for a FIRED line past its target, naming the table, to the holder; never for a held round; a counter item only until its Ready tap', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  const since = g.now();
  await ui.openTable(t2, 'T8', floorOf('T8'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Wings ×6', 1);
  await ui.addItem(t2, 'Kheer', 1);
  await ui.send(t2);
  // a held round on the same bill: never late
  await ui.openTable(t2, 'T8', floorOf('T8'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Mutton Karahi — Half', 1);
  await ui.hold(t2);
  await ui.dismiss(t2);
  for (let i = 0; i < 25; i += 1) await minutes(1);
  // T8's slips only: the tables of the earlier scenarios may run late on their own (T1's split-back food is fired)
  const key = `dine_in:${(await tileOf(request, owais, 'T8')).seating_id}`;
  const t8Slips = (from: number) => g.alerts(from).filter((a) => a.kind === 'slip_warning' && a.values['table_key'] === key);
  const late = t8Slips(since);
  expect.soft(late.length, 'D1-5: the wings (fired, not done) run late').toBeGreaterThan(0);
  for (const a of late) {
    expect.soft(a.staff, 'D1-5: to the holder (Owais)').toContain(owais.staff_id);
    expect.soft(a.values['table_label'], 'D1-11: the alert names the table').toBe('T8');
  }
  // cooked → no new late alert; the held karahi never raises one
  // ⚠️ 03a v1.2.24 LN-10 (owner ruling 12; was: the Kheer never raises one): the counter Kheer is in flight and late
  // like a dish until the Pass person taps Ready — tapped here with the wings' Done
  await ui.cook(screens['kds:bbq']!.page, 'T8', 'Chicken Wings');
  await ui.passCounterReady(ui.passCard(screens['pass']!.page, 'T8'), 'Kheer');
  const after = g.now();
  for (let i = 0; i < 25; i += 1) await minutes(1);
  expect.soft(t8Slips(after), 'D1-5: nothing late once the fired line is done').toEqual([]);
});
