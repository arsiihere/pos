import { expect, test } from '@playwright/test';
import { askBill, deviceFor, dialog, goFloorOf, LANGS, menuTile, myTables, openOrder, seatParty, sendCart, sheet, signInOn, signOut, tapTile, tile, tr } from './02b-support';

// 02a §8 Ask for the bill and Mark clean ONLINE (02a gaps moved to task 28: they need a real 02b order): Ali orders at
// a table and sends it, then Ask for bill → "Bill asked", the tile reads Bill; a table waiting for cleaning (seeded) →
// Mark clean → the tile reads Free. Through the one queue (Q-3): sent only after the 2xx.

for (const lang of LANGS) {
  test(`[02a §8, §3.13 @combined] online Ask for bill and Clean (${lang})`, async ({ page }, info) => {
    const [table, dirty] = myTables('bill', info, lang);
    let current = page;
    test.setTimeout(90_000); // ⚠️ DN-19d: the crash-and-reopen part signs in a second time
    await signInOn(page, deviceFor(info), lang);
    try {
      await openOrder(page, lang, table);
      await menuTile(page, 'Naan').click();
      await sendCart(page, lang);
      await dialog(page).getByRole('button', { name: tr(lang, 'send.done') }).click();
      // ⚠️ 02a v1.1.14 §8 (DN-7): Done goes back to the floor; the table's sheet is one tap away
      await expect(page).toHaveURL(/#\/tables(\?|$)/);
      await tapTile(page, table);
      await expect(sheet(page)).toBeVisible();
      // ⚠️ 02a v1.1.15 §3.13 DN-19c: one tap, "Bill asked for <table> · Undo"; closing the sheet sends it at once
      await askBill(page, lang, table);
      await sheet(page).getByRole('button', { name: tr(lang, 'common.close') }).first().click();
      await goFloorOf(page, table);
      await expect(tile(page, table)).toContainText(tr(lang, 'tables.state.bill'));

      await tapTile(page, dirty);
      await sheet(page).getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).click();
      await dialog(page).getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).click();
      await goFloorOf(page, dirty);
      await expect(tile(page, dirty)).toContainText(tr(lang, 'tables.state.free'));

      // ⚠️ 02a v1.1.15 §3.13 DN-19d (#121, #122): the app killed inside the 5 s — a renderer crash, so no page hide and
      // nothing sent — then reopened: the table's sheet says "Bill not asked yet" (never sent by itself); Ask now asks once
      await tapTile(page, dirty);
      await expect(sheet(page).locator('[data-seat-sheet]')).toBeVisible(); // just cleaned: wait for its seat sheet
      await seatParty(page, lang, 2, 'start');
      await menuTile(page, 'Naan').click();
      await sendCart(page, lang);
      await dialog(page).getByRole('button', { name: tr(lang, 'send.done') }).click();
      await expect(page).toHaveURL(/#\/tables(\?|$)/);
      await tapTile(page, dirty);
      await askBill(page, lang, dirty);
      // the "kill": the old page's script is stopped dead (no timer, no page hide, nothing sent — what a power cut leaves)
      // and a new one opens on the same tablet (same site data)
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Debugger.enable');
      await cdp.send('Debugger.pause');
      current = await page.context().newPage();
      await signInOn(current, deviceFor(info), lang);
      await goFloorOf(current, dirty);
      await expect(tile(current, dirty)).not.toContainText(tr(lang, 'tables.state.bill'));
      await tapTile(current, dirty);
      const lost = sheet(current).locator('[data-lost-ask]');
      await expect(lost).toContainText(tr(lang, 'dn.bl.lost_t'));
      await lost.locator('[data-ask-now]').click();
      await expect(lost).toHaveCount(0);
      await sheet(current).getByRole('button', { name: tr(lang, 'common.close') }).first().click();
      await goFloorOf(current, dirty);
      await expect(tile(current, dirty)).toContainText(tr(lang, 'tables.state.bill'));
    } finally {
      await signOut(current, info, lang);
    }
  });
}
