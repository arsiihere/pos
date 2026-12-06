import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, escapeRe, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, LANGS, managerPhone, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.55 QA5 GLOBAL GUARDS (docs/reviews/05-desk-qa5.md, lead triage "Process" 3; binding). In a real browser,
// en + ur:
// - SIZE AUDIT (R5-30, R5-29): every visible text ≥ 14 px and every visible target (button, link, input, tab) ≥ 56 px
//   tall — the desk at 1456 × 816 and 1920 × 1080 (rail + bill + the cash pay panel), the manager's phone at 390 × 844
//   (approve, to verify, day close, trail, Today so far), the waiter tablet at 1280 × 800 (tables, an order with the
//   menu search). The audit lists every offender, so a new one fails CI by name.
// - LAYOUT (R5-11, R5-13, QA4-11): with a manager request and a toast live, no card / toast covers the desk's pay panel
//   or a phone list; and the desk rail keeps every row where it was while a request of the desk comes and goes.

const DESK_SIZES = [
  { width: 1456, height: 816 },
  { width: 1920, height: 1080 },
];
const PHONE = { width: 390, height: 844 };

/** every visible text under 14 px and every visible target under 56 px tall, as "what · size" lines */
async function audit(page: Page, root = 'body'): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const host = document.querySelector(sel);
    if (host === null) return ['no root'];
    const seen = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return false;
      for (let e: Element | null = el; e !== null; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
        if (e.getAttribute('aria-hidden') === 'true') return false;
      }
      // on top at its own centre: a screen kept mounted under another, or a row scrolled out of its list, is not seen
      const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      return hit !== null && (hit === el || el.contains(hit) || hit.contains(el));
    };
    const name = (el: Element) => {
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const cls = typeof el.className === 'string' ? el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : '';
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} "${t || el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''}"`;
    };
    // texts: an element with its own non-empty text node
    for (const el of host.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!own || !seen(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 14) out.push(`text ${fs}px ${name(el)}`);
    }
    // targets
    for (const el of host.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
      if (!seen(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 55.5) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)} ${name(el)}`);
    }
    // overlaps (R5-29): two different texts whose glyph boxes cross (Urdu labels running into values / buttons)
    const boxes: Array<{ el: Element; r: DOMRect; t: string }> = [];
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const t = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (t === '' || el === null || !seen(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width <= 1 || r.height <= 1) continue;
        const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2)));
        if (hit === null || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
        // clipped by its scrolling / ellipsis boxes (a cut text draws nothing past them)
        let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
        for (let e: Element | null = el; e !== null && e !== document.body; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const c = e.getBoundingClientRect();
          left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
        }
        if (right - left <= 1 || bottom - top <= 1) continue;
        // the text's core band (a Nastaliq line box is far taller than its letters: a label over its value is no collision)
        const pad = (bottom - top) * 0.3;
        boxes.push({ el, r: new DOMRect(left, top + pad, right - left, bottom - top - 2 * pad), t: t.slice(0, 24) });
      }
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 1) out.push(`overlap "${a.t}" × "${b.t}"`);
      }
    return [...new Set(out)];
  }, root);
}

/** a pay-later token; its number from the hub's answer (the "sent" card may still show the last one) */
async function payLater(page: Page, lang: Lang, item: string): Promise<string> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const body = (await (await sent).json()) as { data?: { result?: { token?: number } } };
  const token = body.data?.result?.token;
  return token === undefined ? sentToken(page) : String(token);
}

