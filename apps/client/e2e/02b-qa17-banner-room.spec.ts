import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { PIN_MANAGER } from './03b-support';
import { hub, signInOn, signOut, type Lang } from './02b-support';

// ⚠️ 01d v1.3.28 #133 (QA17 G-6 follow-up, lead 9 Dec): the floating alert banner never covers a tappable tile or
// button on the tablet's floor and on the dine-in order screen — as #130 / #132 on the takeaway screen (UX-8). Checked on
// EVERY animation frame the banner is on screen, from its first: a recorder in the page reads, each frame (rAF: before
// the frame paints, after React's commit), which visible buttons / tiles the banner stack overlaps.
//
// The dine order screen is opened on a free table with its "ordering" presence answered here (02a v1.1.25 DN-78), so
// the run books nothing on the shared hub and no other run's table is touched.

const TABLE = 'R120';
const runsHere = (info: TestInfo) => test.skip(info.project.name !== 'tablet-landscape', 'the tablet floor and its dine order screen');

async function record(page: Page, within: string | null): Promise<void> {
  await page.evaluate((within) => {
    type Rec = { frames: number; first: string[] | null; hits: Array<{ frame: number; names: string[] }>; stop: boolean };
    const w = window as unknown as { __abnRec: Rec };
    w.__abnRec = { frames: 0, first: null, hits: [], stop: false };
    const clipOf = (el: Element): DOMRect | null => {
      let r = el.getBoundingClientRect();
      let top = Math.max(r.top, 0);
      let bottom = Math.min(r.bottom, window.innerHeight);
      let left = Math.max(r.left, 0);
      let right = Math.min(r.right, window.innerWidth);
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(o.overflow + o.overflowX + o.overflowY)) {
          r = p.getBoundingClientRect();
          top = Math.max(top, r.top);
          bottom = Math.min(bottom, r.bottom);
          left = Math.max(left, r.left);
          right = Math.min(right, r.right);
        }
      }
      return bottom > top && right > left ? new DOMRect(left, top, right - left, bottom - top) : null;
    };
    const tick = () => {
      const rec = w.__abnRec;
      if (rec.stop) return;
      const stackEl = document.querySelector('.abns');
      if (stackEl !== null && stackEl.querySelector('.abn') !== null) {
        rec.frames += 1;
        const s = stackEl.getBoundingClientRect();
        // with a sheet open, only its own buttons can be tapped (the screen under it sits behind its scrim)
        const names = [...(within === null ? document : (document.querySelector(within) ?? document)).querySelectorAll('button, [role="button"], a[href], input, select, textarea')]
          .filter((el) => !stackEl.contains(el) && el.closest('[aria-hidden="true"], [inert]') === null)
          .filter((el) => getComputedStyle(el).visibility !== 'hidden')
          .map((el) => ({ el, r: clipOf(el) }))
          .filter((x): x is { el: Element; r: DOMRect } => x.r !== null)
          .filter(({ r }) => r.left < s.right - 1 && r.right > s.left + 1 && r.top < s.bottom - 1 && r.bottom > s.top + 1)
          .map(({ el }) => el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 40));
        if (rec.first === null) rec.first = names;
        if (names.length > 0) rec.hits.push({ frame: rec.frames, names });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, within);
}

async function bannerCoversNothing(page: Page, info: TestInfo, where: string, within: string | null = null): Promise<void> {
  await record(page, within);
  const h = hub();
  const dev = { Authorization: `Bearer ${h.device2.token}` };
  const login = await page.request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const session = ((await login.json()) as { data: { session_token: string } }).data.session_token;
  const headers = { ...dev, 'X-Session-Token': session };
  try {
    const sent = await page.request.post(`${h.baseURL}/commands/send-test-alert`, {
      headers,
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `e2e-qa17-room-${where}-${info.project.name}-${process.pid}-${info.repeatEachIndex}-${info.retry}`, tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'SendTestAlert', payload: { target: { kind: 'device', device_id: h.device.device_id } }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
    });
    expect(sent.status(), await sent.text()).toBe(200);
    type Rec = { frames: number; first: string[] | null; hits: Array<{ frame: number; names: string[] }> };
    const rec = () => page.evaluate(() => (window as unknown as { __abnRec: Rec }).__abnRec);
    await expect.poll(async () => (await rec()).frames, { timeout: 15_000, message: `G-6: the alert banner never drew a frame on the ${where}` }).toBeGreaterThan(0);
    // while it shows: up to 10 frames, or until it hides itself (a loaded machine draws only a few frames in 4–6 s)
    await expect.poll(async () => (await rec()).frames >= 10 || (await page.locator('.abns .abn').count()) === 0, { timeout: 15_000 }).toBe(true);
    const r = await rec();
    await page.evaluate(() => {
      (window as unknown as { __abnRec: { stop: boolean } }).__abnRec.stop = true;
    });
    expect(r.first, `G-6: buttons / tiles under the banner on its FIRST frame (${where})`).toEqual([]);
    expect(r.hits.slice(0, 5), `G-6: buttons / tiles under the banner on ${r.hits.length} of ${r.frames} frames (${where})`).toEqual([]);
    // the banner gone: nothing reserved is left behind (the room is given back)
    await expect(page.locator('.abns .abn')).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await page.request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
  }
}

