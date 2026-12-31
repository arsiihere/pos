import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { billingDoc, EP, JC } from '../../hub/test/delivery/door-billing';
import { riderPhone } from '../../hub/test/helpers/rider-device';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import { addTo, AREAS, d, riderAppFile, ids, keyOf, newestAlert, PEOPLE, Person, placeDelivery, screen, trl, VIEWPORT, type DlDevice, type Lang } from './12-delivery-shared';
import * as ui from './helpers/dine-ui';

// 12r v0.10 §3.7 DP-5, DP-14, DP-16 (12r-plan 3.10; frames SettleDoor, DoorCheck, ExtraFor): the payments the customers made at the
// door, checked at the settle. On its OWN delivery hub (12-delivery-shared.ts) whose door prices differ by method (cash 16 % tax,
// JazzCash and Easypaisa 5 %: Rs 1,840 in cash, Rs 1,675 by wallet). The rider's phone sends real #16, #3 and pictures; every
// answer of the counter is a tap on the screen.
//   1 (en) JazzCash with number and picture, Easypaisa with nothing, one in cash: picture, both checked, the exact settle
//   2 (ur) one is Not there (his cash), one is Check later; the later one is settled the next time with Rs 0
//   3 (en) he handed in cash for an order he marked Came back: it is named, and he does not bring it again
//   R-09 (en, ur) one of two dishes was refused: asked, waiting, approved, settled exactly
//   BD-5 (en, ur) bills above the buyer's amount beside a door payment: Skip, details, one that came back is not asked
//   4 (en) sent again with another rider who said nothing: "Did Usman take cash?"; then a rider with no cash asks a manager
// The pictures are attached to the report (12r-settle-*).

riderAppFile('kiosk');

const [BILAL, USMAN] = [PEOPLE.rider, PEOPLE.rider2];
const CASH = 184_000;
const WALLET = 167_500;
const NOTE = 'JazzCash was not in the account';
let phone: DlDevice;
let cashier: Person;
let seq = 0;

const ok = async (request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>) => {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
  return r.body.data!.result!;
};
const doorRow = (id: string) => d.hub.deps.db.prepare('SELECT state, mode_id, seen_minor FROM delivery_door_payments WHERE door_payment_id = ?').get(id) as { state: string; mode_id: string; seen_minor: number | null };

async function trip(request: APIRequestContext, orders: string[], who: 'rider' | 'rider2' = 'rider'): Promise<{ trip_id: string; rider: Person }> {
  const trip_id = ids.next();
  await ok(request, cashier, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE[who].staff_id, order_ids: orders });
  return { trip_id, rider: new Person(who, phone).open() };
}
async function ready(request: APIRequestContext, n: number): Promise<string[]> {
  const orders: string[] = [];
  for (let i = 0; i < n; i++) {
    seq += 1;
    const id = await placeDelivery(request, cashier, { phone: `0300777${String(seq).padStart(4, '0')}`, name: `Guest ${seq}`, area_id: AREAS.lake.area_id, address: `House ${seq}` });
    await d.ready(id);
    orders.push(id);
  }
  return orders;
}
/** the phone: paid by a wallet (#16), then Delivered (#3) */
async function paidByWallet(request: APIRequestContext, t: { trip_id: string; rider: Person }, order_id: string, mode_id: string, reference?: string): Promise<string> {
  const door_payment_id = ids.next();
  await ok(request, t.rider, 'RecordDoorPayment', { door_payment_id, order_id, trip_id: t.trip_id, mode_id, shown_minor: WALLET, ...(reference === undefined ? {} : { reference }) });
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id, trip_id: t.trip_id });
  return door_payment_id;
}

