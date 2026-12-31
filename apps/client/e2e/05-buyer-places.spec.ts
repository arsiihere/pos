import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { lineIds, Person } from './05-manager-qa24-shared';
import { bootGoldenHub, PEOPLE, type GoldenHub } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { en as EN } from '../src/i18n/en';
import { ur as UR } from '../src/i18n/ur';

// ⚠️ 05 v1.0.114 BD-1, BD-5 (08e QA P9-75, P9-76): a bill above the buyer details' amount, at every place that closes one, at
// 1280, 800 and 390: the form stands on top with its Skip in reach, no raw "{threshold}", and after Skip the bill closes once.
//   desk  Final bill · a bill split in two · a token from an earlier day
//   page  the older bill page (#/bill)
// The takeaway pay panel: 05-desk-buyer. Delivery, Pay first: 12-delivery-pay-panel. The rider: 12-delivery-settle-buyer.
// A new step: one more PLACE, with its own order. On one golden hub at the counter (kiosk).

test.describe.configure({ mode: 'default' });
test.setTimeout(45_000);
const SIZES = [
  { width: 1280, height: 800 },
  { width: 800, height: 1280 },
  { width: 390, height: 844 },
] as const;
const PLACES = ['final', 'split', 'carried', 'page'] as const;
let g: GoldenHub;
let sana: Person;
let n = 0;
let big = false; // the two bills of six figures are there
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
  await g.setBuyerLimit(100);
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

const events = (type: string) => g.hub.deps.db.prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;
async function place(request: APIRequestContext): Promise<{ order_id: string; token: number }> {
  const order_id = `BUYP-${process.pid}-${++n}`;
  const r = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Chai', 2]]) });
  return { order_id, token: r.token };
}
/** the form on top, whole, with its Skip; no raw word anywhere; then Skip */
async function skip(p: Page, lang: 'en' | 'ur', shot: string): Promise<void> {
  const T = lang === 'ur' ? UR : EN;
  const dlg = p.locator('.dlg').filter({ has: p.locator('.b5-in.text') });
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await p.waitForTimeout(400); // the form's own opening
  await p.screenshot({ path: test.info().outputPath(`buyer-${shot}.png`) });
  await expect(p.locator('body')).not.toContainText('{threshold}');
  const button = dlg.getByRole('button', { name: T['billing.buyer.refuses'] });
  // the desk is wider than a screen held upright: the focus moves it to Final bill, and the form must be there too
  const sides = await dlg.evaluate((el) => [el.getBoundingClientRect().left >= 0, el.getBoundingClientRect().right <= innerWidth]);
  expect(sides, 'the form is whole between the sides of the screen').toEqual([true, true]);
  const onTop = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(onTop, 'Skip is on the page and nothing lies over it').toBe(true);
  await button.click();
  await expect(dlg).toHaveCount(0);
}

for (const size of SIZES)
  for (const [i, at] of PLACES.entries()) {
    const lang = (i + SIZES.indexOf(size)) % 2 === 0 ? 'en' : 'ur';
    test(`[05 v1.0.114 BD-1; QA P9-75, P9-76] ${at} at ${size.width} (${lang}): the form with Skip on top, then closed once`, async ({ browser, request }) => {
      const T = lang === 'ur' ? UR : EN;
      sana = await new Person(g, 'sana', g.counter1).signIn(request); // the screen's own sign-in ends this one: commands first
      if (n === 0) await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
      const { order_id, token } = await place(request);
      if (at === 'split') await sana.ok(request, 'SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
      if (at === 'carried') g.hub.deps.db.prepare("UPDATE orders SET business_date = date(business_date, '-1 day') WHERE order_id = ?").run(order_id);
      if (at === 'page') {
        const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
        const due = bill.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
        await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
      }
      const before = { waived: events('BuyerIdWaived'), closed: events('InvoiceIssued'), paid: events('PaymentAdded') };
      const parts = at === 'split' ? 2 : 1;
      const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: size, lang });
      const p = c.page;
      await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
      if (at === 'page') {
        await p.evaluate((id) => (window.location.hash = `#/bill?order_id=${id}`), order_id);
        await p.getByRole('button', { name: T['billing.buyer.add'] }).first().click();
        await skip(p, lang, `${at}-${size.width}`);
        await p.getByRole('button', { name: T['billing.close'] }).first().click();
      } else {
        await p.evaluate(() => (window.location.hash = '#/bills'));
        await p.locator('.dk-row').filter({ has: p.locator('.dk-id', { hasText: new RegExp(`(^|\\D)${token}(\\D|$)`) }) }).first().click();
        await p.waitForTimeout(700); // DU-14
        for (let part = 0; part < parts; part += 1) {
          await p.screenshot({ path: test.info().outputPath(`desk-${at}-${size.width}-${part}.png`) });
          const note = p.locator('.tk-notes button').first();
          if (!(await note.isVisible().catch(() => false))) await p.keyboard.press('/');
          await note.click();
          await p.locator('.dk-paid').click();
          if (part === 0) {
            await skip(p, lang, `${at}-${size.width}`);
            expect(events('PaymentAdded'), 'no money before the answer').toBe(before.paid);
            if (!(await note.isVisible().catch(() => false))) await p.keyboard.press('/');
            await note.click();
            await p.locator('.dk-paid').click();
          }
          await expect.poll(() => events('InvoiceIssued'), { timeout: 15_000 }).toBe(before.closed + part + 1);
          if (part + 1 < parts) await p.waitForTimeout(1_500);
        }
      }
      await expect.poll(() => events('InvoiceIssued'), { timeout: 15_000 }).toBe(before.closed + parts);
      expect(events('BuyerIdWaived')).toBe(before.waived + 1);
      expect(events('PaymentAdded')).toBe(before.paid + (at === 'page' ? 0 : parts));
      await c.context.close();
    });
  }

