import { expect, test, type Page } from '@playwright/test';
import type { EventDraft } from '@pos/events';
import { openDay } from '../../hub/test/orders/fixtures';
import { menuTile, takeawayTab } from './02b-support';
import { bootDineHub, dineMenu, PEOPLE, type DineHub } from './02-dine-fixture';
import { Api, paidToken } from './03b-qa23-support';
import * as ui from './helpers/dine-ui';

// ⚠️ 02b v1.0.75 / 03b v1.0.54 TR-1 (QA P9-57): the day is closed and started again on the SAME date, so its tokens begin
// again at 1 while yesterday's Token 1, paid, still cooks. They are two customers: two cards on the Pass (the old one
// with its date), two rows at the counter; the new one is announced as ready while the old one cooks, and handing it
// over leaves the old one's food waiting. On its own dine hub; the day is turned through the hub's own events.
// Fail first: before TR-1 the Pass shows one card for both.

test.setTimeout(240_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the screens set their own window');
});

let g: DineHub;
const screens: ui.Screen[] = [];
test.afterEach(async () => {
  for (const s of screens.splice(0)) await s.context.close();
  await g?.close();
});

const VIEW = { width: 1568, height: 711 };
const served = (order_id: string) => g.hub.deps.db.prepare('SELECT COUNT(*) FROM order_lines WHERE order_id = ? AND served_at IS NOT NULL').pluck().get(order_id) as number;

test('[02b v1.0.75, 03b v1.0.54 TR-1; QA P9-57] two Token 1s of one date stay apart on the Pass and at the counter: ready, handed over, and the old one still waits', async ({ browser, request }) => {
  g = await bootDineHub();
  const sana = new Api(g, 'sana', g.counter1);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  const old = await paidToken(request, sana, ['Chicken Handi']);
  const date = g.state().business_day!.business_date;
  g.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'hub', stream_id: g.branch_id, event_type: 'BusinessDayClosed', schema_version: 1, payload: {}, occurred_at: g.hub.clock.branchNow(), actor_id: null, device_id: 'hub-admin' } as EventDraft]),
  );
  g.minutes(1);
  openDay(g.hub, { menu: dineMenu() });
  g.minutes(1);
  expect(g.state().business_day!.business_date, 'the same date').toBe(date);
  const fresh = await paidToken(request, sana, ['Kheer']);
  const tokens = g.hub.deps.db.prepare('SELECT token FROM orders WHERE order_id IN (?, ?)').pluck().all(old.order_id, fresh.order_id);
  expect(tokens, 'both are Token 1').toEqual([1, 1]);

  const open = async (device: DineHub['pass'], who: 'kashif' | 'sana'): Promise<Page> => {
    const s = await ui.screenOn(browser, g.baseURL, device, { viewport: VIEW });
    screens.push(s);
    await ui.signIn(s.page, PEOPLE[who].name, PEOPLE[who].pin);
    return s.page;
  };
  const pass = await open(g.pass, 'kashif');
  const oldCard = pass.locator(`article.pc[data-order="${old.order_id}"]`);
  const newCard = pass.locator(`article.pc[data-order="${fresh.order_id}"]`);
  await expect(pass.locator('article.pc')).toHaveCount(2, { timeout: 20_000 });
  const [, , day] = date.split('-');
  await expect(oldCard, 'the carried one keeps its date').toContainText(new RegExp(`^Token 1\\s*${Number(day)} [A-Z][a-z]{2}`));
  await expect(newCard.locator('.pc__n')).toHaveText(/^\D*1$/);
  await expect(oldCard).not.toContainText('Kheer');

  const counter = await open(g.counter1, 'sana');
  await takeawayTab(counter);
  const oldRow = counter.locator('.tk-qr', { has: counter.locator('[data-carried]') });
  await expect(counter.locator('.tk-qr')).toHaveCount(2, { timeout: 20_000 });
  await expect(oldRow, 'the carried one, with its date').toHaveCount(1);

  // the new one is ready while the old one cooks: its bag is whole, and the counter is told
  await newCard.locator('.pl', { hasText: 'Kheer' }).getByRole('button', { name: 'Ready', exact: true }).click();
  await newCard.locator('.pc__f .btn--ready').click();
  await expect(counter.locator('.tk-rt')).toHaveCount(1, { timeout: 15_000 });
  const told = g.hub.deps.db.prepare("SELECT subject_stream_id FROM alerts WHERE kind = 'ready_to_serve' AND json_extract(values_json, '$.counter_screen') IS NOT NULL").pluck().all();
  expect(told, 'the counter hears of the new token only').toEqual([fresh.order_id]);

  // handed over: only its own food; the old one still waits, on both screens
  await newCard.locator('.pc__f .btn--customer').click();
  await expect(newCard).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => served(fresh.order_id), { timeout: 15_000 }).toBe(1);
  expect(served(old.order_id), 'the old token is not handed over').toBe(0);
  await expect(oldCard).toBeVisible();
  await expect(oldCard).toContainText('Chicken Handi');
  await expect(oldRow).toHaveCount(1);

  // Add items on the carried row goes to the carried token (02b §3.7), with a new Token 1 of the same date behind it
  await oldRow.click();
  await counter.locator('section.tk-drawer').getByRole('button', { name: /^Add items/ }).click();
  await counter.getByRole('button', { name: 'Tandoor', exact: true }).click();
  await menuTile(counter, 'Garlic Naan').click();
  await counter.getByRole('button', { name: /^Add to token 1/ }).click();
  await expect.poll(() => g.hub.deps.db.prepare('SELECT bill_key FROM orders ORDER BY placed_at DESC LIMIT 1').pluck().get(), { timeout: 15_000 }).toBe(`takeaway:${old.order_id}`);
  await expect(oldCard).toContainText('Garlic Naan', { timeout: 15_000 });
  await expect(pass.locator('article.pc')).toHaveCount(1);
});
