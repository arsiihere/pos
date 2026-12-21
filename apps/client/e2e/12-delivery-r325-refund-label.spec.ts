import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bootGoldenHub, PEOPLE, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 12 v1.6 R3-25 minor note (owner 2026-12-22 01:03: "the fixer proves the "1 payment · 1 refund" label with a test +
// a screenshot from a test hub"). QA (Chrome, 695a1f9cc, 23:44) saw a cash row with one payment in and its refund out
// read "2 payments" Rs 0; the hub now sends the row's optional `out_count` and the shift page (ShiftScreen) names both.
// One serial story on its OWN golden hub (golden-fixture.ts), at the counter (kiosk), through the screens:
//   Sana (cashier) takes a takeaway Naan on Counter 1 and is paid Exact in cash → on the desk she returns it (Paid ·
//   my shift → Return an item → Ask a manager) → Imran (manager) approves → Sana gives it back in cash from her drawer
//   (the open bill's give-back: Cash → Gave back) →
//   she counts and closes her shift on My shift (ShiftClose) → Imran opens her closed shift (ShiftScreen,
//   `#/shift?shift_id=`): the Cash row reads exactly "1 payment · 1 refund", Rs 0. The screenshot is attached and kept.
// Setup through commands only where the screens are not the point: Sana's shift opens (OpenShift), Imran's approval
// (AnswerRequest, as golden day step 34). No timing asserts.

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
test.use({ actionTimeout: 15_000 });

let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

const FLOAT = 500_000;
let seq = 0;
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: PEOPLE[this.who].staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), await r.text()).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `r325-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: unknown }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
}

const KIOSK = { width: 1920, height: 1080 };
const story: { token: number | null; shift_id: string | null } = { token: null, shift_id: null };

async function toDesk(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}

test('[12 v1.6 R3-25] Sana pays a takeaway Naan in cash, returns it (Imran approves), gives it back in cash, closes her shift → her closed shift\'s Cash row reads "1 payment · 1 refund"', async ({ browser, request }, testInfo) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const opened = await sana.ok<{ shift_id: string }>(request, 'OpenShift', { float_minor: FLOAT, as_drawer: true });
  story.shift_id = opened.shift_id;
  const imran = await new Person('imran', g.imranPhone).signIn(request);

  const c1 = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: KIOSK });
  try {
    const page = c1.page;
    await page.addInitScript(() => window.localStorage.setItem('pos.tk.rush', 'off'));
    await ui.signInLanded(page, PEOPLE.sana.name, PEOPLE.sana.pin);

    // 1. a takeaway paid in CASH (Exact) on the takeaway pay panel
    await page.evaluate(() => (window.location.hash = '#/takeaway'));
    await expect(page.locator('.osc--tk')).toBeVisible({ timeout: 15_000 });
    const naan = page.locator('.mi[aria-label="Naan"]').first();
    if (!(await naan.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Tandoor\b/ }).first().click();
    await naan.click();
    const submit = page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
    await page.getByRole('button', { name: /^Send & pay/ }).click();
    const sent = await submit;
    expect(sent.status(), await sent.text()).toBe(200);
    story.token = ((await sent.json()) as { data: { result: { token: number } } }).data.result.token;
    const pay = page.locator('.tk-paypanel').first();
    await expect(pay).toBeVisible({ timeout: 15_000 });
    await pay.getByRole('button', { name: /^Exact/ }).click();
    const closed = page.waitForResponse((r) => r.url().endsWith('/commands/close-split'));
    await pay.getByRole('button', { name: /^Final bill/ }).click();
    expect((await closed).status(), 'the cash bill closes').toBe(200);
    await pay.getByRole('button', { name: 'Next customer' }).click();

    // 2. Return an item on that paid bill: Paid · my shift → the token → Return an item → Naan + → a reason → Ask a manager
    await toDesk(page);
    await page.getByRole('button', { name: /^Paid · my shift/ }).click();
    const paidRow = page.locator('[data-paid-row]').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`(^|\\D)${story.token}$`) }) }).first();
    await expect(paidRow).toBeVisible({ timeout: 15_000 });
    await paidRow.click();
    await page.getByRole('button', { name: /^Return an item/ }).click();
    const sheet = page.locator('[role="dialog"]').filter({ has: page.locator('[data-ret-ask]') });
    await expect(sheet).toBeVisible();
    await sheet.locator('.dk-u2-ret', { hasText: 'Naan' }).getByRole('button', { name: '+' }).click();
    await sheet.getByRole('button', { name: 'Taste / quality' }).click();
    const asked = page.waitForResponse((r) => r.url().endsWith('/commands/return-from-invoice'));
    await sheet.locator('[data-ret-ask]').click();
    const askRes = await asked;
    expect(askRes.status(), await askRes.text()).toBe(200);
    const ret = ((await askRes.json()) as { data: { result: { return_id: string; pending: { alert_id: string } } } }).data.result;
    // the SECOND person, a manager, approves (as golden day step 34: Imran on his phone)
    await imran.ok(request, 'AnswerRequest', { alert_id: ret.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });

    // refunded in cash from Sana's drawer: the approval turns the open paid bill into its give-back → Cash → Gave back
    const panel = page.locator('.dk-paid[data-paid]');
    await expect(panel, 'the approved give-back on the open bill').toContainText('Gave back', { timeout: 15_000 });
    await page.locator('[data-refund-mode="cash"]').click();
    const refunded = page.waitForResponse((r) => r.url().endsWith('/commands/record-return-refund'));
    await panel.click();
    expect((await refunded).status(), 'the refund is given back in cash').toBe(200);
    await toDesk(page);
    await expect(page.locator(`[data-give-back="${ret.return_id}"]`), 'nothing left to give back').toHaveCount(0, { timeout: 15_000 });

    // 3. Sana counts her drawer (the float: Rs N in, Rs N back) and closes her shift on My shift (ShiftClose)
    await page.evaluate(() => (window.location.hash = '#/shift'));
    const coins = page.locator('.dk-cnt').filter({ has: page.locator('.dk-u3-coins') });
    await expect(coins).toBeVisible({ timeout: 15_000 });
    await coins.click();
    await page.keyboard.type(String(FLOAT / 100));
    await page.keyboard.press('Enter');
    const dlg = page.locator('.tk-dlg[role="dialog"]');
    if (await dlg.isVisible({ timeout: 3_000 }).catch(() => false)) await dlg.locator('.tk-dlg__acts .tk-btn--primary').click();
    await expect(page.locator('[data-shift-report]'), 'the shift is closed: the shift report').toBeVisible({ timeout: 15_000 });
  } finally {
    await c1.context.close();
  }

  // Imran opens Sana's closed shift (the shift page, ShiftScreen): the Cash row names its payment AND its refund
  const c2 = await ui.screenOn(browser, g.baseURL, g.counter2, { viewport: KIOSK });
  try {
    const page = c2.page;
    await ui.signInLanded(page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await page.evaluate((id) => (window.location.hash = `#/shift?shift_id=${id}`), story.shift_id);
    const cashRow = page.locator('.b5-tk').filter({ has: page.locator('b', { hasText: /^Cash$/ }) });
    await expect(cashRow, 'the closed shift\'s Cash row').toBeVisible({ timeout: 15_000 });
    await expect(cashRow.locator('b + span'), 'R3-25: one payment in and its refund out, never "2 payments"').toHaveText('1 payment · 1 refund');
    await expect(cashRow.locator('.a'), 'R3-25: in − out').toHaveText('Rs 0');
    await cashRow.scrollIntoViewIfNeeded();
    const shot = testInfo.outputPath('r325-shift-refund.png');
    await page.screenshot({ path: shot, fullPage: false });
    await testInfo.attach('r325-shift-refund', { path: shot, contentType: 'image/png' });
  } finally {
    await c2.context.close();
  }
});
