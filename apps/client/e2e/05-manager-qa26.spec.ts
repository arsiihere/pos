import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bootGoldenHub, itemId, type GoldenHub } from './golden-fixture';
import { dineIn, imranPhone, Person, PHONE, WIDE } from './05-manager-qa24-shared';

// ⚠️ QA26 manager lane (docs/reviews/00-qa26.md; 01d / 05 QA26-3, -5, -9), on one fresh golden hub; Imran on his own
// phone, Sana at the counter, in real browsers:
// - QA26-3: a request card that arrives on (and leaves) the phone's Manager tools pages and the floor moves nothing on
//   the page (390 and 1568): every control keeps its box, and the top bar and the alert band keep theirs.
// Fail first: each test fails on dfc07568 at its QA26 assertion.
// Add a step: a new test at the end, on its own table (T6, T7, … are free).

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
async function qrPayments(request: APIRequestContext, n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    const order_id = `QA26-V-${process.pid}-${i}`;
    await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Chai'), quantity: 1 + i }] });
    const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
    const due = bill.totals_by_mode.find((m) => m.mode_id === 'easypaisa')!.total_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'easypaisa', direction: 'in', amount_minor: due, expected_due_minor: due, reference: `QA26V${i}` });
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
