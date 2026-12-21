import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { bootGoldenHub, PEOPLE, type GoldenHub } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { answerDialog, dineIn, imranPhone, lineIds, Person, PHONE, WIDE } from './05-manager-qa24-shared';

// ⚠️ QA25 manager lane (docs/reviews/00-qa25.md; 01d v1.3.38 QA25-3, 05 v1.0.90 QA25-9, -10, -11), on one fresh golden
// hub; Imran on his own phone, Sana and Imran at the counter, in real browsers:
// - QA25-11: Close the day › Card totals — Save never moves while typing, saving or "Matches" (1568 and 390); the
//   discount sheet's button never moves while its hint changes.
// - QA25-10: a pay-later token still being made is in To pay (Waiting to pay), "Pay later · being made", counted.
// - QA25-9: a 1 × line of an equal split whose two shares were returned reads "returned", never "2 returned".
// - QA25-3: two requests on the phone (390 and 1568) and on the counter: one stack, the newest on top, "+1 waiting",
//   still there after the 6 s banner time; answering the top shows the older one.
// Fail first: each test fails on 2a8c8cd5 at its QA25 assertion.
// Add a step: a new test at the end, on its own table (T6, T7, … are free).

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
test.use({ actionTimeout: 15_000 });

let g: GoldenHub;
let owais: Person;
let sana: Person;
let imran: Person;
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootGoldenHub();
  owais = await new Person(g, 'owais', g.tablet).signIn(request);
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  imran = await new Person(g, 'imran', g.imranPhone).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(async ({ request }) => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own golden hub; the viewports are set per test');
  // a test that signs Sana in on the counter's screen (Imran on his phone's) replaces that person's command session on
  // the device: each test starts with fresh ones (Sana's shift stays open)
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  imran = await new Person(g, 'imran', g.imranPhone).signIn(request);
});

let oseq = 0;
type View = { totals_by_mode: Array<{ mode_id: string; total_minor: number }>; splits: Array<{ split_no: number; dues_by_mode?: Array<{ mode_id: string; due_minor: number }>; totals: { as_paid: { total_minor: number } } }> };

/** Sana keys a takeaway (made by the kitchen) and pays it whole by `mode`; its invoice */
async function paidToken(request: APIRequestContext, lines: Array<[string, number]>, mode: string): Promise<{ order_id: string; invoice_id: string; total: number }> {
  const order_id = `QA25-TK-${process.pid}-${++oseq}`;
  await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  const due = (await sana.query<View>(request, `bill?order_id=${order_id}`)).totals_by_mode.find((m) => m.mode_id === mode)!.total_minor;
  await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: mode, direction: 'in', amount_minor: due, expected_due_minor: due, ...(mode === 'cash' ? { tendered_minor: due } : { reference: `QA25X${oseq}` }) });
  const total = (await sana.query<View>(request, `bill?order_id=${order_id}`)).splits[0]!.totals.as_paid.total_minor;
  const { invoice_id } = await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: total });
  return { order_id, invoice_id, total };
}

/** the box of `el`, rounded (sub-pixel noise is no move) */
const box = async (el: Locator) => {
  const b = (await el.boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};
/** `el` is still where it was at `start` (±1 px) */
async function stays(el: Locator, start: { x: number; y: number; w: number; h: number }, what: string): Promise<void> {
  const now = await box(el);
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(now[k] - start[k]), `${what}: the button moved (${k} ${start[k]} → ${now[k]})`).toBeLessThanOrEqual(1);
}

test('[05 v1.0.90 QA25-11] Close the day › Card totals (1568 and 390): Save never moves — typing short / extra / not whole rupees, Saving…, "Matches" beside it', async ({ browser, request }) => {
  const paid = await paidToken(request, [['Chicken Karahi — Full', 1]], 'card');
  const pos = paid.total / 100;
  for (const vp of [WIDE, PHONE]) {
    const phone = await imranPhone(browser, g, vp);
    try {
      await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
      const row = phone.page.locator('[data-card-method="card"]');
      const save = row.locator('[data-card-save]');
      await expect(save).toBeVisible({ timeout: 15_000 });
      await save.scrollIntoViewIfNeeded();
      const input = row.locator('input[inputmode="numeric"]');
      const start = await box(save);
      const at = (what: string) => stays(save, start, `QA25-11 ${vp.width}: ${what}`);
      await input.fill(String(pos - 10));
      await expect(row.getByText(/Short/)).toBeVisible();
      await at('short');
      await input.fill(String(pos + 10));
      await expect(row.getByText(/Extra/)).toBeVisible();
      await at('extra');
      await input.fill('12.5');
      await expect(row.locator('[data-whole-rupees]')).toBeVisible();
      await at('whole rupees only');
      await input.fill(String(pos));
      await at('matching typed');
      if (!(await row.getByText('Matches', { exact: true }).isVisible())) {
        await save.click();
        await at('saving');
      }
      const matches = row.getByText('Matches', { exact: true });
      await expect(matches).toBeVisible({ timeout: 10_000 });
      await at('"Matches"');
      // beside it: after Save, on its line
      const m = await box(matches);
      expect(m.x, `QA25-11 ${vp.width}: "Matches" after Save`).toBeGreaterThanOrEqual(start.x + start.w);
      expect(Math.abs(m.y + m.h / 2 - (start.y + start.h / 2)), `QA25-11 ${vp.width}: "Matches" on Save's line`).toBeLessThanOrEqual(start.h / 2);
      expect(await save.textContent()).toBe('Save');
    } finally {
      await phone.context.close();
    }
  }
});

