import { expect, test } from '@playwright/test';
import { floorOf, PEOPLE, STATIONS, tableId } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, EXPECT, g, tileOf, payAtHub, tickets, bilal, sana, kashif, screens, minutes, ordersOn, anyFrom, freeTable, openFree, printerAnswers, newestCard } from './02-golden-service-shared';

// THE GOLDEN SERVICE · chunk e: golden 22 – 26, 28, 29. The story, the rules and every helper are 02-golden-service-shared.ts's.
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

// ⚠️ 02a v1.1.22 DN-69 (QA16-4 MAJOR · QA16-2): after Ask for bill the tile reads "Bill asked", like Needs you and the desk.
// ⚠️ 03b v1.0.48 KQ28-1 / 02a v1.1.35 DN-105 (owner ruling 11): a Raita is a Pass line now — it arrives on the Pass done,
// the tile reads it as the Pass's food ("Food ready", the kitchen's rule), never "Counter ready"; it goes out with the
// card's hand-over, is served, and then Ask for bill reads "Bill asked" (QA16-4 unchanged).
test('[golden service 22 · QA16-4, 03b v1.0.48 KQ28-1] a Raita (Ready at once) waits on the Pass, Ready tapped: the tile reads Food ready, never Counter ready; handed over and served, Ask for bill reads Bill asked', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Raita', 1);
  await ui.send(t);
  await minutes(1);
  // ⚠️ 03b v1.0.48 KQ28-6 / 03a v1.2.24 LN-10 (owner ruling 12): the Pass person taps Ready on the Raita first
  const pass = screens['pass']!.page;
  const card = newestCard(pass, table);
  await expect(card.locator('.pl', { hasText: 'Raita' }).first(), 'KQ28-1: the Raita row is on the Pass card').toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole('button', { name: /^Start/ }), 'KQ28-1 (#28): no Start on a Ready-at-once line').toHaveCount(0);
  await ui.passCounterReady(card, 'Raita');
  await expect.poll(() => tileOf(request, bilal, table).then((x) => [x.ready_units, x.counter_ready_units]), { timeout: 15_000 }).toEqual([1, 0]);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect.soft(tile, 'DN-105: the Pass holds the Raita — Food ready').toContainText('Food ready', { timeout: 15_000 });
  await expect.soft(tile, 'DN-105: never Counter ready').not.toContainText('Counter ready');
  await card.getByRole('button', { name: 'Hand over' }).click();
  await pass.locator('[data-picker] .rcv', { hasText: 'Bilal' }).click();
  await expect(pass.locator('[data-picker]')).toHaveCount(0);
  await ui.openTable(t, table, floorOf(table));
  await ui.sheet(t).getByRole('button', { name: new RegExp(`^Served all 1 to ${table}`) }).click();
  await expect.poll(() => tileOf(request, bilal, table).then((x) => [x.ready_units, x.handed_units ?? 0]), { timeout: 15_000 }).toEqual([0, 0]);
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  await ui.askForBill(t);
  expect((await sent).status()).toBe(200);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await expect.soft(tile, 'QA16-4: the tile reads Bill asked').toContainText('Bill asked', { timeout: 15_000 });
  await expect.soft(tile, 'QA16-4: never Counter ready').not.toContainText('Counter ready');
});

