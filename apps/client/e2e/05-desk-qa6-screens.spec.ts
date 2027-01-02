import { scan } from './helpers/scan';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { withLiveClock } from './03b-support';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { t1Hub } from './hub-driver';
import { apiSession, closeAll, hubAdvance, managerPhone, runId, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.58 (docs/reviews/05-desk-qa6.md; lead triage binding): QA round 6's desk MAJORs of the screens lane,
// replayed on the real hub with two paired counters (the kiosk with the Owner = Counter 1, "Counter 2 e2e" with the
// Manager) and the Manager's phone:
// - R6-7: Split (the button and the S key) on a bill with a discount waiting starts no hold — the other counter is not
//   frozen, the reason shows, no split sheet opens, no StartPaying is sent.
// - R6-12: removing someone else's payment — the dialog names the real method and payer; the request is in the
//   cashier's waiting list with its bill; the phone card shows the bill, the payer, the amount and the note.
// - R6-17: the My shift panel is live — "1 to verify · Rs n" goes to 0 when the payment is verified elsewhere, with no
//   reload.

async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const res = await sent;
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  const token = ((await res.json()) as { data?: { result?: { token?: number } } }).data?.result?.token;
  return { order_id, token: token === undefined ? await sentToken(page) : String(token) };
}
async function toDesk(page: Page) {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}
const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(token)}$`) }) });
async function openOnDesk(page: Page, token: string) {
  await toDesk(page);
  await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
  await deskRow(page, token).click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(#|Token )?${escapeRe(token)}$`), { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}
/** this test's own requests (by alert id) withdrawn by their requester — nothing it raised stays open on the shared hub
 *  (a leftover request floats a card over another test's screen). A fresh session: another API session on the same
 *  device has replaced the one that raised them. */
async function withdraw(request: import('@playwright/test').APIRequestContext, staff: string, pin: string, ids: ReadonlyArray<string | undefined>): Promise<void> {
  const own = ids.filter((x): x is string => x !== undefined);
  if (own.length === 0) return;
  const api = await apiSession(request, staff, pin);
  try {
    for (const alert_id of own) await api.command('WithdrawRequest', { alert_id }).catch(() => undefined);
  } finally {
    await api.close();
  }
}
const pendingId = (r: { body: unknown }): string | undefined => (r.body as { data?: { result?: { pending?: { alert_id?: string } } } }).data?.result?.pending?.alert_id;

async function twoCounters(browser: import('@playwright/test').Browser, info: TestInfo, lang: Lang) {
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  const h = hub();
  await rushOff(c1.page);
  await signInOn(c1.page, h.kiosk, lang, 'Owner');
  await shiftOpen(c1.page, lang);
  await rushOff(c2.page);
  await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
  await shiftOpen(c2.page, lang);
  return { c1, c2 };
}

test('[05 v1.0.58 QA6-7 R6-7] a discount waiting: Split (button and S) holds nothing — the other counter stays free, the reason shows, no split sheet', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_CASH', '999999');
  const raised: Array<string | undefined> = [];
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
    const asked = await api.command('ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
    expect([200, 202]).toContain(asked.status);
    raised.push(pendingId(asked));
    await openOnDesk(c2.page, token);
    await openOnDesk(c1.page, token);
    let starts = 0;
    c1.page.on('request', (r) => r.url().endsWith('/commands/start-paying') && (starts += 1));
    // the S key, then the Split button
    await c1.page.keyboard.press('s');
    await c1.page.locator('.dk-acts button', { hasText: 'Split' }).click();
    await c1.page.waitForTimeout(2_500);
    expect(starts).toBe(0);
    await expect(c1.page.locator('[data-split-go]')).toHaveCount(0);
    // the reason, on the bill, before anything else
    await expect(c1.page.locator('.dk-pay')).toContainText('Can’t close yet: discount waiting for a manager');
    // the other counter is not frozen
    await expect(c2.page.locator('[data-hold]')).toHaveCount(0);
    const owner = await apiSession(request, 'S_OWNER');
    const bill = await owner.query<{ hold?: unknown }>(`bill?order_id=${encodeURIComponent(order_id)}`);
    await owner.close();
    expect(bill.hold ?? null).toBeNull();
  } finally {
    await withdraw(request, 'S_CASH', '999999', raised);
    await api.close();
    await closeAll(info, lang, c1, c2);
  }
});

