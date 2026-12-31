import { expect, test, type Page } from '@playwright/test';
import { dineIn, Person } from './05-manager-qa24-shared';
import { bootGoldenHub, PEOPLE, tableId, type GoldenHub } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { ur as UR } from '../src/i18n/ur';

// ⚠️ 05 v1.0.114 BD-1 – BD-3 (08e QA P9-43, MAJOR, money), on one golden hub at the counter (kiosk): on a bill above the
// buyer details' amount the desk took the money, the hub refused the close, and there was no form for the details.
//   T1  English: Final bill opens the form with no money taken; the details go with the close; the ID is stored nowhere
//   T2  Urdu: Skip, one tap and no approval; the bill closes, who skipped is in the events
//   T3  the branch's amount raised above the bill: nothing is asked
//   —   Urdu, the takeaway pay panel at 1280, 800 and 390: the same form before the money, on a bill not opened yet; Skip, then paid
// A new step: a table of its own. The red run of each row: desk-bd-buyer.test.tsx.

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const ID = '3520212345671';
const LIMIT = 5_000_000;
let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
  await g.setBuyerLimit(LIMIT);
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

const events = (type: string): Array<Record<string, unknown>> =>
  (g.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = ? ORDER BY rowid`).pluck().all(type) as string[]).map((x) => JSON.parse(x) as Record<string, unknown>);

async function onDesk(p: Page, table: string): Promise<void> {
  await p.evaluate(() => (window.location.hash = '#/bills'));
  await p.locator('.dk-row').filter({ has: p.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) }).click();
  await expect(p.locator('.dk-bh .dk-id')).toHaveText(table);
  await p.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}
/** the first note above the bill, then the final button */
async function cash(p: Page): Promise<void> {
  await p.keyboard.press('/');
  await p.locator('.tk-notes button').first().click();
}
const final = (p: Page) => p.locator('.dk-paid');

for (const [lang, table] of [['en', 'T1'], ['ur', 'T2']] as const) {
  test(`[05 v1.0.114 BD-1, BD-3] ${lang}: a bill above the amount, ${lang === 'en' ? 'the details typed' : 'skipped'}`, async ({ browser, request }) => {
    const owais = await new Person(g, 'owais', g.tablet).signIn(request);
    if (lang === 'en') await (await new Person(g, 'sana', g.counter1).signIn(request)).ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
    await dineIn(g, request, owais, table, [['Paye', 85], ['Chai', 40]]);
    const paidBefore = events('PaymentAdded').length;
    const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 }, lang });
    const p = c.page;
    await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
    await onDesk(p, table);
    await expect(p.locator('[data-buyer="needed"]')).toContainText('50,000');
    await cash(p);
    await final(p).click();
    const dlg = p.locator('.dlg').filter({ has: p.locator('.b5-in.text') });
    await expect(dlg).toBeVisible();
    expect(events('PaymentAdded')).toHaveLength(paidBefore);
    if (lang === 'en') {
      await dlg.locator('.b5-in.text input').first().fill('Ali Raza');
      await dlg.locator('.b5-chip', { hasText: 'CNIC' }).click();
      await dlg.locator('.b5-in.text input').last().fill(ID);
      await dlg.locator('.acts .btn--primary').click();
      await expect(p.locator('[data-buyer="added"]')).toBeVisible();
    } else {
      await dlg.getByRole('button', { name: 'تفصیل کے بغیر آگے بڑھیں' }).click();
      await expect(p.locator('[data-buyer="waived"]')).toBeVisible();
    }
    await expect(dlg).toHaveCount(0);
    await expect(p.locator('body')).not.toContainText(ID);
    await final(p).click();
    await expect.poll(() => events('PaymentAdded').length, { timeout: 15_000 }).toBe(paidBefore + 1);
    await expect.poll(() => g.hub.deps.db.prepare(`SELECT state FROM bills WHERE seating_id = (SELECT seating_id FROM seatings WHERE primary_table_id = ?)`).pluck().get(tableId(table)), { timeout: 15_000 }).toBe('closed');
    if (lang === 'en') expect(events('BuyerIdWaived')).toEqual([]);
    else expect(events('BuyerIdWaived')).toMatchObject([{ requester_staff_id: PEOPLE.sana.staff_id, approver_staff_id: null, alert_id: null }]);
    expect(JSON.stringify(g.hub.deps.db.prepare(`SELECT payload FROM events`).pluck().all())).not.toContain(ID);
    await c.context.close();
  });
}

test('[05 v1.0.114 BD-2] the branch raises its amount above the bill: nothing is asked', async ({ browser, request }) => {
  await g.setBuyerLimit(10_000_000);
  const owais = await new Person(g, 'owais', g.tablet).signIn(request);
  await dineIn(g, request, owais, 'T3', [['Paye', 85], ['Chai', 40]]);
  const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 }, lang: 'en' });
  const p = c.page;
  await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
  await onDesk(p, 'T3');
  await expect(final(p).or(p.locator('.dk-pay')).first()).toBeVisible();
  await expect(p.locator('[data-buyer]')).toHaveCount(0);
  await c.context.close();
});

// ⚠️ 08e QA P9-76: where the pay panel fills the screen (held upright, a phone's width) the form opened behind it
for (const size of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }, { width: 390, height: 844 }] as const)
  test(`[05 v1.0.114 BD-1; QA P9-76] the takeaway pay panel asks before the money too at ${size.width}: skipped, then paid`, async ({ browser }) => {
  await g.setBuyerLimit(100);
  const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: size, lang: 'ur' });
  const p = c.page;
  await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
  await p.evaluate(() => (window.location.hash = '#/takeaway'));
  const wide = size.width > 1000;
  await expect(p.locator(wide ? '.osc--tk' : '.mi').first()).toBeVisible({ timeout: 15_000 });
  const naan = p.locator('.mi[aria-label="Naan"]').first();
  if (!(await naan.isVisible().catch(() => false))) await p.getByRole('button', { name: /Tandoor/ }).first().click();
  await naan.click();
  const submit = p.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
  await (wide ? p.locator('.cart').getByRole('button', { name: new RegExp(`^${UR['c.send_pay']}`) }) : p.locator('.sbar .btn--primary')).click();
  expect((await submit).status()).toBe(200);
  const panel = p.locator('.tk-paypanel').first();
  await expect(panel.locator('[data-buyer="needed"]')).toBeVisible({ timeout: 15_000 });
  const before = { paid: events('PaymentAdded').length, waived: events('BuyerIdWaived').length, closed: events('InvoiceIssued').length };
  await panel.locator('.tk-notes button').first().click();
  await panel.locator('.tk-final button').first().click();
  const dlg = p.locator('.dlg').filter({ has: p.locator('.b5-in.text') });
  await expect(dlg).toBeVisible();
  if (process.env['BUYER_SHOTS'] !== undefined)
    await p.screenshot({ path: `${process.env['BUYER_SHOTS']}/tk-${size.width}.png` });
  expect(events('PaymentAdded')).toHaveLength(before.paid);
  await dlg.getByRole('button', { name: 'تفصیل کے بغیر آگے بڑھیں' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(panel.locator('[data-buyer="waived"]')).toBeVisible();
  if (process.env['BUYER_SHOTS'] !== undefined) await p.screenshot({ path: `${process.env['BUYER_SHOTS']}/tk-after.png` });
  await panel.locator('.tk-notes button').first().click();
  await panel.locator('.tk-final button').first().click();
  await expect.poll(() => events('InvoiceIssued').length, { timeout: 15_000 }).toBe(before.closed + 1);
  expect(events('PaymentAdded')).toHaveLength(before.paid + 1);
  expect(events('BuyerIdWaived')).toHaveLength(before.waived + 1);
  await c.context.close();
});
