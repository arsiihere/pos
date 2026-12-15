import { createServer } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { OwnerPushRequest, type OwnerPushDoc } from '@pos/events';
import { expect, test, type Page } from '@playwright/test';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import type { OwnerPushResult, OwnerResetResult, OwnerSyncClient } from '../../hub/src/owner-view/cloud-client';
import { ownerWorker } from '../../hub/src/owner-view/worker';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { billingDirectory } from '../../hub/test/billing/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../../hub/test/helpers/test-hub';
import { closeDay, closeShift, openDay, openShift, sale, sessionId, STAFF } from '../../hub/test/owner-view/fixtures';
import { openVoidsDay } from '../../hub/test/voids/fixtures';

// 07 v0.9.3 §8 (A4), §6.1, §6.2, §7.4 (A1), plan task 7.1: the hub owner page /admin/owner/ and the owner-sync tile on
// /admin/, in a real browser on the kiosk (1920). A hub of its own, in this process, so the spec drives the owner worker
// tick by tick (no 60 s timer) and plays the cloud (a fake OwnerSyncClient: the push contract is tested hub ↔ cloud in
// apps/cloud/test/owner-view/restore-drills.int.test.ts). The day: a closed session (Rs 1,000) and the open one after it
// (Rs 2,500), same date.
// Adding a step: add it to the one test below (it reads the state the earlier steps left); keep it under ~1 min on CI.

const PIN_MANAGER = '0123'; // hub/test/helpers/fixtures PIN.b (Manager)
const MONEY = (minor: number) => `Rs ${(minor / 100).toLocaleString('en-US')}`; // owner-view/format money(), PKR

let hub: TestHub;
let baseURL: string;
let device: { deviceId: string; token: string };
let closed: string;
let open: string;
const cloud = { generation: 0, reachable: true, resets: 0 };

/** The cloud, played in process: a reset hands out the next generation; a push stores every doc it is sent. */
const fakeCloud: OwnerSyncClient = {
  async reset(): Promise<OwnerResetResult> {
    if (!cloud.reachable) return { kind: 'unavailable' };
    cloud.resets += 1;
    cloud.generation += 1;
    return { kind: 'ok', generation: cloud.generation };
  },
  async push(gz): Promise<OwnerPushResult> {
    if (!cloud.reachable) return { kind: 'offline' };
    const body = OwnerPushRequest.parse(JSON.parse(gunzipSync(gz).toString()));
    if (body.generation < cloud.generation) return { kind: 'ok', data: { status: 'reset_required', results: [] } };
    return { kind: 'ok', data: { status: 'ok', results: body.docs.map((d) => ({ business_day_id: (d as OwnerPushDoc).business_day_id, result: 'stored' as const })) } };
  },
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

const tick = () => ownerWorker(hub.app).tick();

async function signIn(page: Page, path: string): Promise<void> {
  await page.goto(`${baseURL}${path}`);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open('pos-device', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('device');
        req.onsuccess = () => {
          const tx = req.result.transaction('device', 'readwrite');
          for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
          tx.oncomplete = () => resolve();
        };
      }),
    { token: device.token, device_id: device.deviceId, device_type: 'tablet' },
  );
  await page.reload();
  await page.locator('.pos-staff__tile', { hasText: 'Manager' }).click();
  for (const digit of PIN_MANAGER) await page.locator('.pos-pin__keys .pos-pin__key', { hasText: new RegExp(`^${digit}$`) }).click();
  await page.locator('.pos-pin__key--fn').last().click();
}

