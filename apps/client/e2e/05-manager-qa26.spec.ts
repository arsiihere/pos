import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { alertsTick } from '../../hub/src/alerts/tick';
import { bootGoldenHub, itemId, PEOPLE, tableId, type GoldenHub } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { answerDialog, dineIn, imranPhone, openCard, Person, PHONE, WIDE } from './05-manager-qa24-shared';

// ⚠️ QA26 manager lane (docs/reviews/00-qa26.md; 01d / 05 QA26-3, -5, -9), on one fresh golden hub; Imran on his own
// phone, Sana at the counter, in real browsers:
// - QA26-3: a request card that arrives on (and leaves) the phone's Manager tools pages and the floor moves nothing on
//   the page (390 and 1568): every control keeps its box, and the top bar and the alert band keep theirs.
// - QA26-5: Owais's comp and Sana's own cash drop, escalated, reach only Imran (who may answer): Sana's counter gets
//   neither card nor an Open, and her "Your requests waiting" reads "waiting for Imran"; the sheet says "Asked by Owais".
// - QA26-9: a return of one share of an equal split: Imran's Approve / Reject dialog reads "½ of 1 × Chicken Karahi — Half".
// Fail first: each test fails on dfc07568 at its QA26 assertion.
// Add a step: a new test at the end, on its own table (QA26-3 seats T1–T14; QA26-5 Family 1; QA26-9 Family 2; P9-61 a hub of its own).

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.use({ actionTimeout: 15_000 });

let g: GoldenHub;
let owais: Person;
let sana: Person;
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootGoldenHub();
  owais = await new Person(g, 'owais', g.tablet).signIn(request);
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(async ({ request }) => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own golden hub; the viewports are set per test');
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await new Person(g, 'imran', g.imranPhone).signIn(request);
});

/** Owais seats `table` with a Paye; `ask()` asks a free item on it (a request Imran answers): its alert */
async function seated(request: APIRequestContext, table: string): Promise<{ ask: () => Promise<string> }> {
  const t = await dineIn(g, request, owais, table, [['Paye', 1]]);
  return { ask: async () => (await owais.ok<{ alert_id: string }>(request, 'CompLine', { order_item_id: `${t.order_id}-L0`, units: 1, reason_code: 'quality' })).alert_id };
}

/** Sana takes `n` takeaways by Easypaisa (a static QR: rows on To verify) */
let taken = 0;
async function qrPayments(request: APIRequestContext, n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    const order_id = `QA26-V-${process.pid}-${++taken}`;
    await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Chai'), quantity: 1 + i }] });
    const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
    const due = bill.totals_by_mode.find((m) => m.mode_id === 'easypaisa')!.total_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'easypaisa', direction: 'in', amount_minor: due, expected_due_minor: due, reference: `QA26V${taken}` });
  }
}

