import { createServer } from 'node:net';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { issueAdminBootstrap } from '../../hub/src/auth/bootstrap-tokens';
import { ensureHubConsole } from '../../hub/src/auth/hub-console';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { EN } from '../../hub/src/lib/strings';
import { PIN } from '../../hub/test/helpers/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../../hub/test/helpers/test-hub';

// QA28 (owner ruling 16 of docs/reviews/00-qa27.md; 05a v1.0.14 HA-1 – HA-7, 00 HPA v1.21 HP-2, HP-4, HP-5): the hub
// admin lock-out story, end to end, on a fresh in-process hub served on 127.0.0.1 (the hub machine itself) and the real
// hub-served admin pages in Chrome.
//   1. set up a hub → the Hub console exists → the first-admin (bootstrap) session expires and says where admin opens →
//      a manager opens admin with a PIN on the Hub console (claimed from the hub machine) and on a shared counter
//      (3 min idle there);
//   2. a manager's phone paired as "Everyone" is switched to "Listed people" from admin (Edit, no pairing page);
//   3. deep links (/, /admin/, /admin/printers, an unknown page) redirect or show a page, never raw JSON.
// The setup step runs setup's own two steps (ensureHubConsole + issueAdminBootstrap, as POST /setup/provision does in
// its transaction; the route itself is apps/hub/test/setup/provision.int.test.ts).
// Add a step: a new test() with its own hub (`setUpHub`). Fail-first flag: none (each step asserts its own screen).

test.use({ actionTimeout: 15_000 });
test.setTimeout(120_000);

interface Setup {
  hub: TestHub;
  base: string;
  firstAdminUrl: string;
}

/** A free TCP port: the hub's host guard admits only its own configured port. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function setUpHub(): Promise<Setup> {
  const port = await freePort();
  const hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  Object.assign(hub.deps.secrets, cryptoSecrets);
  await seedDirectory(hub);
  const issued = hub.deps.writer.run((tx) => {
    ensureHubConsole(tx, hub.deps);
    return issueAdminBootstrap(tx, 'setup', { clock: hub.deps.clock, ids: hub.deps.ids, secrets: hub.deps.secrets });
  }).result;
  await hub.app.listen({ host: '127.0.0.1', port });
  const base = `http://127.0.0.1:${port}`;
  return { hub, base, firstAdminUrl: `${base}/admin/bootstrap#t=${issued.token}` };
}

async function screen(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ...test.info().project.use, deviceScaleFactor: 1 });
  return context.newPage();
}

/**
 * Before `hub.close()`: Chrome sometimes opens a spare connection and sends nothing on it. Node does not count it as
 * idle, so the hub's close would wait for it until the test's 120 s are over.
 */
async function closeScreens(browser: Browser): Promise<void> {
  await Promise.all(browser.contexts().map((c) => c.close()));
}

/** The shared admin sign-in (signin-client): the person's tile, the PIN keys, Sign in. */
async function signInWithPin(page: Page, name: string, pin: string): Promise<void> {
  await page.locator('.pos-staff__tile', { hasText: name }).first().click();
  for (const digit of pin) await page.locator('.pos-pin__key', { hasText: new RegExp(`^${digit}$`) }).first().click();
  await page.locator('.pos-pin__key', { hasText: EN['pin.submit'] }).first().click();
}

