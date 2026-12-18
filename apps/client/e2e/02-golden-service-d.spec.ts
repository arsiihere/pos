import { expect, test } from '@playwright/test';
import { floorOf, itemId, PEOPLE, STATIONS, tableId } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, g, tileOf, bilal, sana, kashif, screens, minutes, anyFrom, freeTable, openFree, printerAnswers, newestCard, ordersOn } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk d: golden 15 – 21. The story, the rules and every helper are 02-golden-service-shared.ts's.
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
/** this chunk's own order numbers (its hub is its own) */
let seq = 0;

// ⚠️ 03b v1.0.30 KQ15-1 (QA15-5 MAJOR, lead ruling binding): every Pass card shows its print state and a Reprint — a
// card whose only station has no screen (the kit's BBQ / Handi: printer only) too; with the kitchen printer off it warns.
test('[golden service 15 · QA15-5] a Handi-only card (no screen, printer only): "Not printed · Kitchen printer" while the printer is off, "Printed" once it answers, and a Reprint — like a Karahi card', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T8', 'T9', 'T10', 'T11', 'T3', 'T4', 'T5', 'T6']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Handi', 1);
  // the Daal (5 min) fires 10 min after the Handi (15 min): food together, one station, two fires
  await ui.addItem(t, 'Daal Mash', 1);
  await ui.send(t);
  for (let i = 0; i < 11; i += 1) await minutes(1);
  const card = ui.passCard(pass, table);
  await expect(card, 'the Handi is on the Pass').toHaveCount(1, { timeout: 15_000 });
  await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'kitchen' AND station_id = ?`).pluck().get(STATIONS.handi.station_id), { timeout: 15_000 }).toBeGreaterThan(0);
  printerAnswers(table, false);
  // ⚠️ 03b v1.0.45 KR3-2: the warning is the orange printer-with-slash (its words in its title); printed = no mark
  const notPrinted = card.locator('[data-mark="not_printed"]');
  await expect.soft(notPrinted, 'QA15-5: off → the card warns').toHaveCount(2, { timeout: 15_000 });
  await expect.soft(notPrinted.first(), 'QA15-5: the warning names the printer').toHaveAttribute('title', 'Not printed · Kitchen printer');
  printerAnswers(table, true);
  await expect.soft(notPrinted, 'QA15-5: back → printed (no mark), live').toHaveCount(0, { timeout: 15_000 });
  await expect.soft(card.getByRole('button', { name: 'Reprint' }), 'QA15-5: a Reprint on the card').toBeVisible({ timeout: 15_000 });
  // the Pass finishes both lines (no screen: its own Start / Done) — they wait at the Pass, done, for the waiter
  const lines = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.handi.station_id && g.state().orders[l.order_id]?.table_id === tableId(table));
  for (const l of lines) {
    for (const type of ['StartItem', 'DoneItem'] as const) {
      const r = await kashif.command(request, type, { order_item_id: l.order_item_id, ...(type === 'DoneItem' ? { confirm: true } : {}) });
      expect(r.status, `${type}: ${JSON.stringify(r.body.error)}`).toBe(200);
    }
  }
  await expect(card.locator('.pl[data-state="tick"]')).toHaveCount(2, { timeout: 15_000 }); // ⚠️ 03b v1.0.45 KR3-1: the ticks (were "done" chips)
  // after a reload (the catch-up) the card keeps its state
  await pass.reload();
  kashif.token = await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  // ⚠️ 03b v1.0.45 KR3-2: printed = no mark (was the "Printed" chip): after a reload neither row is marked not printed
  await expect.soft(ui.passCard(pass, table).locator('.pl'), 'QA15-5: the rows after a reload').toHaveCount(2, { timeout: 15_000 });
  await expect.soft(ui.passCard(pass, table).locator('[data-mark="not_printed"]'), 'QA15-5: printed after a reload (no not-printed mark)').toHaveCount(0);
  await expect.soft(ui.passCard(pass, table).getByRole('button', { name: 'Reprint' }), 'QA15-5: Reprint after a reload').toBeVisible({ timeout: 15_000 });
});

// ⚠️ 03b v1.0.30 KQ15-2 (QA15-3) · ⚠️ 03b v1.0.31 KQ16-1 (QA16-2 MAJOR, owner ruling 9 Dec): a Pass card is "Ready" and
// offers Ready to serve only when EVERY line on it is done; otherwise its button reads "{n} of {all} ready", off (no pick).
// ⚠️ 03b v1.0.45 KR3-3 / KR3-4: no Ready to serve while it cannot act (was "1 of 2 ready", off); "Ready h:mm" in the head (was the pill)
test('[golden service 16 · QA15-3, QA16-2] the Fresh Lime done while the Malai Boti cooks: no Ready to serve, never Ready; the Boti done → Ready to serve → "Ready h:mm"', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Malai Boti', 1);
  await ui.addItem(t, 'Fresh Lime', 1);
  await ui.send(t);
  // the Lime (3 min) fires 9 min after the Boti (12 min): food together
  for (let i = 0; i < 10; i += 1) await minutes(1);
  await ui.cook(screens['kds:drinks']!.page, table, 'Fresh Lime');
  const card = ui.passCard(pass, table);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(card.locator('.pl[data-state="tick"]'), 'QA16-2: the Lime is done').toHaveCount(1, { timeout: 15_000 });
  await expect.soft(btn, 'QA16-2: no Ready to serve while the Boti cooks').toHaveCount(0);
  await expect.soft(pass.locator('.dlg[role="dialog"]', { hasText: 'What is ready?' }), 'QA16-2: never the pick sheet').toHaveCount(0);
  await expect.soft(card, 'QA15-3: never Ready while the Boti cooks').not.toHaveClass(/\b(ready|sent)\b/);
  // the Boti done → the whole card is ready to serve, then Ready
  await ui.cook(screens['kds:bbq']!.page, table, 'Malai Boti');
  await card.getByRole('button', { name: 'Ready to serve' }).click();
  await expect.soft(card, 'every line ready → Ready').toHaveClass(/\bsent\b/, { timeout: 15_000 });
  await expect.soft(card.locator('[data-ready-at]'), 'the head reads "Ready h:mm"').toHaveText(/^Ready \d{1,2}:\d{2}/);
  await expect.soft(card.locator('.pc__rdy')).not.toContainText('of 2 ready');
});

// ⚠️ 02a v1.1.21 DN-63 (QA15-2 MAJOR, lead ruling binding): an offline tablet never shows an occupied table as Free — the
// sheet shows the last known state "as of hh:mm" (the page's map, never the socket's first catch-up) and no Take order.
test('[golden service 17 · QA15-2] the tablet loses the network: T-n seated with food since the tablet connected opens as it last was ("as of"), never "Free · Take order"', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T4', 'T5', 'T6', 'T1', 'T3']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.send(t);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect(tile, 'the map has it seated').not.toContainText('Free', { timeout: 15_000 });
  const ctx = screens[t === screens['tablet1']!.page ? 'tablet1' : 'tablet2']!.context;
  await ctx.setOffline(true);
  try {
    await ui.openTable(t, table, floorOf(table));
    const s = ui.sheet(t);
    await expect(s).toBeVisible();
    await expect.soft(s, 'QA15-2: never Free while offline').not.toContainText(/\bFree\b/);
    await expect.soft(s, 'QA15-2: the last known state, as of').toContainText(/as of \d{1,2}:\d{2}/, { timeout: 15_000 });
    await expect.soft(s.getByRole('button', { name: /Take order/ }), 'QA15-2: no Take order on it').toHaveCount(0);
    await expect.soft(s.locator('[data-seat-sheet]'), 'QA15-2: never the free table\'s seat sheet').toHaveCount(0);
  } finally {
    await ctx.setOffline(false);
  }
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
});

// ⚠️ 02b v1.0.49 DN-B56 (QA15-4 MAJOR, lead ruling binding): the counter's "Remove from bill" on a held round (05 QA14-12)
// — the tablet shows the round removed: no "Held", no "Send now".
test('[golden service 18 · QA15-4] the counter removes the held Roghni Naan round at pay: the tablet\'s round reads removed, with no Held and no Send now', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T5', 'T6', 'T3', 'T4']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  // the sheet opened again must read the seated table, never its free seat sheet of a moment ago
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 2);
  await ui.hold(t);
  await ui.dismiss(t);
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-send-held]'), 'the held round offers Send now').toHaveCount(1, { timeout: 15_000 });
  // Sana on Counter 1: Cash → "2 items held" → Remove from bill
  const c1 = screens['counter1']!.page;
  await c1.evaluate(() => (window.location.hash = '#/bills'));
  const row = c1.locator('.dk-row').filter({ has: c1.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) });
  await row.click({ timeout: 15_000 });
  await expect(c1.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^${table}$`), { timeout: 15_000 });
  await c1.locator('[data-method="cash"]').click();
  const dlg = c1.locator('[data-held-dlg]');
  const removed = c1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/remove-items'), { timeout: 20_000 });
  await dlg.locator('[data-held-remove]').click();
  expect((await removed).status(), 'Remove from bill').toBe(200);
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await c1.keyboard.press('Escape');
  // the tablet: the round is removed — never Held, never Send now
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await ui.openTable(t, table, floorOf(table));
  const s = ui.sheet(t);
  await expect.soft(s, 'QA14-12: the waiter is told').toContainText('2 items removed at the counter', { timeout: 15_000 });
  await expect.soft(s.locator('[data-held-round]'), 'QA15-4: no Held round').toHaveCount(0);
  await expect.soft(s.locator('[data-send-held]'), 'QA15-4: no Send now').toHaveCount(0);
  await expect.soft(s.locator('[data-round-removed]'), 'QA15-4: the round reads removed').toContainText('Removed at the counter');
});

