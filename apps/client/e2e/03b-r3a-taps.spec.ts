import { expect, test, type Locator, type Page } from '@playwright/test';
import { bootDineHub, PEOPLE, STATIONS, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { Api, dineOrder, paidToken } from './03b-qa23-support';

// 03b v1.0.45 KR3-1, KR3-3, KR3-4 (Taps3.webp, the round-3 tap table): the taps a task takes on the Pass are the same as
// before the redesign, or fewer. Every tap is counted (one `tap()` per finger tap) and the task's outcome is checked
// right after its last one — no ask, no sheet left open:
//   Start a dish (no screen) 1 · Done a dish 1 · Dine-in Ready to serve → Hand over → waiter 3 ·
//   Takeaway Bag ready → Handed to customer 2 · Reprint 1.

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

test('[03b v1.0.45 KR3-1, KR3-3, KR3-4] Taps3: Start 1, Done 1, dine-in hand-over 3, takeaway hand-over 2, Reprint 1', async ({ browser, request }) => {
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // T5: a Chicken Handi (the Handi has no screen: Start / Done are on the Pass row); TK: a Kheer (no screen, done at fire)
  const t5 = await dineOrder(request, bilal, 'T5', ['Chicken Handi']);
  const tk = await paidToken(request, sana, ['Kheer']);
  const firedAt = (id: string) => (g.state().lines[id] as unknown as { fired_at: number | null } | undefined)?.fired_at ?? null;
  for (let i = 0; i < 4; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 300));
  }
  await expect.poll(() => [...t5.ids, ...tk.ids].filter((x) => firedAt(x) === null).length, { timeout: 15_000 }).toBe(0);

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
  const handi = card(t5).locator(`.pl[data-id="${t5.ids[0]}"]`);

  // Start a dish: 1 tap → the flame. ⚠️ KR3-1 (for the owner's OK): a waiting row offers Start only — no Done and so no
  // "Not started yet · Start and mark done" ask; waiting → done is Start 1 + Done 1 = 2 taps (was Done 1 + the ask's
  // "Start and mark done" 1 = 2)
  taps = 0;
  let waitingToDone = 0;
  await expect(handi).toHaveAttribute('data-state', 'ring');
  await expect(handi.locator('.btn--done'), 'KR3-1: no Done on a waiting row').toHaveCount(0);
  await tap(handi.locator('.btn--start'));
  await expect(handi).toHaveAttribute('data-state', 'flame', { timeout: 10_000 });
  await noneOpen(page);
  expect(taps, 'Start a dish').toBe(1);
  waitingToDone += taps;

  // Done a dish (it has cooked its time): 1 tap → the tick
  g.minutes(20);
  await page.waitForTimeout(1_000);
  taps = 0;
  await tap(handi.locator('.btn--done'));
  await expect(handi).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
  await noneOpen(page);
  expect(taps, 'Done a dish').toBe(1);
  waitingToDone += taps;
  expect(waitingToDone, 'a waiting dish to done (Start, then Done): as before').toBe(2);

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