// ⚠️ 05 v1.0.114 BD-6 (08e QA P9-79): Change split counted from person 1's share, not from the bill, and was always refused
test('[05 v1.0.114 BD-6; QA P9-79] split by amount, then Change split by amount: the whole bill is shared again', async ({ browser, request }) => {
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  if (n === 0) await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
  const { token } = await place(request);
  const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: SIZES[0], lang: 'en' });
  const p = c.page;
  await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
  await p.evaluate(() => (window.location.hash = '#/bills'));
  await p.locator('.dk-row').filter({ has: p.locator('.dk-id', { hasText: new RegExp(`(^|\\D)${token}(\\D|$)`) }) }).first().click();
  const split = async (first: string, last: string) => {
    await p.locator('.tk-sheet').getByRole('button', { name: 'By amount' }).click();
    await p.locator('.tk-sheet .dk-in input').first().fill(first);
    await expect(p.locator('.tk-sheet')).toContainText('Rs 268');
    await expect(p.locator('.tk-sheet')).toContainText(`last pays Rs ${last}`);
    await p.locator('[data-split-go]').click();
    await expect(p.locator('[data-split-go]')).toHaveCount(0);
    await expect(p.locator('[data-person="1"]')).toContainText(`Rs ${first}`);
    await expect(p.locator('[data-person="2"]')).toContainText(`Rs ${last}`);
  };
  await p.waitForTimeout(700);
  await p.keyboard.press('s');
  await split('100', '168');
  await p.getByRole('button', { name: 'Change split' }).click();
  await split('200', '68');
  await c.context.close();
});

// ⚠️ 05 v1.0.114 BD-6 (08e QA P9-80): a card total or "Still to pay" of six figures lost its last digits under the list
for (const size of SIZES)
  for (const lang of ['en', 'ur'] as const)
    test(`[05 v1.0.114 BD-6; QA P9-80] six figures under the desk's list at ${size.width} (${lang}): every digit is there`, async ({ browser, request }) => {
      sana = await new Person(g, 'sana', g.counter1).signIn(request);
      if (n === 0) await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
      if (!big) {
        big = true;
        // a card bill of six figures, and one still to pay
        for (const pay of [true, false]) {
          const order_id = `BUYP-${process.pid}-${++n}`;
          await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, [['Paye', 99], ['Beef Nihari', 99]]) });
          if (!pay) continue;
          const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
          const due = bill.totals_by_mode.find((m) => m.mode_id === 'card')!.total_minor;
          expect(due).toBeGreaterThan(10_000_000);
          await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: due, expected_due_minor: due, reference: `BP${String(n).padStart(4, '0')}` });
        }
      }
      const c = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: size, lang });
      const p = c.page;
      await ui.signIn(p, PEOPLE.sana.name, PEOPLE.sana.pin);
      await p.evaluate(() => (window.location.hash = '#/bills'));
      const strip = p.locator('.dk-take');
      await expect(strip.locator('.money').last()).toContainText(/\d{3},\d{3}/, { timeout: 15_000 });
      await expect(strip.locator('.money').first()).toContainText(/\d{3},\d{3}/);
      await strip.screenshot({ path: test.info().outputPath(`take-${lang}-${size.width}.png`) });
      const cut = await strip.evaluate((el) =>
        [...el.querySelectorAll('.money')].filter((x) => {
          const range = document.createRange();
          range.selectNodeContents(x);
          const r = range.getBoundingClientRect();
          const cell = x.parentElement!.getBoundingClientRect();
          return r.left < cell.left - 0.5 || r.right > cell.right + 0.5;
        }).map((x) => x.textContent),
      );
      expect(cut).toEqual([]);
      await c.context.close();
    });