test.describe('[07 §8, §7.4] hub owner page and the owner-sync tile', () => {
  test.describe.configure({ mode: 'default' });
  test.setTimeout(120_000);

  test.beforeEach(({ request }, info) => {
    void request;
    test.skip(info.project.name !== 'kiosk', 'the hub owner page runs once, on the kiosk');
  });

  test.beforeAll(async ({ browser }, info) => {
    void browser;
    if (info.project.name !== 'kiosk') return;
    const port = await freePort();
    hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port }, ownerSyncClient: fakeCloud });
    Object.assign(hub.deps.secrets, cryptoSecrets);
    // the fixtures call the hub through inject: send this hub's own host (it listens on 127.0.0.1:port)
    type Options = { headers?: Record<string, string> } & Record<string, unknown>;
    const inject = hub.app.inject.bind(hub.app) as unknown as (o: Options) => unknown;
    const host = `127.0.0.1:${port}`;
    hub.app.inject = ((opts: string | Options) =>
      inject(typeof opts === 'string' ? { url: opts, headers: { host } } : { ...opts, headers: { ...opts.headers, host } })) as unknown as typeof hub.app.inject;
    await seedDirectory(hub, await billingDirectory());
    openVoidsDay(hub);
    const config = branchConfig()!; // two sessions may share a date (05 R-85)
    swapBranchConfig({ config: { ...config, day_min_gap_hours: 0 }, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
    openShift(hub, 'SH1');
    sale(hub, 'B1', 1_000_00, { shift: 'SH1' });
    closeShift(hub, 'SH1');
    closed = sessionId(hub);
    await closeDay(hub);
    await openDay(hub);
    openShift(hub, 'SH2');
    sale(hub, 'B2', 2_500_00, { shift: 'SH2' });
    open = sessionId(hub);
    // the admin pages refuse a device shared by everyone: the manager's own listed tablet
    device = pairDevice(hub, { type: 'tablet', name: 'Manager tablet', profile: { access: 'listed', staff_ids: [STAFF.manager], screens: [] } });
    await hub.app.listen({ host: '127.0.0.1', port });
    baseURL = `http://127.0.0.1:${port}`;
  });

  test.afterAll(async () => {
    await hub?.close();
  });

  test('Starting → built and pushed (up to date); Home / Sales / Leakage on the hub page; Reset; offline', async ({ page }) => {
    // before the first tick: no owner_sync_state row → the tile says Starting
    await signIn(page, '/admin'); // the hub admin home; /admin/owner/ shares its session (sessionStorage)
    const tile = page.locator('a.pos-tile[href="/admin/owner/"]');
    await expect(tile).toContainText('Starting');

    // the page before any doc is built: "Preparing…" / building, never an error
    await page.goto(`${baseURL}/admin/owner/`);
    await expect(page.locator('[data-tab="home"]')).toBeVisible();
    await expect(page.getByText('Couldn’t load this day')).toHaveCount(0);

    // ticks: first-start reset (generation 1), the open build, one closed build per tick, each push stored
    for (let i = 0; i < 3; i += 1) await tick();
    expect(cloud.resets).toBe(1);
    const left = hub.deps.db.prepare('SELECT COUNT(*) FROM owner_days WHERE pushed_hash IS NOT doc_hash').pluck().get();
    expect(left).toBe(0);
    await page.goto(`${baseURL}/admin`);
    await expect(tile).toContainText('Up to date');

    // Home: the whole business date, both sessions merged (v0.9.4 §18 Q07-50) — Rs 1,000 + Rs 2,500 = Rs 3,500 so far
    await page.goto(`${baseURL}/admin/owner/`);
    await expect(page.locator('[data-tab="home"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('main')).toContainText('Whole date');
    await expect(page.locator('main')).toContainText(MONEY(3_500_00));
    await expect(page.locator('a.ov-back')).toHaveAttribute('href', '/admin'); // ← Hub admin: the hub admin home

    // Sales and Leakage: the tabs switch and read without an error
    await page.locator('[data-tab="sales"]').click();
    await expect(page.locator('[data-tab="sales"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Couldn’t load this day')).toHaveCount(0);
    await expect(page.locator('main')).toContainText('Rs');
    await page.locator('[data-tab="leakage"]').click();
    await expect(page.locator('[data-tab="leakage"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Couldn’t load this day')).toHaveCount(0);

    // the closed session from the day list: Rs 1,000
    await page.locator('[data-tab="home"]').click();
    await page.locator('button[data-session]').click();
    await page.locator(`[data-day="${closed}"]`).click();
    await expect(page.locator('main')).toContainText(MONEY(1_000_00));
    expect(open).not.toBe(closed);

    // Reset on /admin: confirm → the cloud hands out generation 2; the tile stays up to date after the next push
    await page.goto(`${baseURL}/admin`);
    await page.locator('button[name="owner_sync_reset"]').click();
    await page.getByRole('button', { name: 'Reset owner sync', exact: true }).click();
    await expect(page.getByText('Owner sync reset.', { exact: false })).toBeVisible();
    expect(cloud.generation).toBe(2);
    expect(hub.deps.db.prepare('SELECT generation FROM owner_sync_state').pluck().get()).toBe(2);
    await tick(); // the hashes were cleared: everything goes again at generation 2
    await page.reload();
    await expect(tile).toContainText('Up to date');

    // the internet goes: the next push is offline → "Offline since …"; the Reset button is off with its reason
    cloud.reachable = false;
    await tick();
    await page.reload();
    await expect(tile).toContainText('Offline since');
    await expect(page.locator('button[name="owner_sync_reset"]')).toBeDisabled();
    // back: up to date again
    cloud.reachable = true;
    await tick();
    await page.reload();
    await expect(tile).toContainText('Up to date');
  });
});
