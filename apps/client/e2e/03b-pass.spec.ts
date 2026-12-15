import { expect, test } from '@playwright/test';
import { hub, myTables, pairAs, signIn, signInPass, signOut, runKey, tr, type Lang } from './03b-support';

// 03b v1.0.8 §3.4, §3.5, §8, #74, E3-KDS AC10 (Z1): the Pass tablet (a `tablet` bound to a point, 01d's /staff/ at #/pass),
// landscape and portrait, en and ur. Cook (run-pass) signs in: the card of a takeaway order whose station has no screen
// → Start and Done on its lines (screenless, Q-45) → Ready → "Ready to serve" (Ali, who placed the order, signs in on a
// second tablet and gets the card) → Hand over → Ali → "Handed to Ali" and Ali's "Food handed to you" card.

void myTables;
for (const lang of ['en', 'ur'] as Lang[]) {
  test(`[03b §3.4, §3.5, §8, #74 @combined] Pass: screenless Start / Done → Ready → Ready to serve → Hand over (${lang})`, async ({ page, browser }, info) => {
    test.skip(!['tablet-landscape', 'tablet-portrait'].includes(info.project.name), 'the Pass runs on a tablet, landscape and portrait');
    const key = runKey('pass', info, lang);
    const h = hub();
    const tablet = h.devices03[`pass:${key}`]!;
    await pairAs(page, { ...tablet, device_type: 'tablet' }, lang);
    await signInPass(page, 'Cook');
    await expect(page.locator('main.pass')).toBeVisible();
    const card = page.locator('article.pc');
    await expect(card).toHaveCount(1);
    // portrait: one column of cards (IR-18 `pcards--1`); landscape: the wide grid
    await expect(page.locator('.pcards')).toHaveClass(info.project.name === 'tablet-portrait' ? /pcards--1/ : /^(?!.*pcards--1)/);
    // the station has no screen: ~~the card says so (03b v1.0.17 §8: in the header line of a one-station card)~~ ⚠️ 03b
    // v1.0.45 KR3-6: the strip under the top bar lists it ("No screen: …"), and every line carries Start / Done
    await expect(page.locator('.pstrip [data-no-screen]')).toContainText(`Grill ${key}`);
    await expect(card.locator('.btn--start')).toHaveCount(3);

    const context = await browser.newContext({ ...info.project.use });
    const taker = await context.newPage();
    try {
      await pairAs(taker, h.device2, lang);
      await signIn(taker, 'Ali');

      for (const line of [1, 2, 3]) {
        const row = card.locator('.pl').nth(line - 1);
        await row.locator('.btn--start').click();
        // the Start lands first: a Done tapped while it is in flight is dropped by the row's one-tap guard (03b §3.2)
        await expect(row.locator('.btn--start')).toHaveCount(0, { timeout: 10_000 });
        await row.locator('.btn--done').click();
        // a Done this soon after Start: "Done already? …" ~~inside the Done button~~ (⚠️ 03b v1.0.26 KQ2-3) ⚠️ v1.0.42 KQ24-2:
        // an overlay over the Done box in the page layer; the second tap there confirms
        const undo = row.locator('.btn--undo');
        const ask = page.locator('.pl__ask.btn--confirm');
        await expect(undo.or(ask)).toBeVisible();
        if (!(await undo.isVisible())) await ask.click();
        await expect(undo).toBeVisible();
      }
      await expect(card).toHaveClass(/ready/);

      // Ready to serve: Ali's tablet gets the card; the Pass shows who and when, with Undo for 30 s
      await card.locator('.btn--ready').click();
      await expect(card.locator('.pc__rdy')).toBeVisible();
      // the Ready is a person alert for Ali (the taker of a takeaway): the header's Inbox lists it
      await expect(taker.getByRole('button', { name: /^(Inbox|ان باکس|اِن باکس)(?!\s*کھولیں)/ })).toContainText(/[1-9]/, { timeout: 20_000 });
      await taker.getByRole('button', { name: /^(Inbox|ان باکس|اِن باکس)(?!\s*کھولیں)/ }).click();
      await expect(taker.getByText(tr(lang, 'alert.ready_to_serve.card').split(' · ')[0]).first()).toBeVisible({ timeout: 20_000 });

      // Hand over → ~~the receiver sheet~~ ⚠️ 03b v1.0.46 KR3-17: the waiter list in the card → Ali
      await card.locator('.btn--hand').click();
      await expect(card.locator('[data-picker] .pc__pickh b')).toHaveText(new RegExp(`^(${tr(lang, 'pass.r3.who_table')}|${tr(lang, 'pass.r3.who_counter')})$`.replace(/\?/g, '\\?')));
      await page.locator('.rcv', { hasText: 'Ali' }).click();
      await expect(taker.getByText(tr(lang, 'alert.served_card.card').split(' · ')[0]).first()).toBeVisible({ timeout: 20_000 });
    } finally {
      await signOut(taker, info, lang);
      await context.close();
      await signOut(page, info, lang);
    }
  });
}

// ⚠️ 03b v1.0.29 KQ14-2 (QA14-25): a 980 px window — the Pass card's line names never wrap one letter per line and
// "Done already? Tap again" is never clipped (the kiosk's own run of the Pass flow; the tablets run the test above)
test('[03b v1.0.29 KQ14-2] Pass at 980 px: names whole, "Done already? Tap again" not clipped', async ({ page }, info) => {
  test.skip(info.project.name !== 'kiosk', 'a desk window narrowed to 980 px');
  const key = runKey('pass', info, 'en');
  const tablet = hub().devices03[`pass:${key}`]!;
  await page.setViewportSize({ width: 980, height: 720 });
  await pairAs(page, { ...tablet, device_type: 'tablet' }, 'en');
  await signInPass(page, 'Cook');
  const card = page.locator('article.pc');
  await expect(card).toHaveCount(1);
  const row = card.locator('.pl').first();
  await row.locator('.btn--start').click();
  await expect(row.locator('.btn--start')).toHaveCount(0, { timeout: 10_000 });
  await row.locator('.btn--done').click();
  // ⚠️ 03b v1.0.42 KQ24-2: the ask is an overlay over the Done box in the page layer (`.pl__ask`)
  const ask = page.locator('.pl__ask.btn--confirm .btn__ask');
  await expect(ask).toHaveText('Done already? Tap again');
  // every name: as wide as its longest word at least (never "S e e k h"), at most 2 lines (⚠️ v1.0.42 KQ24-8: one, cut)
  for (const name of await card.locator('.pl__t').all()) {
    const m = await name.evaluate((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight) }));
    expect(m.w).toBeGreaterThan(80);
    expect(m.h).toBeLessThanOrEqual(2 * m.lh + 1);
  }
  // the ask and its button: nothing cut (no overflow inside the button, the button ~~inside the card~~ ⚠️ v1.0.42 KQ24-2:
  // wholly on the screen, over its line's Done box)
  const done = await row.locator('.btn--done').boundingBox();
  const fit = await page.locator('.pl__ask.btn--confirm').evaluate((b, d) => {
    const a = b.querySelector('.btn__ask') as HTMLElement;
    const r = b.getBoundingClientRect();
    return {
      askCut: a.scrollWidth > a.clientWidth + 1,
      boxCut: b.scrollHeight > b.clientHeight + 1,
      onScreen: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      overDone: r.left <= d!.x + 1 && r.right >= d!.x + d!.width - 1 && Math.abs(r.top - d!.y) <= 1,
    };
  }, done);
  expect(fit).toEqual({ askCut: false, boxCut: false, onScreen: true, overDone: true });
});
