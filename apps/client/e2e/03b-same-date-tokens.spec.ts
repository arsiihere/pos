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
  // ⚠️ 08e QA P9-65: the counter names the carried token with its day, wherever it names it
  const dated = new RegExp(`1 · ${Number(day)} [A-Z][a-z]{2}`);
  await expect(counter.locator('.tk-banner--adding'), 'adding to the carried token').toContainText(dated);
  await counter.getByRole('button', { name: 'Tandoor', exact: true }).click();
  await menuTile(counter, 'Garlic Naan').click();
  await counter.getByRole('button', { name: new RegExp(`^Add to token 1 · ${Number(day)} [A-Z][a-z]{2}`) }).click();
  await expect.poll(() => g.hub.deps.db.prepare('SELECT bill_key FROM orders ORDER BY placed_at DESC LIMIT 1').pluck().get(), { timeout: 15_000 }).toBe(`takeaway:${old.order_id}`);
  await expect(oldCard).toContainText('Garlic Naan', { timeout: 15_000 });
  await expect(pass.locator('article.pc')).toHaveCount(1);

  // the pay panel's head (the addition is not paid)
  await expect(oldRow).toContainText('Due', { timeout: 15_000 });
  await oldRow.click();
  await counter.locator('section.tk-drawer').getByRole('button', { name: /^Take payment/ }).click();
  await expect(counter.locator('.tk-paypanel .tk-pay__h')).toContainText(dated);
  await counter.locator('.tk-paypanel').getByRole('button', { name: /^Exact/ }).click();
  await counter.keyboard.press('Enter');
  await counter.locator('.tk-paypanel').getByRole('button', { name: /^Next/ }).click();
  await expect(counter.locator('.tk-paypanel')).toHaveCount(0);
  // the order view a ready call opens, and the ready call itself
  await counter.evaluate((id) => (window.location.hash = `#/orders/${id}`), old.order_id);
  await expect(counter.locator('section.tv .tv__h')).toContainText(dated, { timeout: 15_000 });
  await counter.evaluate(() => (window.location.hash = '#/takeaway'));

  // ⚠️ 08e QA P9-64: in Urdu the carried token's day never touches its number ("2 7 March" was read as 27). On the Pass and on
  // the kitchen screen, one digit and two: read from the right, the number, a dot, then the day.
  await pass.goto(`${g.baseURL}/staff/?lang=ur`);
  await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(oldCard).toBeVisible({ timeout: 20_000 });
  for (const n of ['1', '12']) {
    const seen = await oldCard.locator('.pc__n').evaluate((el, num) => {
      const text = [...el.childNodes].find((x) => x.nodeType === 3 && /\d/.test(x.textContent ?? ''))!;
      text.textContent = text.textContent!.replace(/\d+/, num);
      const at = text.textContent.search(/\d/);
      const digits = document.createRange();
      digits.setStart(text, at);
      digits.setEnd(text, at + num.length);
      const small = el.querySelector('small')!;
      return { gap: digits.getBoundingClientRect().left - small.getBoundingClientRect().right, dot: getComputedStyle(small, '::before').content, cut: el.scrollWidth > el.clientWidth + 1 };
    }, n);
    expect(seen.gap, `Token ${n}: the day stands left of the number, apart from it`).toBeGreaterThanOrEqual(4);
    expect(seen.dot, 'a dot between them').toContain('·');
    expect(seen.cut, 'nothing cut').toBe(false);
  }
  await oldCard.screenshot({ path: test.info().outputPath('carried-pass-ur.png') });

  // its bag ready: the counter's call and the word after Hand over name the day too
  await pass.goto(`${g.baseURL}/staff/?lang=en`);
  await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(oldCard).toBeVisible({ timeout: 20_000 });
  const lines = g.hub.deps.db.prepare("SELECT l.order_item_id AS id, l.order_id FROM order_lines l JOIN orders o ON o.order_id = l.order_id WHERE o.bill_key = ? AND l.line_kind = 'item'").all(`takeaway:${old.order_id}`) as Array<{ id: string; order_id: string }>;
  for (const type of ['ItemStarted', 'ItemDone'] as const) {
    const at = g.hub.clock.branchNow();
    g.hub.deps.writer.run((tx) =>
      tx.append(lines.map((l) => ({ stream_type: 'order', stream_id: l.order_id, event_type: type, schema_version: 1, payload: { order_item_id: l.id, [type === 'ItemStarted' ? 'started_at' : 'done_at']: at, source: 'tap' }, occurred_at: at, actor_id: null, device_id: 'hub' }) as EventDraft)),
    );
    g.minutes(1);
  }
  await oldCard.locator('.pc__f .btn--ready').click();
  await expect(counter.locator('.abns .abn', { hasText: 'Bag ready' })).toContainText(new RegExp(`Token ${dated.source}`), { timeout: 15_000 });
  await counter.screenshot({ path: test.info().outputPath('carried-call.png') });
  // ⚠️ QA P9-70: its first order handed over, today's addition is what is left: still the carried token, with its day
  await new Api(g, 'imran', g.imranPhone).command(request, 'MarkServed', { lines: [{ order_id: old.order_id, order_item_ids: lines.filter((l) => l.order_id === old.order_id).map((l) => l.id) }] });
  await expect.poll(() => served(old.order_id)).toBe(1);
  await expect(counter.locator('.tk-qr', { hasText: 'Garlic Naan' })).toHaveCount(1, { timeout: 20_000 });
  await expect(counter.locator('.tk-qr', { hasText: 'Garlic Naan' })).not.toContainText('Chicken Handi');
  await expect(oldRow, 'under From earlier days, with its date').toHaveCount(1);
  await expect(oldRow).toContainText(dated);
  await oldRow.click();
  await counter.locator('section.tk-drawer').getByRole('button', { name: /^Hand over all/ }).click();
  await expect(counter.locator('.tk-toast--ok')).toContainText(dated);
});

