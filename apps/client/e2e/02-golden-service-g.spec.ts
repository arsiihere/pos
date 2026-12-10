import { expect, test, type Page } from '@playwright/test';
import { floorOf, tableId } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { goldenService, g, tileOf, bilal, screens, minutes, openFree } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk g: the QA19 steps (lane-05/orders-qa19-fix). The story, the rules and every helper are
// 02-golden-service-shared.ts's; this chunk boots its OWN fresh dine-in hub (goldenService()).
// FAIL FIRST: `GD_QA19_FAIL_FIRST=1` marks each QA19 step `test.fail` (they fail on the base); the plain run is the gate.

goldenService();
const QA19_FAIL_FIRST = process.env['GD_QA19_FAIL_FIRST'] === '1';

/** the tile's words on the floor (state word, number) */
async function tileText(page: Page, table: string): Promise<string> {
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = page.locator(`button[data-table="${tableId(table)}"]`).filter({ visible: true }).first();
  await expect(tile).toBeVisible();
  return (await tile.innerText()).replace(/\s+/g, ' ');
}
/** the table sheet reads `want` (or never `not`), then closes back to the floor */
async function sheetSays(page: Page, table: string, o: { want: string; not?: string[] }): Promise<void> {
  await ui.openTable(page, table, floorOf(table));
  await expect(ui.sheet(page), `${table}'s sheet`).toContainText(o.want);
  for (const n of o.not ?? []) await expect(ui.sheet(page)).not.toContainText(n);
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await expect(ui.sheet(page)).toHaveCount(0);
}

// ⚠️ QA19-4 (MAJOR, regression of QA13-1 / QA14-13; lead ruling 10 Dec): Pass › T2 › Ready to serve › Hand over › pick a
// person. After the hand-over the tile and the sheet read one state; "Food ready" counts only food really waiting (at the
// Pass). The QA saw the tile drop to "Cooking · Food 5:19 PM" while the sheet still said "2 dishes ready, take now" — on
// T1, T2 and T3 (3 of 3). Here on 3 tables, each through the screens.
test('[golden service 31 · QA19-4] after a Pass hand-over the tile and the sheet read one state, on 3 tables; Food ready counts only food at the Pass', async ({ request }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-4: fails on the base (fail first)');
  const t = screens['tablet1']!.page;
  const pass = screens['pass']!.page;
  const bbq = screens['kds:bbq']!.page;
  for (const table of ['T1', 'T2', 'T3']) {
    await openFree(t, table);
    await ui.startRound(t, 2);
    await ui.addItem(t, 'Malai Boti', 2);
    await ui.send(t);
  }
  await minutes(1);
  for (const table of ['T1', 'T2', 'T3']) {
    await ui.cook(bbq, table, 'Malai Boti');
    await ui.passReady(pass, table);
    // at the Pass: both read ready, 2 dishes
    await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table} ready at the Pass`).toBe(2);
    await expect.poll(() => tileText(t, table), `${table}: the tile reads Food ready`).toContain('Food ready');
    await sheetSays(t, table, { want: 'Food ready at the pass' });
    // Hand over › Bilal
    const card = ui.passCard(pass, table);
    await card.getByRole('button', { name: 'Hand over' }).click();
    await pass.locator('.dlg[role="dialog"] .rcv', { hasText: 'Bilal' }).click();
    await expect(pass.locator('.dlg[role="dialog"] .rcvs')).toHaveCount(0);
    await expect.poll(async () => (await tileOf(request, bilal, table)).ready_units, `${table} handed: nothing waits at the Pass`).toBe(0);
    // one state: the tile is not Food ready, and the sheet never says "take it now"
    await expect.poll(() => tileText(t, table), `QA19-4: ${table}'s tile after the hand-over`).not.toContain('Food ready');
    await sheetSays(t, table, { want: 'Food together at', not: ['Food ready at the pass', 'Take it now'] });
  }
});
