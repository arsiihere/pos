import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { billingDoc, EP, JC } from '../../hub/test/delivery/door-billing';
import { riderPhone } from '../../hub/test/helpers/rider-device';
import { AREAS, d, riderAppFile, ids, keyOf, PEOPLE, Person, placeDelivery, screen, sendWith, trl, VIEWPORT, type DlDevice, type Lang } from './12-delivery-shared';
import * as ui from './helpers/dine-ui';

// 12r v0.10 §3.7a, DP-12, DP-12b (12r-plan 4.6; frames DoorList, DoorReturnCard, DoorVerify): money that proves real later. On its OWN
// delivery hub with the door prices of 12r-settle.spec.ts (Rs 1,840 in cash, Rs 1,675 by wallet), the counter's desk and
// the manager's own device side by side: his kiosk, then his tablet (the drawer that pays is always the counter's). What the rider and the settle did before is sent as commands;
// every ask, answer and correction is a tap on the screen.
//   1 (en) not found at the settle, the rider paid cash; it comes: the manager approves on his card, the desk prints the slip
//   2 (en) sent again and booked as Usman's cash: whose cash was it? both amounts, nothing chosen; it was his own
//   3 (ur) a payment nobody recorded: trip, order, number → approved
//   4 (en) To verify: not received → the rider carries the cash price → corrected; one is closed with a note
// The pictures are attached to the report (12r-returns-*).

riderAppFile('kiosk', 'tablet-landscape');

const [BILAL, USMAN] = [PEOPLE.rider, PEOPLE.rider2];
const WALLET = 167_500;
const CASH = 184_000;
let phone: DlDevice;
let dispatcher: Person;
let seq = 0;
const tablet = () => test.info().project.name === 'tablet-landscape';
const managers = () => (tablet() ? d.managerTablet : d.managerKiosk);
const size = () => VIEWPORT[test.info().project.name as keyof typeof VIEWPORT];
const db = () => d.hub.deps.db;

const ok = async (request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>) => {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
  return r.body.data!.result!;
};
const doorRow = (order_id: string) => db().prepare('SELECT door_payment_id, state, to_rider_minor, to_customer_minor FROM delivery_door_payments WHERE root_order_id = ? ORDER BY recorded_at DESC LIMIT 1').get(order_id) as { door_payment_id: string; state: string; to_rider_minor: number; to_customer_minor: number };
const slips = () => db().prepare("SELECT COUNT(*) FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.alert_id') IS NOT NULL").pluck().get() as number;

async function ready(request: APIRequestContext): Promise<string> {
  seq += 1;
  const id = await placeDelivery(request, dispatcher, { phone: `0300666${String(seq).padStart(4, '0')}`, name: `Guest ${seq}`, area_id: AREAS.lake.area_id, address: `House ${seq}` });
  await d.ready(id);
  return id;
}
async function trip(request: APIRequestContext, order_id: string, who: 'rider' | 'rider2' = 'rider'): Promise<{ trip_id: string; rider: Person }> {
  const trip_id = ids.next();
  await ok(request, dispatcher, 'DispatchTrip', { trip_id, rider_staff_id: PEOPLE[who].staff_id, order_ids: [order_id] });
  return { trip_id, rider: new Person(who, phone).open() };
}
async function paidByWallet(request: APIRequestContext, t: { trip_id: string; rider: Person }, order_id: string, mode_id: string, reference: string): Promise<string> {
  const door_payment_id = ids.next();
  await ok(request, t.rider, 'RecordDoorPayment', { door_payment_id, order_id, trip_id: t.trip_id, mode_id, shown_minor: WALLET, reference });
  return door_payment_id;
}
/** the settle, on the desk's own session (before its screen signs in) */
async function settled(request: APIRequestContext, order_id: string, who: 'rider' | 'rider2', given_minor: number, more: Record<string, unknown> = {}): Promise<void> {
  const cashier = new Person('cashier', d.counter).open();
  await ok(request, cashier, 'SettleRider', { settlement_id: ids.next(), attempt_id: ids.next(), rider_staff_id: PEOPLE[who].staff_id, order_ids: [order_id], trip_ids: [], given_minor, mode_id: 'cash', ...more });
}

