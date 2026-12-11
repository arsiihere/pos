import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { closeAll, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.86 QA23-2 (QA21-20 back; docs/reviews/00-qa23.md, lead ruling 12 Dec "the share shown before a method is
// picked equals what that method will charge; never re-quote"), on the real hub: the split sheet's "Person 1 · Cash Rs a ·
// Card Rs b" is the hub's quote (split-preview, SetSplits' own), so after "Split into 2" person 1 paying by card is
// charged exactly the b the sheet showed (QA: shown Rs 606, charged Rs 607), and person 2 by cash exactly its a.

async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  await menuTile(page, item).click();
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const res = await sent;
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  const token = ((await res.json()) as { data?: { result?: { token?: number } } }).data?.result?.token;
  return { order_id, token: token === undefined ? await sentToken(page) : String(token) };
}
const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(token)}$`) }) });
async function openOnDesk(page: Page, token: string) {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
  await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
  await deskRow(page, token).click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(#|Token )?${escapeRe(token)}$`), { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}
const rupees = (s: string) => Number(s.replace(/[^\d]/g, '')) * 100;

test('[05 v1.0.86 QA23-2] the split sheet\'s card share is what person 1 is charged; the cash share what person 2 pays', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 180_000);
  test.skip(info.project.name !== 'kiosk', 'the counter: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c1 = await screen(browser, info.project.use.viewport!);
  try {
    await rushOff(c1.page);
    await signInOn(c1.page, hub().kiosk, lang, 'Owner');
    await shiftOpen(c1.page, lang);
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c1.page, token);

    // the sheet: 2 people (the default), each with the hub's quote
    const quoted = c1.page.waitForResponse((r) => r.url().includes('/queries/split-preview') && r.status() === 200);
    await c1.page.keyboard.press('s');
    await quoted;
    const people = c1.page.locator('.tk-sheet .dk-person small');
    await expect(people).toHaveCount(2, { timeout: 10_000 });
    const quotes = (await people.allTextContents()).map((t) => {
      const m = /Cash Rs ([\d,]+) · Card Rs ([\d,]+)/.exec(t);
      expect(m, t).not.toBeNull();
      return { cash: rupees(m![1]!), card: rupees(m![2]!) };
    });

    const split = c1.page.waitForResponse((r) => r.url().endsWith('/commands/set-splits') && r.status() === 200);
    await c1.page.keyboard.press('Enter');
    const set = (await (await split).json()) as { data: { result: { splits: Array<{ split_no: number; totals: { cash: { total_minor: number }; digital: { total_minor: number } } }> } } };
    expect(set.data.result.splits.map((s) => ({ cash: s.totals.cash.total_minor, card: s.totals.digital.total_minor })), 'SetSplits quotes what the sheet showed').toEqual(quotes);

    // person 1 by card: the payment sent is the card figure the sheet showed (once the desk shows the split:
    // "2 people left" above Paid — before that the pay column is still the whole bill's)
    await expect(c1.page.locator('.dk-pay')).toContainText('2 people left', { timeout: 10_000 });
    await c1.page.keyboard.press('*');
    for (const k of 'QA2302') await c1.page.keyboard.press(k);
    const paid1 = c1.page.waitForRequest((r) => r.url().endsWith('/commands/add-payment'));
    await c1.page.keyboard.press('Enter');
    const p1 = (await paid1).postDataJSON() as { payload: { mode_id: string; amount_minor: number } };
    expect(p1.payload.amount_minor, `shown ${quotes[0]!.card}, charged ${p1.payload.amount_minor}`).toBe(quotes[0]!.card);
    await c1.page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);

    // person 2 by cash, exact: the cash figure the sheet showed
    await c1.page.waitForTimeout(1_000);
    await c1.page.keyboard.press('/');
    await c1.page.locator('.tk-notes button').first().click();
    const paid2 = c1.page.waitForRequest((r) => r.url().endsWith('/commands/add-payment'));
    await c1.page.keyboard.press('Enter');
    const p2 = (await paid2).postDataJSON() as { payload: { amount_minor: number } };
    expect(p2.payload.amount_minor).toBe(quotes[1]!.cash);
  } finally {
    await closeAll(info, lang, c1);
  }
});