// ⚠️ 02b v1.0.51 DN-B58 (QA16-7 MAJOR): an offline tablet takes a new round from the floor — Add opens the order screen
// from the map the page last had (never "This table changed": nothing changed), Send queues it, and it is sent once on
// reconnect. The banner's "Send still works" holds.
test('[golden service 23 · QA16-7] the tablet loses the network: T-n › Add opens the order screen (no "This table changed"); the Raita round queues and reaches the hub exactly once when the network is back', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect(tile, 'the map has it seated').not.toContainText('Free', { timeout: 15_000 });
  const before = ordersOn(table).length;
  const ctx = screens[t === screens['tablet1']!.page ? 'tablet1' : 'tablet2']!.context;
  await ctx.setOffline(true);
  try {
    await ui.openTable(t, table, floorOf(table));
    await ui.startRound(t);
    await t.waitForTimeout(2_000); // the screen's seating reads fail (offline)
    await expect.soft(t.locator('body'), 'QA16-7: never "This table changed"').not.toContainText('This table changed');
    await ui.addItem(t, 'Raita', 1);
    const sendBtn = t.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first();
    await expect(sendBtn, 'QA16-7: Send works offline').toBeEnabled({ timeout: 15_000 });
    await sendBtn.click();
    await t.getByRole('button', { name: /^Done$/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
    expect(ordersOn(table).length - before, 'nothing reached the hub while offline').toBe(0);
  } finally {
    await ctx.setOffline(false);
  }
  await expect.poll(() => ordersOn(table).length - before, { timeout: 30_000, message: 'QA16-7: the queued round is sent once on reconnect' }).toBe(1);
  await t.waitForTimeout(2_000);
  expect(ordersOn(table).length - before, 'exactly one order').toBe(1);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
});

// ⚠️ 03c v1.0.28 PQ16-1 (QA16-26 MINOR): every Pass line of a printing station shows its print chip — the Tandoor Naan
// (a batch line: no ticket until its load starts) reads the neutral "Prints when started" (lead ruling: never the
// warning style, which stays for a real print failure), the Karahi and Handi "Printed" once on paper
test('[golden service 24 · QA16-26] T-n Karahi + Naan + Handi: the unfired Tandoor Naan reads "Prints when started" (neutral) on the Pass; the printed Karahi and Handi read "Printed"; after a reload too', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T3', 'T4', 'T5', 'T6', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 1);
  await ui.addItem(t, 'Chicken Handi', 1);
  await ui.send(t);
  const card = newestCard(pass, table);
  await expect(card, 'the round is on the Pass').toHaveCount(1, { timeout: 15_000 });
  // this order's own tickets (the table may hold older orders): the Karahi's and the Handi's, at fire
  const order_id = await card.getAttribute('data-order');
  await expect
    .poll(async () => g.hub.deps.db.prepare(`SELECT COUNT(DISTINCT station_id) FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id IN (?, ?)`).pluck().get(order_id, STATIONS.karahi.station_id, STATIONS.handi.station_id), { timeout: 15_000 })
    .toBe(2);
  printerAnswers(table, true);
  // ⚠️ 03b v1.0.45 KR3-2: printed and "prints when started" carry no mark; only "not printed" does (the orange icon)
  const mark = (name: string) => card.locator('.pl', { hasText: name }).locator('[data-mark="not_printed"]');
  await expect.soft(card.locator('.pl', { hasText: 'Naan' }), 'QA16-26: the Tandoor Naan is on the card').toHaveCount(1, { timeout: 15_000 });
  await expect.soft(mark('Chicken Karahi'), 'QA16-26: the Karahi printed (no mark)').toHaveCount(0, { timeout: 15_000 });
  await expect.soft(mark('Chicken Handi'), 'QA16-26: the Handi printed (no mark)').toHaveCount(0, { timeout: 15_000 });
  await expect.soft(mark('Naan'), 'QA16-26: prints when started — never the failure warning').toHaveCount(0);
  await pass.reload();
  kashif.token = await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect.soft(newestCard(pass, table).locator('.pl', { hasText: 'Naan' }), 'QA16-26: after a reload too').toHaveCount(1, { timeout: 15_000 });
  await expect.soft(newestCard(pass, table).locator('.pl', { hasText: 'Naan' }).locator('[data-mark="not_printed"]'), 'QA16-26: after a reload, no warning').toHaveCount(0);
});