const list = (page: Page) => page.locator('[data-door-list]');
async function openList(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await page.locator('[data-door-list-open]').click();
  await expect(list(page)).toBeVisible();
}
/** the request's card on the manager's own device */
async function openCard(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/requests'));
  await page.locator('.lcard').first().getByRole('button').first().click();
  await expect(page.locator('[data-door-return=""]')).toBeVisible();
}
async function pin(page: Page): Promise<void> {
  for (const n of PEOPLE.manager.pin) await page.locator('.pin__keys button', { hasText: new RegExp(`^${n}$`) }).click();
  await page.locator('[role="dialog"] .btn--primary').last().click();
}
async function looksWhole(page: Page, info: TestInfo, name: string): Promise<void> {
  const bad = await page.locator('[role="dialog"]').last().evaluate((root) => [
    ...(root.scrollWidth > root.clientWidth + 1 ? [`sheet ${root.scrollWidth}>${root.clientWidth}`] : []),
    ...[...root.querySelectorAll<HTMLElement>('.dl-dpc *, .dl-ret *, .dl-ver *, .dl-extra *, .dl-chk *')].filter((el) => el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
    ...[...root.querySelectorAll<HTMLElement>('.dl-dp button, .dl-ret button, .dl-ver button')].filter((el) => el.getBoundingClientRect().height < 48).map((el) => `low ${el.textContent}`),
  ]);
  await info.attach(`${name}-${info.project.name}`, { body: await page.screenshot(), contentType: 'image/png' });
  expect(bad, name).toEqual([]);
}

test.beforeAll(async ({ playwright }) => {
  if (!['kiosk', 'tablet-landscape'].includes(test.info().project.name)) return;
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
  dispatcher = new Person('cashier', d.tablet).open();
  const request = await playwright.request.newContext();
  await ok(request, new Person('cashier', d.counter).open(), 'OpenShift', { float_minor: 1_000_000, as_drawer: true });
  for (const r of [BILAL, USMAN]) await ok(request, dispatcher, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: r.staff_id, present: true });
  await request.dispose();
});

test('[row 6] it was not in the account and the rider paid cash; it comes: the manager approves, the desk prints the slip', async ({ browser, request }, info) => {
  const a = await ready(request);
  const t = await trip(request, a);
  const id = await paidByWallet(request, t, a, JC, '0398 1120 54');
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
  await settled(request, a, 'rider', CASH, { door_payments_seen: [id] });
  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  const m = await screen(browser, managers(), 'manager', size());
  try {
    await openList(c.page);
    const row = c.page.locator(`[data-door-row="${id}"]`);
    await expect(row).toHaveAttribute('data-need', 'return');
    await looksWhole(c.page, info, '12r-returns-list-en');
    await c.page.locator('[data-door-search]').fill('nobody');
    await expect(row).toHaveCount(0);
    await c.page.locator('[data-door-search]').fill('1120');
    await row.locator('[data-door-act="came"]').click();
    await expect(c.page.locator('[data-door-ref]')).toHaveValue('0398 1120 54');
    await looksWhole(c.page, info, '12r-returns-found-en');
    // QA R-40: a tap into the filled amount selects all of it; more than the order costs is said, not refused
    const seen = c.page.locator('[data-door-seen]');
    const was = await seen.inputValue();
    await seen.click();
    await c.page.keyboard.type(String(Number(was) + 100));
    await expect(seen).toHaveValue(String(Number(was) + 100));
    await expect(c.page.locator('[data-door-more]')).toHaveText(trl('en', 'dpay.more_than', { amount: 'Rs 100' }));
    await looksWhole(c.page, info, '12r-returns-more-en');
    await c.page.locator('[data-door-ref]').click();
    await seen.click();
    await c.page.keyboard.type(was);
    await expect(c.page.locator('[data-door-more]')).toHaveCount(0);
    await c.page.locator('[data-door-ask]').click();
    await expect(list(c.page).locator('[data-door-asked]')).toBeVisible();

    await openCard(m.page);
    await expect(m.page.locator('[data-door-return]')).toContainText('0398 1120 54');
    await expect(m.page.locator('[data-door-gets]')).toHaveText(trl('en', 'dpay.card.gets', { name: BILAL.name, amount: 'Rs 1,840' }));
    await looksWhole(m.page, info, '12r-returns-card-en');
    await m.page.locator('[data-door-approve]').click();
    await pin(m.page);

    await expect(list(c.page).locator('[data-door-answer]')).toContainText(trl('en', 'dpay.approved', { d: keyOf(a).token_label, name: BILAL.name, amount: 'Rs 1,840' }));
    await expect(list(c.page).locator('[data-door-answer]')).toContainText(trl('en', 'dpay.slip.printed'));
    await expect(row).toHaveAttribute('data-need', 'done');
    expect([slips(), doorRow(a)]).toEqual([1, { door_payment_id: id, state: 'closed', to_rider_minor: CASH, to_customer_minor: 0 }]);
    await looksWhole(c.page, info, '12r-returns-approved-en');
    await row.locator('[data-door-act="slip"]').click();
    await expect.poll(slips).toBe(2);
  } finally {
    await c.context.close();
    await m.context.close();
  }
});

