import { expect, test } from '@playwright/test';
import { money } from '../src/features/staff/orders/money';
import { AREAS, d, deliveryFile, escapeRe, menuTile, newDelivery, newestAlert, orderOf, panel, PEOPLE, Person, plain, screen, sendButton, sentCard, tr, ids, VIEWPORT } from './12-delivery-shared';

// 12 DELIVERY END TO END · file a: taking a call at the counter (12 v1.5 §8 "Delivery — New order", frames OrderNew,
// OrderNewCustomer, OrderRegular, OrderEnglish, OrderPayFirst, OrderPermitWait, OrderSent; §10 tests 1, 6, 24, 63, 64,
// 70, 71; owner 2026-12-20, CLAUDE.md pipeline 9). The kiosk project runs it (the counter takes the calls) on its OWN fresh
// hub (12-delivery-shared.ts `deliveryFile`); the steps run in order and later ones read earlier ones' customers
// (a1 saves Ahmed's address, a2 calls back with it).
// HOW TO ADD A STEP: append a test here while this file runs under ~3 min on CI (tools/ci/e2e-timings.json, kiosk);
// when it is full, start 12-delivery-c (this header + deliveryFile('kiosk')) and add it to tools/ci/e2e-timings.json
// after its first CI run (`12-` is in the lane set of tools/ci/e2e-shard.mjs). A step needing an earlier step's state
// goes into that step's file, or builds it through the screens / commands (never written to the DB). Helpers go into
// 12-delivery-shared.ts.
// FAIL FIRST: a round's new steps take its flag — `const DL_<ROUND>_FAIL_FIRST = process.env['DL_<ROUND>_FAIL_FIRST'] === '1';`
// and `test.fail(DL_<ROUND>_FAIL_FIRST, '<ids>: fails on the base (fail first)')` as the step's first line; the plain run
// is the gate.

deliveryFile('kiosk');

const AHMED = { phone: '03001112222', name: 'Ahmed Raza', address: 'House 9, Lane 2' };

test('[12 v1.5 §8 a1 · tests 1, 63, 64, 70] a new number: area found by its nickname, an Urdu address stopped at the field, "they give 5,000" → the change; Send → D-label, name, door time', async ({ browser }) => {
  const s = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const page = s.page;
    await newDelivery(page);
    await menuTile(page, 'Naan').click();
    await expect(page.locator('[data-delivery-missing="phone"]')).toBeVisible();
    await page.locator('input[name="delivery_phone"]').fill(AHMED.phone);
    await expect(page.locator('[data-new-number]')).toBeVisible();
    await page.locator('input[name="delivery_name"]').fill(AHMED.name);
    await panel(page).getByRole('radio', { name: tr('dl.new_address') }).check();
    // DR-4: "clock" finds Old Town by its nickname Clock Tower; Lake City is not offered
    await page.locator('input[name="delivery_area_search"]').fill('clock');
    const area = page.locator('select[name="delivery_area"]');
    await expect(area.locator('option:not([disabled])')).toHaveText([AREAS.old.name]);
    await area.selectOption(AREAS.old.area_id);
    // DR-10: the printers print English letters only — the field says so and Send stays off
    await page.locator('input[name="delivery_address_text"]').fill('گلبرگ');
    await expect(page.locator('[data-not-printable="address"]')).toHaveText(tr('dl.v15.english_only'));
    await expect(sendButton(page)).toBeDisabled();
    await page.locator('input[name="delivery_address_text"]').fill(AHMED.address);
    await expect(page.locator('[data-not-printable]')).toHaveCount(0);
    // the area's charge (Old Town has no rule: the default Rs 150)
    await expect(page.locator('[data-delivery-charge] b')).toHaveText(money(15_000));
    // DR-3: "they give Rs 5,000" → the change to bring = 5,000 − (Naan + charge)
    const due = 3_000 + 15_000;
    await page.locator('[data-tender-preset]', { hasText: money(500_000) }).click();
    await expect(page.locator('[data-change] b')).toHaveText(money(500_000 - due));
    await expect(page.locator('[data-read-back]')).toContainText(`${AHMED.name}, ${AREAS.old.name}, ${AHMED.address}`);
    // ⚠️ 12 v1.6 §8 (QA bug 3, owner 2026-12-20: delivery = the takeaway screen): the cart, the total and Send stay on
    // the screen with the whole form filled; the read-back names the lines (bug 6)
    await expect(page.locator('[data-read-back-items]')).toContainText('1× Naan');
    await expect(sendButton(page)).toBeInViewport();
    await expect(page.locator('[data-delivery-total]')).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath('delivery-order-kiosk.png') });
    await sendButton(page).click();
    const sent = await sentCard(page);
    expect(sent.label).toMatch(/^D\d+$/);
    expect(sent.line).toMatch(new RegExp(`^${escapeRe(AHMED.name)} · ${escapeRe(tr('dl.sent_by', { time: '' }))}\\d`));
    // the hub kept the tender and saved Ahmed's address for next time
    const row = d.hub.deps.db.prepare('SELECT pays_with_minor FROM delivery_keys WHERE root_order_id = ?').get(orderOf(sent.label)) as { pays_with_minor: number | null } | undefined;
    expect(row?.pays_with_minor).toBe(500_000);
  } finally {
    await s.context.close();
  }
});