// ⚠️ 03c v1.0.29 PQ17-1 · 03b v1.0.32 KQ17-1/2 (QA17-3 MAJOR, lead rulings 9 Dec): at a printer-only station (Handi: no
// screen) a line marked done before its ticket printed still prints, marked "DONE AT PASS - CHECK BEFORE MAKING"; the
// Pass asks first ("Not printed yet", Cancel the default) and then shows "Not printed" (warning), never "Prints when started"
test('[golden service 25 · QA17-3] a Handi line done at the Pass before its ticket printed: "Not printed yet" asks (Cancel sends nothing), Mark done anyway → "Not printed"; the paper still prints it marked DONE AT PASS', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Handi', 1);
  await ui.send(t);
  const card = newestCard(pass, table);
  await expect(card, 'the Handi is on the Pass').toHaveCount(1, { timeout: 15_000 });
  const order_id = (await card.getAttribute('data-order'))!;
  await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id = ?`).pluck().get(order_id, STATIONS.handi.station_id), { timeout: 15_000 }).toBe(1);
  const line = card.locator('.pl', { hasText: 'Chicken Handi' });
  const ask = pass.getByRole('dialog', { name: 'Not printed yet' });
  let doneSent = 0;
  const count = (r: { request(): { method(): string }; url(): string }) => {
    if (r.request().method() === 'POST' && r.url().endsWith('/commands/done-item')) doneSent += 1;
  };
  // the Handi has no screen: the Pass starts it (the ticket is still not on paper)
  await line.locator('.btn--start').click();
  await expect.poll(() => Object.values(g.state().lines).find((l) => l.order_id === order_id && l.station_id === STATIONS.handi.station_id)?.stage, { timeout: 15_000 }).toBe('cooking');
  await minutes(2);
  pass.on('response', count);
  try {
    await line.locator('.btn--done').click();
    await expect(ask, 'QA17-3: Done on an unprinted line asks first').toBeVisible({ timeout: 15_000 });
    await expect.soft(ask).toContainText('The cook may not know about this. Mark done anyway?');
    await expect.soft(ask.locator('[data-confirm="cancel"]'), 'QA17-3: Cancel is the default').toBeFocused();
    await ask.locator('[data-confirm="cancel"]').click();
    await expect(ask).toHaveCount(0);
    await pass.waitForTimeout(1_000);
    expect.soft(doneSent, 'QA17-3: Cancel sends nothing').toBe(0);
    await line.locator('.btn--done').click();
    await ask.locator('[data-confirm="ok"]').click();
    // a Done far ahead of the cook time asks the hub's own confirm (KQ2-3): the second tap carries it
    // ⚠️ 03b v1.0.42 KQ24-2: the ask is an overlay over the Done box in the page layer (`.pl__ask`), its tap the confirm
    const confirm = pass.locator('.pl__ask.btn--confirm');
    if (await confirm.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) await confirm.click();
  } finally {
    pass.off('response', count);
  }
  await expect.poll(() => Object.values(g.state().lines).find((l) => l.order_id === order_id && l.station_id === STATIONS.handi.station_id)?.stage, { timeout: 15_000 }).toBe('done');
  // ⚠️ 03b v1.0.45 KR3-2: the orange printer-with-slash, "Not printed" in its title (was the warning chip)
  const chip = line.locator('[data-mark="not_printed"]');
  await expect.soft(chip, 'QA17-3: a done unprinted line reads Not printed').toHaveAttribute('title', 'Not printed', { timeout: 15_000 });
  await expect.soft(chip, 'QA17-3: in the warning style').toHaveClass(/c-warn/);
  await expect.soft(card, 'QA17-3: never "Prints when started"').not.toContainText('Prints when started');
  // the worker sends the job now: the paper still carries the line, marked
  const ticket_id = g.hub.deps.db.prepare(`SELECT ticket_id FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id = ?`).pluck().get(order_id, STATIONS.handi.station_id) as string;
  const paper = g.paperAtSend(ticket_id);
  expect.soft(paper, 'QA17-3: the done line still prints').toMatch(/1 x CHICKEN HANDI/);
  expect.soft(paper, 'QA17-3: marked for the cook').toContain('DONE AT PASS - CHECK BEFORE MAKING');
});

// QA17-3 (retest, lead 9 Dec): a held Roghni Naan round sent with "Send to kitchen" fires and its Tandoor ticket prints
test('[golden service 26 · QA17-3] a held Roghni Naan round: Send now fires it, the Tandoor screen shows it and its ticket prints', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T4', 'T5', 'T6', 'T1', 'T3', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 2);
  await ui.hold(t);
  await ui.dismiss(t);
  const mark = g.mark();
  await ui.openTable(t, table, floorOf(table));
  const send = ui.sheet(t).locator('[data-send-held]');
  await expect(send, 'the held round offers Send now').toHaveCount(1, { timeout: 15_000 });
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/send-held-order'), { timeout: 20_000 });
  await send.click();
  expect((await sent).status(), 'SendHeldOrder').toBe(200);
  await ui.dismiss(t);
  // the sent round is planned as any round (it may fire later, to finish with its table's food): the clock moves on
  // until its Roghni Naan fired, then the Tandoor cooks it
  const roghni = () => Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.tandoor.station_id && g.state().orders?.[l.order_id]?.table_id === tableId(table) && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === 'Roghni Naan');
  await expect.poll(() => roghni().length, { timeout: 15_000 }).toBeGreaterThan(0);
  for (let i = 0; i < 60 && roghni().some((l) => l.fired_at === null); i += 1) await minutes(1);
  expect(roghni().every((l) => l.fired_at !== null), 'QA17-3: the sent round fired').toBe(true);
  await ui.cook(screens['kds:tandoor']!.page, table, 'Roghni Naan');
  await expect.poll(() => tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text)).length, { timeout: 15_000, message: 'QA17-3: the held round prints at Tandoor' }).toBeGreaterThan(0);
});

// ⚠️ 02b v1.0.52 DN-B61 (QA17-39 MAJOR, lead ruling 9 Dec; changes 05 v1.0.50 S6): paying does NOT fire lines planned to
// finish together (they keep their fire time); it fires only a round held for payment, and that round goes whole — a bill
// split by item never splits a kitchen ticket (one ticket per round per station)
test('[golden service 28 · QA17-39] T-n Karahi + Naan paid early: the Naan keeps its fire time (no Tandoor ticket at pay); a held Roghni Naan ×3 split 2 + 1 across two bills fires whole with the first payment — one FireDispatched, one Tandoor ticket', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 2);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 3);
  await ui.hold(t);
  await ui.dismiss(t);
  const orders = () => Object.values(g.state().orders).filter((o) => o.table_id === tableId(table));
  const linesOf = (name: string) => Object.values(g.state().lines).filter((l) => orders().some((o) => o.order_id === l.order_id) && l.station_id === STATIONS.tandoor.station_id && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === name);
  await expect.poll(() => linesOf('Roghni Naan').length, { timeout: 15_000 }).toBeGreaterThan(0);
  const naan = linesOf('Naan');
  expect(naan.length).toBeGreaterThan(0);
  const planned = naan.map((l) => [l.order_item_id, l.fire_ms] as const);
  expect(naan.every((l) => l.fired_at === null && (l.fire_ms ?? 0) > g.now()), 'the Naan is planned to finish with the Karahi').toBe(true);
  // split by item: the held Roghni Naan 2 + 1 across two bills, the rest on bill 2
  const seating_id = (await tileOf(request, bilal, table)).seating_id!;
  const bill = await sana.query<{ lines: Array<{ order_item_id: string; units: number; closed_units: number }> }>(request, `bill?seating_id=${seating_id}`);
  const all = bill.lines.map((l) => ({ order_item_id: l.order_item_id, units: l.units - l.closed_units })).filter((l) => l.units > 0);
  // the ×3 is three one-unit lines (the round's parts): two on bill 1, the third on bill 2
  const roghni = linesOf('Roghni Naan').map((l) => l.order_item_id).sort();
  expect(roghni).toHaveLength(3);
  const one = new Set(roghni.slice(0, 2));
  const split = await sana.command(request, 'SetSplits', {
    bill_ref: { seating_id },
    mode: 'items',
    splits: [
      { split_no: 1, lines: all.filter((l) => one.has(l.order_item_id)) },
      { split_no: 2, lines: all.filter((l) => !one.has(l.order_item_id)) },
    ],
  });
  expect(split.status, JSON.stringify(split.body.error)).toBe(200);
  const mark = g.mark();
  const before = g.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'FireDispatched'`).pluck().get() as number;
  const v = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } }; dues?: { cash_due_minor: number } }> }>(request, `bill?seating_id=${seating_id}`);
  const s1 = v.splits.find((x) => x.split_no === 1)!;
  const due = s1.dues?.cash_due_minor ?? s1.totals.as_paid.total_minor;
  const paid = await sana.command(request, 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
  const fires = g.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'FireDispatched' ORDER BY rowid`).pluck().all().slice(before).map((x) => JSON.parse(x as string) as { order_item_ids: string[]; paid?: boolean });
  expect.soft(fires.filter((f) => f.paid === true).length, 'QA17-39: one paid fire, the held round whole').toBe(1);
  expect.soft([...(fires.find((f) => f.paid === true)?.order_item_ids ?? [])].sort(), 'QA17-39: every Roghni Naan unit in it').toEqual(roghni);
  // the Naan planned with the Karahi keeps its fire time: nothing of it fired or printed by the payment
  for (const [id, fire_ms] of planned) {
    expect.soft(g.state().lines[id]?.fired_at ?? null, `QA17-39: ${id} not fired by the payment`).toBeNull();
    expect.soft(g.state().lines[id]?.fire_ms, `QA17-39: ${id} keeps its fire time`).toBe(fire_ms);
  }
  await minutes(1);
  await ui.cook(screens['kds:tandoor']!.page, table, 'Roghni Naan');
  await expect.poll(() => tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text)).length, { timeout: 15_000, message: 'QA17-39: one Tandoor ticket for the round' }).toBe(1);
  expect.soft(tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text))[0]!.text, 'QA17-39: all three on it').toMatch(/3 x ROGHNI NAAN/);
  expect.soft(tickets(mark, 'tandoor').some((s) => /^\d+ x NAAN/m.test(s.text)), 'QA17-39: no Naan ticket at pay').toBe(false);
  // the table pays bill 2 too and both close, so the business day (golden 27) closes over no half-paid held round
  const v2 = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } }; dues?: { cash_due_minor: number } }> }>(request, `bill?seating_id=${seating_id}`);
  const s2 = v2.splits.find((x) => x.split_no === 2)!;
  const due2 = s2.dues?.cash_due_minor ?? s2.totals.as_paid.total_minor;
  const paid2 = await sana.command(request, 'AddPayment', { bill_ref: { seating_id }, split_no: 2, mode_id: 'cash', direction: 'in', amount_minor: due2, expected_due_minor: due2, tendered_minor: due2 });
  expect(paid2.status, JSON.stringify(paid2.body.error)).toBe(200);
  const v3 = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?seating_id=${seating_id}`);
  for (const split_no of [1, 2]) {
    const closed = await sana.command(request, 'CloseSplit', { bill_ref: { seating_id }, split_no, expected_total_minor: v3.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
    expect(closed.status, `CloseSplit ${split_no}: ${JSON.stringify(closed.body.error)}`).toBe(200);
  }
});

