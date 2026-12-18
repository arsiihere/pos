import { expect, test, type Page } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 03b v1.0.35 (QA21 lane P): the Pass, with the QA's steps on a dine hub of its own (Kashif on the Pass tablet, Bilal
// on Tablet 1, the kitchen's not-started tick running), in the QA's window (1568×711):
//   KQ21-7  (QA21-7): a kitchen notice on the Pass reads its card text: table, item and station, never only
//           "T4 · Not started".
//   KQ21-15 (QA21-15): Start / Done / Ready to serve never move under the finger. The button that takes the tapped
//           one's place is where it was; the band and notes that a tap adds go in the reserved slot under the buttons;
//           every other card's buttons stay where they were. Measured before the tap and 1.5 s after (past the hold).

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const VIEW = { width: 1568, height: 711 };
let g: DineHub;
let pass: ui.Screen;
let tablet: ui.Screen;

test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick);
  tablet = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: VIEW });
  await ui.signIn(tablet.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  for (const [table, item, qty] of [['T3', 'Chicken Handi', 1], ['T4', 'Garlic Naan', 3], ['T5', 'Fresh Lime', 1]] as const) {
    await ui.openTable(tablet.page, table, floorOf(table));
    await ui.startRound(tablet.page);
    await ui.addItem(tablet.page, item, qty);
    await ui.send(tablet.page);
    g.minutes(0.1);
  }
  pass = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: VIEW });
  await ui.signIn(pass.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(pass.page.locator('article.pc')).toHaveCount(3, { timeout: 20_000 });
});
test.afterAll(async () => {
  await pass?.context.close();
  await tablet?.context.close();
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the QA window is set per screen');
});

type Box = { x: number; y: number; w: number; h: number };
/** every button on every Pass card, by card and label */
const buttons = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const card of document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')) {
      const n = card.querySelector('.pc__n')?.textContent?.trim() ?? '?';
      const seen = new Map<string, number>();
      for (const b of card.querySelectorAll<HTMLElement>('button')) {
        // ⚠️ 03b v1.0.45 KR3-1: an Undo's label counts down ("Undo 0:27"): the time is not part of its key
        const label = (b.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\d+:\d\d/g, 'm:ss');
        const i = seen.get(label) ?? 0;
        seen.set(label, i + 1);
        const r = b.getBoundingClientRect();
        out[`${n} · ${label} #${i}`] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      }
    }
    return out;
  });
/** the buttons of the other cards are where they were */
function othersStay(before: Record<string, Box>, after: Record<string, Box>, card: string) {
  for (const [k, b] of Object.entries(before)) {
    if (k.startsWith(`${card} · `) || after[k] === undefined) continue;
    expect(after[k], k).toEqual(b);
  }
}

test('[03b v1.0.35 KQ21-7] a kitchen notice on the Pass names the table, the item and the station', async () => {
  const page = pass.page;
  g.minutes(3);
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  const t4 = page.locator('[data-alert]', { has: page.locator('.tcode', { hasText: /^T4$/ }) }).first();
  await expect(t4).toBeVisible({ timeout: 20_000 });
  await expect(t4).toContainText('Garlic Naan');
  await expect(t4).toContainText('Tandoor');
  await expect(t4).toContainText('not started');
  await page.evaluate(() => (window.location.hash = '#/pass'));
  await expect(page.locator('article.pc')).toHaveCount(3, { timeout: 10_000 });
});

test('[03b v1.0.35 KQ21-15] Start, Done and Ready to serve never move under the finger', async () => {
  const page = pass.page;
  const card = ui.passCard(page, 'T4');
  const row = card.locator('.pl').first();

  // Start → Done in its place; nothing else moves. ⚠️ 03b v1.0.46 KR3-22 (one pill at a time, every station): the row's end slot holds ONE pill — Start, then
  // Done in the same place (was Start and Done side by side, Done kept where it was and no button left under Start)
  const before = await buttons(page);
  const start = (await row.locator('.btn--start').boundingBox())!;
  await expect(row.locator('.btn--done')).toHaveCount(0);
  await row.locator('.btn--start').click();
  await expect(row.locator('.btn--done')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  const done = (await row.locator('.btn--done').boundingBox())!;
  const end = (b: { x: number; y: number; width: number; height: number }) => ({ right: Math.round(b.x + b.width), mid: Math.round(b.y + b.height / 2), h: Math.round(b.height) });
  expect(end(done), 'Done in Start\'s place (the same end edge, row and height)').toEqual(end(start));
  // a second tap where Start was lands on Done, which asks first this soon after Start ("Done already? Tap again", KQ2-3)
  const underStart = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.className ?? null, [start.x + start.width - 4, start.y + start.height / 2]);
  expect(underStart, 'under the finger at Start: Done').toContain('btn--done');
  const afterStart = await buttons(page);
  othersStay(before, afterStart, 'T4');

  // past its cook time: Done → Undo in its place; Ready to serve may appear, under the line, never over it
  g.minutes(16);
  await row.locator('.btn--done').click();
  // ⚠️ 03b v1.0.42 KQ24-2: the ask is an overlay over the Done box in the page layer (`.pl__ask`), its tap the confirm
  const confirm = page.locator('.pl__ask.btn--confirm');
  if (await confirm.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await confirm.click();
  await expect(row.locator('.btn--undo')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  const undo = (await row.locator('.btn--undo').boundingBox())!;
  expect(Math.abs(undo.y - done.y), 'Undo where Done was').toBeLessThanOrEqual(1);
  const afterDone = await buttons(page);
  othersStay(afterStart, afterDone, 'T4');

  // Ready to serve: the Ready band goes in the reserved slot under it; Ready to serve and its neighbours stay put
  const ready = card.getByRole('button', { name: 'Ready to serve' });
  await expect(ready).toBeVisible({ timeout: 10_000 });
  const readyAt = (await ready.boundingBox())!;
  const head = (await card.locator('.pc__n').boundingBox())!;
  await ui.passReady(page, 'T4');
  await page.waitForTimeout(1_500);
  const afterReady = await buttons(page);
  othersStay(afterDone, afterReady, 'T4');
  // the card's own buttons that stay (Reprint, the line's Undo) keep their places: the band went under them
  const kept = Object.keys(afterDone).filter((k) => k.startsWith('T4 · ') && afterReady[k] !== undefined);
  expect(kept.length, 'T4 keeps some buttons').toBeGreaterThan(0);
  for (const k of kept) {
    const [a, b] = [afterDone[k]!, afterReady[k]!];
    // never lower or higher; the same left edge unless the footer made it its primary (Hand over widens in place)
    expect({ k, y: b.y, h: b.h }).toEqual({ k, y: a.y, h: a.h });
    if (b.w === a.w) expect({ k, x: b.x }).toEqual({ k, x: a.x });
  }
  // the button now at Ready to serve's point (if any) starts where Ready to serve started: nothing half-under the finger
  // ⚠️ 03b v1.0.40 KQ23-15: "under the finger" = overlapping Ready to serve's box (the Ready band's Undo now sits in the
  // reserved strip right above it, never over it; the old distance check counted a button above as "under")
  const top = Math.round(readyAt.y);
  const bottom = Math.round(readyAt.y + readyAt.height);
  const atReady = Object.entries(afterReady).filter(([k, b]) => k.startsWith('T4 · ') && Math.abs(b.y - top) > 1 && b.y < bottom && b.y + b.h > top);
  expect(atReady, 'no button shifted partly under the finger').toEqual([]);
  const headAfter = (await card.locator('.pc__n').boundingBox())!;
  expect(Math.abs(headAfter.y - head.y)).toBeLessThanOrEqual(1);
});