type Boxes = Record<string, string>;
/** every control of the page (outside the alert cards, the top bar and the tabs) and where it is, by a stable key */
async function controls(page: Page): Promise<Boxes> {
  return page.evaluate(() => {
    const out: Record<string, string> = {};
    const seen = new Map<string, number>();
    for (const el of document.querySelectorAll<HTMLElement>('.pu.staff button, .pu.staff a, .pu.staff input, .pu.staff [role="button"], .pu.staff tr')) {
      // the alert layer itself, the top bar, the tabs and the Me menu are no page content
      if (el.closest('.ph-band, .abns, .dlg, .toast, .tokc, .ph-top, header.top, .ph-tabs, nav, [role="menu"]') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const base = `${el.tagName}:${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      out[`${base}#${n}`] = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`;
    }
    // the top bar and the band themselves never move or change size either
    for (const sel of ['.ph-top', 'header.top', '.ph-band']) {
      const el = document.querySelector(sel);
      if (el === null) continue;
      const r = el.getBoundingClientRect();
      out[`frame:${sel}`] = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`;
    }
    return out;
  });
}

/** nothing of `before` moved (a control that went away is no move: the page's own data may change) */
function unmoved(before: Boxes, after: Boxes, what: string): void {
  const moved = Object.entries(before)
    .filter(([k, v]) => after[k] !== undefined && after[k] !== v)
    .map(([k, v]) => `${k}: ${v} → ${after[k]}`);
  expect(moved, `${what}: nothing on the page moves`).toEqual([]);
  expect(Object.keys(before).length, `${what}: the page has controls to check`).toBeGreaterThan(0);
}

const PAGES = ['#/to-verify', '#/manager', '#/trail', '#/reports', '#/day-close', '#/days', '#/tables'] as const;

test('[01d QA26-3] the phone (390, 1568): a request card that arrives on (and leaves) To verify, every Manager tools page and the floor moves nothing on the page', async ({ browser, request }) => {
  await qrPayments(request, 3);
  let n = 0;
  for (const vp of [PHONE, WIDE]) {
    const phone = await imranPhone(browser, g, vp);
    try {
      for (const hash of PAGES) {
        // the table is seated first: only the request arrives while the page is measured (its own figures stay)
        const table = await seated(request, `T${++n}`);
        await phone.page.evaluate((h) => (window.location.hash = h), hash);
        await expect.poll(async () => Object.keys(await controls(phone.page)).length, { timeout: 15_000 }).toBeGreaterThan(0);
        await phone.page.waitForTimeout(1_500); // the page's own reads land
        const before = await controls(phone.page);
        const what = `QA26-3 ${vp.width} ${hash}`;
        const id = await table.ask();
        const card = phone.page.locator(`.abns .abn[data-alert="${id}"]`);
        await expect(card, `${what}: the card arrives`).toBeVisible({ timeout: 20_000 });
        await phone.page.waitForTimeout(300);
        unmoved(before, await controls(phone.page), `${what}: card in`);
        // taken back by its asker → it leaves; nothing moves back either (Open would take the phone to the table)
        await owais.ok(request, 'WithdrawRequest', { alert_id: id });
        await expect(card, `${what}: the card leaves`).toHaveCount(0, { timeout: 10_000 });
        await phone.page.waitForTimeout(300);
        unmoved(before, await controls(phone.page), `${what}: card out`);
      }
    } finally {
      await phone.context.close();
    }
  }
});

/** the hub's alerts tick, run as its tick loop would (the golden hub runs none): `ms` of hub time on, then every due step */
function hubTick(ms: number): void {
  const hub = g.hub;
  hub.clock.advance(ms);
  for (let i = 0; i < 5 && alertsTick.due(hub.deps.db, hub.deps.state.get(), hub.clock.branchNow()); i += 1) {
    hub.deps.writer.run((tx) => tx.append(alertsTick.intents(tx, hub.deps.state.get(), hub.clock.branchNow())));
  }
}
const stepOf = (id: string): number => (g.hub.deps.db.prepare('SELECT step FROM alerts WHERE alert_id = ?').get(id) as { step: number }).step;

test('[01d QA26-5] escalated requests reach only who may answer: Sana\'s counter shows no card or Open for Owais\'s comp nor her own cash drop, her own reads "waiting for Imran"; the sheet names the asker', async ({ browser, request }) => {
  const phone = await imranPhone(browser, g, PHONE);
  const counter = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 } });
  try {
    await ui.signInLanded(counter.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await counter.page.evaluate(() => (window.location.hash = '#/bills'));
    await expect(counter.page.locator('[data-mine]')).toBeVisible({ timeout: 15_000 });
    const comp = await (await seated(request, 'Family 1')).ask();
    // Sana's own cash drop, from her counter (the browser holds her session)
    const page = counter.page;
    await page.locator('[data-tool="drop"]').click();
    await page.locator('.tk-sheet .dk-in input').nth(0).fill('5000');
    await page.locator('.tk-sheet .dk-in input').nth(1).fill('BAG-26-02');
    const raised = page.waitForResponse((r) => r.url().endsWith('/commands/record-petty-cash'));
    await page.locator('.tk-sheet__f .tk-btn--primary').click();
    const rr = await raised;
    expect(rr.status(), await rr.text()).toBe(200);
    const drop = ((await rr.json()) as { data: { result: { pending: { alert_id: string } } } }).data.result.pending.alert_id;
    await page.locator('.tk-sheet__f .tk-btn').first().click(); // close the sheet; the request waits
    // unanswered: the reminder, then the escalation (QA: about 2 min later)
    for (let i = 0; i < 20 && (stepOf(comp) < 2 || stepOf(drop) < 2); i += 1) hubTick(30_000);
    expect([stepOf(comp), stepOf(drop)], 'both escalated').toEqual([2, 2]);

    // Imran (may answer both) has them
    await expect(phone.page.locator(`.abn[data-alert="${comp}"], .abn[data-alert="${drop}"]`).first(), 'QA26-5: the approver gets the card').toBeVisible({ timeout: 20_000 });

    // Sana's counter: her own drop waits "for Imran"; no card, strip row or Open for either request
    const mine = counter.page.locator('[data-mine] .dk-mine__r').first();
    await expect(mine.locator('[data-waiting-for]'), 'QA26-5: "waiting for Imran", not an Open').toContainText('waiting for Imran', { timeout: 15_000 });
    await counter.page.waitForTimeout(1_500);
    for (const id of [comp, drop]) await expect(counter.page.locator(`.abn[data-alert="${id}"]`), `QA26-5: no card for ${id} on the cashier's counter`).toHaveCount(0);
    await expect(counter.page.locator('[data-strip]'), 'QA26-5: no "request to answer" on the counter').not.toContainText(/request to answer|Comp|Cash to safe/i);
    await expect(counter.page.getByRole('button', { name: /^Open$/ }), 'QA26-5: no Open the cashier cannot use').toHaveCount(0);

    // the table sheet names who asked (never "Someone") and who it waits for
    await ui.openTable(phone.page, 'Family 1', 'GF_2');
    const card = phone.page.locator(`[data-approval="${comp}"]`);
    await expect(card, 'QA26-5: the sheet names the requester').toContainText('Asked by Owais', { timeout: 15_000 });
    await expect(card).not.toContainText('Someone');
    await expect(card).toContainText('waiting for Imran');
  } finally {
    await owais.ok(request, 'WithdrawRequest', { alert_id: (g.hub.deps.db.prepare(`SELECT alert_id FROM alerts WHERE state = 'open' AND kind = 'comp'`).pluck().get() as string | undefined) ?? '' }).catch(() => undefined);
    await counter.context.close();
    await phone.context.close();
  }
});

test('[05 QA26-9] the phone\'s return dialog for one share of an equal split reads "½ of 1 × Chicken Karahi — Half"', async ({ browser, request }) => {
  const { order_id, seating_id } = await dineIn(g, request, owais, 'Family 2', [['Chicken Karahi — Half', 1]]);
  const ref = { seating_id };
  await sana.ok(request, 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 });
  const invoices: string[] = [];
  for (const split_no of [1, 2]) {
    type View = { splits: Array<{ split_no: number; dues_by_mode: Array<{ mode_id: string; due_minor: number }>; totals: { as_paid: { total_minor: number } } }> };
    const v = await sana.query<View>(request, `bill?seating_id=${seating_id}`);
    const due = v.splits.find((x) => x.split_no === split_no)!.dues_by_mode.find((d) => d.mode_id === 'cash')!.due_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
    const v2 = await sana.query<View>(request, `bill?seating_id=${seating_id}`);
    invoices.push((await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor: v2.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor })).invoice_id);
  }
  const phone = await imranPhone(browser, g, PHONE);
  try {
    // one half back from receipt 1 (QA: QAC000002 on QAS000015)
    const asked = await sana.ok<{ pending: { alert_id: string } }>(request, 'ReturnFromInvoice', { invoice_id: invoices[0], lines: [{ order_item_id: `${order_id}-L0`, units: 1 }], reason_code: 'cold' });
    await openCard(phone.page, asked.pending.alert_id, 'QA26-9');
    const dialog = phone.page.locator('.dlg[role="dialog"]').filter({ has: phone.page.getByRole('button', { name: 'Reject' }) });
    await expect(dialog, 'QA26-9: the share, never the whole dish').toContainText('½ of 1 × Chicken Karahi — Half', { timeout: 10_000 });
    await expect(dialog).not.toContainText(/(^|[^f] )1 × Chicken Karahi — Half/);
    await answerDialog(phone.page, '½ of 1 × Chicken Karahi — Half', 'Approve', 'QA26-9');
  } finally {
    await phone.context.close();
  }
});

