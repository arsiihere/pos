import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.55 (docs/reviews/05-desk-qa5.md; lead triage R5-5 / R5-6 binding): QA's hold steps on the real hub, two
// paired counters (the kiosk with the Owner = Counter 1, "Counter 2 e2e" with the Manager).
// - R5-5: the take-over state ends with the hold — after the taker leaves (or Paid / 60 s idle) the frozen counter is
//   un-frozen within 2 s, also after a reload; "I'll take it" is readable (contrast ≥ 4.5:1).
// - R5-31: a frozen counter shows no Paid button at all.
// - R5-6 (T9): a split is ONE hold for the whole bill — after Person 1 is paid on Counter 1, Counter 2 is still frozen
//   and Person 2 needs "I'll take it"; the hub refuses another device with 409 BILL_HELD_ELSEWHERE.
// - R5-15 (Token 8): a holder that misses its heartbeat (Counter 2 offline) reads "· offline" on the other counter.

async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const order_id = ((await sent).postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  return { order_id, token: await sentToken(page) };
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

/** a ready-to-pay screen: a picked method, the cash notes / keypad, or the split panel */
const payScreen = (page: Page) => page.locator('.dk-method.is-sel, .tk-notes, [data-split-go]');

/** WCAG contrast of an element's text on its own background */
async function contrast(page: Page, sel: string): Promise<number> {
  return page.locator(sel).first().evaluate((el) => {
    const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const cs = getComputedStyle(el);
    const a = lum(rgb(cs.color));
    const b = lum(rgb(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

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

test('[05 v1.0.55 QA5-5 R5-5, QA5-31 R5-31] the take-over ends with the hold: the taker leaves → the frozen counter un-freezes ≤ 2 s (and after a reload); no Paid on a frozen counter; "I\'ll take it" readable', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c2.page, token);
    await openOnDesk(c1.page, token);
    await c1.page.keyboard.press('/');
    const other = c2.page.locator('[data-hold="other"]');
    await expect(other).toBeVisible({ timeout: 2_000 });
    // R5-31: no Paid at all on the frozen counter
    await expect(c2.page.locator('.dk-pay [data-paid]')).toHaveCount(0);
    await expect(c2.page.locator('.dk-pay__f button')).toHaveCount(0);
    // R5-5: "I'll take it" readable on the banner
    expect(await contrast(c2.page, '[data-take-over]')).toBeGreaterThanOrEqual(4.5);

    // Counter 2 takes it over → Counter 1 "Taken over by …", no Paid there either, its button readable on red
    await c2.page.locator('[data-take-over]').click();
    const took = c2.page.waitForResponse((r) => r.url().endsWith('/commands/take-over-bill') && r.status() === 200);
    await c2.page.locator('[data-take-confirm]').click();
    await took;
    await c2.page.waitForTimeout(700); // DU-14: the bill re-opens on the taker; keys wait 600 ms
    const taken = c1.page.locator('[data-hold="taken"]');
    await expect(taken).toBeVisible({ timeout: 2_000 });
    await expect(c1.page.locator('.dk-pay__f button')).toHaveCount(0);
    expect(await contrast(c1.page, '[data-take-over]')).toBeGreaterThanOrEqual(4.5);

    // Counter 2 starts and leaves the pay screen: the hold ends → Counter 1 un-frozen within 2 s, not on a pay screen
    await c2.page.keyboard.press('/');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    const stopped = c2.page.waitForResponse((r) => r.url().endsWith('/commands/stop-paying'));
    await c2.page.keyboard.press('Escape');
    await stopped;
    await expect(c1.page.locator('[data-hold]')).toHaveCount(0, { timeout: 2_000 });
    await expect(c1.page.locator('.dk-bill[data-frozen]')).toHaveCount(0);
    await expect(payScreen(c1.page)).toHaveCount(0);
    await expect(c1.page.locator('.dk-pay .dk-method').first()).toBeVisible();

    // after a reload (the kiosk asks who signs in again) Counter 1 opens the bill un-frozen
    await c1.page.reload();
    await c1.page.locator('.who__t', { hasText: 'Owner' }).click();
    const pad = c1.page.locator('.pin__keys');
    for (const digit of '1234') await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
    await pad.locator('.btn--primary').click();
    await expect(pad).toHaveCount(0, { timeout: 15_000 });
    await openOnDesk(c1.page, token);
    await expect(c1.page.locator('[data-hold]')).toHaveCount(0);
    await expect(c1.page.locator('.dk-pay .dk-method').first()).toBeVisible();
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});

test('[05 v1.0.55 QA5-6 R5-6] T9: a split is ONE hold — Person 1 paid on Counter 1, Counter 2 still frozen, Person 2 there needs "I\'ll take it"', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_OWNER');
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
    // the bill split equally between 2 people (QA's T9 split)
    const split = await api.command('SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
    expect(split.status, JSON.stringify(split.body)).toBe(200);
    await openOnDesk(c2.page, token);
    await openOnDesk(c1.page, token);

    // Counter 1: Person 1 pays cash (exact)
    await c1.page.keyboard.press('/');
    await expect(c1.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await expect(c2.page.locator('[data-hold="other"]')).toBeVisible({ timeout: 2_000 });
    await c1.page.locator('.tk-notes button').first().click();
    const closed = c1.page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);
    await c1.page.keyboard.press('Enter');
    await closed;

    // the hold stays with Counter 1 between the people: Counter 2 frozen, no pay screen, its keys do nothing
    await c2.page.waitForTimeout(2_500);
    await expect(c2.page.locator('[data-hold="other"]')).toBeVisible();
    for (const k of ['/', '*', 's']) await c2.page.keyboard.press(k);
    await expect(payScreen(c2.page)).toHaveCount(0);
    const other = await api.command('StartPaying', { bill_ref: { order_id } });
    expect(other.status).toBe(409);
    expect(other.body.error?.code).toBe('BILL_HELD_ELSEWHERE');

    // Person 2 on Counter 2 = "I'll take it" first; then Counter 2 pays it
    await c2.page.locator('[data-take-over]').click();
    const took = c2.page.waitForResponse((r) => r.url().endsWith('/commands/take-over-bill') && r.status() === 200);
    await c2.page.locator('[data-take-confirm]').click();
    await took;
    await expect(c1.page.locator('[data-hold="taken"]')).toBeVisible({ timeout: 2_000 });
    await c2.page.waitForTimeout(700); // DU-14
    await c2.page.keyboard.press('/');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await c2.page.locator('.tk-notes button').first().click();
    await c2.page.keyboard.press('Enter');
    await expect(c2.page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    const bill = await api.query<{ state: string }>(`bill?order_id=${encodeURIComponent(order_id)}`);
    expect(bill.state).toBe('closed');
    // Paid ends the hold: Counter 1 is no longer frozen on it
    await expect(c1.page.locator('[data-hold="taken"]')).toHaveCount(0, { timeout: 2_000 });
  } finally {
    await api.close();
    await closeAll(info, lang, c1, c2);
  }
});

test('[05 v1.0.55 QA5-15 R5-15] Token 8: Counter 2 holds the bill and goes offline → Counter 1 reads "· offline"', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 180_000);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c1.page, token);
    await openOnDesk(c2.page, token);
    await c2.page.keyboard.press('/');
    const banner = c1.page.locator('[data-hold="other"]');
    await expect(banner).toBeVisible({ timeout: 2_000 });
    await expect(banner).not.toContainText(tr(lang, 'billing.desk.hold.offline').replace(/^\s*·\s*/, '').trim());
    // Counter 2's network goes (QA: offline for 60 s); it keeps touching its screen so its own idle never ends the hold
    await c2.context.setOffline(true);
    let x = 10;
    const keepBusy = setInterval(() => void c2.page.mouse.move((x = x === 10 ? 30 : 10), 10).catch(() => undefined), 5_000);
    try {
      await expect(banner).toContainText(tr(lang, 'billing.desk.hold.offline').replace(/^\s*·\s*/, '').trim(), { timeout: 40_000 });
    } finally {
      clearInterval(keepBusy);
      await c2.context.setOffline(false);
    }
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});