test('[QA17 G-6; 01d v1.3.28 #133] an alert banner on the tablet floor covers no tile or button', async ({ page }, info) => {
  runsHere(info);
  const lang: Lang = 'en';
  await signInOn(page, hub().device, lang, 'Owner');
  try {
    await page.evaluate(() => (window.location.hash = '#/tables?floor=FL-R'));
    await expect(page.getByRole('button', { name: new RegExp(`^${TABLE}(,|$)`) }).first()).toBeVisible();
    await bannerCoversNothing(page, info, 'floor');
  } finally {
    await signOut(page, info, lang);
  }
});

test('[QA17 G-6; 01d v1.3.28 #133] an alert banner on the dine order screen covers no menu tile or button', async ({ page }, info) => {
  runsHere(info);
  const lang: Lang = 'en';
  // 02a v1.1.25 DN-78: the presence is answered here — nothing is written to the shared hub
  await page.route('**/commands/mark-table-ordering', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ordering: false } }) }));
  await signInOn(page, hub().device, lang, 'Owner');
  try {
    await page.evaluate((t) => (window.location.hash = `#/order/dine_in/${t}?free=1&guests=2&floor=FL-R`), TABLE);
    await expect(page.locator('.osc .menu .mi').first()).toBeVisible();
    await bannerCoversNothing(page, info, 'dine order screen');
  } finally {
    await signOut(page, info, lang);
  }
});

// ⚠️ 01d v1.3.28 #133 (golden service 7, D1-8): a table's sheet over the floor (a route sheet, under the alert layer by
// 01d §3.13.6a) keeps the stack where it was before #133 — the room on the floor's column never pushes it onto the sheet's
// rows (Owais's tap on Bilal's greyed "Guests left" landed on the banner)
test('[QA17 G-6; 01d v1.3.28 #133] an alert banner over a table\'s sheet on the tablet floor covers none of its buttons', async ({ page }, info) => {
  runsHere(info);
  const lang: Lang = 'en';
  await page.route('**/commands/mark-table-ordering', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ordering: false } }) }));
  await signInOn(page, hub().device, lang, 'Owner');
  try {
    await page.evaluate(() => (window.location.hash = '#/tables?floor=FL-R'));
    await page.getByRole('button', { name: new RegExp(`^${TABLE}(,|$)`) }).first().click();
    const sheet = page.locator('section.tv[role="dialog"]');
    await expect(sheet).toBeVisible();
    await bannerCoversNothing(page, info, 'table sheet', 'section.tv[role="dialog"]');
  } finally {
    await signOut(page, info, lang);
  }
});

// ⚠️ 01d v1.3.28 #133 (5), lead 9 Dec: the stack moved over the dimmed screen under a table's sheet takes its own taps —
// a tap on the card's body does nothing and a tap on its Open runs the banner's action (a test alert has no place:
// its answer sheet, §3.13.2 rule 1); neither falls through to the scrim under it, so the table's sheet stays open.
test('[QA17 G-6; 01d v1.3.28 #133] a tap on the banner over a table\'s sheet acts on the banner only; the sheet stays open', async ({ page }, info) => {
  runsHere(info);
  const lang: Lang = 'en';
  await page.route('**/commands/mark-table-ordering', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ordering: false } }) }));
  await signInOn(page, hub().device, lang, 'Owner');
  const h = hub();
  const dev = { Authorization: `Bearer ${h.device2.token}` };
  const login = await page.request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const headers = { ...dev, 'X-Session-Token': ((await login.json()) as { data: { session_token: string } }).data.session_token };
  try {
    await page.evaluate(() => (window.location.hash = '#/tables?floor=FL-R'));
    await page.getByRole('button', { name: new RegExp(`^${TABLE}(,|$)`) }).first().click();
    const sheet = page.locator('section.tv[role="dialog"][data-route-sheet]');
    await expect(sheet).toBeVisible();
    const hash = await page.evaluate(() => window.location.hash);
    const sent = await page.request.post(`${h.baseURL}/commands/send-test-alert`, {
      headers,
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `e2e-qa17-room-tap-${info.project.name}-${process.pid}-${info.repeatEachIndex}-${info.retry}`, tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'SendTestAlert', payload: { target: { kind: 'device', device_id: h.device.device_id } }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
    });
    expect(sent.status(), await sent.text()).toBe(200);
    const card = page.locator('.abns .abn').first();
    await expect(card).toBeVisible();
    // the card's body (its title line, not a button): nothing happens, the sheet stays
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + 24, box.y + box.height / 2);
    await expect(sheet, '#133 (5): a tap on the banner never reaches the scrim under it').toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe(hash);
    // its Open: the banner's action (the answer sheet), on top; the table's sheet is still there under it
    await card.locator('.btn--tone').click();
    const answer = page.locator('.dlg[role="dialog"]');
    await expect(answer, '#133 (5): the banner\'s action ran').toBeVisible();
    await expect(sheet).toHaveCount(1);
    expect(await page.evaluate(() => window.location.hash)).toBe(hash);
    await answer.getByRole('button', { name: 'Close' }).first().click();
    await expect(answer).toHaveCount(0);
    await expect(sheet, '#133 (5): the table\'s sheet stays open').toBeVisible();
  } finally {
    await page.request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
    await signOut(page, info, lang);
  }
});
