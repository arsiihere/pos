import { expect, test, type Page } from '@playwright/test';
import { PIN_MANAGER } from './03b-support';
import { deviceFor, hub, isKioskRun, signInOn, signOut, takeawayTab, tr, type Lang } from './02b-support';
import { apiSession, passCard, passTablet, runId, t1Hub, t1Key, t1Run, T1_RUNS_ON } from './t1-support';

// QA round 4 (owner 2026-11-29 QA-R4; 02b v1.0.34 §8 QR4-2, QR4-3, QR4-10; 03b v1.0.22 §3.4a P4-1): against the e2e hub,
// at the kiosk and the landscape tablet:
//   - QR4-T11 (cash desk B12): five keyboard orders in a row ("/" "Nn" Enter F9 each) → five tokens; after each Send
//     the item search is empty and the next "/" focuses it (no junk search, nothing lost);
//   - QR4-T9: "999n" twice keeps the line at 99 with "Max 99" by it, + off at 99; the top tabs turn Urdu with the
//     person menu's switch; the Pass stays signed in past its idle time while a bag is open (the hub's hold).

const runsHere = (name: string) => test.skip(!T1_RUNS_ON.includes(name), 'the takeaway counter at the kiosk and the landscape tablet');
const search = (page: Page) => page.locator('.menu input[type="search"]');

/** The token of the newest "sent" toast that is not `before`. */
async function nextToken(page: Page, before: string | null): Promise<string> {
  let token = '';
  await expect(async () => {
    const text = (await page.locator('.toast').first().textContent({ timeout: 1_000 })) ?? '';
    const m = /^\s*(\d+)/.exec(text);
    expect(m, 'a sent toast with a token').not.toBeNull();
    expect(m![1]).not.toBe(before);
    token = m![1]!;
  }).toPass({ timeout: 15_000 });
  return token;
}

test('[QA-R4 B12; 02b v1.0.34 QR4-10, QR4-T11] five keyboard orders in a row → five tokens; the search is empty after each Send', async ({ page }, info) => {
  runsHere(info.project.name);
  test.setTimeout(120_000);
  const lang: Lang = 'en';
  await signInOn(page, isKioskRun(info) ? hub().kiosk : deviceFor(info), lang, 'Owner');
  try {
    await takeawayTab(page);
    const tokens: string[] = [];
    for (let i = 1; i <= 5; i++) {
      // nothing focused on the screen after a Send: "/" focuses the search (it is never typed into it)
      await page.keyboard.press('/');
      await expect(search(page)).toBeFocused();
      await expect(search(page)).toHaveValue('');
      await page.keyboard.type(`${i}n`);
      await expect(page.locator('.tk-sugg [role="option"]').first()).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('.cart .ln')).toHaveCount(1);
      await page.keyboard.press('F9');
      tokens.push(await nextToken(page, tokens.at(-1) ?? null));
      await expect(search(page)).toHaveValue('');
      await expect(search(page)).not.toBeFocused();
      await expect(page.locator('.cart .ln')).toHaveCount(0);
    }
    expect(new Set(tokens).size).toBe(5);
  } finally {
    await signOut(page, info, lang);
  }
});

test('[QA-R4 BUG-2, BUG-3; 02b v1.0.34 QR4-2, QR4-3, QR4-T9] "999n" twice stays 99 with "Max 99" by the line; the top tabs turn Urdu', async ({ page }, info) => {
  runsHere(info.project.name);
  test.setTimeout(90_000);
  const lang: Lang = 'en';
  await signInOn(page, isKioskRun(info) ? hub().kiosk : deviceFor(info), lang, 'Owner');
  try {
    await takeawayTab(page);
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('/');
      await page.keyboard.type('999n');
      await expect(page.locator('.tk-sugg [role="option"]').first()).toBeVisible();
      await page.keyboard.press('Enter');
    }
    const line = page.locator('.cart .ln').first();
    await expect(page.locator('.cart .ln')).toHaveCount(1);
    await expect(line.locator('[data-line-max]')).toHaveText(tr(lang, 'm.max_qty', { n: '99' }));
    await expect(line).toContainText('99');
    // the line's "Max 99" is still there well after the search cleared (was: < 1 s)
    await page.waitForTimeout(1_500);
    await expect(line.locator('[data-line-max]')).toBeVisible();
    await page.keyboard.press('Escape');

    // Urdu tabs: the person menu's switch, no reload
    const tabs = page.locator('header.top nav.tabs-top a');
    const before = await tabs.allTextContents();
    expect(before).toContain(tr('en', 'alerts.screen.takeaway'));
    await page.locator('header.top button.me').click();
    await page.locator('[role="menu"] [role="menuitemradio"]', { hasText: 'اردو' }).click();
    await expect(async () => {
      const after = await tabs.allTextContents();
      expect(after).toContain(tr('ur', 'alerts.screen.takeaway'));
      for (const label of after) expect(label, 'an Urdu tab label').not.toMatch(/[A-Za-z]/);
    }).toPass({ timeout: 5_000 });
    await page.locator('header.top button.me').click();
    await page.locator('[role="menu"] [role="menuitemradio"]', { hasText: 'English' }).click();
    await expect(tabs.first()).toHaveText(before[0]!);
  } finally {
    await signOut(page, info, lang);
  }
});

