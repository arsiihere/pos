import { expect, test } from '@playwright/test';
import { floorOf, PEOPLE, STATIONS, tableId } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, g, tileOf, bilal, owais, sana, screens, imranOnPhone, minutes, ordersOn, SUBMIT, sendCut, newestCard } from './02-golden-service-shared';

// THE GOLDEN SERVICE · chunk c: golden 11 – 14 (13 prints the check bill of the T7 golden 12 seated: same chunk). The story, the rules and every helper are 02-golden-service-shared.ts's.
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

test('[golden service 11 · QA13-2, QA13-1, QA14-13] T2: the send cut mid-way → "Not sure it was sent · Checking…" → "Not sent · Send again" → restored → Sent, exactly one order; the Ready-at-once Kheer (a counter item) arrives on the Pass with a Ready pill (no Start), Ready makes it Food ready, and it goes out with the hand-over; tile Food ready, never Drinks (03b v1.0.48 KQ28-1, 02a v1.1.35 DN-105)', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  // T2 holds golden 3's order (its party moved to T5): count only the orders this test adds
  const before = ordersOn('T2').length;
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Kheer', 1);
  const held = await sendCut(t1);
  const d = t1.locator('.dlg[role="dialog"]');
  const again = d.getByRole('button', { name: 'Send again' });
  await expect(again, 'QA13-2: ends "Not sent · Send again", on top').toBeVisible({ timeout: 25_000 });
  await expect(d).toContainText('Not sent');
  expect(held.length, 'the send and its re-check went out').toBeGreaterThanOrEqual(1);
  expect(ordersOn('T2').length - before, 'nothing reached the hub yet').toBe(0);
  // restored: the first send reaches the hub late, then Send again (the same command id) gets the stored answer
  await t1.unroute(SUBMIT);
  for (const r of held) await r.continue().catch(() => undefined);
  await again.click();
  await expect(d.locator('h2#send-t'), 'QA13-2: the tablet shows it sent').toHaveText('Sent', { timeout: 15_000 });
  await d.getByRole('button', { name: /^Done$/ }).click();
  expect(ordersOn('T2').length - before, 'QA13-2: exactly one order on the hub').toBe(1);

  // QA13-1: the Kheer (Ready at once) is done at fire — never a Start, never a cooking step
  // ⚠️ 03b v1.0.48 KQ28-1 / 02a v1.1.35 DN-105 (owner ruling 11, QA27 #48 #52 #28): replaces QA13-1's "no Pass card" and
  // DN-57 / DN-64's counter tile — the Pass shows every line of its point's stations, the counter's too: the Kheer arrives
  // on T2's Pass card ~~already done~~ with a Ready pill (no Start; KQ28-6), the Pass person taps Ready, the tile reads it as
  // the Pass's ("Food ready"), and it goes out with the card's hand-over
  await minutes(1);
  const pass = screens['pass']!.page;
  const card = newestCard(pass, 'T2');
  await expect(card, 'KQ28-1: the Ready-at-once Kheer waits on the Pass').toHaveCount(1, { timeout: 15_000 });
  const row = card.locator('.pl', { hasText: 'Kheer' }).first();
  await expect(row, 'KQ28-1: the Kheer row is on the card').toBeVisible();
  await expect(row.getByRole('button', { name: /^Start/ }), 'KQ28-1 (#28): no Start on a Ready-at-once line').toHaveCount(0);
  // ⚠️ 03b v1.0.48 KQ28-6 / 03a v1.2.24 LN-10 (owner ruling 12): started at its fire, one Ready pill; the Pass person taps it
  await expect(row.getByRole('button', { name: 'Ready', exact: true }), 'KQ28-6: one Ready pill').toBeVisible();
  expect.soft((await tileOf(request, bilal, 'T2')).ready_units ?? 0, 'LN-10: not ready before the tap').toBe(0);
  await ui.passCounterReady(card, 'Kheer');
  await expect.poll(() => tileOf(request, bilal, 'T2').then((x) => [x.ready_units, x.counter_ready_units]), { timeout: 15_000, message: 'DN-105: the Pass holds it, not the counter' }).toEqual([1, 0]);
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'QA13-1: the sheet reads ready').toHaveAttribute('data-promise', 'ready');
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'DN-105: the kitchen food rule — Food ready at the pass').toContainText('Food ready at the pass');
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'QA15-11: never a drink').not.toContainText('Drinks');
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T2'));
  const tile = t1.locator(`button[data-table="${tableId('T2')}"]`);
  await expect.soft(tile, 'DN-105: the tile reads Food ready').toContainText('Food ready');
  await expect.soft(tile, 'QA15-11: never a drink').not.toContainText('Drinks');
  await expect.soft(tile, 'QA13-1: never "Cooking"').not.toContainText('Cooking');
  await card.getByRole('button', { name: 'Hand over' }).click();
  await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
  await expect(pass.locator('[data-picker]')).toHaveCount(0);
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to T2/ }).click();
  await expect.poll(() => (tileOf(request, bilal, 'T2')).then((x) => [x.ready_units, x.counter_ready_units]), { timeout: 15_000 }).toEqual([0, 0]);
});