const settle = (page: Page) => page.locator('[data-settle]');
const row = (page: Page, order_id: string) => page.locator(`[data-settle-row="${order_id}"]`);
const act = (page: Page, order_id: string, what: 'picture' | 'there' | 'not_there' | 'later') => row(page, order_id).locator(`[data-door-act="${what}"]`);
const go = (page: Page) => page.locator('[data-settle-go]');
const should = (page: Page, amount: string) => expect(page.locator('[data-settle-should]')).toContainText(amount);
async function openSettle(page: Page, staff_id: string): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await page.locator(`[data-rider-row="${staff_id}"]`).click();
  await page.locator('[data-settle-open]').click();
  await expect(settle(page)).toBeVisible();
}
async function count(page: Page, rupees: string): Promise<void> {
  await page.locator('[data-settle-typed-toggle]').click();
  await page.locator('[data-settle-typed]').fill(rupees);
}
async function done(page: Page): Promise<void> {
  await go(page).click();
  await expect(page.locator('[data-settle-done]')).toBeVisible();
}
/** nothing in the sheet is cut, no button is under 48 px; the picture goes to the report */
async function looksWhole(page: Page, info: TestInfo, name: string): Promise<void> {
  const sheet = page.locator('.dl-settle-dlg');
  await expect(sheet).toHaveCount(1);
  const bad = await sheet.evaluate((root) => [
    ...(root.scrollWidth > root.clientWidth + 1 ? [`sheet ${root.scrollWidth}>${root.clientWidth}`] : []),
    ...[...root.querySelectorAll<HTMLElement>('.dl-door *, .dl-chk *, .dl-extra *')].filter((el) => el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
    ...[...root.querySelectorAll<HTMLElement>('.dl-door button, .dl-chk button, .dl-extra button')].filter((el) => el.getBoundingClientRect().height < 48).map((el) => `low ${el.textContent}`),
  ]);
  expect(bad, name).toEqual([]);
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

test.beforeAll(async ({ playwright }) => {
  if (test.info().project.name !== 'kiosk') return;
  const cfg = branchConfig()!;
  const classes = [
    { tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' as const },
    { tax_class_id: 'TC_NONE', name: 'None', rate_bp: 0, is_archived: false, fiscal_category: 'restaurant_service' as const },
  ];
  swapBranchConfig({
    config: { ...cfg, tax_enabled: true, tax_classes: classes, items: cfg.items.map((i) => (i.item_id === 'I_NAAN' ? { ...i, price_minor: 150_000, tax_class_id: 'tc-food' } : i)), billing: billingDoc() } as typeof cfg,
    snapshotHash: 'e'.repeat(64),
    configVersion: cfg.config_version,
    snapshotSchemaVersion: 4,
    appliedAt: d.hub.clock.branchNow(),
  });
  const p = riderPhone(d.hub, [BILAL.staff_id, USMAN.staff_id]);
  phone = { token: p.token, device_id: p.deviceId, device_type: 'rider' };
  cashier = new Person('cashier', d.tablet).open();
  const request = await playwright.request.newContext();
  await ok(request, new Person('cashier', d.counter).open(), 'OpenShift', { float_minor: 0, as_drawer: true });
  for (const r of [BILAL, USMAN]) await ok(request, cashier, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: r.staff_id, present: true });
  await request.dispose();
});

test('[DP-5] a JazzCash with number and picture and an Easypaisa with nothing are looked up in the account and checked; the cash is exact', async ({ browser, request }, info) => {
  const [a, b, c] = (await ready(request, 3)) as [string, string, string];
  const t = await trip(request, [a, b, c]);
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id, rider_said: 'cash' });
  const jc = await paidByWallet(request, t, b, JC, '0412 7788 31');
  const ep = await paidByWallet(request, t, c, EP);
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const sent = await request.post(`${d.baseURL}/delivery/door-payments/${jc}/photo`, {
      headers: { Authorization: `Bearer ${phone.token}`, 'X-Session-Token': t.rider.token, 'Content-Type': 'image/jpeg' },
      data: await page.screenshot({ type: 'jpeg', quality: 40, clip: { x: 0, y: 0, width: 360, height: 640 } }),
    });
    expect(sent.status(), await sent.text()).toBe(200);

    await openSettle(page, BILAL.staff_id);
    await should(page, '1,840'); // only the cash one: nothing is known yet about the other two
    await expect(row(page, b)).toContainText('0412 7788 31');
    await expect(go(page)).toHaveText(trl('en', 'ds.first_check', { d: keyOf(b).token_label }));
    await expect(act(page, c, 'picture')).toHaveCount(0);
    await expect(go(page)).toBeInViewport(); // under a long list too
    await looksWhole(page, info, '12r-settle-door-1920-en');

    await act(page, b, 'picture').click();
    await expect(page.locator('[data-door-picture]')).toBeVisible();
    await looksWhole(page, info, '12r-settle-picture-1920-en');
    await page.locator('[data-door-back]').click();

    await act(page, b, 'there').click();
    await expect(page.locator('[data-door-picture]')).toBeVisible();
    await expect(page.locator('[data-door-seen]')).toHaveValue('1675');
    await looksWhole(page, info, '12r-settle-check-1920-en');
    await page.locator('[data-door-seen]').fill('1665');
    await expect(page.locator('[data-door-low]')).toHaveText(trl('en', 'ds.chk.low', { amount: 'Rs 10' }));
    await page.locator('[data-door-seen]').fill('1675');
    await page.locator('[data-door-checked]').click();

    // the customer paid with JazzCash, not Easypaisa: she corrects the method
    await act(page, c, 'there').click();
    await expect(page.locator('[data-door-mode]')).toHaveText(['Easypaisa', 'JazzCash']); // never cash; a card needs the branch's setting
    await page.locator(`[data-door-mode="${JC}"]`).click();
    await page.locator('[data-door-ref]').fill('7781 2203');
    await page.locator('[data-door-checked]').click();
    await expect(row(page, c)).toContainText('7781 2203');
    await count(page, '1840');
    await looksWhole(page, info, '12r-settle-checked-1920-en');
    await done(page);
  } finally {
    await context.close();
  }
  expect([a, b, c].map((x) => keyOf(x).state)).toEqual(['settled', 'settled', 'settled']);
  expect([doorRow(jc), doorRow(ep)]).toEqual([
    { state: 'settled', mode_id: JC, seen_minor: WALLET },
    { state: 'settled', mode_id: JC, seen_minor: WALLET },
  ]);
});