// ⚠️ 02a v1.1.21 DN-65 (QA15-18 MINOR): Ask for bill reaches the desk at once — the desk moves the bill to the asked
// list from the socket's BillRequested frame (never the next poll); the tablet's 5 s Undo hold (DN-19c, owner D7) stays.
test('[golden service 19 · QA15-18] Ask for bill: within 2 s of the tablet\'s RequestBill the counter lists the bill as asked', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Raita', 1);
  await ui.send(t);
  const c1 = screens['counter1']!.page;
  await c1.evaluate(() => (window.location.hash = '#/bills'));
  const row = c1.locator('.dk-row').filter({ has: c1.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) });
  await expect(row, 'the open bill is on the rail, not asked').toHaveClass(/dk-row--quiet/, { timeout: 15_000 });
  await ui.openTable(t, table, floorOf(table));
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  await ui.askForBill(t);
  expect((await sent).status()).toBe(200);
  await expect.soft(row, 'QA15-18: asked on the desk at once').not.toHaveClass(/dk-row--quiet/, { timeout: 2_000 });
});

// ⚠️ 03b v1.0.31 KQ16-1 · 02a v1.1.22 DN-70 (QA16-2 MAJOR, owner ruling 9 Dec): T1 Karahi done + Naan waiting — the Pass
// card is "1 of 2 ready" (HOLD AT PASS kept, Ready to serve off); the tablet serves the Karahi on its own, "1 of 2 ready".
test('[golden service 20 · QA16-2, QA21-4] T-n Karahi done, Naan waiting: the Pass card "1 of 2 ready" with Ready to serve off; the tablet sheet reads the tile\'s state and the Karahi servable', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T3', 'T4', 'T5', 'T6', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 1);
  await ui.send(t);
  await ui.cook(screens['kds:karahi']!.page, table, 'Chicken Karahi');
  const card = newestCard(pass, table);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(card.locator('.pl[data-state="tick"]'), 'QA16-2: the Karahi is done').toHaveCount(1, { timeout: 15_000 });
  await expect.soft(btn, 'QA16-2: no Ready to serve (⚠️ v1.0.45 KR3-4, was "1 of 2 ready" off)').toHaveCount(0);
  await expect.soft(card, 'QA16-2: never Ready').not.toHaveClass(/\b(ready|sent)\b/);
  // the tablet: the Karahi alone is servable. ⚠️ 02a v1.1.29 DN-86 (QA21-4): the box is the tile's face (DN-70's
  // sheet-only "1 of 2 ready" replaced: one state with the tile). ⚠️ 02a v1.1.32 DN-98 (QA24-4): the Karahi done at the
  // Pass is Food ready on both, Ready tapped or not, "The rest is still cooking" (was: the food time until a Pass Ready)
  await ui.openTable(t, table, floorOf(table));
  const s = ui.sheet(t);
  await expect.soft(s.locator('[data-promise]'), 'QA21-4: the sheet reads the tile\'s state').toHaveAttribute('data-promise', 'ready', { timeout: 15_000 });
  await expect.soft(s.locator('[data-promise="ready"] [data-ready-names]'), 'QA24-4: Food ready names the Karahi').toHaveText('1 × Chicken Karahi — Half');
  await expect.soft(s.locator('[data-promise="ready"]'), 'QA24-4: the Naan still cooks').toContainText('still cooking');
  // ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2: bulk vs deliberate): the Karahi is done but not handed over — it is
  // never in Served all; its own row "Ready at the Pass · 1 × Chicken Karahi — Half" serves it with "Served (I took it)"
  const dish = s.locator('[data-at-pass-dish="Chicken Karahi — Half"]');
  await expect.soft(dish, 'QA23-1: the Karahi reads Ready at the Pass').toContainText('1 × Chicken Karahi — Half');
  const took = dish.locator('[data-served-took]');
  await expect.soft(took, 'QA16-2: the Karahi can be served').toBeEnabled();
  await took.click();
  // shown = sent: exactly the Karahi's 1 unit is served; the Naan keeps cooking
  const lines = () =>
    g.hub.deps.db
      .prepare('SELECT item_id, served_at FROM order_lines WHERE order_id IN (SELECT value FROM json_each(?)) -- this round (the newest order)')
      .all(JSON.stringify([ordersOn(table).at(-1)!.order_id])) as Array<{ item_id: string; served_at: number | null }>;
  await expect.poll(() => lines().find((l) => l.item_id === itemId('Chicken Karahi — Half'))?.served_at ?? null, 'QA16-2: the Karahi served').not.toBeNull();
  expect.soft(lines().find((l) => l.item_id === itemId('Naan'))?.served_at, 'the Naan is not served').toBeNull();
  await expect.soft(card, 'QA16-2: the Karahi left the Pass card').not.toContainText('Chicken Karahi', { timeout: 10_000 });
  await ui.dismiss(t);
});

