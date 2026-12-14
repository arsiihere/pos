import { expect, test, type Locator, type Page } from '@playwright/test';
import { bootDineHub, PEOPLE, STATIONS, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { Api, dineOrder, paidToken } from './03b-qa23-support';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { loadDeviceMaps } from '../../hub/src/kds/device-roles';
import { kdsPresenceTick } from '../../hub/src/kds/presence';

// 03b v1.0.45 KR3-1, KR3-3, KR3-4 (Taps3.webp, the round-3 tap table): the taps a task takes on the Pass are the same as
// before the redesign, or fewer. Every tap is counted (one `tap()` per finger tap) and the task's outcome is checked
// right after its last one — no ask, no sheet left open:
//   ⚠️ owner ruling 14 Dec 2026 (KR3-1, STAB-3 kept), on a station with NO screen (Handi) and on one with its OWN WORKING
//   screen (Karahi): a waiting dish Start 1; a waiting dish Done 2 (Done, then "Not started yet · Start and mark done");
//   a cooking dish Done 1 · Dine-in Ready to serve → Hand over → waiter 3 · Takeaway Bag ready → Handed to customer 2 ·
//   Reprint 1.

test.describe.configure({ mode: 'default' });
test.setTimeout(240_000);
test.use({ actionTimeout: 10_000 });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the screen sets its own window');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

test('[03b v1.0.45 KR3-1, KR3-3, KR3-4] Taps3 on a no-screen and an own-screen station: waiting Start 1, waiting Done 2, cooking Done 1; dine-in hand-over 3, takeaway hand-over 2, Reprint 1', async ({ browser, request }) => {
  g = await bootDineHub();
  // the screens are known (device maps, presence tick, as boot does): the Karahi's own KDS is on and working
  loadDeviceMaps(g.hub.deps.db);
  if (!registeredTicks().some((r) => r.name === kdsPresenceTick.name)) registerTick(kdsPresenceTick);
  const karahiKds = await ui.screenOn(browser, g.baseURL, g.kds.karahi, { path: '/kds/', viewport: { width: 800, height: 600 } });
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // T5: a Chicken Handi (the Handi has no screen: Start / Done are on the Pass row); TK: a Kheer (no screen, done at fire)
  const t5 = await dineOrder(request, bilal, 'T5', ['Chicken Handi']);
  const t6 = await dineOrder(request, bilal, 'T6', ['Daal Mash']); // a Handi dish done from waiting
  const t7 = await dineOrder(request, bilal, 'T7', ['Chicken Karahi — Half', 'Mutton Karahi — Half']); // the Karahi has its own screen
  const tk = await paidToken(request, sana, ['Kheer']);
  const firedAt = (id: string) => (g.state().lines[id] as unknown as { fired_at: number | null } | undefined)?.fired_at ?? null;
  for (let i = 0; i < 4; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 300));
  }
  await expect.poll(() => [...t5.ids, ...tk.ids, ...t7.ids].filter((x) => firedAt(x) === null).length, { timeout: 15_000 }).toBe(0);

  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 } });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  const card = (o: { order_id: string }) => page.locator(`article.pc[data-order="${o.order_id}"]`);
  await expect(card(t5)).toBeVisible({ timeout: 20_000 });
  await expect(card(tk)).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });

  let taps = 0;
  /** one finger tap (the button must be there and enabled: Playwright waits, it never taps twice) */
  const tap = async (l: Locator) => {
    await l.click();
    taps += 1;
  };
  const noneOpen = async (p: Page) => {
    await expect(p.locator('.dlg[role="dialog"]'), 'no sheet or ask left open').toHaveCount(0);
    await expect(p.locator('.pl__ask'), 'no "Done already?" ask').toHaveCount(0);
  };
  const rowOf = (o: { order_id: string; ids: string[] }, n = 0) => card(o).locator(`.pl[data-id="${o.ids[n]}"]`);
  // the Karahi's screen is its own and working: the strip says so (not "no screen", not offline)
  await expect(page.locator('.pstrip [data-own-screens]')).toContainText(STATIONS.karahi.name, { timeout: 20_000 });
  await expect(page.locator('.pstrip [data-offline]')).toHaveCount(0);

  /** a waiting row: Start and Done side by side; Start — 1 tap → the flame */
  const startWaiting = async (row: Locator, what: string) => {
    await expect(row).toHaveAttribute('data-state', 'ring');
    await expect(row.locator('.btn--start'), `${what}: Start on the waiting row`).toHaveCount(1);
    await expect(row.locator('.btn--done'), `${what}: Done on the waiting row too`).toHaveCount(1);
    taps = 0;
    await tap(row.locator('.btn--start'));
    await expect(row).toHaveAttribute('data-state', 'flame', { timeout: 10_000 });
    await noneOpen(page);
    expect(taps, `${what}: Start a waiting dish`).toBe(1);
  };
  /** a cooking row (it has cooked its time): Done — 1 tap → the tick */
  const doneCooking = async (row: Locator, what: string) => {
    await expect(row).toHaveAttribute('data-state', 'flame');
    await expect(row.locator('.btn--start'), `${what}: no Start once cooking`).toHaveCount(0);
    taps = 0;
    await tap(row.locator('.btn--done'));
    await expect(row).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
    await noneOpen(page);
    expect(taps, `${what}: Done a cooking dish`).toBe(1);
  };
  /** a waiting row: Done, then "Not started yet · Start and mark done" (KQ25-7) — 2 taps → the tick */
  const doneWaiting = async (row: Locator, what: string) => {
    await expect(row).toHaveAttribute('data-state', 'ring');
    taps = 0;
    await tap(row.locator('.btn--done'));
    const ask = page.locator('.dlg.pass-confirm');
    await expect(ask.locator('h2')).toHaveText('Not started yet', { timeout: 8_000 });
    await tap(ask.locator('[data-confirm="ok"]'));
    await expect(row).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
    await noneOpen(page);
    expect(taps, `${what}: Done a waiting dish`).toBe(2);
  };

  // no screen (Handi): T5's Handi Start, then T6's Daal Done from waiting
  await startWaiting(rowOf(t5), 'Handi (no screen)');
  await doneWaiting(rowOf(t6), 'Handi (no screen)');
  // its own working screen (Karahi): T7's Chicken Karahi Start, its Mutton Karahi Done from waiting
  await startWaiting(rowOf(t7, 0), 'Karahi (own screen)');
  await doneWaiting(rowOf(t7, 1), 'Karahi (own screen)');
  // both cooked their time: Done on each — 1 tap
  g.minutes(30);
  await page.waitForTimeout(1_000);
  await doneCooking(rowOf(t5), 'Handi (no screen)');
  await doneCooking(rowOf(t7, 0), 'Karahi (own screen)');
  await karahiKds.context.close();

  // Dine-in: Ready to serve → Hand over → the waiter: 3 taps
  taps = 0;
  const foot = (o: { order_id: string }, cls: string) => card(o).locator(`.pc__f .${cls}`);
  await tap(foot(t5, 'btn--ready'));
  // Hand over: disabled for UNDO_GUARD_MS after Ready (KQ24-7); the click waits for it — one tap
  await tap(foot(t5, 'btn--hand'));
  const dlg = page.locator('.dlg[role="dialog"]');
  await expect(dlg).toBeVisible();
  await tap(dlg.locator('.rcv', { hasText: PEOPLE.bilal.name }));
  await expect(dlg).toHaveCount(0, { timeout: 10_000 });
  await expect(foot(t5, 'btn--hand')).toHaveCount(0, { timeout: 10_000 });
  await noneOpen(page);
  expect(taps, 'Dine-in hand-over').toBe(3);

  // Reprint: the printer icon in the card corner, 48 × 48 — 1 tap, one more kitchen job
  const jobs = () => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE station_id = ?`).pluck().get(STATIONS.handi.station_id) as number;
  const before = jobs();
  taps = 0;
  const rp = card(t5).locator('.pc__rp');
  const box = await rp.boundingBox();
  expect(box !== null && Math.round(box.width) === 48 && Math.round(box.height) === 48, `Reprint is 48 × 48: ${JSON.stringify(box)}`).toBe(true);
  await tap(rp);
  await expect.poll(jobs, { timeout: 15_000 }).toBeGreaterThan(before);
  await noneOpen(page);
  expect(taps, 'Reprint').toBe(1);

  // Takeaway: Bag ready → Handed to customer: 2 taps, the card leaves
  taps = 0;
  await expect(card(tk).locator(`.pl[data-id="${tk.ids[0]}"]`)).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
  await tap(foot(tk, 'btn--ready'));
  await tap(foot(tk, 'btn--customer'));
  await expect(card(tk)).toHaveCount(0, { timeout: 20_000 });
  await noneOpen(page);
  expect(taps, 'Takeaway hand-over').toBe(2);
});
