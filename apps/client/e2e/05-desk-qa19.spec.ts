import { expect, test, type Browser, type Page, type Route, type TestInfo } from '@playwright/test';
import { closeAll, hub, LANGS, pairAs, t1RunsHere, type Lang } from './t1-support';
import { untilSignInLanded } from './helpers/dine-ui';

// ⚠️ 05 v1.0.80 QA19-2 BLOCKER: the manager's phone — Close the day and Closed days › DR — scroll to their end by TOUCH
// (and by the wheel), never by a focus jump. The shell is a fixed 100dvh box with overflow hidden ("only the list regions
// scroll"); the Manager tools page had no scrolling region of its own, so the CLOSE box, its button and the report's
// Shifts / Wallets to verify sat below the fold with nothing to scroll. Checked at the phone (390 × 844) and at QA19's
// window (1568 × 711), with the day close all green and two card rows + the wallet row showing (the hub's reads are
// shaped here: the shared e2e hub's day is never closed or settled by this file).

const SIZES = [
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'qa19-window', width: 1568, height: 711, touch: false },
] as const;

const RS = 100;
/** a fallback time (the X always carries its own `issued_at`) */
const NOON = Date.UTC(2026, 11, 10, 7);
const STAFF = { 'S-SANA': 'Sana', 'S-ALI': 'Ali', 'S-IMRAN': 'Imran' };

/** the X report as a long day: two card methods, three wallets, eight shifts, petty cash, one wallet still to verify */
function longDay(report: Record<string, unknown>): Record<string, unknown> {
  const pay = (mode_name: string, rs: number) => ({ mode_name, in_minor: rs * RS, out_minor: 0, change_minor: 0 });
  const shift = (staff_id: string, opened_at: number) => ({ staff_id, opened_at, closed_at: opened_at + 3_600_000, float_minor: 5_000 * RS, expected_minor: 9_468 * RS, counted_minor: 9_468 * RS, variance_minor: 0, signoff_state: null, skipped: false, not_received_minor: 0 });
  const at = Number(report['issued_at'] ?? NOON) - 4 * 3_600_000;
  return {
    ...report,
    open_bills: [],
    pending_signoffs: [],
    payments_by_mode: [pay('Cash', 13_566), pay('Card · HBL', 7_485), pay('Card · Meezan', 4_818), pay('Easypaisa', 397), pay('JazzCash', 1_290), pay('Raast', 754)],
    takings_by_taker: [{ staff_id: 'S-SANA', amount_minor: 12_762 * RS }, { staff_id: 'S-ALI', amount_minor: 15_548 * RS }],
    shifts: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => shift(i % 2 === 0 ? 'S-SANA' : 'S-ALI', at + i * 1_800_000)),
    unverified: { count: 1, amount_minor: 1_290 * RS, entries: [{ payment_id: 'P-QA19', mode_name: 'JazzCash', taken_by_staff_id: 'S-ALI', amount_minor: 1_290 * RS }] },
  };
}

/** the hub's day-close reads, shaped: every row green, both card totals saved, one wallet to verify, one closed day */
async function shapeReads(page: Page): Promise<void> {
  let x: Record<string, unknown> | null = null;
  await page.route('**/queries/x-report', async (route: Route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: Record<string, unknown> };
    const report = longDay(body.data['report'] as Record<string, unknown>);
    x = report;
    const data = { ...body.data, report, staff_names: { ...(body.data['staff_names'] as object), ...STAFF }, waiting: [], open_shifts: [], unbilled_orders: [], held_orders: [] };
    delete (data as Record<string, unknown>)['kitchen_open'];
    await route.fulfill({ response: res, json: { ...body, data } });
  });
  await page.route('**/queries/open-bills*', (route) => route.fulfill({ json: { data: { bills: [], as_of_seq: 1 } } }));
  await page.route('**/queries/card-settlement*', (route) =>
    route.fulfill({
      json: {
        data: [
          { mode_id: 'card', name: 'Card · HBL', pos_total_minor: 7_485 * RS, typed_total_minor: 7_485 * RS, difference_minor: 0, flagged: false },
          { mode_id: 'card_meezan', name: 'Card · Meezan', pos_total_minor: 4_818 * RS, typed_total_minor: 4_818 * RS, difference_minor: 0, flagged: false },
        ],
      },
    }),
  );
  await page.route('**/queries/z-reports*', async (route) => {
    const report = { ...(x ?? longDay({ issued_at: NOON })), kind: 'z', z_no: 1 };
    const z = { business_date: String(report['business_date'] ?? '2026-12-10'), z_no: 1, report, staff_names: STAFF, print: null, closed_by_name: 'Imran' };
    await route.fulfill({ json: { data: { reports: [z] }, meta: { next_cursor: null } } });
  });
}

