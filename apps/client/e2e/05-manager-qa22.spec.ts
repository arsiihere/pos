import { expect, test, type Page } from '@playwright/test';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 01d v1.3.35 QA22-6 (manager-qa22): Bilal asks for a free item on a table; on Imran's phone the free-item ACTION
// card's Open opens its Approve / Reject dialog — as a void's card does — over the line's table sheet; it stays, and
// approving it there comps the line. On the QA's phone window (a phone device in 1568×711) from Manager tools, and on a
// 390×844 phone from the floor right after approving a void on the same table from its card (the QA's T1 sequence).

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);

let g: DineHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the viewports are set per test');
});

async function answerOnPhone(phone: Page, item: string, family: 'urgent' | 'action'): Promise<void> {
  const card = phone.locator(`.abns .abn[data-alert][data-family="${family}"]`).filter({ hasText: item }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.locator('> .btn').click();
  // QA22-6: the request's own dialog, Approve and Reject, on top of the line's table sheet
  const dialog = phone.locator('.dlg[role="dialog"]').filter({ hasText: item });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(phone).toHaveURL(/#\/tables\/DT_/);
  await expect(dialog.getByRole('button', { name: 'Reject' })).toBeVisible();
  // it stays: no route change, banner timeout or arrival closes it
  await phone.waitForTimeout(1_500);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  const keys = phone.locator('.pin__keys');
  await phone.waitForTimeout(450); // 01d v1.3.9 §8.1 (BUG-13): the answer pad ignores taps for 400 ms after it opens
  for (const d of PEOPLE.imran.pin) await keys.locator('.btn', { hasText: new RegExp(`^${d}$`) }).click();
  await keys.getByRole('button', { name: 'Approve' }).click();
  await expect(phone.getByText('Approved').first()).toBeVisible({ timeout: 10_000 });
}

async function askFree(tab: Page, table: string, item: string): Promise<void> {
  await ui.openTable(tab, table, floorOf(table));
  const line = ui.sheet(tab).locator('[aria-expanded]', { hasText: item }).last();
  if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
  await line.getByRole('button', { name: 'Comp', exact: true }).click();
  const comp = tab.locator('.dlg').last();
  await comp.locator('.chips .chip').first().click();
  await comp.getByRole('button', { name: 'Ask for approval' }).click();
}

test('[01d v1.3.35 QA22-6] the QA\'s phone window, on Manager tools: the free-item card\'s Open opens Approve / Reject; approving comps the line', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet1);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: { width: 1568, height: 711 } });
  try {
    await ui.signIn(tab.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
    await ui.openTable(tab.page, 'T1', floorOf('T1'));
    await ui.startRound(tab.page);
    await ui.addItem(tab.page, 'Raita');
    await ui.send(tab.page);
    await ui.signIn(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await phone.page.evaluate(() => (window.location.hash = '#/manager'));
    await askFree(tab.page, 'T1', 'Raita');
    await answerOnPhone(phone.page, 'Raita', 'action');
    await expect(ui.sheet(tab.page).getByText('Comped ×1').first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

test('[01d v1.3.35 QA22-6] a 390×844 phone on the floor: a void approved from its card, then the same table\'s free-item card opens Approve / Reject', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet1);
  const kds = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/' });
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: { width: 390, height: 844 } });
  try {
    await ui.signIn(tab.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
    await ui.openTable(tab.page, 'T2', floorOf('T2'));
    await ui.startRound(tab.page);
    await ui.addItem(tab.page, 'Chicken Tikka');
    await ui.addItem(tab.page, 'Raita');
    await ui.send(tab.page);
    await ui.startCooking(kds.page, 'T2', 'Chicken Tikka');
    await ui.signIn(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, true);
    await phone.page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floorOf('T2'));
    // the void after the kitchen started, approved from the phone's card
    await ui.openTable(tab.page, 'T2', floorOf('T2'));
    const tikka = ui.sheet(tab.page).locator('[aria-expanded]', { hasText: 'Chicken Tikka' }).first();
    if ((await tikka.getAttribute('aria-expanded')) !== 'true') await tikka.click();
    await tikka.getByRole('button', { name: /^Void\b/ }).click();
    const v = tab.page.locator('.dlg').last();
    await v.locator('.chips--r .chip').first().click();
    await v.locator('.acts .btn--primary').click();
    await answerOnPhone(phone.page, 'Chicken Tikka', 'urgent');
    // then the free item on the same table
    await askFree(tab.page, 'T2', 'Raita');
    await answerOnPhone(phone.page, 'Raita', 'action');
    await expect(ui.sheet(tab.page).getByText('Comped ×1').first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await tab.context.close();
    await kds.context.close();
    await phone.context.close();
  }
});

// ⚠️ 05 v1.0.84 QA22-8: on a 390 px phone Close the day's side figures (480 px) lay over the checklist (0 px wide); a
// row's "Carry to tomorrow" was under the card once the same-date title ran to two lines. They now stack under it.
test('[05 v1.0.84 QA22-8] a 390×844 phone: Close the day\'s side figures sit under the checklist; Carry to tomorrow is free to tap', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet1);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: { width: 390, height: 844 } });
  try {
    await ui.signIn(tab.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
    await ui.openTable(tab.page, 'T3', floorOf('T3'));
    await ui.startRound(tab.page);
    await ui.addItem(tab.page, 'Raita');
    await ui.send(tab.page);
    await ui.signIn(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, true);
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    const side = phone.page.locator('.dk-side .dk-card');
    await expect(side).toBeVisible({ timeout: 20_000 });
    const main = await phone.page.locator('.dk-main').boundingBox();
    const card = await side.boundingBox();
    expect(main!.width, 'the checklist has the phone\'s width').toBeGreaterThan(300);
    expect(card!.y, 'the figures sit under the checklist').toBeGreaterThanOrEqual(main!.y + main!.height);
    // nothing lies over the row's button: a trial click finds it on top
    await phone.page.getByRole('button', { name: 'Carry to tomorrow' }).first().click({ trial: true, timeout: 5_000 });
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});
