import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, hubAdvance, hubNow, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.76 QA17 (docs/reviews/00-qa17.md, lead rulings 9 Dec 2026), the desk MAJORs on the real hub with two paired
// counters (the kiosk with the Owner = Counter 1, "Counter 2 e2e" with the Manager):
// - QA17-1: the pay hold lives while the holding counter's pay panel is open and connected. 3 min with no input →
//   "Still taking payment? · Yes / Let go"; no answer in 30 s → the hold is let go and the panel closes with "Payment
//   let go · nothing was charged here"; the other counter sees "taking payment" the whole time. Both pages' clocks and
//   the hub clock are driven together in 3 s steps (the heartbeat's period), so 3.5 min take seconds.
//   ⚠️ lane-05 flaky-01: a page's clock is the hub's (S47): it reads the hub time at sign-in and on every socket
//   (re)connect — and the fast page clock makes the socket's 10 s silence check reconnect every 4 steps. So the hub moves
//   first, then the pages, and each step waits until every page's hub read is answered (`settled`): a read the hub
//   answered before its own step (was: pages first, then the hub, then 200 ms) set that page's clock 3 s back, the
//   next one 3 s forward, and "Still taking payment?" came 3 s early (CI: "not asked again before 3 min").
// - QA17-2: Enter with nothing open opens the bill waiting longest (the top of "Waiting to pay"), on both counters.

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
  await page.waitForTimeout(700); // DU-14: keys wait 600 ms after a bill opens
}
/** lane-05 flaky-01: inside the page, its requests in flight, whether a socket opened since the last hub-time read
 *  (the page re-reads the hub clock on every (re)connect), and that last read (the hub's now_ms, the page's perf time) */
function watchHubReads(): void {
  const w = window as unknown as { __e2e: { inflight: number; needRead: boolean; ws: WebSocket | null; read: { now_ms: number; perf: number } | null } };
  w.__e2e = { inflight: 0, needRead: false, ws: null, read: null };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const url = String(args[0] instanceof Request ? args[0].url : args[0]);
    w.__e2e.inflight += 1;
    try {
      const res = await realFetch(...args);
      if (url.includes('/queries/branch-config')) {
        const body = (await res.clone().json().catch(() => null)) as { data?: { hub_time?: { now_ms?: number } } } | null;
        const now_ms = body?.data?.hub_time?.now_ms;
        // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, as the app's hub clock reads it
        if (typeof now_ms === 'number') w.__e2e.read = { now_ms, perf: performance.now() };
        w.__e2e.needRead = false;
      }
      return res;
    } finally {
      w.__e2e.inflight -= 1;
    }
  };
  const RealWebSocket = window.WebSocket;
  window.WebSocket = class extends RealWebSocket {
    constructor(...args: ConstructorParameters<typeof WebSocket>) {
      super(...args);
      w.__e2e.ws = this;
      this.addEventListener('open', () => void (w.__e2e.needRead = true));
    }
  };
}
/** every page's hub reads answered: nothing in flight, no socket still connecting, no connect without its hub read */
async function settled(pages: Page[]): Promise<void> {
  for (const page of pages) {
    await expect
      .poll(() => page.evaluate(() => {
        const e = (window as unknown as { __e2e: { inflight: number; needRead: boolean; ws: WebSocket | null } }).__e2e;
        return e.inflight === 0 && !e.needRead && e.ws?.readyState !== WebSocket.CONNECTING;
      }), { message: 'the page\'s hub reads answered', intervals: [10, 20, 50], timeout: 15_000 })
      .toBe(true);
  }
}
/** the hub's clock as this page has it now (its last hub read + its perf time since) */
const pageHubNow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const r = (window as unknown as { __e2e: { read: { now_ms: number; perf: number } | null } }).__e2e.read!;
    // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, as the app's hub clock reads it
    return r.now_ms + Math.floor(performance.now() - r.perf);
  });