test('[DP-5, DP-14] (ur) one is not there and he pays its cash, one is checked later and stays open; it is settled the next time with Rs 0', async ({ browser, request }, info) => {
  const lang: Lang = 'ur';
  const [a, b] = (await ready(request, 2)) as [string, string];
  const t = await trip(request, [a, b]);
  await paidByWallet(request, t, a, JC, '5001');
  const late = await paidByWallet(request, t, b, JC, '5002');
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
  try {
    await openSettle(page, BILAL.staff_id);
    await act(page, a, 'not_there').click();
    await act(page, b, 'later').click();
    await should(page, '1,840');
    await count(page, '1840');
    await looksWhole(page, info, `12r-settle-later-1920-${lang}`);
    await done(page);
    expect([keyOf(a).state, keyOf(b).state, doorRow(late).state]).toEqual(['settled', 'delivered', 'live']);

    await page.locator('[data-settle-done] .dlg__f button').first().click();
    await page.locator(`[data-rider-row="${BILAL.staff_id}"]`).click();
    await expect(page.locator(`[data-rd-door="${late}"]`)).toContainText('جاز کیش'); // QA P9-50
    await page.locator('[data-settle-open]').click();
    await act(page, b, 'there').click();
    await looksWhole(page, info, `12r-settle-check-1920-${lang}`);
    await page.locator('[data-door-checked]').click();
    await done(page);
  } finally {
    await context.close();
  }
  expect([keyOf(b).state, doorRow(late).state]).toEqual(['settled', 'settled']);
});

test('[DP-16] he hands in cash for an order he marked Came back: it is named, and once corrected he does not bring it again', async ({ browser, request }, info) => {
  const [a, b] = (await ready(request, 2)) as [string, string];
  const t = await trip(request, [a, b]);
  await ok(request, t.rider, 'MarkDeliveryCameBack', { order_id: a, trip_id: t.trip_id, came_back_id: ids.next(), reason: 'refused' });
  await paidByWallet(request, t, b, JC, '6001');
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await openSettle(page, BILAL.staff_id);
    await page.locator(`[data-bag-row="${a}"] [data-bag="here"]`).click();
    await act(page, b, 'there').click();
    await page.locator('[data-door-checked]').click();
    await count(page, '1840');
    await expect(go(page)).toHaveText(trl('en', 'ds.ex.ask'));
    await go(page).click();
    await expect(page.locator('#ds-ex-t')).toHaveText(trl('en', 'ds.ex.t', { amount: 'Rs 1,840' }));
    await page.locator(`[data-extra="${a}"]`).click();
    await looksWhole(page, info, '12r-settle-extra-1920-en');
    await page.locator('[data-extra-save]').click();
    await done(page);
    expect(d.hub.deps.db.prepare('SELECT amount_minor FROM delivery_extra_cash WHERE root_order_id = ?').pluck().get(a)).toBe(CASH);

    // it was delivered after all (RC-9): its cash is already in the drawer
    await ok(request, cashier, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id, after_came_back: true });
    await page.locator('[data-settle-done] .dlg__f button').first().click();
    await openSettle(page, BILAL.staff_id);
    await expect(row(page, a).locator('[data-settle-in-drawer]')).toContainText('1,840');
    await should(page, 'Rs 0');
    await done(page);
  } finally {
    await context.close();
  }
  expect(keyOf(a).state).toBe('settled');
});