// ⚠️ 01d v1.3.41 QA26-3 (integration, with 05 QA26-7's Close the day side column): the band is part of the page layout,
// never over the scrolling content — nothing scrolls under it and its empty room never takes a control's place. On
// 56100224 the band sat above the page's own scrolling region: a control scrolled past the region's top lay under the
// band's box (QA19-2 kiosk ur: "the CLOSE box … covered by ph-band__empty"). Fails first on 56100224.
const MGR_PAGES = ['#/to-verify', '#/manager', '#/trail', '#/reports', '#/day-close', '#/days'] as const;
for (const lang of ['en', 'ur'] as const)
  test(`[01d QA26-3 integration] (${lang}) every Manager tools page at 390 × 844 and 1568 × 711, top to end: no control ever lies under the alert band or another part of the page; the page's last control is reachable at its end`, async ({ browser }) => {
    for (const vp of [PHONE, { width: 1568, height: 711 }]) {
      const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: vp, lang });
      await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, vp.width < 600);
      try {
        for (const hash of MGR_PAGES) {
          const what = `QA26-3 integ ${lang} ${vp.width} ${hash}`;
          await phone.page.evaluate((h) => (window.location.hash = h), hash);
          await expect(phone.page.locator('.ph-band'), `${what}: the band shows`).toHaveCount(1, { timeout: 15_000 });
          // the page's content: a Manager tools page, or To verify as cards on a phone (05 DU-25)
          await expect(phone.page.locator('.dk-mgr .dk-page, .dk-u4-phone .ph-b'), `${what}: the page`).toHaveCount(1, { timeout: 15_000 });
          await expect.poll(async () => Object.keys(await controls(phone.page)).length, { timeout: 15_000 }).toBeGreaterThan(0);
          await phone.page.waitForTimeout(1_500); // the page's own reads land
          const walk = await phone.page.evaluate(async () => {
            const band = document.querySelector('.ph-band')!;
            const main = document.querySelector('.dk-mgr .dk-page, .dk-u4-phone .ph-b')!;
            let sc: Element | null = main;
            while (sc !== null && !/auto|scroll/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
            const region = sc ?? document.scrollingElement!;
            const under: string[] = [];
            const covered: string[] = [];
            const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
            for (let top = 0; ; top += 60) {
              region.scrollTop = top;
              await frame();
              const b = band.getBoundingClientRect();
              for (const el of main.querySelectorAll<HTMLElement>('button, a, input, [role="button"]')) {
                const r = el.getBoundingClientRect();
                if (r.width === 0 || r.height === 0 || band.contains(el)) continue;
                const name = `${(el.textContent ?? el.tagName).trim().replace(/\s+/g, ' ').slice(0, 24)} @${Math.round(region.scrollTop)}`;
                if (r.bottom > b.top + 1 && r.top < b.bottom - 1 && r.right > b.left + 1 && r.left < b.right - 1) under.push(name);
                // a control shown in the page's visible box is the element on top at its centre (nothing of the page over it)
                const v = region.getBoundingClientRect();
                const cx = r.left + r.width / 2;
                const cy = r.top + r.height / 2;
                if (cx > Math.max(v.left, 0) && cx < Math.min(v.right, innerWidth) && cy > Math.max(v.top, 0) && cy < Math.min(v.bottom, innerHeight)) {
                  const hit = document.elementFromPoint(cx, cy);
                  if (hit !== null && hit !== el && !el.contains(hit) && !hit.contains(el)) covered.push(`${name} under ${String(hit.className).slice(0, 30)}`);
                }
              }
              if (region.scrollTop + region.clientHeight >= region.scrollHeight - 1) break;
            }
            // the page's last control, the lowest on screen (a card on the phone's To verify), never one inside the band
            // (one whose centre is across the screen: a page wider than the phone scrolls sideways — reported, not this check)
            const across = (e: Element) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2 > 0 && r.left + r.width / 2 < innerWidth; };
            const all = [...main.querySelectorAll<HTMLElement>('button, input, a, [role="button"], .ph-card, .dk-card')].filter((e) => e.getBoundingClientRect().height > 0 && !band.contains(e) && across(e));
            const last = all.sort((a, b) => a.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom).at(-1); // the lowest on the page
            let lastHit = 'no control';
            if (last !== undefined) {
              const r = last.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              lastHit = hit !== null && (hit === last || last.contains(hit)) ? 'ok' : `covered by ${hit === null ? 'nothing' : String(hit.className)} (${last.tagName}.${String(last.className)} "${(last.textContent ?? '').trim().slice(0, 20)}" ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)} in ${innerWidth}×${innerHeight}; region ${String(region.className)} ${Math.round(region.scrollTop)}+${region.clientHeight}/${region.scrollHeight})`;
            }
            return { under: [...new Set(under)].slice(0, 8), covered: [...new Set(covered)].slice(0, 8), lastHit };
          });
          expect(walk.under, `${what}: no control lies under the band at any scroll`).toEqual([]);
          expect(walk.covered, `${what}: every control in the page's visible box is on top (no side column over a row)`).toEqual([]);
          expect(walk.lastHit, `${what}: the last control is reachable at the end`).toBe('ok');
        }
      } finally {
        await phone.context.close();
      }
    }
  });