async function twoCounters(browser: import('@playwright/test').Browser, info: TestInfo, lang: Lang, clocks = false) {
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  if (clocks) {
    await c1.page.clock.install();
    await c2.page.clock.install();
    await c1.page.addInitScript(watchHubReads);
    await c2.page.addInitScript(watchHubReads);
  }
  const h = hub();
  await rushOff(c1.page);
  await signInOn(c1.page, h.kiosk, lang, 'Owner');
  await shiftOpen(c1.page, lang);
  await rushOff(c2.page);
  await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
  await shiftOpen(c2.page, lang);
  return { c1, c2 };
}
/** both pages' (fake) clocks stopped: only `runOn` moves them. The hub's clock stood still while the pages' ran in real
 *  time through the set-up (sign-in to here, slower under load): the hub catches up with the holder (the first page), so
 *  the holder's next hub read changes nothing (lane-05 flaky-01: the gap was the set-up's real seconds) */
async function stopClocks(...pages: Page[]): Promise<void> {
  for (const page of pages) {
    // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, read to pause it
    const at = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(at + 1_000);
  }
  await settled(pages);
  const ahead = (await pageHubNow(pages[0]!)) - (await hubNow());
  if (ahead > 0) await hubAdvance(ahead);
}
/** the hub clock and the pages' clocks on by `ms` together, in 3 s steps: the hub first, then the pages, then every
 *  page's hub reads answered before the next step (lane-05 flaky-01: was pages, hub, then a fixed 200 ms) */
async function runOn(pages: Page[], ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 3_000) {
    await hubAdvance(3_000);
    for (const page of pages) await page.clock.runFor(3_000);
    await settled(pages);
  }
}
const cashOn = (page: Page) => page.locator('.dk-method.is-sel[data-method="cash"]');

test('[05 v1.0.76 QA17-1] 3 min with no input → "Still taking payment? · Yes / Let go"; Yes keeps it; no answer in 30 s → "Payment let go · nothing was charged here" and Counter 1 is free — "taking payment" there the whole time before', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const { c1, c2 } = await twoCounters(browser, info, lang, true);
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c2.page, token);
    await c2.page.keyboard.press('/');
    await expect(cashOn(c2.page)).toBeVisible();
    await openOnDesk(c1.page, token);
    const taking = c1.page.locator('[data-hold="other"]');
    await expect(taking).toContainText('Counter 2 e2e (Manager) is taking payment', { timeout: 5_000 });
    await stopClocks(c2.page, c1.page);
    const pages = [c2.page, c1.page];
    // 2:57 untouched: still paying, still held, not asked
    for (let m = 0; m < 3; m += 1) {
      await runOn(pages, m < 2 ? 60_000 : 57_000);
      await expect(cashOn(c2.page), `Counter 2 still on Cash (${m + 1} min)`).toBeVisible();
      await expect(taking, `Counter 1 still sees "taking payment" (${m + 1} min)`).toContainText('is taking payment');
    }
    await expect(c2.page.locator('[data-still-paying]'), 'not asked before 3 min').toHaveCount(0);
    const ask = c2.page.locator('[data-still-paying]');
    /** 3 s steps until the ask shows (the last input was a few real seconds before the clocks stopped) */
    const untilAsked = async (what: string) => {
      for (let i = 0; i < 10 && (await ask.count()) === 0; i += 1) await runOn(pages, 3_000);
      await expect(ask, what).toContainText('Still taking payment?');
    };
    await untilAsked('3 min: the ask');
    await expect(taking, 'still held while asking').toContainText('is taking payment');
    // Yes → the panel and the hold stay
    await ask.locator('[data-still-yes]').click();
    await expect(ask).toHaveCount(0);
    await runOn(pages, 60_000);
    await expect(cashOn(c2.page), 'Yes: still paying').toBeVisible();
    await expect(taking).toContainText('is taking payment');
    // 3 min more untouched → asked again; within 30 s the panel stays; no answer in 30 s → let go, with the notice
    await runOn(pages, 117_000);
    await expect(ask, 'not asked again before 3 min').toHaveCount(0);
    await untilAsked('asked again');
    await runOn(pages, 24_000);
    await expect(cashOn(c2.page), 'within the 30 s answer time: still paying').toBeVisible();
    await expect(taking).toContainText('is taking payment');
    await runOn(pages, 9_000);
    await expect(ask).toHaveCount(0);
    await expect(cashOn(c2.page), 'let go: the panel closed').toHaveCount(0);
    await expect(c2.page.locator('[data-let-go]')).toContainText('Payment let go · nothing was charged here');
    await runOn(pages, 3_000);
    await expect(taking, 'Counter 1 is free: no "taking payment"').toHaveCount(0, { timeout: 5_000 });
    await expect(c1.page.locator('.dk-pay .dk-method').first(), 'Counter 1 can take the payment').toBeVisible();
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});