test('[golden service 12 · QA13-2, QA14-7] T7: a send cut mid-way, then the tablet reloads — the cart is kept with its command id; reopened it says "1 order not sent · Send / Discard" and sends nothing until Send is tapped, then Sent, exactly one order', async () => {
  const t1 = screens['tablet1']!.page;
  // T7 holds golden 2's orders: count only the orders this test adds
  const before = ordersOn('T7').length;
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Raita', 1);
  const held = await sendCut(t1);
  // the send and its re-check got no answer ("Not sent · Send again"); the device loses both requests (they never
  // reached the hub) and the tablet is reloaded
  await expect(t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Send again' })).toBeVisible({ timeout: 25_000 });
  for (const r of held) await r.abort('connectionreset').catch(() => undefined);
  await t1.unroute(SUBMIT);
  await t1.reload();
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  expect(ordersOn('T7').length - before, 'nothing reached the hub').toBe(0);
  // ⚠️ 02a v1.1.23 DN-74: nobody has acted since the sign-in, so the app opens the restored unsent order by itself —
  // the test waits for that order screen (never opens the table itself: two navigations raced the leave guard)
  await expect(t1, 'DN-74: no action → the restored order opens by itself').toHaveURL(new RegExp(`#/order/dine_in/${tableId('T7')}\\?`), { timeout: 15_000 });
  // ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR): the kept cart comes back with its ids and is checked with the hub by them
  // (read only): not on the hub → "1 order not sent · Send / Discard"; nothing is sent without a tap
  const d = t1.locator('.dlg[role="dialog"]');
  const sent = d.locator('h2#send-t', { hasText: /^Sent$/ });
  const unsent = t1.locator('[data-unsent]');
  await expect(unsent, 'QA14-7: the cart is kept across the reload, "1 order not sent"').toContainText('1 order not sent', { timeout: 15_000 });
  await expect(unsent.getByRole('button', { name: 'Discard' })).toBeVisible();
  await minutes(1);
  expect(ordersOn('T7').length - before, 'QA14-7: never sent without a tap').toBe(0);
  await unsent.getByRole('button', { name: /^Send$/ }).click();
  await expect(sent, 'QA13-2: the tablet shows it sent').toBeVisible({ timeout: 15_000 });
  await d.getByRole('button', { name: /^Done$/ }).click();
  expect(ordersOn('T7').length - before, 'QA13-2: exactly one order').toBe(1);
});

// ⚠️ 02a v1.1.23 DN-74 (lead ruling): the person acts after the sign-in, before the app would open the restored unsent
// order — they are never taken away: the floor stays, "<table>'s order isn't sent · Open", the tile "1 order not sent";
// Open goes to the order screen with the kept cart. A kept unsent cart is a FREE table's (02b DN-B53): golden 12 seated T7,
// so this takes a table free by now on Bilal's tablet (as golden 14); Discard leaves it free
test('[golden service 12b · 02a v1.1.23 DN-74] a free table: a send cut, a reload, the floor tapped before the sign-in lands — the floor stays with "<table>\'s order isn\'t sent · Open" and the tile "1 order not sent"; Open opens the kept cart', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  let table = '';
  for (const x of ['T1', 'T3', 'T4', 'T5', 'T6', 'Family 1']) {
    if ((await tileOf(request, bilal, x)).state !== 'FREE') continue;
    table = x;
    break;
  }
  expect(table, 'a free table on Bilal\'s tablet').not.toBe('');
  const before = ordersOn(table).length;
  await ui.openTable(t1, table, floorOf(table));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Raita', 1);
  const held = await sendCut(t1);
  await expect(t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Send again' })).toBeVisible({ timeout: 25_000 });
  for (const r of held) await r.abort('connectionreset').catch(() => undefined);
  await t1.unroute(SUBMIT);
  await t1.reload();
  // the sign-in's session read is held, so the person's tap lands first, deterministically
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const SESSION = '**/queries/session';
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let sessionReads = 0;
  await t1.route(SESSION, async (r) => {
    sessionReads += 1;
    await gate;
    await r.continue();
  });
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  await expect.poll(() => sessionReads, 'the sign-in reads its session').toBeGreaterThan(0);
  await t1.locator('.dn-zone__h').first().click(); // the person taps the floor
  release();
  const notice = t1.locator('[data-kept-unsent]');
  await expect(notice, 'DN-74: acted → the floor says so').toContainText(`${table}'s order isn't sent`, { timeout: 15_000 });
  await expect(t1, 'DN-74: acted → never taken away').toHaveURL(/#\/tables\?floor=/);
  await expect(t1.getByRole('button', { name: new RegExp(`^${table}(,|$)`) }).filter({ visible: true }).first().locator('[data-unsent-tile]')).toHaveText('1 order not sent');
  expect(ordersOn(table).length - before, 'nothing sent without a tap').toBe(0);
  await notice.getByRole('button', { name: 'Open' }).click();
  await expect(t1).toHaveURL(new RegExp(`#/order/dine_in/${tableId(table)}\\?`));
  const unsent = t1.locator('[data-unsent]');
  await expect(unsent, 'the cart is never lost').toContainText('1 order not sent', { timeout: 15_000 });
  await expect(notice).toHaveCount(0);
  await unsent.getByRole('button', { name: 'Discard' }).click();
  await expect(unsent).toHaveCount(0);
  expect(ordersOn(table).length - before, 'Discard sends nothing').toBe(0);
  await t1.unroute(SESSION);
});

test('[golden service 13 · QA13-8] T7: after the tablet prints the check bill, "Add" opens the menu; after a reload too', async () => {
  const t1 = screens['tablet1']!.page;
  const addSlot = () => ui.sheet(t1).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first();
  await ui.openTable(t1, 'T7', floorOf('T7'));
  const bill = ui.sheet(t1).locator('button[data-slot="bill"]');
  if ((await bill.getAttribute('aria-expanded')) !== 'true') await bill.click();
  const printed = t1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/print-check-bill'));
  await ui.sheet(t1).locator('[data-print-check]').click();
  expect((await printed).status(), 'the check bill prints').toBe(200);
  await addSlot().click();
  await expect(t1, 'QA13-8: Add opens the menu after a check bill print').toHaveURL(/#\/order\/dine_in\//, { timeout: 10_000 });
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T7'));
  await t1.reload();
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await addSlot().click();
  await expect(t1, 'QA13-8: Add opens the menu after a reload').toHaveURL(/#\/order\/dine_in\//, { timeout: 10_000 });
});

// ⚠️ 03b v1.0.29 KQ14-1, 03c v1.0.26 PQ14-1, 02a v1.1.20 DN-58 (QA14-14 MAJOR, lead ruling binding): a bill paid and then
// returned in full before its food was served — nothing is left to cook: the Pass card and the station's line go, both
// screens say "Refunded · don't cook" (until OK), the station prints REFUNDED - DON'T COOK, and the tablet reads
// "Refunded" (never "Paid · 1 coming").
test('[golden service 14 · QA14-14] a fully refunded bill\'s unserved food: off the Pass and the KDS with "Refunded · don\'t cook", REFUNDED on paper, the tablet reads Refunded', async ({ request }) => {
  const pass = screens['pass']!.page;
  const bbq = screens['kds:bbq']!.page;
  // a table free by now, on the tablet of the waiter whose zone holds it (Bilal: Main / Family, Owais: Upper)
  let table = '';
  for (const x of ['T1', 'T3', 'T4', 'T5', 'T6', 'Family 1', 'T8', 'T9', 'T10', 'T11']) {
    if ((await tileOf(request, bilal, x)).state !== 'FREE') continue;
    table = x;
    break;
  }
  expect(table, 'a free table').not.toBe('');
  const upper = /^T(8|9|10|11)$/.test(table);
  const t1 = screens[upper ? 'tablet2' : 'tablet1']!.page;
  const waiter = upper ? owais : bilal;
  await ui.openTable(t1, table, floorOf(table));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await minutes(1);
  await expect(ui.passCard(pass, table), 'the Tikka is on the Pass').toHaveCount(1, { timeout: 15_000 });
  // the BBQ cook starts it: fired, its ticket printed
  await ui.startCooking(bbq, table, 'Chicken Tikka');
  await ui.openTable(t1, table, floorOf(table));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, table);
  await minutes(1);
  expect.soft((await tileOf(request, waiter, table)).unserved_count, 'paid with the Tikka still coming').toBe(1);
  // the guests leave unfed: the whole bill comes back (Sana asks, Imran approves)
  const seating_id = (await tileOf(request, waiter, table)).seating_id!;
  const view = await sana.query<{ splits: Array<{ invoice: { invoice_id: string } | null }> }>(request, `bill?seating_id=${seating_id}`);
  const invoice_id = view.splits[0]!.invoice!.invoice_id;
  const mark = g.mark();
  const asked = await sana.command(request, 'ReturnFromInvoice', { invoice_id, lines: 'all', reason_code: 'quality' });
  expect(asked.status, JSON.stringify(asked.body.error)).toBe(200);
  const imran = imranOnPhone();
  const alert_id = (asked.body.data!.result!['pending'] as { alert_id: string }).alert_id;
  const ok = await imran.command(request, 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  expect(ok.status, JSON.stringify(ok.body.error)).toBe(200);
  // KQ14-1: off the Pass and the station, each saying so until OK
  await expect.soft(ui.passCard(pass, table), 'QA14-14: off the Pass').toHaveCount(0, { timeout: 15_000 });
  const passNote = pass.locator('[data-refunded]');
  await expect.soft(passNote, 'QA14-14: the Pass says Refunded · don\'t cook').toContainText("Refunded · don't cook");
  await expect.soft(passNote).toContainText('Chicken Tikka');
  const kdsNote = bbq.locator('[data-refunded]');
  await expect.soft(kdsNote, 'QA14-14: the BBQ screen says Refunded · don\'t cook').toContainText("Refunded · don't cook", { timeout: 15_000 });
  await kdsNote.getByRole('button', { name: 'OK' }).click();
  await passNote.getByRole('button', { name: 'OK' }).click();
  await expect.soft(passNote).toHaveCount(0);
  const tikka = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.bbq.station_id && g.state().orders[l.order_id]?.table_id === tableId(table));
  expect.soft(tikka.length > 0 && tikka.every((l) => l.stage === 'served'), 'QA14-14: closed (served, estimated)').toBe(true);
  // PQ14-1: the station's paper (its ticket printed at fire, the line cooking)
  await expect.poll(() => g.slips(mark).filter((x) => x.station_id === STATIONS.bbq.station_id).map((x) => x.text).join('\n'), { timeout: 15_000 }).toContain("REFUNDED - DON'T COOK");
  // DN-58: the tablet reads Refunded, nothing coming
  const tile = await tileOf(request, waiter, table);
  expect.soft([tile.refunded, tile.unserved_count ?? 0], 'QA14-14: the tile is refunded, nothing coming').toEqual([true, 0]);
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const face = t1.locator(`button[data-table="${tableId(table)}"]`);
  await expect.soft(face, 'QA14-14: the tile reads Refunded').toContainText('Refunded');
  await expect.soft(face, 'QA14-14: never "Paid · 1 coming"').not.toContainText('coming');
  await ui.openTable(t1, table, floorOf(table));
  await expect.soft(ui.sheet(t1).locator('.tv__m .st'), 'QA14-14: the sheet reads Refunded').toHaveText('Refunded');
  await expect.soft(ui.sheet(t1).locator('.tv__m'), 'QA14-20: a paid / refunded sheet never reads "Open N min"').not.toContainText(/Open \d+ min/);
  await ui.markClean(t1);
});