// ⚠️ 12r QA R-09 (12 v1.10 §8 "Refused items", CH-5, 12-Q34): one of two dishes was not taken; a manager says yes on his own device
for (const lang of ['en', 'ur'] as const)
  test(`[R-09] (${lang}) one of two dishes refused: asked under Change, Settle refused in words while it waits, then one dish less and short 0`, async ({ browser, request }, info) => {
    const [a] = (await ready(request, 1)) as [string];
    await d.ready(await addTo(request, cashier, a));
    const t = await trip(request, [a], 'rider2');
    await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id, rider_said: 'cash' });
    const both = CASH + 174_000;
    const manager = new Person('manager', d.managerTablet).open();
    const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
    try {
      await openSettle(page, USMAN.staff_id);
      await should(page, '3,580');
      await row(page, a).locator('[data-settle-fix]').click();
      await row(page, a).locator('[data-settle-refused]').click();
      const dishes = row(page, a).locator('[data-refused-item]');
      await expect(dishes).toHaveCount(2); // the dish and the one added later, never the delivery charge
      await looksWhole(page, info, `12r-settle-refused-1920-${lang}`);
      await dishes.nth(1).click();
      const ask = page.getByRole('dialog');
      await ask.locator('.chips .chip').first().click();
      await info.attach(`12r-settle-refused-ask-1920-${lang}`, { body: await page.screenshot(), contentType: 'image/png' });
      await ask.locator('.btn--primary').click();
      await expect(row(page, a).locator('[data-alert]')).toBeVisible();
      await count(page, String(both / 100));
      await go(page).click();
      await expect(settle(page).getByRole('alert')).toContainText(trl(lang, 'errors.comp_pending'));
      await looksWhole(page, info, `12r-settle-refused-waiting-1920-${lang}`);
      await ok(request, manager, 'AnswerRequest', { alert_id: newestAlert('comp'), decision: 'approve', method: 'pin', pin: PEOPLE.manager.pin });
      await should(page, '1,840');
      await expect(row(page, a).locator('[data-alert]')).toHaveCount(0);
      await page.locator('[data-settle-typed]').fill('1840');
      await expect(page.locator('[data-settle-verdict]')).toContainText(trl(lang, 'ds.exact'));
      await looksWhole(page, info, `12r-settle-refused-yes-1920-${lang}`);
      await done(page);
    } finally {
      await context.close();
    }
    expect(keyOf(a).state).toBe('settled');
    expect(d.hub.deps.db.prepare('SELECT COUNT(*) FROM rider_receivables').pluck().get()).toBe(0);
  });