test('[05 v1.0.58 QA6-12 R6-12] removing someone else\'s payment: the real method and payer in the dialog, the request in the waiting list, the phone card with the bill, payer, amount and note', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters + the phone: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const { c1, c2 } = await twoCounters(browser, info, lang);
  const phone = await screen(browser, { width: 390, height: 844 });
  let alertId: string | undefined;
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    // Counter 2 (the Manager) takes Rs 10 cash as a part payment, then leaves the pay screen
    await openOnDesk(c2.page, token);
    await c2.page.locator('.dk-pay button', { hasText: 'Part cash, part card' }).click();
    await c2.page.keyboard.type('10');
    await c2.page.keyboard.press('Enter');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await c2.page.locator('.tk-notes button').first().click();
    const added = c2.page.waitForResponse((r) => r.url().endsWith('/commands/add-payment') && r.status() === 200);
    await c2.page.keyboard.press('Enter');
    await added;
    await expect(c2.page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible({ timeout: 10_000 });
    await c2.page.keyboard.press('Escape');
    await expect(c2.page.locator('.dk-method.is-sel')).toHaveCount(0);

    // Counter 1 (the Owner): the Manager's cash payment → ask a manager
    await openOnDesk(c1.page, token);
    const row = c1.page.locator('[data-payment]').first();
    await expect(row).toContainText('Manager');
    await row.locator('button').click();
    const dlg = c1.page.locator('[role=dialog]');
    await expect(dlg).toContainText('Cash');
    await expect(dlg).toContainText('Manager');
    await expect(dlg).toContainText('Rs 10');
    await expect(dlg).not.toContainText(/card payment/i);
    await dlg.locator('[data-rm-reason="other"]').click();
    await dlg.locator('input').fill('Customer paid twice');
    const ask = c1.page.waitForResponse((r) => r.url().endsWith('/commands/remove-payment'));
    await dlg.locator('[data-rm-other-go]').click();
    const asked = await ask;
    expect(asked.status()).toBe(200);
    alertId = ((await asked.json()) as { data: { result: { pending: { alert_id: string } } } }).data.result.pending.alert_id;
    // the cashier's waiting list names it with its bill
    const mine = c1.page.locator('[data-mine] .dk-mine__r', { hasText: 'Remove payment' });
    await expect(mine).toHaveCount(1, { timeout: 3_000 });
    await expect(mine).toContainText(`Token ${token}`);

    // the phone (the Manager): the card names the bill, the payer, the amount and the note
    await closeAll(info, lang, c2);
    await managerPhone(phone.page, lang);
    // other tests' requests may be open on the shared hub: this test's own card, by its alert id
    const own = phone.page.locator(`[data-alert-id="${alertId}"]`);
    // the sign-in's own landing (#/takeaway, once the session read answers) can come AFTER a hash set here — a slow
    // runner then leaves the phone on Takeaway with no card: set #/approve until the phone is on it and lists the card
    await expect(async () => {
      if (!(await phone.page.evaluate(() => window.location.hash)).startsWith('#/approve')) await phone.page.evaluate(() => (window.location.hash = '#/approve'));
      await expect(own.first()).toBeAttached({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    if ((await own.first().getAttribute('data-mini')) !== null) await own.first().click();
    const card = phone.page.locator(`.ph-card[data-alert-id="${alertId}"]:not([data-mini])`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText(`Token ${token}`);
    await expect(card.locator('[data-payment-of]')).toContainText('Cash');
    await expect(card.locator('[data-payment-of]')).toContainText('Manager');
    await expect(card).toContainText('Rs 10');
    await expect(card).toContainText('Customer paid twice');
    // QA5-18: every bill on the phone reads "Token n", never "#n"
    await expect(phone.page.locator('body')).not.toContainText(/#\d+/);
  } finally {
    await withdraw(request, 'S_OWNER', '1234', [alertId]);
    await closeAll(info, lang, c1, c2, phone);
  }
});

test('[05 v1.0.58 QA6-17 R6-17] My shift is live: "1 to verify" goes to 0 when the wallet payment is verified elsewhere — no reload', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const applied = await t1Hub<{ outcome: string; problem: unknown }>({ kind: 'qrMode', on: true });
  expect(applied.outcome, JSON.stringify(applied.problem)).toBe('applied');
  const cash = await screen(browser, info.project.use.viewport!);
  // the Manager verifies (never one's own payment: 403 own_payment)
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = cash.page;
    await rushOff(page);
    await signInOn(page, hub().kiosk, lang, 'Owner');
    await shiftOpen(page, lang);
    const { order_id, token } = await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, token);
    // paid by the wallet (to verify)
    await page.keyboard.press('-');
    await expect(page.locator('.dk-method.is-sel[data-method="qr"]')).toBeVisible();
    await page.keyboard.type(runId('R6').replace(/\W/g, ''));
    const closed = page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);
    await page.keyboard.press('Enter');
    await closed;
    // My shift
    await page.evaluate(() => (window.location.hash = '#/shift'));
    const verify = page.locator('[data-shift-state="open"]').getByText(/\d+ to verify/);
    await expect(verify).toBeVisible({ timeout: 15_000 });
    const before = Number(/(\d+) to verify/.exec((await verify.textContent()) ?? '')![1]);
    expect(before).toBeGreaterThanOrEqual(1);
    // verified on another device (the manager's To verify)
    const bill = await api.query<{ bill_id: string }>(`bill?order_id=${encodeURIComponent(order_id)}`);
    const list = await api.query<{ payments: Array<{ payment_id: string; bill_id: string }> }>('to-verify?state=all');
    const pay = list.payments.find((x) => x.bill_id === bill.bill_id);
    expect(pay, 'the wallet payment is listed to verify').toBeDefined();
    const v = await api.command('VerifyPayment', { payment_id: pay!.payment_id, outcome: 'verified' });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    await expect(page.locator('[data-shift-state="open"]').getByText(`${before - 1} to verify`)).toBeVisible({ timeout: 5_000 });
  } finally {
    await api.close();
    await closeAll(info, lang, cash);
    await t1Hub({ kind: 'qrMode', on: false });
  }
});

test('[05 v1.0.58 QA6-21 R6-21] Esc leaves the pay screen and ends the hold — also pressed before the hub answered, and on a split\'s people', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_OWNER');
  // ⚠️ lane-05 net-flake (lead ruling): the hub clock runs at wall speed, as in production — the e2e hub's clock is
  // fixed, so a hold's last_seen never moved while counter 2's page clock ran: past 10 s from its sign-in every hold read
  // as lapsed (HOLD_TTL_MS) and "is taking payment" never showed on a slow runner
  return withLiveClock(async () => {
    const { c1, c2 } = await twoCounters(browser, info, lang);
    try {
      const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
      await openOnDesk(c2.page, token);
      await openOnDesk(c1.page, token);
      const other = c2.page.locator('[data-hold="other"]');
      // card, then Esc at once (before StartPaying's answer)
      for (const k of ['*', '/', '-']) {
        await c1.page.keyboard.press(k);
        await c1.page.keyboard.press('Escape');
        await expect(c1.page.locator('.dk-method.is-sel')).toHaveCount(0);
        await expect(other).toHaveCount(0, { timeout: 2_500 });
      }
      // Esc with the focus in the search box
      await c1.page.keyboard.press('*');
      await expect(other).toBeVisible({ timeout: 2_500 });
      await c1.page.locator('.dk-rail input').first().focus();
      await c1.page.keyboard.press('Escape');
      await expect(c1.page.locator('.dk-method.is-sel')).toHaveCount(0);
      await expect(other).toHaveCount(0, { timeout: 2_500 });
      // a split's people (no method picked): Esc ends the split's one hold
      const split = await api.command('SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
      expect(split.status, JSON.stringify(split.body)).toBe(200);
      await openOnDesk(c1.page, token);
      await c1.page.keyboard.press('/');
      await expect(other).toBeVisible({ timeout: 2_500 });
      await c1.page.locator('.tk-notes button').first().click();
      const closed = c1.page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);
      await c1.page.keyboard.press('Enter');
      await closed;
      await c1.page.waitForTimeout(1_500);
      await expect(other).toBeVisible(); // QA5-6: one hold between the people
      await c1.page.keyboard.press('Escape');
      await expect(other).toHaveCount(0, { timeout: 2_500 });
    } finally {
      await api.close();
      await closeAll(info, lang, c1, c2);
    }
  });
});