test('[QA P9-52] a phone (390): the "Not received" sheet of To verify stands inside the screen, every reason and button in reach (en, ur)', async ({ browser, request }) => {
  await qrPayments(request, 1);
  for (const lang of ['en', 'ur'] as const) {
    const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: PHONE, lang });
    try {
      await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, true);
      await phone.page.evaluate(() => (window.location.hash = '#/to-verify'));
      await phone.page.getByRole('button', { name: lang === 'en' ? 'Not received' : /نہیں ملا/ }).first().click();
      const sheet = phone.page.locator('.tk-dlg[role="dialog"], .tk-sheet[role="dialog"], .dlg[role="dialog"]').last();
      await expect(sheet).toBeVisible();
      const out = await sheet.evaluate((el) =>
        [el, ...el.querySelectorAll('button, input, textarea, h2, p')].filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && (r.left < 0 || r.right > window.innerWidth);
        }).map((x) => `${x.tagName} ${(x.textContent ?? '').slice(0, 30)}`),
      );
      expect(out, `${lang}: nothing is cut at the sides`).toEqual([]);
    } finally {
      await phone.context.close();
    }
  }
});

test('[QA P9-61] Cancel this table\'s order takes off BOTH of a dish with count 2 (the hub keeps two lines of one unit)', async ({ browser, request }) => {
  // every table of the file's hub is taken by the tests above: a hub of its own
  const own = await bootGoldenHub();
  try {
    const imran = await new Person(own, 'imran', own.imranPhone).signIn(request);
    const opened = await imran.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T1'), party_size: 2 });
    const order_id = `QA26-C-${process.pid}`;
    await imran.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId('T1'), seating_id: opened.seating_id, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Paye'), quantity: 2 }] });
    const s = await ui.screenOn(browser, own.baseURL, own.imranPhone, { viewport: { width: 1280, height: 800 } });
    try {
      await ui.signInLanded(s.page, PEOPLE.imran.name, PEOPLE.imran.pin);
      await ui.openTable(s.page, 'T1', 'GF_0');
      await s.page.locator('.dn-slots .dn-slot').last().click();
      await s.page.locator('[data-more="cancel"]').click();
      const sheet = s.page.locator('.dlg--all');
      await expect(sheet.locator('.vrow')).toHaveCount(2);
      await sheet.getByRole('button', { name: 'Customer changed mind' }).click();
      await sheet.locator('.acts .btn').last().click();
      await expect(sheet).toHaveCount(0);
      const again = await new Person(own, 'imran', own.imranPhone).signIn(request);
      const view = await again.query<{ lines: Array<{ live_units: number }> }>(request, `order-view?order_id=${order_id}`);
      expect(view.lines.map((l) => l.live_units), 'nothing of the order is left, to cook or to pay').toEqual([0, 0]);
    } finally {
      await s.context.close();
    }
  } finally {
    await own.close();
  }
});