async function toDesk(page: Page) {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}
const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(token)}$`) }) });

for (const lang of LANGS) {
  test(`[05 v1.0.55 GUARD R5-30, R5-29] size audit — the desk (1456 and 1920, bill + cash panel): no text < 14 px, no target < 56 px (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      const token = await payLater(page, lang, run.items.main.name);
      await toDesk(page);
      await deskRow(page, token).click();
      await page.waitForTimeout(700);
      const bad: string[] = [];
      for (const size of DESK_SIZES) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        bad.push(...(await audit(page)).map((x) => `${size.width} bill · ${x}`));
        await page.keyboard.press('/');
        await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
        bad.push(...(await audit(page)).map((x) => `${size.width} cash · ${x}`));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
      // the done screen (R5-29: its labels collided with their values in Urdu) at both sizes
      await page.keyboard.press('/');
      await page.locator('.tk-notes button').first().click();
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('Escape'); // stay on the done screen
      for (const size of DESK_SIZES) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        bad.push(...(await audit(page)).map((x) => `${size.width} done · ${x}`));
      }
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, cash);
    }
  });

  test(`[05 v1.0.55 GUARD R5-30, R5-29, R5-13] size audit — the manager's phone at 390 × 844 (approve, to verify, day close, trail, Today so far) (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'one run: the phone viewport is set here');
    const phone = await screen(browser, PHONE);
    try {
      const page = phone.page;
      await managerPhone(page, lang);
      const bad: string[] = [];
      for (const path of ['/approve', '/to-verify', '/day-close', '/trail', '/reports']) {
        await page.evaluate((p) => (window.location.hash = `#${p}`), path);
        await page.waitForTimeout(1_200);
        bad.push(...(await audit(page)).map((x) => `${path} · ${x}`));
      }
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, phone);
    }
  });

  test(`[05 v1.0.55 GUARD R5-30, R5-29] size audit — the waiter tablet at 1280 × 800 (tables, an order with the menu search) (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'tablet-landscape', 'the tablet');
    const tab = await screen(browser, info.project.use.viewport!);
    try {
      const page = tab.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Ali');
      await page.waitForTimeout(1_000);
      const bad: string[] = (await audit(page)).map((x) => `home · ${x}`);
      await takeawayTab(page);
      await page.waitForTimeout(800);
      bad.push(...(await audit(page)).map((x) => `order · ${x}`));
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, tab);
    }
  });
}

test('[05 v1.0.55 GUARD R5-11, R5-13, QA4-11] layout — a live request and a toast never cover the pay panel; a phone list is never covered; the rail never moves while a request comes and goes', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 300_000);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk + a phone');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await screen(browser, info.project.use.viewport!);
  const phone = await screen(browser, PHONE);
  const api = await apiSession(request, 'S_OWNER');
  try {
    const page = cash.page;
    await rushOff(page);
    await signInOn(page, deviceFor(info), lang, 'Owner');
    await shiftOpen(page, lang);
    const token = await payLater(page, lang, run.items.main.name);
    const cashToken = await payLater(page, lang, run.items.main.name);
    await toDesk(page);
    // cash in the drawer first (the shift opened with Rs 0): the drop below is within it
    await deskRow(page, cashToken).click();
    await page.waitForTimeout(700);
    await page.keyboard.press('/');
    await page.locator('.tk-notes button').first().click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await deskRow(page, token).click();
    await page.waitForTimeout(700);
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();

    // the rail's rows and takings before any request
    const boxes = async () => page.locator('.dk-list .dk-row, .dk-take, .dk-dock').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(','); }));
    const before = await boxes();

    // a request from this desk (Cash to safe) comes …
    await page.locator('[data-tool="drop"]').click();
    await page.locator('.tk-sheet .dk-in input').nth(0).fill('50');
    await page.locator('.tk-sheet .dk-in input').nth(1).fill('B-1');
    const raised = page.waitForResponse((r) => r.url().endsWith('/commands/record-petty-cash'));
    await page.locator('.tk-sheet__f .tk-btn--primary').click();
    const rr = await raised;
    expect(rr.status(), await rr.text()).toBe(200);
    await page.locator('.tk-sheet__f .tk-btn').first().click(); // close the sheet; the request waits
    await expect(page.locator('[data-mine] .dk-mine__r')).toHaveCount(1, { timeout: 10_000 });
    expect(await boxes()).toEqual(before);

    // … a manager's request lands (another device's discount) — nothing floats over the pay panel
    const pay = await page.locator('.dk-pay').boundingBox();
    const floaters = await page.locator('.abn, .abns, .tk-toast, [data-strip-sheet]').evaluateAll((els) =>
      els.filter((e) => { const cs = getComputedStyle(e); return cs.position === 'fixed' || cs.position === 'absolute'; }).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }),
    );
    for (const f of floaters) {
      const overlap = pay !== null && f.x < pay.x + pay.width && f.x + f.w > pay.x && f.y < pay.y + pay.height && f.y + f.h > pay.y;
      expect(overlap, `a card at ${JSON.stringify(f)} covers the pay panel`).toBe(false);
    }

    // … and goes (Take back): the rail still has every row where it was
    await page.locator('[data-mine] .dk-mine__r .tk-btn').first().click();
    await expect(page.locator('[data-mine] .dk-mine__r')).toHaveCount(0, { timeout: 10_000 });
    expect(await boxes()).toEqual(before);

    // the phone: no floating card over its lists (day close, trail, approve) while requests are open
    await managerPhone(phone.page, lang);
    const ask = await api.command('RecordPettyCash', { kind: 'drop', amount_minor: 1_000, bag_no: 'B-2' });
    expect([200, 409]).toContain(ask.status);
    for (const path of ['/day-close', '/trail', '/approve', '/to-verify']) {
      await phone.page.evaluate((p) => (window.location.hash = `#${p}`), path);
      await phone.page.waitForTimeout(1_200);
      const covers = await phone.page.locator('.abn, .abns, .tk-toast').evaluateAll((els) => els.filter((e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return (cs.position === 'fixed' || cs.position === 'absolute') && r.width > 0 && r.height > 0; }).length);
      expect(covers, `${path}: floating cards`).toBe(0);
    }
  } finally {
    await api.close();
    await closeAll(info, lang, cash, phone);
  }
});