test('[05 v1.0.58 QA6-22 R6-22 · ⚠️ v1.0.76 QA17-1] the holder\'s tab asleep past the 30 s TTL frees the bill; the other counter takes it; the holder wakes to no live panel and takes no hold back', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  // Counter 2's page clock is ours: paused = a background tab whose timers the browser stopped (no heartbeat, no tick);
  // one jump forward = the tab waking up (each due timer fires once, as after a laptop lid)
  await c2.page.clock.install();
  try {
    const h = hub();
    await rushOff(c1.page);
    await signInOn(c1.page, h.kiosk, lang, 'Owner');
    await shiftOpen(c1.page, lang);
    await rushOff(c2.page);
    await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c2.page, lang);
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c1.page, token);
    await openOnDesk(c2.page, token);
    await c2.page.keyboard.press('/');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await expect(c1.page.locator('[data-hold="other"]')).toBeVisible({ timeout: 2_500 });
    // eslint-disable-next-line no-restricted-syntax -- the page's own (faked) clock, read to pause it a second later
    await c2.page.clock.pauseAt((await c2.page.evaluate(() => Date.now())) + 1_000);
    // ⚠️ 05 v1.0.76 QA17-1: the hub drops the hold 30 s after the last heartbeat (was 60 s idle): Counter 1 is free
    // again (no frozen banner, its methods) and takes the bill
    // (the hub's clock runs at wall speed meanwhile — withLiveClock — so its 30 s TTL really passes there)
    await withLiveClock(async () => {
      await expect(c1.page.locator('[data-hold]')).toHaveCount(0, { timeout: 55_000 });
      await expect(c1.page.locator('.dk-pay .dk-method').first()).toBeVisible();
      await expect(async () => {
        await c1.page.locator('.dk-pay .dk-method[data-method="cash"]').click();
        await expect(c1.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 45_000 });
    });
    // Counter 2 wakes up: its pay panel closes at once; its one try to take the hold back (05 v1.0.76 QA6-33, the
    // lapsed hold's draft) is refused — no heartbeat revives a dropped hold, never a live panel beside Counter 1's
    const taken: number[] = [];
    c2.page.on('response', (r) => r.url().endsWith('/commands/start-paying') && taken.push(r.status()));
    await c2.page.clock.fastForward(70_000);
    await c2.page.clock.resume();
    await expect(c2.page.locator('.dk-method.is-sel')).toHaveCount(0, { timeout: 3_000 });
    await expect(c2.page.locator('.dk-pay')).toContainText('is paying this', { timeout: 5_000 });
    await c2.page.waitForTimeout(2_000);
    expect(taken.filter((st) => st === 200)).toEqual([]);
    await expect(c2.page.locator('.dk-method.is-sel')).toHaveCount(0);
    await expect(c1.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await expect(c1.page.locator('[data-hold]')).toHaveCount(0);
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});

