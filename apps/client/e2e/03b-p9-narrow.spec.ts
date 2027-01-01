import { expect, test } from '@playwright/test';
import type { EventDraft } from '@pos/events';
import { appendDeviceProfile } from '../../hub/test/helpers/test-hub';
import { bootDineHub, itemId, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import { Api } from './03b-qa23-support';
import * as ui from './helpers/dine-ui';

// ⚠️ 08e QA P9-73, P9-74: the Pass on the Store tablet at 1280 × 800, English and Urdu, on its own dine hub.
// P9-73: a row with a clock or a late timer beside its buttons cut its dish's name and its count ("Malai boti…" for 12): the
//        count is always whole and the name is whole on as many lines as it needs.
// P9-74: a manager's request stood in the band under the cards without its Open button.
// A new step: one more dish or request in the same test.

test.setTimeout(180_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the screens set their own window');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

for (const lang of ['en', 'ur'] as const)
  test(`[03b v1.0.54; QA P9-73, P9-74] the Pass at 1280 (${lang}): every count and name whole beside a late timer; a request in the band has its Open`, async ({ browser, request }) => {
    g = await bootDineHub();
    // the Store tablet: the Pass and the manager's screens on one device, its people listed (05a §3.9: a void request
    // never shows on a device for everyone)
    const point_id = g.hub.deps.db.prepare('SELECT point_id FROM devices WHERE device_id = ?').pluck().get(g.pass.device_id) as string;
    appendDeviceProfile(g.hub, g.pass.device_id, { access: 'listed', staff_ids: [PEOPLE.nadia.staff_id, PEOPLE.imran.staff_id], screens: ['dine_in', 'pass', 'manager'], point_id });
    const bilal = new Api(g, 'bilal', g.tablet1);
    const order_id = `P9N-${lang}`;
    const dishes: Array<[string, number]> = [['Chicken Karahi — Half', 3], ['Mutton Karahi — Half', 2], ['Garlic Naan', 12], ['Chicken Handi', 2]];
    await bilal.command(request, 'SubmitOrder', { order_id, order_type: 'dine_in', open_table: { table_id: tableId('T5'), party_size: 2 }, lines: dishes.map(([n, quantity], i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity })) });
    g.minutes(1);
    // started, then long past its time: the late timer beside Done
    const lines = g.hub.deps.db.prepare("SELECT order_item_id AS id FROM order_lines WHERE order_id = ? AND (order_item_id LIKE '%-0%' OR order_item_id LIKE '%-2%')").all(order_id) as Array<{ id: string }>;
    const at = g.hub.clock.branchNow();
    g.hub.deps.writer.run((tx) =>
      tx.append(lines.map((l) => ({ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: l.id, started_at: at, source: 'tap' }, occurred_at: at, actor_id: null, device_id: 'hub' }) as EventDraft)),
    );
    g.minutes(95);
    const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 }, lang });
    try {
      const page = s.page;
      await ui.signIn(page, PEOPLE.nadia.name, PEOPLE.nadia.pin);
      await page.evaluate(() => (window.location.hash = '#/pass'));
      const card = page.locator(`article.pc[data-order="${order_id}"]`);
      await expect(card).toHaveCount(1, { timeout: 20_000 });
      await expect(card.locator('.pl__say .pl__late').first()).toBeVisible({ timeout: 20_000 }); // ⚠️ v1.0.55 KR4-2: under the name
      const cut = await page.locator('.pc .pl--r3').evaluateAll((els) =>
        els.map((row) => {
          const t = row.querySelector('.pl__t')!;
          const box = t.getBoundingClientRect();
          const end = row.querySelector('.pl__end')!.getBoundingClientRect();
          const parts = [...t.querySelectorAll('.pl__nm, .q'), ...row.querySelectorAll('.pl__say')].flatMap((x) => [...x.getClientRects()]).filter((r) => r.width > 0);
          return {
            text: t.textContent,
            whole: parts.every((r) => r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 2 && r.bottom <= (row.querySelector('.pl__under') ?? t).getBoundingClientRect().bottom + 2),
            free: parts.every((r) => r.right <= end.left + 1 || r.left >= end.right - 1 || r.bottom <= end.top || r.top >= end.bottom),
            marks: row.querySelectorAll('.pl__mk').length,
          };
        }),
      );
      await page.screenshot({ path: test.info().outputPath(`pass-${lang}.png`) });
      expect(cut.length).toBeGreaterThanOrEqual(3);
      for (const r of cut) expect(r, JSON.stringify(r)).toMatchObject({ whole: true, free: true });

      // a request for the manager on this screen: Open is in the band, inside the window, and it opens
      await bilal.command(request, 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${order_id}-0`, disposition: 'wastage' }] });
      const abn = page.locator('.abns .abn[data-request-stack]').first();
      await expect(abn).toBeVisible({ timeout: 20_000 });
      const open = abn.locator('> .btn');
      const [a, b] = [(await abn.boundingBox())!, (await open.boundingBox())!];
      await page.screenshot({ path: test.info().outputPath(`band-${lang}.png`) });
      expect(b.y >= a.y && b.y + b.height <= a.y + a.height && b.x >= a.x && b.x + b.width <= a.x + a.width, `Open ${JSON.stringify(b)} inside its card ${JSON.stringify(a)}`).toBe(true);
      await open.click();
      await expect(page.locator('.dlg, .sheet').first()).toBeVisible();
    } finally {
      await s.context.close();
    }
  });
