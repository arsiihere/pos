import { expect, test, type Page } from '@playwright/test';
import { PIN_MANAGER } from './03b-support';
import { hub, signInOn, signOut } from './02b-support';

// ⚠️ 08e QA P9-44, P9-54: where a pop-up lies on the counter at 1280 × 800.

const runs = (project: string) => test.skip(project !== 'kiosk', 'the counter');

async function alertTo(page: Page, device_id: string, key: string): Promise<void> {
  const h = hub();
  const dev = { Authorization: `Bearer ${h.device2.token}` };
  const login = await page.request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const headers = { ...dev, 'X-Session-Token': ((await login.json()) as { data: { session_token: string } }).data.session_token };
  const sent = await page.request.post(`${h.baseURL}/commands/send-test-alert`, {
    headers,
    // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
    data: { command_id: `e2e-places-${key}-${process.pid}`, tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'SendTestAlert', payload: { target: { kind: 'device', device_id } }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
  });
  expect(sent.status(), await sent.text()).toBe(200);
  await page.request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
}

for (const lang of ['en', 'ur'] as const) {
  test(`[05 v1.0.50 QD-13; QA P9-54] Manager tools: the alert card stands in the room the page gives it, over nothing (${lang})`, async ({ browser }, info) => {
    runs(info.project.name);
    const context = await browser.newContext({ ...info.project.use, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    try {
      await signInOn(page, hub().kiosk, lang, 'Owner');
      await page.evaluate(() => (window.location.hash = '#/manager'));
      await expect(page.locator('.dk-mgr .dk-tool').first()).toBeVisible();
      await alertTo(page, hub().kiosk.device_id, `mgr-${lang}-${info.retry}-${info.repeatEachIndex}`);
      const card = page.locator('.abns .abn').first();
      await expect(card).toBeVisible({ timeout: 15_000 });
      const r = await page.evaluate(() => {
        const s = document.querySelector('.abns')!.getBoundingClientRect();
        const under = [...document.querySelectorAll('.dk-page button, .dk-page b, .dk-page small, .staff__warn button')]
          .map((e) => ({ b: e.getBoundingClientRect(), t: (e.textContent ?? '').trim().slice(0, 40) }))
          .filter(({ b }) => b.width > 0 && b.left < s.right - 1 && b.right > s.left + 1 && b.top < s.bottom - 1 && b.bottom > s.top + 1)
          .map((x) => x.t);
        return { under, inside: s.left >= 0 && s.right <= window.innerWidth && s.bottom <= window.innerHeight };
      });
      await page.screenshot({ path: info.outputPath(`mgr-${lang}.png`) });
      expect(r).toEqual({ under: [], inside: true });
    } finally {
      await signOut(page, info, lang).catch(() => undefined);
      await context.close();
    }
  });

  test(`[02b v1.0.45 DN-B48; QA P9-44] a dine order: a toast never lies on Send, Hold or Order note (${lang})`, async ({ browser }, info) => {
    runs(info.project.name);
    const context = await browser.newContext({ ...info.project.use, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    try {
      await page.route('**/commands/mark-table-ordering', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ordering: false } }) }));
      await signInOn(page, hub().kiosk, lang, 'Owner');
      await page.evaluate(() => (window.location.hash = '#/order/dine_in/R120?free=1&guests=2&floor=FL-R'));
      await expect(page.locator('.osc .menu .mi').first()).toBeVisible();
      // the shell's toast element, drawn where the shell draws it (its text is a failed print's)
      const hit = await page.evaluate(() => {
        const cart = document.querySelector('.osc > .cart')!;
        const toast = document.createElement('div');
        toast.className = 'toast toast--warn';
        toast.textContent = 'Not printed · Counter printer';
        document.querySelector('.pu.staff')!.append(toast);
        const t = toast.getBoundingClientRect();
        const names = [...cart.querySelectorAll('button')]
          .map((e) => ({ b: e.getBoundingClientRect(), t: (e.textContent ?? '').trim() }))
          .filter(({ b }) => b.width > 0 && b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top)
          .map((x) => x.t);
        return { names, inside: t.width > 0 && t.left >= 0 && t.right <= window.innerWidth && t.top >= 0 };
      });
      await page.screenshot({ path: info.outputPath(`send-${lang}.png`) });
      expect(hit).toEqual({ names: [], inside: true });
    } finally {
      await signOut(page, info, lang).catch(() => undefined);
      await context.close();
    }
  });
}
