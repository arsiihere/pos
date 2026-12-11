import { expect, test, type Page } from '@playwright/test';
import type { EventDraft } from '@pos/events';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import { bootDineHub, floorOf, PEOPLE, tableId, type DineHub } from './02-dine-fixture';
import { menuTile, takeawayTab } from './02b-support';
import * as ui from './helpers/dine-ui';

// ⚠️ QA19-1 (BLOCKER, lead ruling 10 Dec): staff sign in before the manager starts the day, every morning. After Start
// day on Imran's phone, every signed-in device's order panels update within a second — no sign-out, no reload — and
// every device can send. The QA's exact steps: day not started; Sana (Counter 1), Nadia (Counter 2), Bilal (Tablet 1)
// and Owais (Tablet 2) sign in; Imran › Start day; Counter 1 › Takeaway › 3 Garlic Naan, Counter 2 the same, Tablet 1 ›
// T1 › 4 guests › Start order, Tablet 2 › T8 › Start order; each sends. Counter 1 sits on Takeaway already when the day
// starts (a mounted panel); the other three open their panel after it (the QA's case: a panel mounted after Start day).

test.describe.configure({ mode: 'default' });
test.setTimeout(240_000);
test.use({ actionTimeout: 15_000 });

let g: DineHub;
const screens: ui.Screen[] = [];
test.beforeAll(async () => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
  // the day before ended: closed, nothing open (the fixture opens one; this hub starts the next morning)
  g.minutes(1);
  g.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'hub', stream_id: g.branch_id, event_type: 'BusinessDayClosed', schema_version: 1, payload: {}, occurred_at: g.now(), actor_id: null, device_id: 'hub-admin' } as EventDraft]),
  );
});
test.afterAll(async () => {
  for (const s of screens) await s.context.close().catch(() => undefined);
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the viewports are set per screen');
});

const NOT_STARTED = "The day hasn't started";

async function takeawaySend(page: Page): Promise<void> {
  await expect(page.getByText(NOT_STARTED), 'QA19-1: the takeaway panel follows Start day').toHaveCount(0, { timeout: 1_000 });
  await page.getByRole('navigation', { name: 'Menu sections' }).getByRole('button', { name: 'Tandoor' }).click();
  for (let i = 0; i < 3; i += 1) await menuTile(page, 'Garlic Naan').click();
  await page.locator('.cart input[name="phone"]').fill('03001234567');
  await expect(page.getByText(NOT_STARTED)).toHaveCount(0);
  await page.getByRole('button', { name: /^Send · pay later/ }).click();
  await expect(page.locator('.toast').first()).toContainText(/^\s*\d+/);
}

async function tableSend(page: Page, table: string): Promise<void> {
  await ui.openTable(page, table, floorOf(table));
  await ui.startRound(page, 4);
  await expect(page.getByText(NOT_STARTED), `QA19-1: ${table}'s order panel follows Start day`).toHaveCount(0, { timeout: 1_000 });
  await ui.addItem(page, 'Garlic Naan', 3);
  await expect(page.getByText(NOT_STARTED)).toHaveCount(0);
  await ui.send(page);
  await expect.poll(() => Object.values(g.state().orders).filter((x) => x.table_id === tableId(table)).length, `${table} sent`).toBe(1);
}

test('[QA19-1] devices signed in before Start day send as soon as the day starts — no sign-out, no reload', async ({ browser }) => {
  const make = async (device: { token: string; device_id: string; device_type: string }, who: keyof typeof PEOPLE, o: { phone?: boolean; kiosk?: boolean } = {}) => {
    const viewport = o.phone === true ? { width: 390, height: 844 } : o.kiosk === true ? { width: 1920, height: 1080 } : { width: 1280, height: 800 };
    const s = await ui.screenOn(browser, g.baseURL, device, { viewport });
    screens.push(s);
    await ui.signIn(s.page, PEOPLE[who].name, PEOPLE[who].pin, o.phone === true);
    return s.page;
  };
  const counter2Paired = pairDevice(g.hub, { type: 'cashier_kiosk', name: 'Counter 2', profile: { access: 'everyone', screens: ['dine_in', 'takeaway', 'parking', 'cashier', 'manager'] } });
  const counter2 = { token: counter2Paired.token, device_id: counter2Paired.deviceId, device_type: 'cashier_kiosk' };
  // 1. Day not started. Sana, Nadia, Bilal and Owais sign in on their devices.
  const c1 = await make(g.counter1, 'sana', { kiosk: true });
  const c2 = await make(counter2, 'nadia', { kiosk: true });
  const t1 = await make(g.tablet1, 'bilal');
  const t2 = await make(g.tablet2, 'owais');
  await takeawayTab(c1);
  await expect(c1.getByText(NOT_STARTED).first(), 'before Start day the panel says so').toBeVisible();
  // 2. Imran's phone › Start day
  const phone = await make(g.imranPhone, 'imran', { phone: true });
  await phone.evaluate(() => (window.location.hash = '#/manager'));
  await phone.getByRole('button', { name: 'Start day', exact: true }).first().click();
  await expect(phone.locator('.toast', { hasText: 'Day started' })).toBeVisible();
  // 3. every device's order panel updates within a second, and each sends
  await takeawaySend(c1);
  await takeawayTab(c2);
  await takeawaySend(c2);
  await tableSend(t1, 'T1');
  await tableSend(t2, 'T8');
  const takeaways = Object.values(g.state().orders).filter((x) => x.order_type === 'takeaway');
  expect(takeaways.length, 'both counters sent').toBe(2);
});
