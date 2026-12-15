import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bootGoldenHub, itemId, type GoldenHub } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { answerDialog, dineIn, FLOOR, imranPhone, openCard, Person, PHONE, WIDE } from './05-manager-qa24-shared';

// ⚠️ QA24 manager lane, the rest (docs/reviews/00-qa24.md; 01d v1.3.37 QA24-5, 05 v1.0.88 QA24-13, QA24-17, QA23-8),
// on one fresh golden hub; Imran answers on his own phone in a real browser:
// - QA24-5: with the table sheet open on the phone, Reject (and Approve) drops the line's "Waiting for approval" box at
//   once — a comp's and a void's.
// - QA24-13: the return dialog of a cash receipt on a bill split card / cash says "Paid by Cash" (never the whole bill's).
// - QA24-17: To verify — "Not received" at the start of the row, "Matched" at its far end (phone 390 and 360, desk 1568).
// - QA23-8: the Activity log's "Money request asked" row shows the note typed with the return.
// Fail first: each test fails on f5f6bf54 at its QA24 assertion.
// Add a step: a new test at the end, on its own table (T4, T5, … are free).

test.describe.configure({ mode: 'serial' });
test.setTimeout(150_000);
test.use({ actionTimeout: 15_000 });

let g: GoldenHub;
let owais: Person;
let sana: Person;
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootGoldenHub();
  owais = await new Person(g, 'owais', g.tablet).signIn(request);
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own golden hub; the viewports are set per test');
});

/** the line's waiting box on the open sheet (the line expanded) */
async function waitingBox(phone: Page, item: string) {
  const line = ui.sheet(phone).locator('[aria-expanded]', { hasText: item }).last();
  if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
  return ui.sheet(phone).locator('.wcard');
}

test('[01d v1.3.37 QA24-5] the phone\'s open sheet drops "Waiting for approval" at once after Reject and after Approve (comp, void)', async ({ browser, request }) => {
  const t = await dineIn(g, request, owais, 'T2', [['Paye', 1], ['Chai', 1]]);
  const phone = await imranPhone(browser, g, WIDE);
  try {
    for (const how of ['Reject', 'Approve'] as const) {
      // comp: the tester's steps (the sheet open, the box answers it)
      const comp = (await owais.ok<{ alert_id: string }>(request, 'CompLine', { order_item_id: `${t.order_id}-L0`, units: 1, reason_code: 'quality' })).alert_id;
      await expect(phone.page.locator(`.abns .abn[data-alert="${comp}"]`)).toBeVisible({ timeout: 20_000 });
      await phone.page.evaluate(() => (window.location.hash = '#/tables'));
      await ui.openTable(phone.page, 'T2', FLOOR);
      const box = await waitingBox(phone.page, 'Paye');
      await expect(box.filter({ hasText: 'Waiting for approval' }), 'the comp waits').toBeVisible({ timeout: 10_000 });
      await box.getByRole('button', { name: 'Answer', exact: true }).click();
      await answerDialog(phone.page, 'Paye', how, `QA24-5 comp ${how}`);
      await expect(ui.sheet(phone.page).locator(`.wcard[data-alert="${comp}"]`), `QA24-5 comp ${how}: the box goes at once`).toHaveCount(0, { timeout: 2_000 });
      if (how === 'Approve') break; // the Paye is free now: no second comp
    }
    // void: the card's Open with the sheet open
    const asked = (await owais.ok<{ pending: Array<{ alert_id: string }> }>(request, 'VoidItems', { order_id: t.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${t.order_id}-L1`, disposition: 'wastage' }] })).pending[0]!.alert_id;
    await phone.page.evaluate(() => (window.location.hash = '#/tables'));
    await ui.openTable(phone.page, 'T2', FLOOR);
    const vbox = await waitingBox(phone.page, 'Chai');
    await expect(vbox.and(phone.page.locator(`[data-alert="${asked}"]`)), 'the void waits').toBeVisible({ timeout: 10_000 });
    await openCard(phone.page, asked, 'QA24-5 void');
    await answerDialog(phone.page, 'Chai', 'Reject', 'QA24-5 void Reject');
    await expect(ui.sheet(phone.page).locator(`.wcard[data-alert="${asked}"]`), 'QA24-5 void Reject: the box goes at once').toHaveCount(0, { timeout: 2_000 });
  } finally {
    await phone.context.close();
  }
});

/** T3 split by items: Paye on receipt 1 paid by Card · HBL, Halwa Puri on receipt 2 in cash; the two invoices */
async function mixedSplit(request: APIRequestContext): Promise<{ order_id: string; card: string; cash: string }> {
  const t = await dineIn(g, request, owais, 'T3', [['Paye', 1], ['Halwa Puri', 1]]);
  const ref = { seating_id: t.seating_id };
  await sana.ok(request, 'SetSplits', { bill_ref: ref, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: `${t.order_id}-L0`, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: `${t.order_id}-L1`, units: 1 }] }] });
  type View = { splits: Array<{ split_no: number; dues_by_mode?: Array<{ mode_id: string; due_minor: number }>; totals: { as_paid: { total_minor: number } } }> };
  const ids: string[] = [];
  for (const [split_no, mode] of [[1, 'card'], [2, 'cash']] as const) {
    const v = await sana.query<View>(request, `bill?seating_id=${t.seating_id}`);
    const due = v.splits.find((s) => s.split_no === split_no)!.dues_by_mode!.find((d) => d.mode_id === mode)!.due_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: ref, split_no, mode_id: mode, direction: 'in', amount_minor: due, expected_due_minor: due, ...(mode === 'card' ? { reference: 'QA2413' } : { tendered_minor: due }) });
    const after = await sana.query<View>(request, `bill?seating_id=${t.seating_id}`);
    const total = after.splits.find((s) => s.split_no === split_no)!.totals.as_paid.total_minor;
    ids.push((await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor: total })).invoice_id);
  }
  return { order_id: t.order_id, card: ids[0]!, cash: ids[1]! };
}

test('[05 v1.0.88 QA24-13, QA23-8] a cash receipt\'s return says "Paid by Cash" (not the bill\'s card + cash); its Activity row shows the note', async ({ browser, request }) => {
  const b = await mixedSplit(request);
  const note = 'Guest changed mind before cooking';
  const phone = await imranPhone(browser, g, PHONE);
  try {
    const alert_id = (await sana.ok<{ pending: { alert_id: string } }>(request, 'ReturnFromInvoice', { invoice_id: b.cash, lines: [{ order_item_id: `${b.order_id}-L1`, units: 1 }], reason_code: 'other', note })).pending.alert_id;
    await openCard(phone.page, alert_id, 'QA24-13');
    const dialog = phone.page.locator('.dlg[role="dialog"]').filter({ hasText: 'Halwa Puri' });
    await expect(dialog).toContainText('Paid by Cash', { timeout: 10_000 });
    await expect(dialog, 'QA24-13: never the other receipt\'s card').not.toContainText('Card');
    await expect(dialog, 'the dialog shows the note').toContainText(note);
    await answerDialog(phone.page, 'Halwa Puri', 'Approve', 'QA24-13');
    // QA23-8: the Activity log's "Money request asked" row names the note
    await phone.page.evaluate(() => (window.location.hash = '#/audit'));
    const asked = phone.page.locator('main').getByText('Money request asked').first();
    await expect(asked, 'QA23-8: the asked row is listed').toBeVisible({ timeout: 15_000 });
    // the asked row: the element holding "Money request asked" and no other entry (never the "Items returned" row's note)
    const row = phone.page.locator(`xpath=//main//*[contains(., 'Money request asked') and not(contains(., 'Items returned')) and not(contains(., 'Money request answered'))]`).first();
    await expect(row, 'QA23-8: the asked row shows the note').toContainText(note);
  } finally {
    await phone.context.close();
  }
});

/** Sana keys `n` takeaways and takes each one's whole due by Easypaisa (a static QR: To verify) */
async function qrPayments(request: APIRequestContext, n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    const order_id = `QA24-V-${process.pid}-${i}`;
    await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Chai'), quantity: 1 + i }] });
    const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
    const due = bill.totals_by_mode.find((m) => m.mode_id === 'easypaisa')!.total_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'easypaisa', direction: 'in', amount_minor: due, expected_due_minor: due, reference: `QA24V${i}` });
  }
}

