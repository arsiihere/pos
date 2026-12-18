import { expect, test, type TestInfo } from '@playwright/test';
import { hub, KITCHEN, rushOff, shiftOpen, signInOn } from './02b-support';
import { netOf } from './helpers/net';
import { apiSession, runId, t1RunsHere } from './t1-support';

// ⚠️ 00 v1.16 §8.7 (QA14-29 / QA14-15): requests per minute from one counter. The Owner sits on the desk (#/bills) of
// the kiosk with an open shift while another device sends a takeaway every 5 s for a minute (a small rush: live
// frames). Every request the counter makes is counted per path. The rule: one request in flight per query, no poll
// the socket already covers — so no query path is read more than MAX_PER_MIN times in that minute.

const MINUTE_MS = 60_000;
const EVERY_MS = 5_000;
/** a query path read more often than this in one minute of a 12-order rush is polling the socket already covers */
const MAX_PER_MIN = 40;

test('[00 v1.16 §8.7; QA14-29 / QA14-15] one counter in a rush: requests per minute per query stay bounded', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 180_000);
  test.skip(info.project.name !== 'kiosk', 'the counter (kiosk viewport)');
  const context = await browser.newContext({ viewport: info.project.use.viewport ?? null });
  const net = await netOf(context);
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = await context.newPage();
    await rushOff(page);
    await signInOn(page, hub().kiosk, 'en', 'Owner');
    await shiftOpen(page, 'en');
    await page.evaluate(() => (window.location.hash = '#/bills'));
    await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(3_000); // the desk's first reads settle
    net.resetCounts();
    for (let at = 0; at < MINUTE_MS; at += EVERY_MS) {
      const order_id = runId('POLL');
      const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-N`, item_id: KITCHEN.naan.item_id, quantity: 1 }] });
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
      await page.waitForTimeout(EVERY_MS);
    }
    const counts = net.counts();
    const queries = Object.fromEntries(Object.entries(counts).filter(([p]) => p.startsWith('/queries/') || p.startsWith('/commands/')));
    const total = Object.values(queries).reduce((a, b) => a + b, 0);
    // the numbers for the report (before / after)
    console.log(`[net-polling] per minute, one counter: total ${total} ${JSON.stringify(queries)}`);
    await info.attach('requests-per-minute.json', { body: JSON.stringify({ total, queries }, null, 2), contentType: 'application/json' });
    for (const [path, n] of Object.entries(queries)) expect(n, `${path} read ${n} times in one minute`).toBeLessThanOrEqual(MAX_PER_MIN);
  } finally {
    await api.close();
    await net.dispose();
    await context.close();
  }
});
