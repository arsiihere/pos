import { expect, test, type Page } from '@playwright/test';
import { pairAs, hub } from './02b-support';
import { netOf } from './helpers/net';

// ⚠️ 00 v1.16 §8.7 (QA14 NET, task 0): the network test helper does what it says — a slow request, a lost reply, a
// held request, a stale reply delivered late, a device cut off and back. Plain fetches from the page (no screen), so
// DESK / DINE specs can rely on it. Kiosk viewport only (one run).

type Probe = { status: number | 'failed'; ms: number; body?: string };

const probeFn = async (path: string): Promise<Probe> => {
  // eslint-disable-next-line no-restricted-syntax -- runs in the page; a wall stopwatch of one fetch, no hub time
  const now = () => performance.now();
  const t0 = now();
  try {
    const r = await fetch(path, { cache: 'no-store' });
    return { status: r.status, ms: now() - t0, body: await r.text() };
  } catch (e) {
    return { status: 'failed', ms: now() - t0, body: String(e) };
  }
};
const probe = (page: Page, path = '/staff/?net-probe'): Promise<Probe> => page.evaluate(probeFn, path);

test('[00 v1.16 §8.7] the e2e network helper: slow, drop a reply, hang, stale reply late, cut and restore', async ({ browser }, info) => {
  test.skip(info.project.name !== 'kiosk', 'one run is enough (no screen involved)');
  const context = await browser.newContext();
  const net = await netOf(context);
  try {
    const page = await context.newPage();
    await pairAs(page, hub().kiosk, 'en');
    // the page's own socket is routed through the helper
    await expect.poll(() => net.sockets()).toBeGreaterThan(0);

    const fast = await probe(page);
    expect(fast.status, fast.body).toBe(200);

    const slow = await net.slow('net-probe', 1_500, { times: 1 });
    expect((await probe(page)).ms).toBeGreaterThanOrEqual(1_400);
    expect(slow.hits()).toBe(1);
    expect((await probe(page)).ms).toBeLessThan(1_400); // times: 1

    await net.dropReply('net-probe', { times: 1 });
    expect((await probe(page)).status).toBe('failed');

    const held = await net.hang('net-probe');
    const pending = probe(page);
    await expect.poll(() => held.held()).toBe(1);
    await held.release();
    expect((await pending).status).toBe(200);

    await net.staleLate('net-probe', 1_000, { times: 1 });
    const late = await probe(page);
    expect(late.status).toBe(200);
    expect(late.ms).toBeGreaterThanOrEqual(900);

    await net.cut();
    expect(net.isCut()).toBe(true);
    expect((await probe(page)).status).toBe('failed');
    expect(net.sockets()).toBe(0);
    await net.restore();
    expect((await probe(page)).status).toBe(200);
    // the page reconnects its socket by itself (backoff ≤ 5 s)
    await expect.poll(() => net.sockets(), { timeout: 15_000 }).toBeGreaterThan(0);
    expect(net.counts()['/staff/']).toBeGreaterThanOrEqual(8);
  } finally {
    await net.dispose();
    await context.close();
  }
});