// ⚠️ 05 v1.0.117 HO-1 (rider QA R-90): the counter's own "Hand over all" with both Token 1s ready: it gives the food of the
// token whose window is open, never the other customer's. Proof only: TR-1 repaired it.
test('[02b TR-1; rider QA R-90] two Token 1s of one date, both ready: "Hand over all" at the counter gives one customer their food, then the other', async ({ browser, request }) => {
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
  const lines = g.hub.deps.db.prepare("SELECT order_item_id AS id, order_id FROM order_lines WHERE order_id IN (?, ?) AND line_kind = 'item'").all(old.order_id, fresh.order_id) as Array<{ id: string; order_id: string }>;
  expect(lines).toHaveLength(2);
  for (const type of ['ItemStarted', 'ItemDone'] as const) {
    const at = g.hub.clock.branchNow();
    g.hub.deps.writer.run((tx) =>
      tx.append(lines.map((l) => ({ stream_type: 'order', stream_id: l.order_id, event_type: type, schema_version: 1, payload: { order_item_id: l.id, [type === 'ItemStarted' ? 'started_at' : 'done_at']: at, source: 'tap' }, occurred_at: at, actor_id: null, device_id: 'hub' }) as EventDraft)),
    );
    g.minutes(1);
  }

  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: VIEW });
  screens.push(s);
  const counter = s.page;
  await ui.signIn(counter, PEOPLE.sana.name, PEOPLE.sana.pin);
  await takeawayTab(counter);
  // today's stands under "Ready", the carried one under its day
  const carried = counter.locator('.tk-qr', { has: counter.locator('[data-carried]') });
  const today = counter.locator('.tk-rt');
  await expect(today).toHaveCount(1, { timeout: 20_000 });
  await expect(carried).toHaveCount(1);
  const window_ = counter.locator('section.tk-drawer');

  await today.locator('button').first().click();
  await expect(window_).toContainText('Kheer');
  await expect(window_, "the other customer's food is not in this window").not.toContainText('Chicken Handi');
  await window_.getByRole('button', { name: /^Hand over all/ }).click();
  await expect.poll(() => served(fresh.order_id), { timeout: 15_000 }).toBe(1);
  expect(served(old.order_id), 'the old token keeps its food').toBe(0);
  await expect(today).toHaveCount(0, { timeout: 20_000 });

  await carried.click();
  await expect(window_).toContainText('Chicken Handi');
  await window_.getByRole('button', { name: /^Hand over all/ }).click();
  await expect.poll(() => served(old.order_id), { timeout: 15_000 }).toBe(1);
  await expect(carried).toHaveCount(0, { timeout: 20_000 });
});