test('[QA-R4 R4-1; 03b v1.0.22 §3.4a P4-1, P4-T2] the Pass stays signed in past its idle time while a bag is open', async ({ page, request }, info) => {
  runsHere(info.project.name);
  test.setTimeout(90_000);
  const lang: Lang = 'en';
  const run = t1Run('idle', info, lang);
  await passTablet(page, 'idle', info, lang);
  const api = await apiSession(request, 'S_OWNER');
  try {
    const order_id = runId('QA4-IDLE');
    const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    const token = String((placed.body as { data: { result: { token: number } } }).data.result.token);
    await expect(passCard(page, token)).toBeVisible({ timeout: 15_000 });
    // the Pass person's session gets a 1-minute idle time; 80 s with no tap and two sweeps of the hub (15 s each)
    const device_id = hub().devicesT1[`pass:${t1Key('idle', info.project.name, lang)}`]!.device_id;
    expect((await t1Hub<{ changed: number }>({ kind: 'sessionIdle', device_id, ms: 60_000 })).changed).toBe(1);
    await t1Hub({ kind: 'advance', ms: 80_000 });
    await page.waitForTimeout(32_000);
    // still signed in: the hub kept the session (its sweeper and every check honour the hold), the Pass still shows
    expect(await t1Hub<{ ended_at: number | null; end_reason: string | null }>({ kind: 'sessionOf', device_id })).toEqual({ ended_at: null, end_reason: null });
    await expect(passCard(page, token)).toBeVisible();
    await expect(page.locator('.who__t')).toHaveCount(0);
  } finally {
    await api.close();
  }
});

// ⚠️ 01d v1.3.11 §8.1 B01 #130 (owner 2026-11-29 QA-R4, UX-8): on the takeaway screen the alert stack never covers a
// menu tile — the tile area ends above it
test('[QA-R4 UX-8; 01d v1.3.11 #130] an alert banner on the takeaway screen covers no visible menu tile', async ({ page }, info) => {
  runsHere(info.project.name);
  const lang: Lang = 'en';
  const device = isKioskRun(info) ? hub().kiosk : deviceFor(info);
  await signInOn(page, device, lang, 'Owner');
  try {
    await takeawayTab(page);
    const h = hub();
    const dev = { Authorization: `Bearer ${h.device2.token}` };
    const login = await page.request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
    expect(login.status(), await login.text()).toBe(200);
    const session = ((await login.json()) as { data: { session_token: string } }).data.session_token;
    const headers = { ...dev, 'X-Session-Token': session };
    // ⚠️ 01d v1.3.27 #132 (board G-6, lead 9 Dec): checked on EVERY animation frame the banner is on screen, from its
    // first — never by a poll that can outlive it (the banner hides itself after 4–6 s). A recorder in the page reads,
    // each frame (rAF: before the frame paints, after React's commit), which visible menu tiles the stack overlaps.
    await page.evaluate(() => {
      const w = window as unknown as { __abnRec: { frames: number; first: string[] | null; hits: Array<{ frame: number; names: string[] }>; stop: boolean } };
      w.__abnRec = { frames: 0, first: null, hits: [], stop: false };
      const tick = () => {
        const rec = w.__abnRec;
        if (rec.stop) return;
        const banner = document.querySelector('.abns');
        if (banner !== null && banner.querySelector('.abn') !== null) {
          rec.frames += 1;
          const stack = banner.getBoundingClientRect();
          const area = document.querySelector('.osc--tk .menu > .items')?.getBoundingClientRect();
          const names =
            area === undefined
              ? ['(no tile area)']
              : [...document.querySelectorAll('.osc--tk .menu .mi')]
                  .map((el) => ({ name: el.getAttribute('aria-label') ?? '?', r: el.getBoundingClientRect() }))
                  // only what shows: inside the scrolling tile area
                  .map(({ name, r }) => ({ name, top: Math.max(r.top, area.top), bottom: Math.min(r.bottom, area.bottom), left: r.left, right: r.right }))
                  .filter((r) => r.bottom > r.top && r.left < stack.right && r.right > stack.left && r.top < stack.bottom && r.bottom > stack.top)
                  .map((r) => r.name);
          if (rec.first === null) rec.first = names;
          if (names.length > 0) rec.hits.push({ frame: rec.frames, names });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const sent = await page.request.post(`${h.baseURL}/commands/send-test-alert`, {
      headers,
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `e2e-qa4-tiles-${info.project.name}-${process.pid}-${info.repeatEachIndex}`, tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'SendTestAlert', payload: { target: { kind: 'device', device_id: device.device_id } }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
    });
    expect(sent.status(), await sent.text()).toBe(200);
    // the banner shows, then a few frames of it are recorded (never longer than it stays: 4–6 s)
    const rec = () => page.evaluate(() => (window as unknown as { __abnRec: { frames: number; first: string[] | null; hits: Array<{ frame: number; names: string[] }> } }).__abnRec);
    await expect.poll(async () => (await rec()).frames, { timeout: 15_000, message: 'UX-8: the alert banner never drew a frame on the takeaway screen' }).toBeGreaterThan(0);
    // then while it shows: up to 10 frames, or until it hides itself (a loaded machine draws only a few frames in 4–6 s)
    await expect
      .poll(async () => (await rec()).frames >= 10 || (await page.locator('.abns .abn').count()) === 0, { timeout: 15_000 })
      .toBe(true);
    const r = await rec();
    await page.evaluate(() => {
      (window as unknown as { __abnRec: { stop: boolean } }).__abnRec.stop = true;
    });
    expect(r.first, 'UX-8: tiles under the banner on its FIRST frame').toEqual([]);
    expect(r.hits.slice(0, 5), `UX-8: tiles under the banner on ${r.hits.length} of ${r.frames} frames`).toEqual([]);
    await page.request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
  } finally {
    await signOut(page, info, lang);
  }
});