/** The device keys a paired screen holds (IndexedDB `pos-device` / `device`, as the pair page writes them). */
async function holdDevice(page: Page, base: string, keys: { token: string; device_id: string; device_type: string }): Promise<void> {
  await page.goto(`${base}/health`);
  await page.evaluate(
    (k) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pos-device', 1);
        open.onupgradeneeded = () => {
          if (!open.result.objectStoreNames.contains('device')) open.result.createObjectStore('device');
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('device', 'readwrite');
          for (const [key, value] of Object.entries(k)) tx.objectStore('device').put(value, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    keys,
  );
}

/**
 * ⚠️ owner ruling D-21 (2026-12-21, qa28 flake fix): `waitForLoadState('networkidle')` returns at once on a page that
 * reached it before (a sign-in is no navigation), so a list read still in flight on a slow tablet was served after the
 * clock jump and counted as use. This counts the page's own requests to the hub and waits until none has been in flight
 * for a quiet spell, so no request crosses the advance.
 */
function hubRequests(page: Page, base: string): { quiet: () => Promise<void> } {
  let inFlight = 0;
  /** polls in a row (100 ms apart) that saw nothing in flight and no request start or end since the last one */
  let still = 0;
  const mine = (url: string) => url.startsWith(base);
  page.on('request', (r) => {
    if (!mine(r.url())) return;
    inFlight += 1;
    still = 0;
  });
  const done = (r: { url(): string }) => {
    if (!mine(r.url())) return;
    inFlight = Math.max(0, inFlight - 1);
    still = 0;
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return {
    quiet: () => {
      still = 0;
      return expect.poll(() => (inFlight === 0 ? ++still : (still = 0)) >= 5, { timeout: 15_000, intervals: [100] }).toBe(true);
    },
  };
}

const consoleRow = (hub: TestHub) =>
  hub.deps.db.prepare(`SELECT device_id, device_name, device_type, revoked_at FROM devices WHERE paired_by = 'hub-console'`).all() as Array<{
    device_id: string;
    device_name: string;
    device_type: string;
    revoked_at: number | null;
  }>;

test('[05a v1.0.14 HA-1 – HA-6] [00 v1.21 HP-2, HP-5] set up a hub → Hub console → the first-admin session expires → a manager opens admin with a PIN on the Hub console and on a shared counter', async ({ browser }) => {
  const { hub, base, firstAdminUrl } = await setUpHub();
  try {
    // the Hub console exists from setup
    expect(consoleRow(hub)).toEqual([expect.objectContaining({ device_name: 'Hub console', device_type: 'cashier_kiosk', revoked_at: null })]);

    // the installer's first-admin link: the Owner signs in with the PIN
    const installer = await screen(browser);
    await installer.goto(firstAdminUrl);
    await signInWithPin(installer, 'Owner', PIN.a);
    await expect(installer.getByText(EN['bootstrap.signed_in'].replace('{name}', 'Owner'))).toBeVisible();

    // an hour passes: the first-admin session idles out; its "Approve a screen" says the session ended and where admin
    // opens (QA27 #75: it said "This device must be paired again")
    await installer.waitForLoadState('networkidle'); // ⚠️ QA28 merge: no request in flight across the advance (as below)
    hub.clock.advance(3_600_001);
    await installer.getByRole('link', { name: EN['approve.title'] }).click();
    await expect(installer.getByText(EN['admin.ended_no_device'])).toBeVisible();
    await expect(installer.getByText(EN['global.repair_title'])).toHaveCount(0);

    // on the hub machine /admin claims the Hub console: the Manager signs in with the own PIN
    const hubScreen = await screen(browser);
    await hubScreen.goto(`${base}/admin`);
    await expect(hubScreen.locator('.pos-staff__tile', { hasText: 'Manager' }).first()).toBeVisible();
    await signInWithPin(hubScreen, 'Manager', PIN.b);
    await expect(hubScreen.locator('.pos-sidenav')).toBeVisible();
    const consoleId = consoleRow(hub).find((row) => row.revoked_at === null)!.device_id;
    expect(await hubScreen.evaluate(() => new Promise<unknown>((resolve) => {
      const open = indexedDB.open('pos-device', 1);
      open.onsuccess = () => {
        const get = open.result.transaction('device').objectStore('device').get('device_id');
        get.onsuccess = () => resolve(get.result);
      };
    }))).toBe(consoleId);
    // every admin action is audited: the sign-in on the Hub console
    const audited = hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'SessionStarted' AND device_id = ?`).pluck().get(consoleId);
    expect(audited).toBeGreaterThanOrEqual(1);

    // a shared counter ("Everyone"): the Manager opens admin with the PIN; the side-nav says 3 min
    const counter = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } });
    const desk = await screen(browser);
    const deskRequests = hubRequests(desk, base);
    await holdDevice(desk, base, { token: counter.token, device_id: counter.deviceId, device_type: 'cashier_kiosk' });
    await desk.goto(`${base}/admin`);
    await expect(desk.getByText(EN['admin.shared_note'])).toBeVisible();
    await signInWithPin(desk, 'Manager', PIN.b);
    await expect(desk.locator('.pos-sidenav')).toBeVisible();
    await expect(desk.getByText(EN['admin.idle_note'].replace('{n}', '3'))).toBeVisible();
    // ⚠️ QA28 merge (PR #722, tablet-landscape flake): the lists' load after sign-in is still in flight on a slow screen;
    // a request served after the advance counts as use at the new time, so the session would not idle. The admin page has
    // no socket: wait for its requests to finish, then let 3 min pass.
    // ⚠️ owner ruling D-21: not `networkidle` (it returned at once after the sign-in) — the page's own hub requests are
    // counted until none is in flight, and the reload must get the hub's 401 (the session ended), not only the text
    await deskRequests.quiet();
    // 3 min without use: the session ends and says so; the PIN opens it again
    hub.clock.advance(180_001);
    // ⚠️ D-21 follow-up (CI tablet still saw no 401 on 0ab67d23f and b5d00c045): on a failure the report gets what the
    // hub had — the admin sessions and the clock — and every hub answer after the jump; the check itself is unchanged
    const afterJump: string[] = [];
    desk.on('response', (r) => {
      if (r.url().startsWith(base)) afterJump.push(`${r.status()} ${r.request().method()} ${r.url().slice(base.length)}`);
    });
    const refused = desk.waitForResponse((r) => r.url().startsWith(base) && r.status() === 401, { timeout: 15_000 });
    await desk.reload();
    try {
      await refused;
    } catch (e) {
      const sessions = hub.deps.db
        .prepare(`SELECT session_id, device_id, idle_ttl_ms, last_activity_at, ended_at, end_reason FROM staff_sessions WHERE kind = 'admin' ORDER BY started_at`)
        .all();
      await test.info().attach('qa28-idle-diagnostics', { contentType: 'application/json', body: JSON.stringify({ hub_now: hub.clock.branchNow(), sessions, after_jump: afterJump }, null, 1) });
      console.log('qa28-idle-diagnostics', JSON.stringify({ hub_now: hub.clock.branchNow(), sessions, after_jump: afterJump }));
      throw e;
    }
    await expect(desk.getByText(EN['admin.ended_idle'].replace('{n}', '3'))).toBeVisible();
    await signInWithPin(desk, 'Manager', PIN.b);
    await expect(desk.locator('.pos-sidenav')).toBeVisible();
  } finally {
    await closeScreens(browser);
    await hub.close();
  }
});

test('[05a v1.0.14 HA-7] a manager phone paired as "Everyone" is switched to "Listed people" from admin', async ({ browser }) => {
  const { hub, base } = await setUpHub();
  try {
    const phone = pairDevice(hub, { type: 'phone', name: "Manager's phone", profile: { access: 'everyone', screens: ['dine_in', 'manager'] } });
    const hubScreen = await screen(browser);
    await hubScreen.goto(`${base}/admin`);
    await signInWithPin(hubScreen, 'Manager', PIN.b);
    await expect(hubScreen.locator('.pos-sidenav')).toBeVisible();
    await hubScreen.goto(`${base}/admin#devices`);
    await hubScreen.locator(`a[href="#edit=${phone.deviceId}"]`).first().click();
    await expect(hubScreen.getByText(EN['edit.title'])).toBeVisible();
    await hubScreen.locator('button', { hasText: EN['approve.access_listed'] }).first().click();
    await hubScreen.locator('.pos-tile', { hasText: 'Manager' }).first().click();
    await hubScreen.locator('button', { hasText: EN['edit.save'] }).first().click();
    await expect
      .poll(() => ({
        access: hub.deps.db.prepare('SELECT access FROM device_profiles WHERE device_id = ?').pluck().get(phone.deviceId),
        people: hub.deps.db.prepare('SELECT staff_id FROM device_people WHERE device_id = ? ORDER BY staff_id').pluck().all(phone.deviceId),
      }))
      .toEqual({ access: 'listed', people: ['S_MGR'] });
    // never the pairing page
    await expect(hubScreen).not.toHaveURL(/\/pair/);
  } finally {
    await closeScreens(browser);
    await hub.close();
  }
});

test('[00 v1.21 HP-4] deep links: /, /admin/, /admin/printers and an unknown page redirect or show a page, never raw JSON', async ({ browser }) => {
  const { hub, base } = await setUpHub();
  try {
    const page = await screen(browser);
    for (const [path, lands] of [
      ['/', /\/admin$/],
      ['/admin/', /\/admin$/],
      ['/admin/printers', /\/admin\/printers\/$/],
      ['/admin/kitchen-screens', /\/admin\/kitchen-screens\/$/],
    ] as const) {
      // ⚠️ D-21 follow-up (CI kiosk timed out at 120 s here on bf4aba550 and 4cc33942c, no assertion failed): each
      // path is its own step, so a timeout names the step that hung; the checks are unchanged
      await test.step(`open ${path}`, async () => {
        await page.goto(`${base}${path}`);
        await expect(page, path).toHaveURL(lands);
        expect(await page.content(), path).not.toContain('ROUTE_NOT_FOUND');
      });
    }
    await test.step('open /admin/nope', async () => {
      const missing = await page.goto(`${base}/admin/nope`);
      expect(missing?.status()).toBe(404);
      await expect(page.getByText(EN['notfound.title'])).toBeVisible();
      expect(await page.content()).not.toContain('ROUTE_NOT_FOUND');
    });
  } finally {
    await closeScreens(browser);
    await test.step('close the hub', () => hub.close());
  }
});
