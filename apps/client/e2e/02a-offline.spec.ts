import { expect, test, type WebSocketRoute } from '@playwright/test';
import { askBill, dialog, frame, goFloorOf, hub, LANGS, myTables, pairAs, sheet, sheetAct, signIn, signOut, tapTile, tile, tr } from './02a-support';

// §12.1 "§8 flows pass on a tablet and a phone" — flow 6: the hub goes away. The sheet says so; Hand over (and the
// other hub-only actions) are drawn off and say "Needs the hub"; Ask for bill and Clean go to the one queue (Q-3).
// Task 28 (@combined, 02b's real queue): they are queued — "Will be sent when the hub is back" — and sent when the hub
// is back: the tiles read Bill and Free. The two tables are seeded by the fixture: one with an order (Ask for bill), one
// waiting for cleaning (Clean).

for (const lang of LANGS) {
  test(`[02a §12.1, §8 @combined] offline: Bill and Clean are queued, sent when the hub is back (${lang})`, async ({ page, context }, info) => {
    const [ordered, dirty] = myTables('offline', info, lang);
    // the page's live socket is held so the hub can "go away": a closed socket plus a network that refuses the rest
    const sockets: WebSocketRoute[] = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
      ws.connectToServer();
      sockets.push(ws);
    });
    await pairAs(page, hub().device, lang);
    await signIn(page, 'Ali');
    // ⚠️ 02a v1.1.16 DN-29: the toast (the offline Add slot also reads "Needs the hub")
  const needsHub = page.locator('.toast', { hasText: tr(lang, 'tables.toast.needs_hub') }).first();
    const queued = page.getByText(tr(lang, 'tables.toast.queued')).first();
    try {
      await tapTile(page, ordered);
      await expect(sheet(page)).toBeVisible();
      await context.setOffline(true);
      for (const ws of sockets) await ws.close({ code: 1006 });
      // ⚠️ 02a v1.1.16 DN-29 (frame SheetOffline): the seated sheet's offline box names what waits and what needs the hub
      await expect(sheet(page).locator('[data-offline-box]')).toContainText(tr(lang, 'dn.of.s', { c: ordered }));
      await expect(sheet(page).locator('[data-as-of]')).toBeVisible();

      // Hand over needs the hub: drawn off, a tap says so and opens nothing
      // ⚠️ 02a v1.1.15 DN-22: under the More slot (it still opens offline, every item greyed)
      // ⚠️ 02a v1.1.16 DN-23 (#126): More's own sheet, Give the table to… greyed "Needs the hub"; close → the table sheet
      await sheetAct(page, lang, 'sheet.act.hand');
      await expect(needsHub).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
      await expect(frame(page, 'GiveTable')).toHaveCount(0);
      const more = frame(page, 'SheetMore');
      await expect(more.locator('.tk-mi[data-more="give"]')).toHaveAttribute('aria-disabled', 'true');
      await more.locator('.dn-sh__h button').last().click();
      await expect(more).toHaveCount(0);

      // Ask for bill: ⚠️ 02a v1.1.15 §3.13 DN-19c — one tap, the 5 s Undo toast; closing the sheet sends it at once,
      // queued (the toast above has gone first, so this one is its own)
      await expect(needsHub).toHaveCount(0, { timeout: 10_000 });
      await askBill(page, lang, ordered);
      await sheet(page).getByRole('button', { name: tr(lang, 'common.close') }).first().click();
      await expect(queued).toBeVisible();

      // Clean: the table waiting for cleaning
      await expect(queued).toHaveCount(0, { timeout: 10_000 });
      await tapTile(page, dirty);
      // ⚠️ 02a v1.1.16 DN-29 / v1.1.22 DN-73 (QA16-25): the current offline sheet — its offline box names this table, and
      // the header carries "as of <time>"
      await expect(sheet(page).locator('[data-offline-box]')).toContainText(tr(lang, 'dn.of.s', { c: dirty }));
      await expect(sheet(page).locator('[data-as-of]')).toBeVisible();
      await sheet(page).getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).click();
      await dialog(page).getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).click();
      await expect(queued).toBeVisible();
      // the hub is back: the queue sends both (as Ali, same command ids); the map shows what the hub did
      await context.setOffline(false);
      await goFloorOf(page, ordered);
      await expect(tile(page, ordered)).toContainText(tr(lang, 'tables.state.bill'), { timeout: 30_000 });
      await expect(tile(page, dirty)).toContainText(tr(lang, 'tables.state.free'), { timeout: 30_000 });
    } finally {
      await context.setOffline(false);
      await signOut(page, info, lang);
    }
  });
}