test('[DP-5, P-13] sent again with a rider who said nothing: did he take cash? Then a rider without cash: a manager decides', async ({ browser, request }, info) => {
  const [a, b] = (await ready(request, 2)) as [string, string];
  const first = await trip(request, [a]);
  const paid = ids.next();
  await ok(request, first.rider, 'RecordDoorPayment', { door_payment_id: paid, order_id: a, trip_id: first.trip_id, mode_id: JC, shown_minor: WALLET, reference: '7001' });
  await ok(request, cashier, 'MarkDeliveryCameBack', { order_id: a, trip_id: first.trip_id, came_back_id: ids.next(), reason: 'customer_not_found' });
  const again = await trip(request, [a], 'rider2');
  await ok(request, cashier, 'MarkDeliveryDelivered', { order_id: a, trip_id: again.trip_id });
  const { page, context } = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await openSettle(page, USMAN.staff_id);
    await act(page, a, 'there').click();
    await page.locator('[data-door-checked]').click();
    await expect(row(page, a).locator('[data-door-cash]')).toContainText(trl('en', 'ds.door.cash_q', { name: USMAN.name, d: keyOf(a).token_label }));
    await expect(page.locator('[data-settle-need]')).toBeInViewport();
    await looksWhole(page, info, '12r-settle-took-cash-1920-en');
    await page.locator('[data-door-cash-no]').click();
    await done(page);
    expect([keyOf(a).state, doorRow(paid).state]).toEqual(['settled', 'settled']);
    await page.locator('[data-settle-done] .dlg__f button').first().click();

    const t = await trip(request, [b]);
    await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: b, trip_id: t.trip_id, rider_said: 'cash' });
    await openSettle(page, BILAL.staff_id);
    await page.locator('[data-settle-no-cash]').click();
    await page.locator('[data-settle-reason="other"]').click();
    await page.locator('[data-settle-note]').fill(NOTE);
    await looksWhole(page, info, '12r-settle-no-cash-1920-en');
    await go(page).click();
    await expect(page.locator('[data-settle-waiting]')).toBeVisible();
    expect(d.hub.deps.db.prepare("SELECT count(*) FROM alerts WHERE kind = 'rider_short'").pluck().get()).toBe(1);

    // ⚠️ 12 v1.7 §8 (H4-m15), QA R-86: the manager's phone shows the note she had to write, and the answers stand whole on their buttons
    const own = pairDevice(d.hub, { type: 'phone', name: 'Manager phone', profile: { access: 'listed', staff_ids: [PEOPLE.manager.staff_id], screens: ['manager'] } });
    for (const lang of ['ur', 'en'] as const) {
      const m = await ui.screenOn(browser, d.baseURL, { token: own.token, device_id: own.deviceId, device_type: 'phone' }, { viewport: { width: 360, height: 640 }, lang });
      try {
        await ui.signInLanded(m.page, PEOPLE.manager.name, PEOPLE.manager.pin, true);
        // the manager tools' own page, and the card that opens from the requests list
        for (const way of [{ hash: '#/approve', card: '.ph-card', acts: '.ph-acts', open: false }, { hash: '#/requests', card: '.dlg', acts: '.dlg .acts', open: true }]) {
          await m.page.setViewportSize({ width: 360, height: 640 });
          await expect(async () => {
            await m.page.evaluate((h) => (window.location.hash = h), way.hash);
            if (way.open) await m.page.locator('article[data-alert]').first().click({ timeout: 3_000 });
            await expect(m.page.locator('[data-short-owed]')).toBeVisible({ timeout: 3_000 });
          }).toPass({ timeout: 30_000 });
          await expect(m.page.locator(way.card).first()).toContainText(NOTE);
          for (const size of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
            await m.page.setViewportSize(size);
            await m.page.locator('[data-short-owed]').scrollIntoViewIfNeeded();
            const out = await m.page.locator(way.acts).evaluate((root) =>
              [...root.querySelectorAll('button')].flatMap((b) => {
                const words = document.createRange();
                words.selectNodeContents(b);
                const [w, box] = [words.getBoundingClientRect(), b.getBoundingClientRect()];
                const whole = w.left >= box.left + 4 && w.right <= box.right - 4 && w.top >= box.top - 0.5 && w.bottom <= box.bottom + 0.5 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
                return whole ? [] : [`${b.textContent}: words ${[w.left, w.top, w.right, w.bottom].map(Math.round).join(' ')}, button ${[box.left, box.top, box.right, box.bottom].map(Math.round).join(' ')}`];
              }),
            );
            await info.attach(`12r-settle-short-${way.acts.slice(1, 3)}-${size.width}-${lang}`, { body: await m.page.screenshot(), contentType: 'image/png' });
            expect(out, `${way.hash} ${lang} ${size.width}`).toEqual([]);
          }
        }
      } finally {
        await m.context.close();
      }
    }
  } finally {
    await context.close();
  }
});