// ⚠️ v0.12 second round (QA R-25)
test('[R-25] (ur) she left the list and the page was loaded again: the yes is heard at her next sign-in, on any screen, the slip prints once, it stays until OK', async ({ browser, request }, info) => {
  const lang: Lang = 'ur';
  const a = await ready(request);
  const t = await trip(request, a);
  const id = await paidByWallet(request, t, a, JC, '0398 7720 11');
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
  await settled(request, a, 'rider', CASH, { door_payments_seen: [id] });
  const before = slips();
  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
  const m = await screen(browser, managers(), 'manager', size(), lang);
  try {
    await openList(c.page);
    await c.page.locator(`[data-door-row="${id}"] [data-door-act="came"]`).click();
    await c.page.locator('[data-door-ask]').click();
    await expect(list(c.page).locator('[data-door-asked]')).toBeVisible();
    await c.page.evaluate(() => (window.location.hash = '#/orders'));
    await c.page.reload();
    await expect(c.page.locator('[data-door-list]')).toHaveCount(0);

    await openCard(m.page);
    await m.page.locator('[data-door-approve]').click();
    await pin(m.page);
    const told = c.page.locator('[data-door-answer]');
    await expect(told).toHaveCount(0); // a loaded page asks who signs in
    expect(slips()).toBe(before);
    await ui.signInLanded(c.page, PEOPLE.cashier.name, PEOPLE.cashier.pin);
    await expect(told).toContainText(trl(lang, 'dpay.approved', { d: keyOf(a).token_label, name: BILAL.name, amount: 'Rs 1,840' }));
    await expect(told).toContainText(trl(lang, 'dpay.slip.printed'));
    expect(slips()).toBe(before + 1);
    await info.attach(`12r-returns-other-screen-ur-${info.project.name}`, { body: await c.page.screenshot(), contentType: 'image/png' });
    expect(await told.evaluate((el) => [el.scrollWidth <= el.clientWidth + 1, ...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height >= 44)])).toEqual([true, true]);
    // QA R-56: the notice stays over an open window, and never over its buttons, scrolled to the end or not
    const b = [await ready(request), await ready(request), await ready(request)];
    const trip_id = ids.next();
    await ok(request, dispatcher, 'DispatchTrip', { trip_id, rider_staff_id: USMAN.staff_id, order_ids: b });
    await c.page.evaluate(() => (window.location.hash = '#/bills'));
    await c.page.locator(`[data-rider-row="${USMAN.staff_id}"]`).click();
    await c.page.locator('[data-settle-open]').click();
    for (const size of [{ width: 1316, height: 898 }, { width: 1280, height: 720 }]) {
      await c.page.setViewportSize(size);
      const under = async () =>
        c.page.evaluate(async () => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const top = document.querySelector('[data-door-answer]')!.getBoundingClientRect().top;
          return [...document.querySelectorAll<HTMLElement>('.dl-foot button')].filter((x) => {
            const r = x.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4);
            return r.bottom > top + 0.5 || hit === null || !x.contains(hit);
          }).map((x) => x.textContent);
        });
      expect(await under(), `${size.width}`).toEqual([]);
      await c.page.locator('.dl-settle-dlg').evaluate((el) => (el.scrollTop = el.scrollHeight));
      expect(await under(), `${size.width} at the end`).toEqual([]);
      await info.attach(`12r-r56-${size.width}-${info.project.name}`, { body: await c.page.screenshot(process.env['R60_PIC'] ? { path: `${process.env['R60_PIC']}/r56-${size.width}.png` } : {}), contentType: 'image/png' });
    }
    await c.page.setViewportSize(VIEWPORT.kiosk);
    await c.page.locator('.dl-settle-dlg [aria-label]').first().press('Escape');
    await c.page.locator('[data-door-answer-ok]').click();
    await expect(told).toHaveCount(0);
    for (const order_id of b) await ok(request, dispatcher, 'MarkDeliveryDelivered', { order_id, trip_id });
    await c.page.reload();
    await ui.signInLanded(c.page, PEOPLE.cashier.name, PEOPLE.cashier.pin);
    await expect(told).toHaveCount(0);
    expect(slips()).toBe(before + 1);
  } finally {
    await c.context.close();
    await m.context.close();
  }
});

