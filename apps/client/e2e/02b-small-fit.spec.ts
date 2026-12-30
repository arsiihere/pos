import { expect, test } from '@playwright/test';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { loadDeviceMaps } from '../../hub/src/kds/device-roles';
import { notStartedTick } from '../../hub/src/engine-host/not-started-tick';
import { bootDineHub, floorOf, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import { Api } from './03b-qa23-support';
import { tr } from './02a-support';
import * as ui from './helpers/dine-ui';

// 02b v1.0.73 LF-3 (QA N-1) and 03b v1.0.53 LF-3 (QA M-7): long words stay inside their box.
// Fail first: "Drinks first?" was cut at 1316 x 898, the kitchen's "not started" lines wrote over each other.

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);
test.use({ actionTimeout: 10_000 });
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'one hub; the sizes are set here');
});
let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

test('[02b LF-3] "Drinks first?": both answers stand whole inside the order, each size, English and Urdu', async ({ browser }) => {
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => (i.item_id === itemId('Raita') ? { ...i, is_ready_item: true } : i)) }) });
  for (const lang of ['en', 'ur'] as const) {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: { width: 1316, height: 898 }, lang });
    await ui.signIn(s.page, 'Bilal', PEOPLE.bilal.pin);
    await ui.openTable(s.page, 'T1', floorOf('T1'));
    const seat = ui.sheet(s.page).locator('[data-seat-sheet]');
    await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
    await seat.locator('.dn-sh__f .tk-btn--primary').click();
    await expect(s.page).toHaveURL(/#\/order\/dine_in\//);
    for (const name of ['Chicken Tikka', 'Raita']) {
      await s.page.getByPlaceholder(tr(lang, 'menu.search')).fill(name);
      await s.page.locator(`.mi[aria-label="${name}"]`).first().click();
      const d = s.page.locator('.dlg[role="dialog"]');
      if (await d.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await d.locator('.btn--primary, .tk-btn--primary').last().click();
      await expect(d).toHaveCount(0);
    }
    await s.page.getByPlaceholder(tr(lang, 'menu.search')).fill('');
    const ask = s.page.locator('.dn-ask');
    await expect(ask.getByRole('button')).toHaveCount(2);
    for (const [width, height] of [[1316, 898], [1280, 800], [1000, 528]] as const) {
      await s.page.setViewportSize({ width, height });
      await s.page.waitForTimeout(300);
      await ask.scrollIntoViewIfNeeded();
      const bad = await ask.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [...el.querySelectorAll('button')].flatMap((b) => {
          const r = b.getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(b);
          const w = words.getBoundingClientRect();
          return r.left < box.left - 0.5 || r.right > Math.min(box.right, window.innerWidth) + 0.5 || w.left < r.left - 0.5 || w.right > r.right + 0.5 || b.scrollHeight > b.clientHeight + 1 ? [`${b.textContent}: ${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(box.left)}-${Math.round(box.right)}, words ${Math.round(w.left)}-${Math.round(w.right)}`] : [];
        });
      });
      await s.page.screenshot({ path: test.info().outputPath(`ask-${lang}-${width}.png`) });
      expect(bad, `${lang} ${width} x ${height}`).toEqual([]);
      const foot = await s.page.locator('.cart__foot').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(foot, `${lang} ${width} x ${height}: Send is in view`).toBeLessThanOrEqual(height + 0.5);
    }
    await s.context.close();
  }
});

test('[03b LF-3] the kitchen\'s "not started" lines are as tall as their words, and none lies on the next', async ({ browser, request }) => {
  const LONG = { 'Chicken Tikka': 'Slow cooked mutton shank, bone marrow, whole spices, 2 naans', 'Malai Boti': 'دیسی گھی میں پکے بکرے کے پائے، ادرک اور گرم مصالحے کے ساتھ' } as Record<string, string>;
  if (!registeredTicks().some((r) => r.name === notStartedTick.name)) registerTick(notStartedTick); // as boot-steps.ts
  g = await bootDineHub({ menu: (m) => ({ ...m, items: m.items.map((i) => ({ ...i, name: Object.entries(LONG).find(([n]) => itemId(n) === i.item_id)?.[1] ?? i.name })) }) });
  loadDeviceMaps(g.hub.deps.db); // as the boot does: the station has a kitchen screen, so the notice goes to it
  const bilal = new Api(g, 'bilal', g.tablet1);
  const dishes = ['Chicken Tikka', 'Malai Boti', 'Chicken Tikka', 'Seekh Kabab ×6', 'Malai Boti', 'Seekh Kabab ×6', 'Chicken Tikka', 'Seekh Kabab ×6', 'Seekh Kabab ×6'];
  await bilal.command(request, 'SubmitOrder', { order_id: 'LF4', order_type: 'dine_in', open_table: { table_id: tableId('T1'), party_size: 2 }, lines: dishes.map((d, i) => ({ order_item_id: `LF4-${i}`, quantity: 1, item_id: itemId(d) })) });
  // the clock moves before the screen opens (a jump drops an open screen's line to the hub)
  const raised = () => g.hub.deps.db.prepare("SELECT COUNT(*) FROM alerts WHERE state = 'open' AND kind = 'line_not_started'").pluck().get() as number;
  for (let i = 0; i < 8 && raised() < 5; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 1_100)); // two passes of the hub's tick
  }
  expect(raised()).toBeGreaterThanOrEqual(5);
  const k = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: { width: 1316, height: 898 } });
  const lines = k.page.locator('.krow--dock .lockp__r--kds');
  await expect(lines.nth(4)).toBeVisible({ timeout: 15_000 });
  const seen = await lines.evaluateAll((all) =>
    all.map((l) => {
      const box = l.getBoundingClientRect();
      const text = [...l.children].map((c) => c.getBoundingClientRect());
      return { top: box.top, bottom: box.bottom, over: text.some((c) => c.top < box.top - 0.5 || c.bottom > box.bottom + 0.5), text: l.textContent };
    }),
  );
  await k.page.screenshot({ path: test.info().outputPath('kds-lines.png') });
  expect(seen.filter((l) => l.over).map((l) => l.text)).toEqual([]);
  for (let i = 1; i < seen.length; i += 1) expect(seen[i]!.top).toBeGreaterThanOrEqual(seen[i - 1]!.bottom);
  await k.context.close();
});