test('[05 v1.0.88 QA24-17] To verify (phone 390, desk 1568): Not received at the start of the row, Matched at its far end (≥ 48 px apart on a 360 phone, ≥ 48 on the desk), never off the row or the screen', async ({ browser, request }) => {
  await qrPayments(request, 2);
  for (const vp of [PHONE, { width: 360, height: 740 }, WIDE]) {
    const phone = await imranPhone(browser, g, vp);
    try {
      await phone.page.evaluate(() => (window.location.hash = '#/to-verify'));
      const row = phone.page.locator(vp.width < 600 ? '.ph-card[data-payment]' : 'tr:has(.dk-ver-acts)').filter({ has: phone.page.locator('.dk-ver-acts:not(.is-done)') }).first();
      const matched = row.getByRole('button', { name: 'Matched', exact: true });
      await expect(matched).toBeVisible({ timeout: 15_000 });
      const m = (await matched.boundingBox())!;
      const n = (await row.getByRole('button', { name: 'Not received', exact: true }).boundingBox())!;
      const acts = (await row.locator('.dk-ver-acts').boundingBox())!;
      expect(n.x + n.width, `QA24-17 ${vp.width}: Not received comes first`).toBeLessThan(m.x);
      const apart = 48;
      expect(m.x - (n.x + n.width), `QA24-17 ${vp.width}: ≥ ${apart} px of empty space between them`).toBeGreaterThanOrEqual(apart);
      expect(Math.abs(n.x - acts.x), `QA24-17 ${vp.width}: Not received at the start of the row`).toBeLessThanOrEqual(2);
      // never off the screen: the desk's table fits its area (no sideways scroll to reach Matched)
      if (vp.width >= 600) expect(await phone.page.locator('.dk-u3-scroll').evaluate((e) => e.scrollWidth - e.clientWidth), `QA24-17 ${vp.width}: the table fits`).toBeLessThanOrEqual(0);
      expect(Math.abs(m.x + m.width - (acts.x + acts.width)), `QA24-17 ${vp.width}: Matched at its far end, inside the row`).toBeLessThanOrEqual(2);
    } finally {
      await phone.context.close();
    }
  }
});