// ⚠️ 03b v1.0.31 KQ16-1 (QA16-2 MAJOR, owner ruling 9 Dec): a takeaway bag is "Bag ready" only when every line is done; a
// customer taking part of it uses "Hand over 1 of 2 · <missing> missing" with a confirm; the missing line stays on the Pass.
test('[golden service 21 · QA16-2] a paid token: the Fresh Lime done, the Malai Boti cooking — no Bag ready ("1 of 2 ready"); "Hand over 1 of 2 · Malai Boti missing" asks, hands over the Lime only, the Boti stays on the Pass', async ({ request }) => {
  const pass = screens['pass']!.page;
  seq += 1;
  const order_id = `GS-TK-${process.pid}-${seq}`;
  const placed = await sana.command(request, 'SubmitOrder', {
    order_id,
    order_type: 'takeaway',
    takeaway: { customer_name: 'Walk-in' },
    lines: [
      { order_item_id: `${order_id}-B`, item_id: itemId('Malai Boti'), quantity: 1 },
      { order_item_id: `${order_id}-L`, item_id: itemId('Fresh Lime'), quantity: 1 },
    ],
  });
  expect(placed.status, JSON.stringify(placed.body)).toBe(200);
  const token = `Token ${String((placed.body.data?.result?.['token'] ?? placed.body.data?.['token']) as number)}`;
  // paid at the hub (cash), so the hand-over is allowed
  const ref = `order_id=${encodeURIComponent(order_id)}`;
  const v = await sana.query<{ splits: Array<{ split_no: number; state: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?${ref}`);
  const due = v.totals_by_mode.find((x) => x.mode_id === 'cash')!.total_minor;
  const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
  const paid = await sana.command(request, 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  const after = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?${ref}`);
  const closed = await sana.command(request, 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  for (let i = 0; i < 10; i += 1) await minutes(1);
  await ui.cook(screens['kds:drinks']!.page, token, 'Fresh Lime');
  const card = pass.locator(`article.pc[data-order="${order_id}"]`);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(card.locator('.pl[data-state="tick"]'), 'QA16-2: the Lime is done').toHaveCount(1, { timeout: 15_000 });
  await expect.soft(btn, 'QA16-2: no Bag ready while the Boti cooks (⚠️ v1.0.45 KR3-4: none, was "1 of 2 ready" off)').toHaveCount(0);
  const part = card.locator('[data-part-handover]');
  await expect(part, 'QA16-2: the part hand-over names what is missing').toHaveText('Hand over 1 of 2 · Malai Boti missing', { timeout: 15_000 });
  await expect(part).toBeEnabled({ timeout: 15_000 });
  await part.click();
  const dlg = pass.getByRole('dialog');
  await expect.soft(dlg, 'QA16-2: a confirm first').toContainText('Malai Boti');
  const served = pass.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/mark-served'), { timeout: 20_000 });
  await dlg.getByRole('button', { name: 'Hand over 1 of 2' }).click();
  expect((await served).status(), 'the Lime handed over').toBe(200);
  // the Boti stays on the Pass for the token, never dropped
  await expect.soft(card.locator('.pl', { hasText: 'Malai Boti' }), 'QA16-2: the missing line stays').toHaveCount(1, { timeout: 15_000 });
  const lime = Object.values(g.state().lines).find((l) => l.order_item_id === `${order_id}-L`);
  expect.soft(lime === undefined || lime.stage === 'served', 'the Lime served').toBe(true);
});