/** the counter, signed in as `who`, on `hash` */
async function counter(browser: Parameters<typeof imranPhone>[0], who: 'sana' | 'imran', hash: string) {
  const s = await ui.screenOn(browser, g.baseURL, who === 'sana' ? g.counter1 : g.counter2, { viewport: { width: 1920, height: 1080 } });
  await ui.signInLanded(s.page, PEOPLE[who].name, PEOPLE[who].pin); // lane-05 flaky-01: the landing first, then `hash`
  await s.page.evaluate((h) => (window.location.hash = h), hash);
  return s;
}

test('[05 v1.0.90 QA25-11] the discount sheet: Ask a manager never moves while its hint changes (a reason that needs a note, the note, over the cap)', async ({ browser, request }) => {
  const order_id = `QA25-DS-${process.pid}`;
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Chicken Karahi — Full', 1]]) });
  await g.setBilling({ max_discount_pct: 20 });
  const s = await counter(browser, 'sana', '#/bills');
  try {
    const page = s.page;
    await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
    await page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${token}$`) }) }).first().click();
    await page.locator('.dk-acts .tk-btn', { hasText: 'Discount' }).click();
    const ask = page.locator('[data-disc-ask]');
    await expect(ask).toBeVisible();
    const start = await box(ask);
    const at = (what: string) => stays(ask, start, `QA25-11 discount: ${what}`);
    await page.getByRole('button', { name: 'Percent', exact: true }).click();
    await page.locator('input[aria-label="Percent"]').fill('10');
    await at('10 %');
    await page.getByRole('button', { name: 'Other', exact: true }).click();
    await expect(page.locator('[data-disc-need-note]')).toBeVisible();
    await at('"Add a note"');
    await page.locator('[data-disc-note]').fill('Regular guest');
    await at('the note typed');
    await page.locator('input[aria-label="Percent"]').fill('25');
    await expect(page.locator('[data-disc-cap]')).toBeVisible({ timeout: 10_000 });
    await at('over the cap');
  } finally {
    await s.context.close();
    await g.setBilling({ max_discount_pct: 100 });
  }
});

test('[05 v1.0.90 QA25-11] the cash pay panel: Paid never moves while "Customer gave" is typed (short, more)', async ({ browser, request }) => {
  const order_id = `QA25-CS-${process.pid}`;
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Chicken Karahi — Full', 1]]) });
  const s = await counter(browser, 'sana', '#/bills');
  try {
    const page = s.page;
    await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
    await page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${token}$`) }) }).first().click();
    await page.locator('.dk-method[data-method="cash"]').click();
    const paid = page.locator('[data-paid]');
    await expect(paid).toBeVisible();
    const start = await box(paid);
    const at = (what: string) => stays(paid, start, `QA25-11 cash: ${what}`);
    // the counter types "Customer gave" on its keys (the keypad shows what is typed)
    for (const [keys, what] of [['100', 'short'], ['00', 'more']] as const) {
      await page.keyboard.type(keys);
      await expect(page.locator('[data-typed-box="gave"]')).toBeVisible();
      await page.waitForTimeout(300);
      await at(what);
    }
    await expect(paid, 'more than due: Paid').toContainText('Final bill'); // ⚠️ owner D-12 2026-12-21 (QA R3-16): no adapter → 'Final bill' (was 'Paid')
  } finally {
    await s.context.close();
  }
});