for (const which of ['Counter 1', 'Counter 2'] as const) {
  test(`[05 v1.0.76 QA17-2] ${which}: Enter with nothing open opens the bill waiting longest — from the page, after Esc, and from the empty search box`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
    const lang: Lang = 'en';
    const run = t1Run('bag', info, lang);
    const { c1, c2 } = await twoCounters(browser, info, lang);
    try {
      // a token waiting to pay: its check bill printed (a key bill is "asked" from its check bill, DB-13)
      const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
      const api = await apiSession(request, 'S_OWNER');
      let printedBody = '';
      try {
        const printed = await api.command('PrintCheckBill', { bill_ref: { order_id } });
        expect(printed.status, JSON.stringify(printed.body.error)).toBe(200);
        printedBody = JSON.stringify(printed.body);
      } finally {
        await api.close();
      }
      const page = which === 'Counter 1' ? c1.page : c2.page;
      // eslint-disable-next-line no-restricted-syntax -- diagnostics only: how long the rail took to list this bill, never asserted
      const deskAt = Date.now();
      await toDesk(page);
      // ⚠️ QA17 follow-up item 6 (CI run on PR #679, kiosk 4/6: the chip read "1" and the hub had the bill open when the
      // wait gave up — ~190 open bills on the shared hub from earlier specs): this test's own bill is what it waits on —
      // its row on the rail, then the "waiting to pay" chip counting it — not a count reached from whatever else is open
      const mine = deskRow(page, token);
      await expect(mine, `the bill #${token} waits to pay (listed on the rail)`).toBeVisible({ timeout: 15_000 });
      // ⚠️ 05 v1.0.90 QA25-10 (lead ruling): To pay also lists a pay-later token still being made ("Pay later · being made")
      // and the chip counts it — listed / counted no longer means asked. Its check bill asks it: wait for that (CI's
      // first read listed #184 still being made, the rail's top was then the oldest being-made token and moved on the
      // next read once #184 was asked)
      try {
        // ⚠️ 05 v1.0.91 QA26-11: a counter-only token not asked yet reads "Pay later · ready": asked = no "Pay later" mark at all
        await expect(mine, `the bill #${token} is asked by its check bill (no longer "Pay later · …")`).not.toContainText('Pay later ·', { timeout: 15_000 });
      } catch (e) {
        // diagnostics only (integ/qa25 CI, kiosk 5/6): what the hub itself lists for this order, never asserted
        const diag = await apiSession(request, 'S_OWNER');
        try {
          const open = await diag.query<{ bills?: Array<Record<string, unknown>> }>('open-bills');
          const rows = (open.bills ?? []).filter((b) => b['order_id'] === order_id || String(b['identifier'] ?? '').includes(token));
          console.log(`[QA17-2 diag] ${which}: order ${order_id} #${token} print=${printedBody} hub rows=${JSON.stringify(rows)}`);
        } finally {
          await diag.close();
        }
        throw e;
      }
      // eslint-disable-next-line no-restricted-syntax -- diagnostics only, never asserted
      console.log(`[QA17-2] ${which}: #${token} listed ${Date.now() - deskAt} ms after the desk opened (${await page.locator('.dk-rail .dk-row').count()} rows)`);
      const chip = page.locator('.dk-seg button:first-child .tk-chip').first();
      await expect.poll(async () => Number((await chip.innerText()).trim()) || 0, { message: 'the waiting-to-pay chip counts it', timeout: 15_000 }).toBeGreaterThanOrEqual(1);
      const top = page.locator('.dk-rail .dk-row .dk-id').first();
      await expect(top).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.dk-bh .dk-id'), 'nothing open').toHaveCount(0);
      await expect(page.locator('.dk-idle')).toContainText('Enter opens it');
      const topText = ((await top.textContent()) ?? '').trim();
      const opened = page.locator('.dk-bh .dk-id');
      // from the page (the empty area clicked)
      await page.locator('.dk-idle').click();
      await page.keyboard.press('Enter');
      await expect(opened, 'Enter opened the bill waiting longest').toHaveText(topText, { timeout: 10_000 });
      // after Esc (the desk left and entered again: nothing open)
      const fresh = async () => {
        await page.evaluate(() => (window.location.hash = '#/takeaway'));
        await toDesk(page);
        await expect(opened, 'nothing open').toHaveCount(0, { timeout: 5_000 });
        await expect(top, 'the rail is listed again').toHaveText(topText, { timeout: 15_000 });
      };
      await fresh();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Enter');
      await expect(opened, 'after Esc: Enter opened it').toHaveText(topText, { timeout: 10_000 });
      // from the empty search box
      await fresh();
      await page.locator('.dk-rail input').first().focus();
      await page.keyboard.press('Enter');
      await expect(opened, 'the empty search box: Enter opened it').toHaveText(topText, { timeout: 10_000 });
    } finally {
      await closeAll(info, lang, c1, c2);
    }
  });
}