/** the page boxes of the desk's stable targets, by a stable name (what must never move under the finger) */
async function targets(page: Page): Promise<Record<string, [number, number]>> {
  return page.evaluate(() => {
    const out: Record<string, [number, number]> = {};
    const add = (name: string, sel: string) =>
      document.querySelectorAll(sel).forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out[`${name}#${i}`] = [Math.round(r.x), Math.round(r.y)];
      });
    // rail rows by their bill (a row's index moves when another bill comes or goes on the shared hub)
    document.querySelectorAll('.dk-list .dk-row').forEach((e) => {
      const r = e.getBoundingClientRect();
      const id = (e.querySelector('.dk-id')?.textContent ?? '').trim();
      if (r.width > 0 && r.height > 0 && id !== '') out[`rail row ${id}`] = [Math.round(r.x), Math.round(r.y)];
    });
    add('takings', '.dk-take');
    add('dock', '.dk-dock button');
    add('bill act', '.dk-acts button');
    add('method', '.dk-pay .dk-method');
    add('paid', '.dk-pay [data-paid]');
    add('pay panel', '.dk-pay');
    return out;
  });
}
function moved(a: Record<string, [number, number]>, b: Record<string, [number, number]>, only?: RegExp): string[] {
  return Object.keys(a)
    .filter((k) => b[k] !== undefined && (only === undefined || only.test(k)))
    .filter((k) => Math.abs(a[k]![0] - b[k]![0]) > 1 || Math.abs(a[k]![1] - b[k]![1]) > 1)
    .map((k) => `${k} ${a[k]!.join(',')} → ${b[k]!.join(',')}`);
}