test('[12 v1.5 §8 a2 · tests 6, 71; DR-8] a regular calls back: the card, the order count, the saved address in its area; read-back; Send; the kitchen ticket says CASH AT DOOR', async ({ browser }) => {
  const s = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const page = s.page;
    await newDelivery(page);
    await menuTile(page, 'Naan').click();
    await page.locator('input[name="delivery_phone"]').fill(AHMED.phone);
    await expect(page.locator('[data-customer-name] b')).toHaveText(AHMED.name);
    await expect(page.locator('[data-orders-count]')).toBeVisible();
    // a1's order is still waiting: DR-11's banner offers to add to it; this caller wants a new one
    await expect(page.locator('[data-open-delivery]')).toHaveCount(1);
    const saved = panel(page).locator('label.tk-opt', { hasText: AHMED.address });
    // ⚠️ 12 v1.6 §8 (QA bug 7): the saved address is already picked
    await expect(saved.getByRole('radio')).toBeChecked();
    await expect(page.locator('[data-delivery-charge] b')).toHaveText(money(15_000));
    await expect(page.locator('[data-read-back]')).toContainText(`${AREAS.old.name}, ${AHMED.address}`);
    await expect(page.locator('[data-read-back]')).toContainText(tr('dl.v15.cash'));
    await sendButton(page).click();
    const sent = await sentCard(page);
    // ⚠️ 12 v1.6 §8 (QA bug 14): a repeat caller's name is on the sent card (the hub keeps it too)
    expect(sent.line.startsWith(`${AHMED.name} · `)).toBe(true);
    const order_id = orderOf(sent.label);
    void order_id;
    const ticket = await d.ticketFor(sent.label);
    expect(plain(ticket)).toContain('CASH AT DOOR');
  } finally {
    await s.context.close();
  }
});

test('[12 v1.5 §8 a3 · tests 24, 67] a blacklisted number pays first; the cashier asks a manager to allow cash once; the manager approves on his own desk; COD Send', async ({ browser, request }) => {
  // setup through commands: Sara is a customer the manager blacklisted for refusing an order
  const manager = new Person('manager', d.managerKiosk).open();
  const customer_id = ids.next();
  const phone = '03004445555';
  expect((await manager.command(request, 'CreateCustomer', { customer_id, phone, name: 'Sara Khan' })).status).toBe(200);
  expect((await manager.command(request, 'BlacklistCustomer', { customer_id, entry_id: ids.next(), reason: 'refused' })).status).toBe(200);
  expect((await manager.command(request, 'AddCustomerAddress', { customer_id, address_id: ids.next(), area_id: AREAS.lake.area_id, address_text: 'Plot 4, Block C', label: 'home' })).status).toBe(200);

  const s = await screen(browser, d.counter, 'cashier', VIEWPORT.kiosk);
  try {
    const page = s.page;
    await newDelivery(page);
    await menuTile(page, 'Naan').click();
    await page.locator('input[name="delivery_phone"]').fill(phone);
    const payFirst = page.locator('[data-pay-first]');
    await expect(payFirst).toContainText(tr('dl.pay_first'));
    await expect(payFirst).toContainText(tr('dl.reason.refused'));
    // cash is off: Pay first only
    await expect(panel(page).getByRole('button', { name: tr('dl.cod') })).toBeDisabled();
    await panel(page).locator('label.tk-opt', { hasText: 'Plot 4' }).getByRole('radio').check();
    // Lake City's rule: Rs 100
    await expect(page.locator('[data-delivery-charge] b')).toHaveText(money(10_000));
    await payFirst.getByRole('button', { name: tr('dl.ask_cash') }).click();
    await expect(payFirst.locator('[data-permit="pending"]')).toBeVisible();
    // the manager answers on his own (listed) desk with his PIN
    const answer = await manager.command(request, 'AnswerRequest', { alert_id: newestAlert('blacklisted_cod'), decision: 'approve', method: 'pin', pin: PEOPLE.manager.pin });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    // ⚠️ 12 v1.5 §8 (owner 2026-12-20): the counter reads the answer at once, on its own request's 01d `alert_closed`
    // frame (01d §6.2 (10)); the 15 s poll (PERMIT_POLL_MS) is only the fallback, so 5 s here proves the fast path
    await expect(payFirst.locator('[data-permit="approved"]')).toHaveText(tr('dl.cash_allowed'), { timeout: 5_000 });
    await panel(page).getByRole('button', { name: tr('dl.cod') }).click();
    await sendButton(page).click();
    const sent = await sentCard(page);
    const order_id = orderOf(sent.label);
    const key = d.hub.deps.db.prepare('SELECT pay_plan FROM delivery_keys WHERE root_order_id = ?').get(order_id) as { pay_plan: string };
    expect(key.pay_plan).toBe('cod');
    expect(d.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'BlacklistedCodUsed' AND json_extract(payload, '$.order_id') = ?`).pluck().get(order_id)).toBe(1);
  } finally {
    await s.context.close();
  }
});
