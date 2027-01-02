import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootDineHub, floorOf, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import { Api } from './03b-qa23-support';
import * as ui from './helpers/dine-ui';

// The kitchen round (03b v1.0.55 KR4), the Pass and the kitchen screen in the built client, on a fresh dine hub.
// T5: a Karahi cooking past its own time with its Seekh done (the card's state is `hold`), and a nut allergy note.
// SHOTS=<folder> also keeps the pictures; SHOTS_ONLY=1 takes them without the checks (the "before" of a change).

test.setTimeout(180_000);
const VIEW: Record<string, { width: number; height: number }> = { kiosk: { width: 1920, height: 1080 }, 'tablet-landscape': { width: 1280, height: 800 }, 'tablet-portrait': { width: 800, height: 1280 } };
test.beforeEach(() => test.skip(VIEW[test.info().project.name] === undefined, 'the Pass and kitchen screens: kiosk and tablet'));

let g: DineHub;
test.afterEach(async () => g?.close());
const shot = (name: string): string => {
  const d = process.env['SHOTS'] ?? test.info().outputDir;
  mkdirSync(d, { recursive: true });
  return join(d, `${name}-${test.info().project.name}.png`);
};
const LOOK_ONLY = process.env['SHOTS_ONLY'] === '1';

const KARAHI = 'Chicken Karahi — Half';
const SEEKH = 'Seekh Kabab ×6';

test('[03b v1.0.55 KR4-1, KR4-2, KR4-9] a late karahi beside a ready seekh: the card is late, says the dish and the minutes; the allergy note stands out', async ({ browser, request }) => {
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const pass = new Api(g, 'kashif', g.pass);
  const id = 'KR-T5';
  await bilal.command(request, 'SubmitOrder', {
    order_id: id,
    order_type: 'dine_in',
    open_table: { table_id: tableId('T5'), party_size: 2 },
    lines: [
      { order_item_id: `${id}-0`, item_id: itemId(KARAHI), quantity: 1, kitchen_note: 'Nut allergy, no cashew paste' },
      { order_item_id: `${id}-1`, item_id: itemId(SEEKH), quantity: 2 },
      { order_item_id: `${id}-2`, item_id: itemId('Naan'), quantity: 4 },
    ],
  });
  const vp = VIEW[test.info().project.name]!;
  // the naan waits for the karahi: the tandoor has nothing to cook yet (KR4-6)
  const k = await ui.screenOn(browser, g.baseURL, g.kds.tandoor, { path: '/kds/', viewport: vp });
  await expect(k.page.locator('body')).toContainText(/Nothing to cook/i, { timeout: 20_000 });
  // also right after the page opens: the hub names the waiting dish and why it waits
  if (!LOOK_ONLY) await expect(k.page.locator('.kwait').first()).toContainText(/Naan.*waiting for the .*Karahi.*start \d+:\d\d/, { timeout: 20_000 });
  await k.page.waitForTimeout(1_500);
  await k.page.screenshot({ path: shot('6-station-waits') });
  await k.context.close();

  await pass.command(request, 'StartItem', { order_item_id: `${id}-0` });
  g.minutes(32);
  await pass.command(request, 'StartItem', { order_item_id: `${id}-1` });
  await pass.command(request, 'DoneItem', { order_item_id: `${id}-1`, confirm: true });
  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp });
  await ui.signIn(s.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  const card = s.page.locator(`article.pc[data-order="${id}"]`);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await s.page.waitForTimeout(1_500);
  await s.page.screenshot({ path: shot('1-pass') });
  await card.screenshot({ path: shot('1-pass-card') });
  const kk = await ui.screenOn(browser, g.baseURL, g.kds.karahi, { path: '/kds/', viewport: vp });
  await expect(kk.page.locator('.kcards > article.kl').first()).toBeVisible({ timeout: 20_000 });
  await kk.page.waitForTimeout(1_000);
  await kk.page.screenshot({ path: shot('9-kitchen-note') });
  const kitchen = Number(/\+(\d+)/.exec(await kk.page.locator('.kcards > article.kl').first().innerText())?.[1]);
  await kk.context.close();
  if (!LOOK_ONLY) {
    // KR4-2: one number. The clock of the hub stands still between the two looks, but for the seconds of the test
    const row = card.locator('.pl', { hasText: 'Chicken Karahi' }).locator('[data-late-mark="dish"]');
    const onPass = Number(await row.getAttribute('data-minutes'));
    expect(kitchen, 'the kitchen screen and the Pass say one number').toBeGreaterThanOrEqual(onPass - 1);
    expect(kitchen).toBeLessThanOrEqual(onPass);
    // the waiter: the table's sheet names the same dish with the same minutes as the card's head
    const w = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: vp });
    await ui.signInLanded(w.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
    await ui.openTable(w.page, 'T5', floorOf('T5'));
    const said = ui.sheet(w.page).locator('[data-food-late]').first();
    await expect(said).toBeVisible({ timeout: 20_000 });
    const head = async () => ((await card.locator('.pc__lt--what').innerText()).replace(/\s+/g, ' ').trim());
    await expect.poll(async () => (await said.innerText()).replace(/\s+/g, ' ').trim() === (await head()), { timeout: 20_000 }).toBe(true);
    await expect(ui.sheet(w.page).locator('.allergy bdi').first()).toHaveText('Nut allergy, no cashew paste');
    // its words are white and as large as on the other screens (the sheet's own small grey text rule reached into the note)
    const words = await ui.sheet(w.page).locator('.allergy').first().locator('span, b, bdi').evaluateAll((els) => els.map((e) => `${getComputedStyle(e).color} ${getComputedStyle(e).fontSize}`));
    expect([...new Set(words)], 'KR4-9 on the waiter\'s sheet').toEqual(['rgb(255, 255, 255) 18px']);
    await w.page.screenshot({ path: shot('2-waiter') });
    await w.context.close();
    await expect(card.locator('.pc__lt--what')).toContainText(/\d+ min late/);
    await expect(card.locator('.allergy bdi')).toHaveText('Nut allergy, no cashew paste');
    // nothing of the card's words is cut
    const cut = await card.evaluate((c) => [...c.querySelectorAll<HTMLElement>('.pc__ms, .pc__lt--what, .pl__under, .pl__say, .allergy')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > c.getBoundingClientRect().right + 1).map((e) => e.className));
    expect(cut).toEqual([]);
    await expect(card, 'KR4-1: late though the seekh is ready').toHaveAttribute('data-late', 'order');
    // Urdu: the same card, nothing cut
    const u = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp, lang: 'ur' });
    await ui.signIn(u.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
    const uc = u.page.locator(`article.pc[data-order="${id}"]`);
    await expect(uc).toHaveAttribute('data-late', 'order', { timeout: 20_000 });
    await u.page.waitForTimeout(1_000);
    await uc.screenshot({ path: shot('1-pass-card-ur') });
    expect(await uc.evaluate((c) => [...c.querySelectorAll<HTMLElement>('.pc__ms, .pc__lt--what, .pl__under, .pl__say, .allergy')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className))).toEqual([]);
    await u.context.close();
  }
  await s.context.close();
});