for (const size of [{ width: 1456, height: 816 }, { width: 1920, height: 1080 }]) {
  test(`[05 v1.0.58 QA6-20 R6-20 GUARD] nothing moves under the finger at ${size.width}: picking a method keeps the tiles' top and Paid; a desk banner moves no action, rail row or pay panel`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
    const lang: Lang = 'en';
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, size);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, hub().kiosk, lang, 'Owner');
      await shiftOpen(page, lang);
      const { token } = await payLater(page, lang, run.items.main.name);
      await openOnDesk(page, token);
      const bad: string[] = [];
      const pick = await targets(page);
      const tileTop = (t: Record<string, [number, number]>) => Math.min(...Object.entries(t).filter(([k]) => k.startsWith('method#')).map(([, v]) => v[1]));
      for (const k of ['/', '*']) {
        await page.keyboard.press(k);
        await expect(page.locator('.dk-method.is-sel')).toBeVisible();
        await page.waitForTimeout(1500); // a live re-read of the rail lands while the method is picked
        await page.waitForTimeout(1500); // a live re-read of the rail lands while the method is picked
        const on = await targets(page);
        if (Math.abs(tileTop(on) - tileTop(pick)) > 1) bad.push(`${k}: the method tiles' top ${tileTop(pick)} → ${tileTop(on)}`);
        bad.push(...moved(pick, on, /^(paid|pay panel|bill act|rail row|dock)/).map((x) => `${k}: ${x}`));
        await page.keyboard.press('Escape');
        await expect(page.locator('.dk-method.is-sel')).toHaveCount(0);
      }
      // a desk banner comes (the hub goes offline) and goes: nothing tappable moves
      const before = await targets(page);
      await cash.context.setOffline(true);
      await expect(page.locator('.dk-root .tk-banner--danger:not([role=alert])', { hasText: 'Hub offline' })).toBeVisible({ timeout: 40_000 });
      bad.push(...moved(before, await targets(page), /^(bill act|rail row|takings|dock|method|paid|pay panel)/).map((x) => `banner: ${x}`));
      await cash.context.setOffline(false);
      await expect(page.locator('.dk-root .tk-banner--danger:not([role=alert])', { hasText: 'Hub offline' })).toHaveCount(0, { timeout: 40_000 });
      bad.push(...moved(before, await targets(page), /^(bill act|rail row|takings|dock|pay panel)/).map((x) => `banner gone: ${x}`));
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}