// ⚠️ 02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec): only Send now in the desk's pay prompt (`at_pay: true`) fires a held
// round at once (⚠️ 03b v1.0.35 KQ21-10, 03c PQ21-10: its ticket has no PAID bar, the money is not taken yet); a held
// round sent from the tablet is planned like any round and the payment leaves it be
test('[golden service 29 · QA17-39] a held Roghni Naan round sent from the tablet keeps its planned fire time through Paid; a held Garlic Naan sent by the pay prompt\'s Send now fires at once — its Tandoor ticket prints, no PAID before the money (QA21-10)', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T6', 'T1', 'T3', 'T4', 'T5', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  const linesOf = (name: string) => Object.values(g.state().lines).filter((l) => g.state().orders?.[l.order_id]?.table_id === tableId(table) && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === name);
  const holdRound = async (item: string, n: number, also: Array<[string, number]> = []) => {
    await ui.openTable(t, table, floorOf(table));
    await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
    await ui.startRound(t);
    for (const [name, q] of also) await ui.addItem(t, name, q);
    await ui.addItem(t, item, n);
    await ui.hold(t);
    await ui.dismiss(t);
    await expect.poll(() => linesOf(item).length, { timeout: 15_000 }).toBeGreaterThan(0);
  };
  // the tablet's Send now: planned like any round. ⚠️ owner 2026-12-09 (chunks on a fresh hub): the case QA17-39 is about
  // is built HERE — the held round is a Mutton Karahi (28 min) with the Roghni Naan, so the naan is planned to finish
  // WITH the karahi ("food together", 02b DN-B61): its fire time is ahead because of its own round, never because other
  // steps left the Tandoor busy (a lone naan round on an idle Tandoor fires at its send)
  await holdRound('Roghni Naan', 2, [['Mutton Karahi — Half', 1]]);
  await ui.openTable(t, table, floorOf(table));
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/send-held-order'), { timeout: 20_000 });
  await ui.sheet(t).locator('[data-send-held]').first().click();
  expect((await sent).status(), 'SendHeldOrder').toBe(200);
  await ui.dismiss(t);
  let planned = linesOf('Roghni Naan').filter((l) => l.fired_at === null).map((l) => [l.order_item_id, l.fire_ms] as const);
  expect(planned.length, 'the tablet-sent round is planned ahead (not fired at the send)').toBeGreaterThan(0);
  const sentAt = g.now();
  expect(planned.every(([, fire_ms]) => fire_ms > sentAt), `QA17-39: the naan's planned fire is in the future: ${JSON.stringify({ now: sentAt, planned })}`).toBe(true);
  // the pay prompt's Send now on the next held round (as the desk sends it): fired at once, its Tandoor ticket printed
  // ⚠️ Changed by 03b v1.0.35 KQ21-10 / 03c v1.0.32 PQ21-10 (QA21-10): no PAID on it — nobody has paid yet
  await holdRound('Garlic Naan', 1);
  const mark = g.mark();
  const garlic = linesOf('Garlic Naan');
  const atPay = await sana.command(request, 'SendHeldOrder', { order_id: garlic[0]!.order_id, at_pay: true });
  expect(atPay.status, JSON.stringify(atPay.body.error)).toBe(200);
  expect.soft(linesOf('Garlic Naan').every((l) => l.fired_at !== null), 'DN-B61: the pay prompt\'s Send now fires at once').toBe(true);
  await expect.poll(() => tickets(mark, 'tandoor').filter((x) => /GARLIC NAAN/.test(x.text)).length, { timeout: 15_000, message: 'DN-B61: its Tandoor ticket prints at once' }).toBe(1);
  expect(tickets(mark, 'tandoor').filter((x) => /GARLIC NAAN/.test(x.text) && x.text.includes(EXPECT.paid)), 'QA21-10: no PAID before the money is taken').toEqual([]);
  // ⚠️ owner 2026-12-09: the garlic pay-prompt Send now re-plans the waiting Roghni Naan 60 s EARLIER (T+24 → T+23) on the
  // same Tandoor program (seen on a fresh hub; the engine owner is asked). It never fires it; the fire time compared through
  // Paid is the one right before Paid
  for (const [id] of planned) expect.soft(g.state().lines[id]?.fired_at ?? null, `QA17-39: ${id} not fired by the garlic Send now`).toBeNull();
  planned = planned.map(([id]) => [id, g.state().lines[id]!.fire_ms] as const);
  // Paid: the tablet-sent Roghni Naan keeps its planned fire time (no Tandoor ticket for it at pay)
  await payAtHub(request, sana, table);
  for (const [id, fire_ms] of planned) {
    expect.soft(g.state().lines[id]?.fired_at ?? null, `QA17-39: ${id} not fired by Paid`).toBeNull();
    expect.soft(g.state().lines[id]?.fire_ms, `QA17-39: ${id} keeps its fire time`).toBe(fire_ms);
  }
  expect.soft(tickets(mark, 'tandoor').some((x) => /ROGHNI NAAN/.test(x.text)), 'QA17-39: no Roghni Naan ticket at pay').toBe(false);
  // its fire time comes: it fires with its round's tick (by its planned time, within the tick) and its Tandoor ticket prints
  const dueAt = Math.max(...planned.map(([, fire_ms]) => fire_ms));
  const unfired = () => planned.filter(([id]) => (g.state().lines[id]?.fired_at ?? null) === null);
  while (unfired().length > 0 && g.now() < dueAt + 2 * 60_000) await minutes(1);
  await expect.poll(() => unfired().length, { timeout: 15_000, message: 'QA17-39: the Roghni Naan fires at its planned time' }).toBe(0);
  for (const [id, fire_ms] of planned) expect.soft((g.state().lines[id]?.fired_at ?? Infinity) - fire_ms, `QA17-39: ${id} fired by its planned time (within the tick)`).toBeLessThanOrEqual(60_000);
  await expect.poll(() => tickets(mark, 'tandoor').filter((x) => /ROGHNI NAAN/.test(x.text)).length, { timeout: 15_000, message: 'QA17-39: its Tandoor ticket prints once it fires' }).toBe(1);
});