test("[row 8] sent again and booked as Usman's cash: the manager sees both amounts and says whose it was", async ({ browser, request }, info) => {
  const a = await ready(request);
  const first = await trip(request, a);
  const id = await paidByWallet(request, first, a, JC, '7001');
  await ok(request, dispatcher, 'MarkDeliveryCameBack', { order_id: a, trip_id: first.trip_id, came_back_id: ids.next(), reason: 'customer_not_found' });
  const again = await trip(request, a, 'rider2');
  await ok(request, again.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: again.trip_id, rider_said: 'cash' });
  await settled(request, a, 'rider2', CASH, { door_payments_seen: [id] });
  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  const m = await screen(browser, managers(), 'manager', size());
  try {
    await openList(c.page);
    await c.page.locator(`[data-door-row="${id}"] [data-door-act="came"]`).click();
    await c.page.locator('[data-door-ask]').click();
    await expect(list(c.page).locator('[data-door-asked]')).toBeVisible();

    await openCard(m.page);
    const approve = m.page.locator('[data-door-approve]');
    await expect(approve).toHaveText(trl('en', 'dpay.card.first'));
    await expect(approve).toBeDisabled();
    await expect(m.page.locator('[data-cash-whose][aria-pressed="true"]')).toHaveCount(0);
    await expect(m.page.locator('[data-cash-whose="rider"]')).toContainText('Rs 1,840');
    await expect(m.page.locator('[data-cash-whose="customer"]')).toContainText('Rs 1,675');
    await looksWhole(m.page, info, '12r-returns-whose-en');
    await m.page.locator('[data-cash-whose="rider"]').click();
    await approve.click();
    await pin(m.page);
    await expect(list(c.page).locator('[data-door-answer]')).toContainText(trl('en', 'dpay.approved', { d: keyOf(a).token_label, name: USMAN.name, amount: 'Rs 1,840' }));
    expect(doorRow(a)).toMatchObject({ to_rider_minor: CASH, to_customer_minor: 0 });
  } finally {
    await c.context.close();
    await m.context.close();
  }
});