/** a fresh phone / window context: the phone one with touch, as a phone is */
async function device(browser: Browser, size: (typeof SIZES)[number]) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, hasTouch: size.touch, isMobile: size.touch });
  return { context, page: await context.newPage() };
}

/** the Manager's own phone, signed in (t1-support's managerPhone; at a wide window the name is tapped first) */
async function managerSignIn(page: Page, lang: Lang): Promise<void> {
  const d = hub().devicesT1['managerPhone']!;
  await pairAs(page, { ...d, device_type: 'phone' }, lang);
  const pad = page.locator('.pin__keys');
  await expect(async () => {
    if (!(await pad.isVisible())) await page.locator('.who__t, [class*="who"] button, button').filter({ hasText: /Manager|مینیجر/ }).first().click({ timeout: 1_000 });
    await expect(pad).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  const landed = untilSignInLanded(page); // a hash set before the sign-in's own landing is undone by it
  for (const digit of '0123') await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
  await pad.locator('.btn--primary').click();
  await expect(pad).toHaveCount(0);
  await landed;
}

/** a scroll by touch: a finger drag (CDP touch events; headless Chromium ignores a synthesized scroll gesture) */
async function touchScroll(page: Page, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize()!;
  const x = Math.round(vp.width / 2);
  const y0 = Math.round(dy > 0 ? vp.height * 0.85 : vp.height * 0.25);
  const step = Math.round(Math.min(Math.abs(dy), vp.height * 0.5) / 10) * Math.sign(dy);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - i * step }] });
  // the finger rests before it lifts: no fling, the page moves by the drag
  await page.waitForTimeout(250);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - 10 * step }] });
  await page.waitForTimeout(250);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  await cdp.detach();
}

/** the report's scrolling region is at its end (nothing left below the fold) */
async function atEnd(page: Page, from = '[data-day-report-no="1"]'): Promise<boolean> {
  return page.evaluate((sel) => {
    // the nearest region that scrolls (overflow auto / scroll) above the report, else the page
    let m: Element | null = document.querySelector(sel)?.parentElement ?? null;
    while (m !== null && !/auto|scroll/.test(getComputedStyle(m).overflowY)) m = m.parentElement;
    m ??= document.querySelector('.dk-mgr > .dk-page');
    return m !== null && m.scrollTop + m.clientHeight >= m.scrollHeight - 1;
  }, from);
}

