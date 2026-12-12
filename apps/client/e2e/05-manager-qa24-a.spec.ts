import { test, type APIRequestContext } from '@playwright/test';
import { bootGoldenHub, type GoldenHub } from './golden-fixture';
import { answerDialog, dineIn, goTo, imranPhone, openCard, paidTakeaway, Person, PHONE, ROUTES, WIDE } from './05-manager-qa24-shared';

// ⚠️ QA24-3 (01d v1.3.37; docs/reviews/00-qa24.md): a request card's Open on the approver's phone gives Approve / Reject
// from EVERY place the phone can be — the floor, an open table sheet, Manager tools (main page) and each Manager tools
// sub-page — for every request kind: comp, void, return, discount and cash drop. One fresh golden hub; each step raises
// a new request through the hub (the requester's own device), Imran's phone opens it and rejects it with his PIN (the
// rejected request leaves everything as it was, so the next route asks again).
// Fail first: on f5f6bf54 a route whose Open does not reach Approve / Reject fails here.
// Add a step: a new kind → a new entry in KINDS; a new place the phone can be → ROUTES (05-manager-qa24-shared.ts).

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.use({ actionTimeout: 15_000 });

let g: GoldenHub;
let owais: Person;
let sana: Person;
let t6: { order_id: string; seating_id: string };
let sale: { order_id: string; invoice_id: string };
test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootGoldenHub();
  owais = await new Person(g, 'owais', g.tablet).signIn(request);
  sana = await new Person(g, 'sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
  t6 = await dineIn(g, request, owais, 'T6', [['Paye', 1], ['Chai', 1]]);
  sale = await paidTakeaway(g, request, sana, [['Halwa Puri', 1]]);
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own golden hub; the viewports are set per test');
});

interface Kind {
  name: string;
  /** the dialog names it */
  text: string | RegExp;
  raise(request: APIRequestContext): Promise<string>;
}
const KINDS: Kind[] = [
  {
    name: 'comp',
    text: 'Paye',
    raise: async (request) => (await owais.ok<{ alert_id: string }>(request, 'CompLine', { order_item_id: `${t6.order_id}-L0`, units: 1, reason_code: 'quality' })).alert_id,
  },
  {
    name: 'void',
    text: 'Chai',
    raise: async (request) =>
      (await owais.ok<{ pending: Array<{ alert_id: string }> }>(request, 'VoidItems', { order_id: t6.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${t6.order_id}-L1`, disposition: 'wastage' }] })).pending[0]!.alert_id,
  },
  {
    name: 'discount',
    text: /Discount/i,
    raise: async (request) => (await sana.ok<{ pending: { alert_id: string } }>(request, 'ApplyDiscount', { bill_ref: { seating_id: t6.seating_id }, kind: 'amount', value: 10_000, reason_code: 'regular_customer' })).pending.alert_id,
  },
  {
    name: 'return',
    text: 'Halwa Puri',
    raise: async (request) =>
      (await sana.ok<{ pending: { alert_id: string } }>(request, 'ReturnFromInvoice', { invoice_id: sale.invoice_id, lines: [{ order_item_id: `${sale.order_id}-L0`, units: 1 }], reason_code: 'quality' })).pending.alert_id,
  },
  {
    name: 'cash drop',
    text: /Rs 1,000/,
    raise: async (request) => (await sana.ok<{ pending: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'drop', amount_minor: 100_000, bag_no: 'B-24' })).pending.alert_id,
  },
];

for (const kind of KINDS) {
  test(`[01d v1.3.37 QA24-3] ${kind.name}: the card's Open → Approve / Reject from the floor, an open sheet, Manager tools and every sub-page (1568 × 665)`, async ({ browser, request }) => {
    const phone = await imranPhone(browser, g, WIDE);
    try {
      for (const route of ROUTES) {
        const what = `QA24-3 ${kind.name} · ${route.name}`;
        await goTo(phone.page, route, 'T6');
        const alert_id = await kind.raise(request);
        await openCard(phone.page, alert_id, what);
        await answerDialog(phone.page, kind.text, 'Reject', what);
      }
    } finally {
      await phone.context.close();
    }
  });
}

test('[01d v1.3.37 QA24-3] 390 × 844: every kind’s card opens Approve / Reject from Manager tools (main page)', async ({ browser, request }) => {
  const phone = await imranPhone(browser, g, PHONE);
  try {
    for (const kind of KINDS) {
      const what = `QA24-3 ${kind.name} · Manager tools · 390`;
      await goTo(phone.page, ROUTES[2], 'T6');
      const alert_id = await kind.raise(request);
      await openCard(phone.page, alert_id, what);
      await answerDialog(phone.page, kind.text, 'Reject', what);
    }
  } finally {
    await phone.context.close();
  }
});
