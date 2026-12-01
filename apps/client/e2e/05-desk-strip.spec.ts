import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { PIN_MANAGER } from './03b-support';
import { deviceFor, hub, rushOff, shiftOpen, signInOn } from './02b-support';
import { closeAll, LANGS, screen, t1RunsHere } from './t1-support';

// 05 v1.0.51 QE-1 (owner 2026-12-01, R3-16; R3-15): on the cashier desk the alert cards never float over content. A
// one-line strip at the top of the rail counts them ("1 request · Open") and opens them in a sheet; nothing moves when one
// arrives. Kiosk and landscape tablet (the counter), en + ur.

/** the Manager (listed on tablet 2) sends a test alert to this counter: an alert for its screen */
async function testAlertTo(page: Page, device_id: string, tag: string): Promise<void> {
  const h = hub();
  const dev = { Authorization: `Bearer ${h.device2.token}` };
  const login = await page.request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const session = ((await login.json()) as { data: { session_token: string } }).data.session_token;
  const headers = { ...dev, 'X-Session-Token': session };
  const sent = await page.request.post(`${h.baseURL}/commands/send-test-alert`, {
    headers,
    // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
    data: { command_id: `e2e-qe1-${tag}-${process.pid}`, tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'SendTestAlert', payload: { target: { kind: 'device', device_id } }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
  });
  expect(sent.status(), await sent.text()).toBe(200);
  await page.request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
}

for (const lang of LANGS) {
  test(`[05 v1.0.51 QE-1, R3-16 R3-15] an alert on the cashier desk: the rail's strip counts it, no card floats, nothing moves; Open → the sheet (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      const device = deviceFor(info);
      await rushOff(page);
      await signInOn(page, device, lang, 'Owner');
      await shiftOpen(page, lang);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
      const strip = page.locator('.dk-rail > .dk-alerts [data-strip]');
      await expect(strip).toBeVisible({ timeout: 15_000 });
      // the place of the rail's content before the alert (the search box under the strip)
      const before = await page.locator('.dk-rail__top').boundingBox();

      await testAlertTo(page, device.device_id, `${info.project.name}-${lang}`);
      await expect(strip.locator('button')).toBeVisible({ timeout: 15_000 });
      // no floating stack on the desk; the rail's content did not move
      await expect(page.locator('.abns')).toHaveCount(0);
      const after = await page.locator('.dk-rail__top').boundingBox();
      expect(after!.y).toBeCloseTo(before!.y, 0);
      expect(after!.x).toBeCloseTo(before!.x, 0);

      // Open → the sheet with the card; the strip is inside the rail's box
      const rail = await page.locator('.dk-rail').boundingBox();
      const s = await strip.boundingBox();
      expect(s!.x).toBeGreaterThanOrEqual(rail!.x - 1);
      expect(s!.x + s!.width).toBeLessThanOrEqual(rail!.x + rail!.width + 1);
      await strip.locator('button').click();
      const sheet = page.locator('[data-strip-sheet]');
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('[data-alert]').first()).toBeVisible();
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}