/** the route, once the shell has taken its first route (a hash set before it is overridden) */
async function go(page: Page, hash: string): Promise<void> {
  await expect(async () => {
    await page.evaluate((h) => (window.location.hash = h), hash);
    await expect(page.locator('.dk-mgr')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

/** wholly inside the viewport and on top at its centre (nothing over it) */
async function reachable(page: Page, what: string | { sel: string; title: string }): Promise<string> {
  return page.evaluate((w) => {
    const el = typeof w === 'string' ? document.querySelector(w) : ([...document.querySelectorAll(w.sel)].filter((e) => (e.querySelector('h3')?.textContent ?? '').includes(w.title)).pop() ?? null);
    if (el === null) return 'missing';
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight + 0.5 || r.left < 0 || r.right > window.innerWidth + 0.5) return `outside ${Math.round(r.top)}–${Math.round(r.bottom)} of ${window.innerHeight}`;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === el || el.contains(hit)) ? 'ok' : `covered by ${hit?.className ?? 'nothing'}`;
  }, what);
}

for (const lang of LANGS)
  for (const size of SIZES) {
    test(`[05 v1.0.80 QA19-2] Close the day and Closed days › DR scroll to their end by touch and wheel at ${size.width} × ${size.height} (${lang})`, async ({ browser }, info: TestInfo) => {
      t1RunsHere(info, 120_000);
      test.skip(info.project.name !== 'kiosk', 'one run: the viewports are set here');
      const d = await device(browser, size);
      try {
        const page = d.page;
        await shapeReads(page);
        await managerSignIn(page, lang);
        // Close the day: two card rows + the wallet row, every row green → the CLOSE zone below the fold
        await go(page, '#/day-close');
        await expect(page.locator('[data-card-method]')).toHaveCount(2, { timeout: 15_000 });
        await expect(page.locator('[data-check-row="verify"], [data-verify-today]').first()).toBeAttached();
        await expect(page.locator('#dk-close-word')).toBeAttached({ timeout: 15_000 });
        const head = '.dk-mgr .dk-h h1';
        expect.soft(await reachable(page, head), 'the page opens at its top').toBe('ok');
        // the finger drags the page up: the CLOSE box and its button come into reach (no Tab, no focus jump)
        for (let i = 0; i < 6 && (await reachable(page, '.dk-zone .tk-btn--danger')) !== 'ok'; i++) await touchScroll(page, 600);
        expect.soft(await reachable(page, '#dk-close-word'), 'QA19-2: the CLOSE box by touch scroll').toBe('ok');
        expect.soft(await reachable(page, '.dk-zone .tk-btn--danger'), 'QA19-2: the Close button by touch scroll').toBe('ok');
        // and back to the top by touch (the header never stuck off screen)
        for (let i = 0; i < 6 && (await reachable(page, head)) !== 'ok'; i++) await touchScroll(page, -600);
        expect.soft(await reachable(page, head), 'QA19-2: back to the header by touch').toBe('ok');
        // the wheel too (a kiosk / laptop)
        await page.mouse.move(size.width / 2, size.height * 0.6);
        for (let i = 0; i < 6 && (await reachable(page, '.dk-zone .tk-btn--danger')) !== 'ok'; i++) {
          await page.mouse.wheel(0, 600);
          await page.waitForTimeout(150);
        }
        expect.soft(await reachable(page, '.dk-zone .tk-btn--danger'), 'QA19-2: the Close button by the wheel').toBe('ok');

        // Closed days › DR-0001: the report's last cards (Shifts, Wallets to verify) by touch scroll
        await go(page, '#/days');
        const report = page.locator('[data-day-report-no="1"]');
        await expect(report).toBeVisible({ timeout: 15_000 });
        await expect(report).toContainText(lang === 'ur' ? /تصدیق باقی والٹ[\s\S]*جاز کیش/ : /Wallets to verify[\s\S]*JazzCash/);
        // the report's last card (Wallets to verify, QA18-9) comes into reach, and the page scrolls to its very end
        const last = { sel: '[data-day-report-no="1"] section.b5-rc', title: lang === 'ur' ? 'تصدیق باقی والٹ' : 'Wallets to verify' };
        await expect(page.locator(last.sel).filter({ hasText: last.title })).toHaveCount(1);
        expect(await atEnd(page), 'the DR is longer than the screen (else this proves nothing)').toBe(false);
        for (let i = 0; i < 12 && (await reachable(page, last)) !== 'ok'; i++) await touchScroll(page, 400);
        expect.soft(await reachable(page, last), "QA19-2: the DR's Wallets to verify by touch scroll").toBe('ok');
        for (let i = 0; i < 12 && !(await atEnd(page)); i++) await touchScroll(page, 400);
        expect.soft(await atEnd(page), 'QA19-2: the DR scrolls to its end by touch').toBe(true);
      } finally {
        await closeAll(info, lang, d);
      }
    });
  }

/** what cannot be read under `root`: two texts on each other, a text past the screen or cut by its box, a word broken inside */
const unreadable = (page: Page, root: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const out: string[] = [];
    const boxes: { el: Element; r: DOMRect; t: string }[] = [];
    for (const host of document.querySelectorAll(sel)) {
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n !== null; n = walker.nextNode() as Text | null) {
        const el = n.parentElement!;
        if (n.data.trim() === '' || el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 2) continue;
          if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`outside: ${n.data}`);
          for (let e: Element | null = el; e !== null && host.contains(e); e = e.parentElement) {
            const c = e.getBoundingClientRect();
            if (getComputedStyle(e).overflowX !== 'visible' && (r.left < c.left - 1 || r.right > c.right + 1)) out.push(`cut: ${n.data}`);
          }
          const pad = r.height * 0.3; // the letters' core: a Nastaliq line box is far taller
          boxes.push({ el, r: new DOMRect(r.left, r.top + pad, r.width, r.height - 2 * pad), t: n.data.slice(0, 24) });
        }
        for (const m of n.data.matchAll(/\p{L}{3,}/gu)) {
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          if (new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(`broken: ${m[0]}`);
        }
      }
    }
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.push(`on each other: ${a.t} × ${b.t}`);
    }));
    return [...new Set(out)];
  }, root);