/** every part of the window is on the screen, and its buttons can be reached with nothing over them, at the counter, upright and as narrow as a phone */
async function atEveryWidth(page: Page, info: TestInfo, sel: string, name: string): Promise<void> {
  for (const size of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await expect(page.locator(sel)).toHaveCount(1);
    await page.waitForTimeout(300); // the window finds its place
    await info.attach(`${name}-${size.width}`, { body: await page.screenshot(process.env['BUY_PIC'] ? { path: `${process.env['BUY_PIC']}/${name}-${size.width}.png` } : {}), contentType: 'image/png' });
    const bad = await page.locator(sel).evaluate((root) => {
      const out: string[] = [];
      const said = (el: Element) => (el.textContent ?? '').trim().slice(0, 40);
      for (const el of root.querySelectorAll<HTMLElement>('button, input, .money, [data-settle-buyer], h2')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`outside ${said(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
        if (el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== 'inline') out.push(`cut ${said(el)}`);
      }
      for (const b of root.querySelectorAll<HTMLElement>('[data-settle-buyer] button, [data-settle-go], .acts button')) {
        b.scrollIntoView({ block: 'center' }); // the window's foot stays in view over the list
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit === null || !b.contains(hit)) out.push(`under ${String(hit?.className)}: ${said(b)}`);
        if (r.height < 44) out.push(`low ${said(b)} ${Math.round(r.height)}`);
      }
      for (let el: Element | null = root; el !== null; el = el.parentElement) el.scrollTop = 0; // scrollIntoView moves the page behind it too
      return out;
    });
    expect.soft(bad, `${name} ${size.width}`).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

/** QA R-101: the field, what he gave and the difference stand above the buttons, nothing over them; nobody scrolled */
async function sumInSight(page: Page, what: string): Promise<void> {
  const under = await page.locator('[data-settle]').evaluate((root) => {
    const foot = root.querySelector('.dl-foot')!.getBoundingClientRect().top;
    const window_ = root.closest('.dlg')!.getBoundingClientRect().top;
    return ['[data-settle-typed]', '[data-settle-verdict]'].flatMap((sel) => {
      const r = root.querySelector(sel)!.getBoundingClientRect();
      return r.top >= window_ && r.bottom <= foot + 0.5 ? [] : [`${sel} ${Math.round(r.top)}..${Math.round(r.bottom)}, buttons from ${Math.round(foot)}`];
    });
  });
  if (process.env['BUY_PIC']) await page.screenshot({ path: `${process.env['BUY_PIC']}/sum-${what.replaceAll(' ', '-')}.png` });
  expect(under, what).toEqual([]);
}

// ⚠️ 05 v1.0.114 BD-5 in the settle with door payments (12r v0.12 §8.1): `main`'s own settle is 12-delivery-settle-buyer.spec.ts
for (const lang of ['en', 'ur'] as const) {
  test(`[05 v1.0.114 BD-5; DP-5] (${lang}) bills above the buyer's amount: one in cash, one by JazzCash at the door, one came back: asked for the two, nothing is sent before, settled once`, async ({ browser, request }, info) => {
    const was = branchConfig()!;
    const rules = was.billing!.jurisdiction.rules.map((x) => ({ ...x, buyer_id: { threshold_minor: 100_000, accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[0-9]{7}$', strip: '' }] } }));
    const set = (config: typeof was, hash: string) => swapBranchConfig({ config, snapshotHash: hash.repeat(64), configVersion: was.config_version, snapshotSchemaVersion: 4, appliedAt: d.hub.clock.branchNow() });
    set({ ...was, billing: { ...was.billing!, jurisdiction: { ...was.billing!.jurisdiction, rules } } } as typeof was, lang === 'en' ? '1' : '2');
    const NTN = lang === 'en' ? '7654321' : '7654322';
    const count_ = (type: string) => d.hub.deps.db.prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;
    const cash_ = () => d.hub.deps.db.prepare("SELECT COALESCE(SUM(json_extract(payload, '$.amount_minor')), 0) FROM events WHERE event_type = 'PaymentAdded'").pluck().get() as number;
    const [a, b, c] = (await ready(request, 3)) as [string, string, string];
    const t = await trip(request, [a, b, c], 'rider2'); // Bilal still waits for an answer above
    await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id, rider_said: 'cash' });
    const jc = await paidByWallet(request, t, b, JC, lang === 'en' ? '8100 1' : '8100 2'); // c is still on the road
    const s = await screen(browser, d.counter, 'cashier', { width: 1280, height: 800 }, lang);
    const { page } = s;
    const form = page.locator('.b5-dlg');
    try {
      await openSettle(page, USMAN.staff_id);
      const needed = page.locator('[data-settle-buyer="needed"]');
      await expect(needed).toHaveCount(3);
      await row(page, c).locator('[data-settle-stop="came_back"]').click();
      await row(page, c).locator('[data-settle-stop-reason="refused"]').click();
      await expect(needed).toHaveCount(2); // one that came back is not asked
      await act(page, b, 'there').click();
      await page.locator('[data-door-checked]').click();
      await count(page, '1840');
      await sumInSight(page, 'typed');
      await atEveryWidth(page, info, '.dl-settle-dlg', `12r-buyer-settle-${lang}`);
      const before = { back: count_('DeliveryCameBack'), paid: cash_(), waived: count_('BuyerIdWaived'), settled: count_('RiderSettled') };

      await go(page).click();
      await expect(form.locator('.tcode')).toContainText(keyOf(a).token_label);
      await atEveryWidth(page, info, '.b5-dlg', `12r-buyer-form-${lang}`);
      expect([count_('DeliveryCameBack'), cash_()], 'nothing is sent before the answers').toEqual([before.back, before.paid]);
      // the cross: back at the count, all she typed stays
      await form.locator('.dlg__x').click();
      await expect(form).toHaveCount(0);
      await expect(page.locator('[data-settle-typed]')).toHaveValue('1840');
      await expect(row(page, b)).toContainText('8100');

      await go(page).click();
      await form.getByRole('button', { name: trl(lang, 'billing.buyer.refuses') }).click();
      await expect(form.locator('.tcode')).toContainText(keyOf(b).token_label); // the next one, by itself
      await form.locator('.b5-in.text input').first().fill('Ali Raza');
      await form.locator('.b5-chip', { hasText: 'NTN' }).click();
      await form.locator('.b5-in.text input').last().fill('12');
      await expect(form).toContainText(trl(lang, 'billing.buyer.check_number')); // a wrong number goes nowhere
      await expect(form.locator('.acts .btn--primary')).toHaveAttribute('aria-disabled', 'true');
      await form.locator('.b5-in.text input').last().fill(NTN);
      await form.locator('.acts .btn--primary').click();
      await expect(form).toHaveCount(0);
      await expect(row(page, a).locator('[data-settle-buyer="waived"]')).toBeVisible();
      await expect(row(page, b).locator('[data-settle-buyer="added"]')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(NTN);
      await expect(page.locator('[data-settle-typed]')).toHaveValue('1840');
      await sumInSight(page, 'after the forms');
      await atEveryWidth(page, info, '.dl-settle-dlg', `12r-buyer-answered-${lang}`);
      expect(count_('DeliveryCameBack')).toBe(before.back);
      await done(page);

      expect([a, b, c].map((x) => keyOf(x).state)).toEqual(['settled', 'settled', 'came_back']);
      expect(doorRow(jc)).toEqual({ state: 'settled', mode_id: JC, seen_minor: WALLET });
      expect([cash_() - before.paid, count_('BuyerIdWaived') - before.waived, count_('RiderSettled') - before.settled]).toEqual([CASH + WALLET, 1, 1]);
      const buyers = d.hub.deps.db.prepare('SELECT di.bill_key, ib.* FROM invoice_buyers ib JOIN delivery_invoices di USING (invoice_id) WHERE di.bill_key IN (SELECT bill_key FROM delivery_keys WHERE root_order_id IN (?, ?))').all(a, b);
      expect(buyers).toHaveLength(1);
      expect(JSON.stringify(buyers)).toContain('Ali Raza');
      expect(JSON.stringify(d.hub.deps.db.prepare('SELECT payload FROM events').pluck().all())).not.toContain(NTN); // B19
    } finally {
      await s.context.close();
      set(was, lang === 'en' ? '3' : '4');
    }
  });
}