test('[05 v1.0.90 QA25-10] To pay lists a pay-later token still being made — "Pay later · being made", counted in To pay', async ({ browser, request }) => {
  const order_id = `QA25-PL-${process.pid}`;
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Halwa Puri', 1]]) });
  // ⚠️ 05 v1.0.91 QA26-11: a kitchen line (was Chai alone — a counter item, ready now: that token reads "Pay later · ready")
  const s = await counter(browser, 'sana', '#/bills');
  try {
    const page = s.page;
    const row = page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${token}$`) }) }).first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row, 'QA25-10: marked').toContainText('Pay later · being made');
    const heading = await row.evaluate((el) => {
      let e: Element | null = el.previousElementSibling;
      while (e !== null && !e.classList.contains('tk-sec')) e = e.previousElementSibling;
      return (e?.textContent ?? '').replace(/\d+/g, '').trim();
    });
    expect(heading, 'QA25-10: under Waiting to pay').toMatch(/^Waiting to pay/);
    const count = Number(await page.locator('.dk-seg button').first().locator('.tk-chip').textContent());
    const rows = await page.locator('[data-row]').evaluateAll((els) =>
      els.filter((el) => {
        let e: Element | null = el.previousElementSibling;
        while (e !== null && !e.classList.contains('tk-sec')) e = e.previousElementSibling;
        return !/Still eating/.test(e?.textContent ?? '');
      }).length,
    );
    expect(count, 'QA25-10: the To pay chip counts every row it lists to pay').toBe(rows);
  } finally {
    await s.context.close();
  }
});

test('[05 v1.0.90 QA25-9] 1 × Halwa Puri on an equal split, both shares returned: the desk reads "returned", never "2 returned"', async ({ browser, request }) => {
  const t = await dineIn(g, request, owais, 'T6', [['Halwa Puri', 1], ['Chai', 1]]);
  const ref = { seating_id: t.seating_id };
  await sana.ok(request, 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 });
  const invoices: string[] = [];
  for (const split_no of [1, 2]) {
    const v = await sana.query<View>(request, `bill?seating_id=${t.seating_id}`);
    const due = v.splits.find((x) => x.split_no === split_no)!.dues_by_mode!.find((d) => d.mode_id === 'cash')!.due_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
    const total = (await sana.query<View>(request, `bill?seating_id=${t.seating_id}`)).splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor;
    invoices.push((await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor: total })).invoice_id);
  }
  for (const invoice_id of invoices) {
    const asked = await sana.ok<{ pending: { alert_id: string } }>(request, 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: `${t.order_id}-L0`, units: 1 }], reason_code: 'cold' });
    await imran.ok(request, 'AnswerRequest', { alert_id: asked.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  }
  const s = await counter(browser, 'sana', '#/bills');
  try {
    const page = s.page;
    await page.getByRole('button', { name: /^Paid · my shift/ }).click();
    await page.locator('[data-paid-row]').filter({ has: page.locator('.dk-id', { hasText: /^T6$/ }) }).first().click();
    const line = page.locator('.dk-ln').filter({ hasText: 'Halwa Puri' });
    await expect(line).toBeVisible({ timeout: 10_000 });
    await expect(line, 'QA25-9: every share back → "returned"').toContainText('returned');
    expect(await line.textContent(), 'QA25-9: never a count').not.toMatch(/\d\s*returned/);
  } finally {
    await s.context.close();
  }
});

/** Owais asks a free item on `table` (a request Imran answers): its alert */
async function comp(request: APIRequestContext, table: string): Promise<string> {
  const t = await dineIn(g, request, owais, table, [['Paye', 1]]);
  return (await owais.ok<{ alert_id: string }>(request, 'CompLine', { order_item_id: `${t.order_id}-L0`, units: 1, reason_code: 'quality' })).alert_id;
}

/** the stack's card: exactly one request card on screen, the given request on top, its "+n waiting" */
async function stackShows(page: Page, top: string, waiting: number, what: string): Promise<void> {
  const card = page.locator(`.abns .abn[data-alert="${top}"]`);
  await expect(card, `${what}: the newest request on top`).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.abns .abn[data-request-stack]'), `${what}: one stack`).toHaveCount(1);
  if (waiting === 0) await expect(page.locator('.abns [data-stack-waiting]'), `${what}: nothing under it`).toHaveCount(0);
  else await expect(page.locator('.abns [data-stack-waiting]'), `${what}: the count`).toHaveText(`+${waiting} waiting`);
}

/** ⚠️ 01d v1.3.39 IQ25-1: on the floor the stack covers no control of the side column ("Floor now"'s rows, the legend,
 * the dock): the point each one is tapped at (its centre) hits that control, never the stack */
async function coversNothing(page: Page, what: string): Promise<void> {
  // at the column's top, then scrolled to its foot (a room inside the scroller scrolls away and its rows go under the card)
  for (const end of ['top', 'foot'] as const) await coversNothingAt(page, end, `${what} (side column at its ${end})`);
  await page.evaluate(() => document.querySelector('main.dn-floor .dn-side')?.scrollTo(0, 0));
}

async function coversNothingAt(page: Page, end: 'top' | 'foot', what: string): Promise<void> {
  const hidden = await page.evaluate(async (end) => {
    const side = document.querySelector('main.dn-floor .dn-side');
    if (side === null) return ['no side column'];
    side.scrollTo(0, end === 'top' ? 0 : side.scrollHeight);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const out: string[] = [];
    for (const el of side.querySelectorAll<HTMLElement>('button, a, [role="button"], .dn-nyr')) {
      const b = el.getBoundingClientRect();
      const s = side.getBoundingClientRect();
      const y = b.top + b.height / 2;
      const x = b.left + b.width / 2;
      if (b.width === 0 || y < s.top || y > s.bottom || y > window.innerHeight) continue; // scrolled out of the column
      const hit = document.elementFromPoint(x, y);
      if (hit?.closest('.abns') != null) out.push((el.textContent ?? '').trim().slice(0, 40));
    }
    return out;
  }, end);
  expect(hidden, `${what}: the stack covers none of the side column's controls`).toEqual([]);
}

test('[01d v1.3.38 QA25-3] the phone (390, 1568): two requests → one stack, the newest on top, "+1 waiting", still there after 7 s; answering it shows the older', async ({ browser, request }) => {
  for (const [vp, tables] of [
    [PHONE, ['T2', 'T3']],
    [WIDE, ['T4', 'T5']],
  ] as const) {
    const phone = await imranPhone(browser, g, vp);
    try {
      await phone.page.evaluate(() => (window.location.hash = '#/tables'));
      const older = await comp(request, tables[0]);
      await expect(phone.page.locator(`.abns .abn[data-alert="${older}"]`)).toBeVisible({ timeout: 20_000 });
      const newer = await comp(request, tables[1]);
      await stackShows(phone.page, newer, 1, `QA25-3 ${vp.width}`);
      const stackCard = phone.page.locator('.abns .abn[data-request-stack]');
      const at = await box(stackCard);
      if (vp.width > 760) await coversNothing(phone.page, `QA25-3 ${vp.width}`);
      await phone.page.waitForTimeout(7_000);
      await stackShows(phone.page, newer, 1, `QA25-3 ${vp.width} after 7 s`);
      await stays(stackCard, at, `IQ25-1 ${vp.width}: the stack card while it shows`);
      if (vp.width > 760) await coversNothing(phone.page, `QA25-3 ${vp.width} after 7 s`);
      await phone.page.locator(`.abns .abn[data-alert="${newer}"] > .btn`).click();
      await answerDialog(phone.page, 'Paye', 'Approve', `QA25-3 ${vp.width}`);
      await stackShows(phone.page, older, 0, `QA25-3 ${vp.width}: answered → the older one`);
      await phone.page.locator(`.abns .abn[data-alert="${older}"] > .btn`).click();
      await answerDialog(phone.page, 'Paye', 'Reject', `QA25-3 ${vp.width} older`);
      await expect(phone.page.locator('.abns .abn[data-request-stack]'), `QA25-3 ${vp.width}: none left`).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await phone.context.close();
    }
  }
});

test('[01d v1.3.38 QA25-3] the counter (Imran signed in on the takeaway screen): two requests → one stack, "+1 waiting", still there after 7 s; answering it shows the older', async ({ browser, request }) => {
  const s = await counter(browser, 'imran', '#/takeaway');
  try {
    const page = s.page;
    await expect(page.locator('.osc--tk')).toBeVisible({ timeout: 15_000 });
    const older = await comp(request, 'T7');
    await expect(page.locator(`.abns .abn[data-alert="${older}"]`)).toBeVisible({ timeout: 20_000 });
    const newer = await comp(request, 'T8');
    await stackShows(page, newer, 1, 'QA25-3 counter');
    await page.waitForTimeout(7_000);
    await stackShows(page, newer, 1, 'QA25-3 counter after 7 s');
    await page.locator(`.abns .abn[data-alert="${newer}"] > .btn`).click();
    await answerDialog(page, 'Paye', 'Approve', 'QA25-3 counter');
    await stackShows(page, older, 0, 'QA25-3 counter: answered → the older one');
    await page.locator(`.abns .abn[data-alert="${older}"] > .btn`).click();
    await answerDialog(page, 'Paye', 'Reject', 'QA25-3 counter older');
    await expect(page.locator('.abns .abn[data-request-stack]'), 'QA25-3 counter: none left').toHaveCount(0, { timeout: 10_000 });
  } finally {
    await s.context.close();
  }
});