test('[05 v1.0.58 QA6-19 R6-19] the strip and the bell show the same number of open manager requests, live; opening the sheet never lowers it', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  const api = await apiSession(request, 'S_CASH', '999999');
  const raised: Array<string | undefined> = [];
  try {
    const page = cash.page;
    await rushOff(page);
    // the Manager answers discounts: the bell shows (it is only for a person who answers requests)
    await signInOn(page, hub().kiosk2, lang, 'Manager', '0123');
    await shiftOpen(page, lang);
    const a = await payLater(page, lang, run.items.main.name);
    const b = await payLater(page, lang, run.items.main.name);
    await toDesk(page);
    const strip = page.locator('[data-strip]');
    const bell = page.getByRole('button', { name: /^Requests\b/ });
    const stripN = async () => Number(/(\d+) requests?/.exec((await strip.textContent()) ?? '')?.[1] ?? 0);
    // no request to answer → no bell at all (0)
    const bellN = async () => ((await bell.count()) === 0 ? 0 : Number(/(\d+)/.exec((await bell.first().textContent()) ?? '')?.[1] ?? 0));
    await expect.poll(async () => (await stripN()) === (await bellN()), { timeout: 15_000 }).toBe(true);
    const before = await stripN();
    for (const o of [a, b]) {
      const r = await api.command('ApplyDiscount', { bill_ref: { order_id: o.order_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
      expect([200, 202]).toContain(r.status);
      raised.push(pendingId(r));
    }
    await expect.poll(stripN, { timeout: 15_000 }).toBe(before + 2);
    await expect.poll(bellN, { timeout: 15_000 }).toBe(before + 2);
    // seen ≠ answered: the sheet opened and closed, the number stays
    await strip.locator('button').click();
    await expect(page.locator('[data-strip-sheet]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.tk-scrim').first().click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(2_000);
    expect(await stripN()).toBe(before + 2);
    // one taken back → both go down by one
    const w = await api.command('WithdrawRequest', { alert_id: raised[0]! });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    await expect.poll(stripN, { timeout: 15_000 }).toBe(before + 1);
    await expect.poll(bellN, { timeout: 15_000 }).toBe(before + 1);
  } finally {
    await withdraw(request, 'S_CASH', '999999', raised.slice(1));
    await api.close();
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.58 QA6-23 R6-23] search: Enter opens the best match across tabs (a paid token typed on To pay); "n found" counts every result', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  try {
    const page = cash.page;
    await rushOff(page);
    await signInOn(page, hub().kiosk, lang, 'Owner');
    await shiftOpen(page, lang);
    const paid = await payLater(page, lang, run.items.main.name);
    await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, paid.token);
    await page.keyboard.press('/');
    await page.locator('.tk-notes button').first().click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    // To pay: type the paid token's number → it is listed under "Paid · my shift"; the count says every result
    await page.locator('.dk-rail input').first().fill(paid.token);
    const rail = page.locator('.dk-rail');
    await expect(rail.locator('.dk-row', { hasText: `Token ${paid.token}` }).first()).toBeVisible({ timeout: 10_000 });
    const listed = await rail.locator('.dk-row').count();
    await expect(rail).toContainText(new RegExp(`${listed} found`, 'i'));
    // Enter opens THAT bill (the paid one), not the top open bill of the tab
    await page.locator('.dk-rail input').first().press('Enter');
    await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(Token )?${escapeRe(paid.token)}$`), { timeout: 10_000 });
    await expect(page.locator('.dk-pay')).not.toContainText('How are they paying');
  } finally {
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.58 QA6-24 R6-24, v1.0.61 QA8-7 R8-12] a refused key keeps what was typed (no tail from the same scan); the message goes on the next keystroke', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  try {
    const page = cash.page;
    await rushOff(page);
    await signInOn(page, hub().kiosk, lang, 'Owner');
    await shiftOpen(page, lang);
    const { token } = await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, token);
    await page.keyboard.press('*');
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    // a scan with junk in its middle: refused — ⚠️ 05 v1.0.61 QA8-7 (R8-12; supersedes R6-24's empty box): what was typed
    // stays ("XY"), the rest of the burst is dropped — no "AB12CD" tail
    await scan(page, 'XY<AB12CD');
    await expect(page.locator('.dk-pay [role=alert]')).toContainText('Only letters and digits');
    await expect(page.locator('[data-code]')).toHaveText('XY');
    await page.waitForTimeout(300);
    // the next keystroke clears the message and types
    await page.keyboard.press('q');
    await expect(page.locator('.dk-pay [role=alert]')).toHaveCount(0);
    await expect(page.locator('[data-code]')).toHaveText('XYQ');
  } finally {
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.58 QA6-28 R6-28] the holder loses its network → "· offline" on the other counter within 10 s', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  // the e2e hub's clock is pinned: here it runs with real time from before the counters sync their clocks (a
  // heartbeat's last_seen moves, as on a real hub)
  let ticking = true;
  const ticker = (async () => {
    while (ticking) {
      await new Promise((r) => setTimeout(r, 250));
      await hubAdvance(250).catch(() => undefined);
    }
  })();
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c1.page, token);
    await openOnDesk(c2.page, token);
    await c2.page.keyboard.press('/');
    const banner = c1.page.locator('[data-hold="other"]');
    await expect(banner).toBeVisible({ timeout: 2_500 });
    const offline = tr(lang, 'billing.desk.hold.offline').replace(/^\s*·\s*/, '').trim();
    // online: never "offline" while the holder beats (watched for 12 s)
    for (let i = 0; i < 6; i++) {
      await c2.page.mouse.move(10 + i, 10);
      await c1.page.waitForTimeout(2_000);
      await expect(banner).not.toContainText(offline);
    }
    await c2.context.setOffline(true);
    try {
      await expect(banner).toContainText(offline, { timeout: 10_000 });
    } finally {
      await c2.context.setOffline(false);
    }
  } finally {
    ticking = false;
    await ticker;
    await closeAll(info, lang, c1, c2);
  }
});

// QA6-27 (R6-27: the display's ready time and rows) is superseded by 05 v1.0.60 QA7-2 — e2e/05-qa7-screens.spec.ts

test('[05 v1.0.58 QA6-32 R6-32] signing into hub admin in another tab of a counter\'s browser keeps the counter\'s cashier signed in', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const c2 = await screen(browser, info.project.use.viewport!);
  try {
    await rushOff(c2.page);
    await signInOn(c2.page, hub().kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c2.page, lang);
    await toDesk(c2.page);
    const admin = await c2.context.newPage();
    await admin.goto(`${hub().baseURL}/admin`);
    await admin.getByText('Owner', { exact: true }).first().click();
    for (const d of '1234') await admin.getByRole('button', { name: d, exact: true }).click();
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin.getByRole('button', { name: 'Sign out' }).first()).toBeVisible({ timeout: 10_000 });
    await c2.page.bringToFront();
    await c2.page.waitForTimeout(3_000);
    await expect(c2.page.locator('.pin__keys')).toHaveCount(0);
    await expect(c2.page.locator('.dk-root .dk-rail')).toBeVisible();
  } finally {
    await closeAll(info, lang, c2);
  }
});

// ⚠️ 05 v1.0.74 QA6-33 (lead ruling; was flaky ~6.5 %): the card code typed, then the hub drops out. The page clock and the
// hub clock are both driven by the test (Playwright's page.clock paused, then run on in 1 s steps; the hub clock moved
// by the same amount) — the old test passed only when the reconnect re-read the e2e hub's frozen clock before the
// desk's 1 s tick, and looked for a text the desk never shows ('Type the code again').
// ⚠️ 05 v1.0.76 QA17-1: the hold TTL is 30 s (was 10 s) — the thresholds below are 30 s.
// - under 10 s: the pay panel and the code stay (the heartbeat renews the hold);
// - 10 s or more, the bill still free: the panel closes (the hold lapsed), then comes back with the code and its "check
//   it" notice, the hold taken again;
// - 10 s or more, the other counter took the bill: nothing comes back — "<name> is paying this · if you charged a card,
//   cancel that charge".
const CODE_BACK = 'The code typed before the hub came back is shown — check it, or type the code again.';
/** the page clock stopped here: only `runOn` moves it (the desk's 1 s tick, the heartbeat, the hold's 10 s) */
async function stopClock(page: Page): Promise<void> {
  // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, read to pause it
  const at = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(at + 1_000);
}
/** the page clock on by `ms` in 1 s steps (each step's network answers land before the next); the hub clock by the same */
async function runOn(page: Page, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 1_000) {
    await page.clock.runFor(1_000);
    await page.waitForTimeout(250);
  }
  await hubAdvance(ms);
}
async function cardTyped(page: Page, lang: Lang, item: string): Promise<string> {
  await page.clock.install();
  await rushOff(page);
  await signInOn(page, hub().kiosk, lang, 'Owner');
  await shiftOpen(page, lang);
  const { token } = await payLater(page, lang, item);
  await openOnDesk(page, token);
  await page.keyboard.press('*');
  await page.keyboard.type('QA1234');
  await expect(page.locator('[data-code]')).toHaveText('QA1234');
  await stopClock(page);
  return token;
}
const cardOpen = (page: Page) => page.locator('.dk-method.is-sel[data-method="card"]');

test('[05 v1.0.74 QA6-33 · ⚠️ v1.0.76 QA17-1 TTL 30 s] a hub outage under 30 s with the card code typed: the pay panel and the code stay', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  try {
    const page = cash.page;
    await cardTyped(page, lang, run.items.main.name);
    await cash.context.setOffline(true);
    await runOn(page, 7_000);
    await expect(cardOpen(page), 'under 30 s: the panel stays').toBeVisible();
    await cash.context.setOffline(false);
    await runOn(page, 4_000);
    await expect(cardOpen(page), 'back: the panel is still open').toBeVisible();
    await expect(page.locator('[data-code]'), 'back: the code is kept').toHaveText('QA1234');
  } finally {
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.74 QA6-33 · ⚠️ v1.0.76 QA17-1 TTL 30 s] a hub outage of 30 s or more, the bill still free: the panel closes; back → the hold is taken again and the panel returns with the code ("check it")', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  try {
    const page = cash.page;
    await cardTyped(page, lang, run.items.main.name);
    await cash.context.setOffline(true);
    await runOn(page, 32_000);
    await expect(cardOpen(page), '30 s with no heartbeat (⚠️ 05 v1.0.76 QA17-1): the hold lapsed, the panel is closed').toHaveCount(0);
    await cash.context.setOffline(false);
    const retaken = page.waitForResponse((r) => r.url().endsWith('/commands/start-paying') && r.status() === 200, { timeout: 30_000 });
    await runOn(page, 3_000);
    await retaken;
    // ⚠️ 05 v1.0.76 QA17-1: after a 30 s outage the reconnect backoff is longer — the page clock runs on until the
    // desk is online again (the "check it" notice shows once the offline banner is gone)
    for (let i = 0; i < 15 && (await page.locator('.dk-pay').textContent())?.includes('Hub offline'); i += 1) await runOn(page, 2_000);
    await expect(cardOpen(page), 'back, the bill still free: the card panel is back').toBeVisible();
    await expect(page.locator('[data-code]'), 'the code typed is back').toHaveText('QA1234');
    await expect(page.locator('.dk-pay'), 'and says to check it').toContainText(CODE_BACK);
  } finally {
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.74 QA6-33 · ⚠️ v1.0.76 QA17-1 TTL 30 s] a hub outage of 30 s or more while the other counter takes the bill: nothing comes back — "Manager is paying this · if you charged a card, cancel that charge"', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  const other = await screen(browser, info.project.use.viewport!);
  try {
    const page = cash.page;
    await rushOff(other.page);
    await signInOn(other.page, hub().kiosk2, lang, 'Manager', '0123');
    await shiftOpen(other.page, lang);
    const token = await cardTyped(page, lang, run.items.main.name);
    await cash.context.setOffline(true);
    await runOn(page, 32_000);
    await expect(cardOpen(page), 'the hold lapsed: the panel is closed').toHaveCount(0);
    // the other counter takes the bill (the hub let the lapsed hold go)
    await openOnDesk(other.page, token);
    const took = other.page.waitForResponse((r) => r.url().endsWith('/commands/start-paying'));
    await other.page.keyboard.press('/');
    expect((await took).status(), 'the other counter holds the bill now').toBe(200);
    await cash.context.setOffline(false);
    await runOn(page, 3_000);
    await expect(page.locator('[data-hold="other"]'), 'nothing comes back; the card warning names who has it').toContainText('Manager is paying this · if you charged a card, cancel that charge', { timeout: 10_000 });
    await expect(cardOpen(page)).toHaveCount(0);
    await expect(page.locator('[data-code]')).toHaveCount(0);
    await other.page.keyboard.press('Escape');
  } finally {
    await closeAll(info, lang, cash, other);
  }
});