// QA P9-22 (08e): "Closed days" with its report, the Activity log and the tools' cards on a phone: one column, names and
// amounts whole; the table of the days scrolls inside its own box, the page never sideways.
for (const lang of LANGS)
  test(`[QA P9-22] the closed day's report and the Activity log can be read at 390 (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info, 120_000);
    test.skip(info.project.name !== 'kiosk', 'one run: the viewport is set here');
    const d = await device(browser, SIZES[0]);
    try {
      const page = d.page;
      const LONG = 'Muhammad Abdurrahman Siddiqui';
      await shapeReads(page);
      const row = (seq: number, more: object) => ({
        seq, event_id: `01JDQ0000000000000000EV${seq}`, recorded_at: NOON, action: 'item_voided', actor_staff_id: 'S-ALI', approver_staff_id: 'S-IMRAN', method: 'in_person', device_id: 'D-T3', subject_type: 'order', subject_id: 'O1', order_id: 'O1',
        table_code: 'T12', table_id: 'TB12', reason: 'customer_changed_mind', outcome: 'moved', amount_minor: 1_234_567 * RS, detail_json: '{"units":1}', actor_name: LONG, approver_name: 'Imran', table_name: 'T12', ...more,
      });
      const plain = { action: 'day_opened', approver_staff_id: null, approver_name: null, method: null, reason: null, outcome: null, amount_minor: null, order_id: null, table_code: null, table_id: null, table_name: null, subject_type: 'business_day', detail_json: '{}' };
      await page.route('**/queries/audit-log*', (route) => route.fulfill({ json: { data: { entries: [row(12, {}), row(11, plain)] }, meta: { next_cursor: null } } }));
      await managerSignIn(page, lang);
      const read = page.waitForResponse(/queries\/x-report/);
      await go(page, '#/day-close');
      const REPORT = ((await (await read).json()) as { data: { report: Record<string, unknown> } }).data.report;
      await page.route('**/queries/z-reports*', (route) => {
        const report = longDay({ ...REPORT, kind: 'z', z_no: 1 });
        const shifts = (report['shifts'] as Record<string, unknown>[]).map((s) => ({ ...s, not_received_minor: 1_290 * RS }));
        const z = { business_date: '2026-12-10', z_no: 1, report: { ...report, shifts, net_after_credits_minor: 1_234_567 * RS, sales: { ...(report['sales'] as object), gross_minor: 1_234_567 * RS, total_minor: 1_234_567 * RS } }, staff_names: { ...STAFF, 'S-ALI': LONG }, print: null, closed_by_name: LONG };
        return route.fulfill({ json: { data: { reports: [z] }, meta: { next_cursor: null } } });
      });
      const sideways = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, ...[...document.querySelectorAll('.dk-page, .dk-u3-scroll, .au, .au__body')].map((x) => x.scrollWidth - x.clientWidth)));

      await go(page, '#/days');
      await expect(page.locator('[data-day-report-no="1"]')).toBeVisible({ timeout: 15_000 });
      expect.soft(await unreadable(page, '[data-day-report]'), 'the report of the day').toEqual([]);
      expect.soft(await sideways(), 'Closed days: the page does not go sideways').toBeLessThanOrEqual(1);
      expect.soft(await page.locator('.dk-tbl').evaluate((x) => x.scrollWidth > x.clientWidth && /auto|scroll/.test(getComputedStyle(x).overflowX)), 'its table scrolls in its own box').toBe(true);
      await page.screenshot({ path: info.outputPath(`days-${lang}.png`) });
      await page.locator('.b5-rep-grid').scrollIntoViewIfNeeded();
      await page.locator('.b5-rc').nth(1).evaluate((x) => x.scrollIntoView());
      await page.screenshot({ path: info.outputPath(`report-${lang}.png`) });

      await page.evaluate(() => (window.location.hash = '#/audit'));
      await expect(page.locator('.au .aur:not(.th)')).toHaveCount(2, { timeout: 15_000 });
      expect.soft(await unreadable(page, '.au__body'), 'the Activity log').toEqual([]);
      expect.soft(await sideways(), 'the log does not go sideways').toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath(`audit-${lang}.png`) });

      await go(page, '#/manager');
      await expect(page.locator('.dk-tool').first()).toBeVisible();
      expect.soft(await unreadable(page, '.dk-tool'), 'the cards of the tools').toEqual([]);
      await page.screenshot({ path: info.outputPath(`tools-${lang}.png`) });
    } finally {
      await closeAll(info, lang, d);
    }
  });

// ⚠️ 12r QA R-68: Close the day on a phone — the card slip's box, Save and "Short Rs n" were past the screen's right edge
for (const lang of LANGS)
  test(`[12r QA R-68] Close the day: a card's box, Save, its state and the note are on the screen at 390, 360 and 800 (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info, 120_000);
    test.skip(info.project.name !== 'kiosk', 'one run: the viewports are set here');
    const d = await device(browser, SIZES[0]);
    try {
      const page = d.page;
      await shapeReads(page);
      await page.route('**/queries/card-settlement*', (route) =>
        route.fulfill({
          json: {
            data: [
              { mode_id: 'card', name: 'Card · HBL', pos_total_minor: 107_485 * RS, typed_total_minor: null, difference_minor: null, flagged: false },
              { mode_id: 'card_meezan', name: 'Card · Meezan', pos_total_minor: 4_818 * RS, typed_total_minor: null, difference_minor: null, flagged: false, pos_sales_minor: 6_118 * RS, pos_refunds_minor: 1_300 * RS, typed_sales_minor: null, typed_refunds_minor: null },
            ],
          },
        }),
      );
      await managerSignIn(page, lang);
      await go(page, '#/day-close');
      const row = (id: string) => page.locator(`[data-card-method="${id}"]`);
      await expect(row('card_meezan')).toBeVisible({ timeout: 15_000 });
      for (const [width, height] of [[390, 844], [360, 640], [800, 1280]] as const) {
        await page.setViewportSize({ width, height });
        for (const id of ['card', 'card_meezan']) {
          const boxes = row(id).locator('.dk-u3-cardin input');
          const save = row(id).locator('[data-card-save]');
          for (const b of await boxes.all()) await b.fill('');
          const before = (await save.boundingBox())!;
          const top = (await row(id).boundingBox())!.y;
          await boxes.first().fill('100');
          await expect(row(id).locator('.tk-chip--danger').first()).toBeVisible();
          const after = (await save.boundingBox())!;
          if (id === 'card') expect([after.x, after.y - (await row(id).boundingBox())!.y], `${width}: Save stays (QA25-11)`).toEqual([before.x, before.y - top]);
          for (const b of await boxes.all()) await b.fill('100');
          const out = await row(id).evaluate((el) =>
            [...el.querySelectorAll<HTMLElement>('*')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > window.innerWidth + 0.5); }).map((x) => `${x.tagName}.${x.className} ${x.textContent?.slice(0, 30)}`),
          );
          expect(out, `${width} ${id}`).toEqual([]);
          expect((await save.boundingBox())!.height, `${width} ${id} Save`).toBeGreaterThanOrEqual(48);
        }
        await row('card').scrollIntoViewIfNeeded();
        await info.attach(`r68-${width}-${lang}`, { body: await page.screenshot(process.env['R60_PIC'] ? { path: `${process.env['R60_PIC']}/r68-${width}-${lang}.png` } : {}), contentType: 'image/png' });
      }
    } finally {
      await closeAll(info, lang, d);
    }
  });