// ⚠️ 05 v1.0.76 QA17-20 (counter part): the Urdu (Nastaliq) words draw well above a Latin line box: a desk line set at the
// Latin 1.35 put تقسیم a line above its S key, ran "چیک کرنا باقی" into the money above it and the Enter chip into
// "ادا ہو گیا · رسید پرنٹ". Every such Urdu text gets a Nastaliq line (≥ 1.8 × its size) and the chip its own room.
test('[05 v1.0.76 QA17-20] Urdu counter: the key hints, the takings stats and the paid button give the Nastaliq words their line; the Enter chip never on the words', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'the counter (Windows kiosk) layout');
  const lang: Lang = 'ur';
  const run = t1Run('bag', info, lang);
  const c = await screen(browser, { width: 1366, height: 768 });
  try {
    await rushOff(c.page);
    await signInOn(c.page, hub().kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c.page, lang);
    const { token } = await payLater(c.page, lang, run.items.main.name);
    await toDesk(c.page);
    const ratio = (sel: string) =>
      c.page.locator(sel).first().evaluate((e) => { const cs = getComputedStyle(e); return parseFloat(cs.lineHeight) / parseFloat(cs.fontSize); });
    expect.soft(await ratio('.dk-keys .dk-x-contents > span:last-child'), 'تقسیم and the other key hints: a Nastaliq line').toBeGreaterThanOrEqual(1.8);
    expect.soft(await ratio('.dk-take small'), 'the takings labels (and "چیک کرنا باقی"): a Nastaliq line').toBeGreaterThanOrEqual(1.8);
    await openOnDesk(c.page, token);
    await c.page.keyboard.press('/');
    const paid = c.page.locator('[data-paid]');
    await expect(paid).toBeVisible();
    expect.soft(await ratio('[data-paid]'), 'the paid button: a Nastaliq line').toBeGreaterThanOrEqual(1.8);
    const clash = await paid.evaluate((b) => {
      const kbd = b.querySelector('.tk-kbd')!.getBoundingClientRect();
      const out: number[] = [];
      for (const n of b.childNodes) {
        if (n.nodeType !== Node.TEXT_NODE || n.textContent!.trim() === '') continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const x of r.getClientRects()) if (x.left < kbd.right - 1 && kbd.left < x.right - 1 && x.top < kbd.bottom - 1 && kbd.top < x.bottom - 1) out.push(Math.round(x.width));
      }
      return out;
    });
    expect.soft(clash, 'the Enter chip never on "ادا ہو گیا · رسید پرنٹ"').toEqual([]);
    expect(test.info().errors).toEqual([]);
  } finally {
    await closeAll(info, lang, c);
  }
});