test('[row 10] (ur) a payment nobody recorded: the trip, the order, the number; approved', async ({ browser, request }, info) => {
  const lang: Lang = 'ur';
  const a = await ready(request);
  const next = await ready(request);
  const t = await trip(request, a);
  await ok(request, dispatcher, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
  await settled(request, a, 'rider', CASH);
  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk, lang);
  const m = await screen(browser, managers(), 'manager', size(), lang);
  try {
    await openList(c.page);
    await c.page.locator('[data-door-nobody]').click();
    // QA R-69: read from the right: the time, then "1 order"
    const when = c.page.locator(`[data-find-trip="${t.trip_id}"] small`);
    const [time, all] = [(await when.locator('bdi').boundingBox())!, (await when.boundingBox())!];
    expect(time.x + time.width).toBeGreaterThan(all.x + all.width - 4);
    // … and the time itself is not turned round: "6:42 PM", the hour left of PM
    const [hour, pm] = await when.locator('bdi').evaluate((el) => {
      const text = el.firstChild as Text;
      const at = (from: number, to: number) => {
        const r = document.createRange();
        r.setStart(text, from);
        r.setEnd(text, to);
        return r.getBoundingClientRect().left;
      };
      const [h, m] = [text.data.search(/\d+:\d\d/), text.data.search(/[AP]M/)];
      return [at(h, h + 1), at(m, m + 1)];
    });
    expect(hour!, 'the hour stands left of PM').toBeLessThan(pm!);
    if (process.env['R60_PIC']) await c.page.screenshot({ path: `${process.env['R60_PIC']}/r69-ur.png` });
    await c.page.locator(`[data-find-trip="${t.trip_id}"]`).click();
    await c.page.locator(`[data-find-order="${a}"]`).click();
    await c.page.locator('[data-door-ref]').fill('8001');
    // QA R-40, R-65: a second typing behind the first: compared with the order's price; each tap selects all of it
    await c.page.locator('[data-door-seen]').fill('1675');
    await c.page.locator('[data-door-seen]').click();
    // QA R-65: the second tap, inside what the first one selected
    await c.page.waitForTimeout(700);
    await c.page.locator('[data-door-seen]').click();
    await c.page.keyboard.type('167516');
    await expect(c.page.locator('[data-door-seen]')).toHaveValue('167516');
    await c.page.locator('[data-door-ask]').click();
    await expect(c.page.locator('#dp-much-t')).toContainText('Rs 167,516');
    await looksWhole(c.page, info, '12r-returns-much-ur');
    if (process.env['R60_PIC']) await c.page.screenshot({ path: `${process.env['R60_PIC']}/r65-ur.png` });
    await c.page.locator('[data-door-back]').click();
    await c.page.locator('[data-door-seen]').click();
    await c.page.keyboard.type('1675');
    await c.page.locator('[data-door-ask]').click();
    await expect(list(c.page).locator('[data-door-asked]')).toBeVisible();
    await looksWhole(c.page, info, '12r-returns-asked-ur');
    await openCard(m.page);
    await looksWhole(m.page, info, '12r-returns-card-ur');
    await m.page.locator('[data-door-approve]').click();
    await pin(m.page);
    await expect(list(c.page).locator('[data-door-answer]')).toContainText('1,840');
    // QA R-51: the notice is as high as its lines and its button, not 240 px more
    expect((await list(c.page).locator('[data-door-answer] .dl-said__t').boundingBox())!.height).toBeLessThan(130);
    await looksWhole(c.page, info, '12r-returns-answer-ur');
    expect(doorRow(a)).toMatchObject({ state: 'closed', to_rider_minor: CASH });
    // QA R-72: the notice stands at the bottom of the board; "Undo" after Send is seen above it and works
    await c.page.keyboard.press('Escape');
    await c.page.evaluate(() => (window.location.hash = '#/delivery'));
    await c.page.setViewportSize({ width: 1316, height: 898 });
    await sendWith(c.page, next, 'rider', keyOf(next).token_label, lang);
    const notice = (await c.page.locator('[data-door-answer]').boundingBox())!;
    const toast = c.page.locator('.toast').filter({ has: c.page.getByRole('button') });
    await expect(toast).toBeVisible();
    const box = (await toast.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(notice.y);
    if (process.env['R60_PIC']) await c.page.screenshot({ path: `${process.env['R60_PIC']}/r72-ur.png` });
    await toast.getByRole('button').first().click();
    await expect(toast).toHaveCount(0);
    expect(keyOf(next).state).toBe('waiting');
  } finally {
    await c.context.close();
    await m.context.close();
  }
});

// 12r QA R-30 (lead 2026-12-30): §3.7a row 9 starts at the desk: the reopened bill has Rs 0 left and still shows its payment
test("[row 9, R-30] reopened for 'Wrong payment type' with nothing left to pay: the desk shows the payment with Remove, a manager says yes, the desk takes it again", async ({ browser, request }, info) => {
  const a = await ready(request);
  const t = await trip(request, a);
  const id = await paidByWallet(request, t, a, JC, '7701');
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
  await settled(request, a, 'rider', 0, { door_payments_seen: [id], door_paid: [{ order_id: a, door_payment_id: id, mode_id: JC, reference: '7701', seen_minor: WALLET }] });
  const { bill_id } = db().prepare('SELECT bill_id FROM delivery_bills WHERE bill_key = ?').get(`delivery:${a}`) as { bill_id: string };
  const manager = new Person('manager', d.managerKiosk).open();
  await ok(request, manager, 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' });
  const c = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    await c.page.evaluate(() => (window.location.hash = '#/bills'));
    await c.page.locator('.dk-row', { hasText: keyOf(a).token_label }).first().click();
    const pay = c.page.locator('.dk-pay');
    await expect(pay.locator('[data-settled]')).toBeVisible();
    await expect(pay.locator('[data-payment]')).toHaveCount(1);
    await expect(pay.locator('[data-payment]')).toContainText('Rs 1,675');
    await expect(pay.locator('.dk-pay__f button')).toBeInViewport();
    await info.attach(`12r-returns-reopened-${info.project.name}`, { body: await c.page.screenshot(), contentType: 'image/png' });
    await pay.locator('[data-payment] button').click();
    await c.page.locator('[data-rm-reason="wrong_mode"]').click();
    const asked = () => db().prepare("SELECT alert_id FROM alerts WHERE kind = 'remove_payment' AND state = 'open'").pluck().get() as string | undefined;
    await expect.poll(asked).toBeDefined();
    await ok(request, manager, 'AnswerRequest', { alert_id: asked()!, decision: 'approve', method: 'pin', pin: PEOPLE.manager.pin });
    await expect(pay.locator('[data-settled]')).toHaveCount(0, { timeout: 15_000 });
    await expect(pay.locator('[data-payment]')).toHaveCount(0);
    await expect(pay).toContainText('Rs 1,840');
  } finally {
    await c.context.close();
  }
});

test('[DP-12, DP-12b] To verify: not received, the rider carries the cash price, then corrected; another payment is closed with a note', async ({ browser, request }, info) => {
  const a = await ready(request);
  const t = await trip(request, a);
  const id = await paidByWallet(request, t, a, EP, '9001');
  await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
  await settled(request, a, 'rider', 0, { door_payments_seen: [id], door_paid: [{ order_id: a, door_payment_id: id, mode_id: EP, reference: '9001', seen_minor: WALLET }] });
  const b = await ready(request);
  const back = await trip(request, b);
  const lost = await paidByWallet(request, back, b, JC, '9002');
  await ok(request, dispatcher, 'MarkDeliveryCameBack', { order_id: b, trip_id: back.trip_id, came_back_id: ids.next(), reason: 'refused' });
  const debt = () => db().prepare("SELECT amount_minor, lifted_at IS NOT NULL AS lifted FROM rider_receivables WHERE kind = 'door_payment' ORDER BY rowid DESC LIMIT 1").get();
  const m = await screen(browser, managers(), 'manager', size());
  try {
    await m.page.evaluate(() => (window.location.hash = '#/to-verify'));
    const row = m.page.locator('.dk-tbl tbody tr', { hasText: '9001' });
    await row.getByRole('button', { name: 'Not received' }).click();
    const dlg = m.page.locator('[data-door-verify]');
    await expect(dlg.locator('[data-door-charge="rider"]')).toContainText('Rs 1,840');
    await looksWhole(m.page, info, '12r-returns-verify-en');
    await dlg.locator('[data-door-charge="rider"]').click();
    await dlg.locator('[data-door-save]').click();
    await expect(row.locator('.dk-ver-state')).toContainText(BILAL.name);
    expect(debt()).toEqual({ amount_minor: CASH, lifted: 0 });
    await row.locator('[data-door-correct]').click();
    await dlg.locator('[data-door-say="other"]').click();
    await looksWhole(m.page, info, '12r-returns-other-en');
    await dlg.locator('[data-door-say="verified"]').click();
    await dlg.locator('[data-door-save]').click();
    await expect(dlg).toHaveCount(0);
    expect(debt()).toEqual({ amount_minor: CASH, lifted: 1 });

    // QA R-71, now by 08e's P9-54 (05 v1.0.50 QD-13): the card stands at the top END and the page gives it that room: on no page does it
    // lie over a button, a name or an amount, and To verify's two buttons stay on the screen
    await expect(m.page.locator('.abns > *')).toHaveCount(0);
    await ready(request);
    await expect(m.page.locator('.abns > *').first()).toBeVisible({ timeout: 15_000 });
    for (const h of ['to-verify', 'trail', 'day-close']) {
      await m.page.evaluate((x) => (window.location.hash = `#/${x}`), h);
      await expect(m.page.locator('.dk-mgr > .dk-page')).toBeVisible();
      const seen = await m.page.evaluate(() => {
        const s = document.querySelector('.abns')!.getBoundingClientRect();
        const all = [...document.querySelectorAll('.dk-page button, .dk-page b, .dk-page small, .dk-page td, .dk-page th')].map((e) => ({ b: e.getBoundingClientRect(), t: (e.textContent ?? '').trim().slice(0, 40) })).filter((x) => x.b.width > 0);
        return {
          under: all.filter(({ b }) => b.left < s.right - 1 && b.right > s.left + 1 && b.top < s.bottom - 1 && b.bottom > s.top + 1).map((x) => x.t),
          off: [...document.querySelectorAll('.dk-page .dk-ver-acts button')].filter((e) => e.getBoundingClientRect().right > window.innerWidth || e.getBoundingClientRect().left < 0).length,
        };
      });
      expect(seen, h).toEqual({ under: [], off: 0 });
    }
    await expect(m.page.locator('.abns > *').first(), 'it stood there all the time').toBeVisible();

    await openList(m.page);
    await m.page.locator(`[data-door-row="${lost}"] [data-door-act="note"]`).click();
    await m.page.locator('[data-door-note]').fill('Paid back on his own wallet');
    await m.page.locator('[data-door-note-save]').click();
    await expect(m.page.locator(`[data-door-row="${lost}"]`)).toHaveAttribute('data-need', 'done');

    // QA R-34: Today so far says what the paper says about door payments
    await m.page.evaluate(() => (window.location.hash = '#/reports'));
    const door = m.page.locator('[data-today-door]');
    await expect(door).toContainText('Door payment');
    await expect(door).toContainText('JazzCash');
    expect(await door.evaluate((x) => [...x.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').length)).toBe(0);
    await door.scrollIntoViewIfNeeded();
    await info.attach(`12r-returns-today-${info.project.name}`, { body: await m.page.screenshot(), contentType: 'image/png' });

    // QA R-35: the trail names who carried it; received in the end, it counts nothing; the charge put on and taken off
    await m.page.evaluate(() => (window.location.hash = '#/trail'));
    const trail = m.page.locator('.dk-tbl tbody');
    await expect(trail.locator('tr', { hasText: `Not received: ${BILAL.name}` })).toHaveCount(1);
    await expect(trail.locator('tr', { hasText: 'charged to the rider' })).toContainText('Rs 1,840');
    await expect(trail.locator('tr', { hasText: "Rider's charge taken off" })).toContainText('−Rs 1,840');
    await expect(m.page.locator('[data-person-kind="rider_charge"]')).toContainText('Rs 0');
    await expect(m.page.locator('[data-person-kind="not_received"]')).toHaveCount(0);
    await info.attach(`12r-returns-trail-${info.project.name}`, { body: await m.page.screenshot(), contentType: 'image/png' });
  } finally {
    await m.context.close();
  }
});

// QA R-43: the windows of the money pages had a fixed width (620 to 720 px): on a phone the names and amounts were cut at both sides
for (const lang of ['en', 'ur'] as const)
  test(`[DP-12, R-43] (${lang}) on a phone, 390 and 360: who carries it, its other answers and Close the day's window are whole, a sheet from the bottom`, async ({ browser, request }, info) => {
    const a = await ready(request);
    const t = await trip(request, a);
    const ref = `43${lang === 'en' ? 1 : 2}`;
    const id = await paidByWallet(request, t, a, EP, ref);
    await ok(request, t.rider, 'MarkDeliveryDelivered', { order_id: a, trip_id: t.trip_id });
    await settled(request, a, 'rider', 0, { door_payments_seen: [id], door_paid: [{ order_id: a, door_payment_id: id, mode_id: EP, reference: ref, seen_minor: WALLET }] });
    const payment_id = db().prepare('SELECT payment_id FROM delivery_door_payments WHERE door_payment_id = ?').pluck().get(id) as string;
    await ready(request); // unbilled: Close the day offers to carry it
    const m = await screen(browser, managers(), 'manager', size(), lang);
    const whole = async (page: Page, sel: string, name: string): Promise<void> => {
      for (const width of [390, 360]) {
        await page.setViewportSize({ width, height: 844 });
        const dlg = page.locator(sel);
        await expect(dlg, name).toBeVisible();
        const bad = await dlg.evaluate(async (root) => {
          const out: string[] = [];
          const box = root.getBoundingClientRect();
          if (box.left < -0.5 || box.right > innerWidth + 0.5 || box.top < 0) out.push(`window ${Math.round(box.left)}..${Math.round(box.right)} top ${Math.round(box.top)}`);
          if (Math.abs(box.bottom - innerHeight) > 1) out.push(`not at the bottom: ${Math.round(box.bottom)}`);
          for (const el of root.querySelectorAll<HTMLElement>('*')) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5)) out.push(`${el.tagName} "${(el.textContent ?? '').slice(0, 30)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
            if (el.tagName !== 'INPUT' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) out.push(`cut ${el.tagName} "${(el.textContent ?? '').slice(0, 30)}"`);
          }
          // its last button can be reached and nothing lies over it
          const last = [...root.querySelectorAll<HTMLElement>('button')].at(-1)!;
          last.scrollIntoView({ block: 'end' });
          await new Promise((r) => requestAnimationFrame(r));
          const b = last.getBoundingClientRect();
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          if (hit === null || !last.contains(hit)) out.push(`last button under ${String(hit?.className)}`);
          root.scrollTop = 0;
          return out;
        });
        await info.attach(`12r-r43-${name}-${width}-${lang}-${info.project.name}`, { body: await page.screenshot(), contentType: 'image/png' });
        expect(bad, `${name} ${width} ${lang}`).toEqual([]);
      }
    };
    try {
      await m.page.evaluate(() => (window.location.hash = '#/to-verify'));
      await m.page.setViewportSize({ width: 390, height: 844 });
      await m.page.locator(`.dk-u4-phone [data-payment="${payment_id}"] .ph-acts button`).first().click();
      const dlg = '[data-door-verify]';
      await m.page.locator(`${dlg} [data-door-say="not_received"]`).click();
      await whole(m.page, dlg, 'carry');
      await m.page.locator(`${dlg} [data-door-say="other"]`).click();
      await whole(m.page, dlg, 'other');
      await m.page.locator(`${dlg} .tk-dlg__acts button`).first().click();

      await m.page.evaluate(() => (window.location.hash = '#/day-close'));
      // QA R-60: order, number and rider beside the buttons. R-44: one order's number, amount and time on one line
      const row = m.page.locator(`[data-verify-row="${payment_id}"]`);
      await expect(row).toContainText(keyOf(a).token_label);
      await expect(row).toContainText(ref);
      await expect(row).toContainText(BILAL.name);
      for (const width of [390, 360]) {
        await m.page.setViewportSize({ width, height: 844 });
        const bad = await m.page.evaluate(() => {
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('[data-unpaid-order]')) {
            const mid = [...el.children].map((x) => x.getBoundingClientRect()).map((r) => r.top + r.height / 2);
            if (el.children.length !== 3 || Math.max(...mid) - Math.min(...mid) > 4) out.push(`apart: ${el.textContent}`);
          }
          for (const el of document.querySelectorAll<HTMLElement>('[data-unpaid-order], [data-verify-row], [data-verify-row] *')) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(`outside: ${el.textContent} ${Math.round(r.left)}..${Math.round(r.right)}`);
          }
          return out;
        });
        await m.page.locator('[data-unpaid-order]').first().scrollIntoViewIfNeeded();
        await info.attach(`12r-r44-${width}-${lang}-${info.project.name}`, { body: await m.page.screenshot(), contentType: 'image/png' });
        await row.scrollIntoViewIfNeeded();
        const pic = await m.page.screenshot(process.env['R60_PIC'] ? { path: `${process.env['R60_PIC']}/r60-${width}-${lang}.png` } : {});
        await info.attach(`12r-r60-${width}-${lang}-${info.project.name}`, { body: pic, contentType: 'image/png' });
        expect(bad, `${width} ${lang}`).toEqual([]);
      }
      await m.page.getByRole('button', { name: lang === 'en' ? 'Carry to tomorrow' : 'اگلے دن میں منتقل' }).last().click();
      await whole(m.page, '.dk-root .tk-dlg', 'day');

    } finally {
      await m.context.close();
    }
  });