// QA P9-29 (08e): "My shift" on a phone: a long name and its amount, and a method whose cash is not counted yet, never lie on each other.
for (const lang of LANGS)
  test(`[QA P9-29] My shift can be read at 390 (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'one run: the viewport is set here');
    const d = await device(browser, SIZES[0]);
    try {
      const page = d.page;
      const mode = (mode_id: string, mode_name: string, in_minor: number | null) => ({
        mode_id, mode_name, payment_class: mode_id === 'cash' ? 'cash' : 'digital', in_minor, out_minor: in_minor === null ? null : 0, change_minor: in_minor === null ? null : 0, payments_count: 2,
        by: [{ taken_by_name: 'Sana', in_minor, payments_count: 1 }, { taken_by_name: 'Imran', in_minor, payments_count: 1 }],
      });
      const petty = (entry_id: string, more: object) => ({ entry_id, kind: 'out', amount_minor: 125_050, category_name: 'Supplies', paid_to: null, advance_staff_name: null, settled: false, ...more });
      const view = {
        shift_id: 'SH1', staff_name: 'Sana', state: 'open', is_drawer: true, opened_at: NOON, float_minor: 5_000 * RS,
        takings: [mode('card', 'Card · Meezan', 1_234_567 * RS), mode('jazz', 'JazzCash', 2_150 * RS), mode('cash', 'Cash', null)],
        petty: [
          petty('P1', { category_name: null, supplier: { supplier_id: 'SU1', name: 'Gulab Sweets', undoes_entry_id: null, undone: false } }),
          petty('P2', { amount_minor: 1_234_567 * RS, paid_to: 'Muhammad Abdurrahman Siddiqui' }),
          petty('P3', { kind: 'advance', category_name: 'Staff advance', advance_staff_name: 'Abdurrahman' }),
        ],
        open_advances_minor: 125_050, handovers: [], counted_minor: null, expected_minor: null, variance_minor: null, cash_to_safe: { count: 0, amount_minor: 0, entries: [] }, drawer_held_by: null,
        limits: { petty_cash_limit_minor: 5_000 * RS, advance_daily_cap_minor: 5_000 * RS, drawer_drop_limit_minor: 100_000 * RS }, drop_prompt: false,
      };
      await page.route(/queries\/shift(\?|$)/, (route) => route.fulfill({ json: { data: view } }));
      await managerSignIn(page, lang);
      await page.evaluate(() => (window.location.hash = '#/shift'));
      await expect(page.locator('.b5-tk')).toHaveCount(5, { timeout: 15_000 });
      await expect(page.locator('.b5-adv')).toHaveCount(1);
      expect.soft(await unreadable(page, '.b5-tk, .b5-adv'), 'the rows of the shift').toEqual([]);
      await page.locator('.b5-adv').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`shift-${lang}.png`) });
      // QA P9-35: its "Petty cash" form is as wide as the screen, on the phone and on a tablet held upright
      await page.locator('button').filter({ hasText: /^(Petty cash|پیٹی کیش)$/ }).click();
      for (const size of [SIZES[0], { width: 800, height: 1280 }]) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await expect(page.locator('.scrim--sheet .b5-dlg')).toBeVisible();
        expect.soft(await page.locator('.b5-dlg').evaluate((x) => [x.getBoundingClientRect().left, x.getBoundingClientRect().right]), `the form at ${size.width}`).toEqual([0, size.width]);
        expect.soft(await unreadable(page, '.b5-dlg'), `the form at ${size.width}`).toEqual([]);
        expect.soft(await page.locator('.b5-dlg .b5-chip').evaluateAll((all) => all.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent)), `words past their button at ${size.width}`).toEqual([]);
        await page.screenshot({ path: info.outputPath(`petty-${size.width}-${lang}.png`) });
        await page.locator('.b5-dlg textarea').scrollIntoViewIfNeeded();
        expect.soft(await page.locator('.b5-dlg').evaluate((x) => x.querySelector('textarea')!.getBoundingClientRect().bottom <= x.querySelector('.acts')!.getBoundingClientRect().top), `the note stands clear of the buttons at ${size.width}`).toBe(true);
      }
    } finally {
      await closeAll(info, lang, d);
    }
  });
