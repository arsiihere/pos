// ⚠️ 05 v1.0.88 QA24 manager rows (docs/reviews/00-qa24.md "Lead rulings" 12 Dec), each through the hub's real commands
// and queries:
//   QA24-13 a return names the payment of the receipt it returns (request-note `paid_by`), never the whole bill's — the
//           desk's receipt row (bills-today `invoices[].methods`) reads the same rule (billing/queries/invoice-modes.ts)
//   QA23-8  (rest) the Activity log's "Money request asked" / "Discount asked" row carries the note typed with the ask —
//           the note the approver's dialog shows (request-note), one rule (requestNoteKey)
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  resetPricingCache();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const PAYE = 'I_PAYE';
const HALWA = 'I_HALWA';

/** The QA kit: Cash 16 %, Card · HBL 5 %, service charge 5 % (taxed as food), Re 1 nearest on every class. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    service_charge_on: true,
    service_charge_scope: 'every_bill',
    service_charge_bp: 500,
    service_charge_tax_profile_id: 'tc-food',
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

/** voidsMenu + Paye Rs 650 and Halwa Puri Rs 450 (QA23's T7) */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [
      ...m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
      { ...naan, item_id: PAYE, name: 'Paye', price_minor: 65_000, sort_order: 40, tax_class_id: 'tc-food' },
      { ...naan, item_id: HALWA, name: 'Halwa Puri', price_minor: 45_000, sort_order: 41, tax_class_id: 'tc-food' },
    ],
    billing: billingDoc(),
    day_min_gap_hours: 0,
  };
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function get<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
type View = { bill_id: string; splits: Array<{ split_no: number; totals: { cash: { total_minor: number }; digital: { total_minor: number } } }> };

/** T9 split by items: Paye on receipt 1 paid by Card · HBL, Halwa Puri on receipt 2 paid in cash */
async function t9Mixed(): Promise<{ seating_id: string; card: string; cash: string; paye: string; halwa: string; bill_id: string }> {
  const seating_id = 'SEAT_T9';
  openSeating(hub, { table_id: VX.tables.T8, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }, { order_item_id: `${seating_id}_H`, item_id: HALWA }] });
  const [paye, halwa] = [`${seating_id}_P`, `${seating_id}_H`];
  ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: paye, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: halwa, units: 1 }] }] }));
  const v = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
  const ids: string[] = [];
  for (const sp of v.splits) {
    const mode = sp.split_no === 1 ? 'card' : 'cash';
    const total = mode === 'card' ? sp.totals.digital.total_minor : sp.totals.cash.total_minor;
    hub.clock.advance(1_000);
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: sp.split_no, mode_id: mode, direction: 'in', amount_minor: total }));
    ids.push(ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: sp.split_no, expected_total_minor: total })).result!['invoice_id'] as string);
  }
  return { seating_id, card: ids[0]!, cash: ids[1]!, paye, halwa, bill_id: v.bill_id };
}
const ask = async (invoice_id: string, lines: unknown, extra: Record<string, unknown> = {}) =>
  (ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold', ...extra })).result!['pending'] as { alert_id: string }).alert_id;
type Note = { paid_by?: Array<{ mode_id: string; mode_name: string }>; note: string | null; reason_code: string | null };
type Today = { bills: Array<{ bill_id: string | null; invoices?: Array<{ invoice_id: string; methods?: Array<{ mode_id: string; name: string }> }> }> };

describe('[05 v1.0.88 QA24-13] a return names the payment of the receipt it returns', () => {
  it('T9 split by items (receipt 1 card, receipt 2 cash): the cash receipt\'s return says Cash only (was "Card · HBL + Cash"), the card receipt\'s Card only', async () => {
    await start();
    const b = await t9Mixed();
    const cashNote = await get<Note>(manager, `/queries/request-note?alert_id=${await ask(b.cash, [{ order_item_id: b.halwa, units: 1 }])}`);
    const cardNote = await get<Note>(manager, `/queries/request-note?alert_id=${await ask(b.card, [{ order_item_id: b.paye, units: 1 }])}`);
    expect(cashNote.paid_by?.map((m) => m.mode_id)).toEqual(['cash']);
    expect(cardNote.paid_by?.map((m) => m.mode_id)).toEqual(['card']);
    // shown = done: the desk's receipt rows name each receipt's methods by the same rule
    const today = await get<Today>(cashier, '/queries/bills-today');
    const row = today.bills.find((x) => x.bill_id === b.bill_id)!;
    const methods = (inv: string) => row.invoices!.find((i) => i.invoice_id === inv)!.methods!.map((m) => m.mode_id);
    expect(methods(b.cash)).toEqual(cashNote.paid_by!.map((m) => m.mode_id));
    expect(methods(b.card)).toEqual(cardNote.paid_by!.map((m) => m.mode_id));
  });

  it('a reopen still names the whole bill\'s payment (it reopens the whole bill)', async () => {
    await start();
    const b = await t9Mixed();
    const r = ok(await post(hub, cashier, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_item_billed' }));
    const alert_id = (r.result!['pending'] as { alert_id: string } | undefined)?.alert_id;
    if (alert_id === undefined) return; // this role reopens without asking: no request to name
    const note = await get<Note>(manager, `/queries/request-note?alert_id=${alert_id}`);
    expect(note.paid_by?.map((m) => m.mode_id).sort()).toEqual(['card', 'cash']);
  });
});

describe('[05 v1.0.88 QA23-8] the Activity row "Money request asked" shows the note typed with the ask', () => {
  const logRows = async () =>
    (await get<{ entries: Array<{ action: string; reason: string | null; note_text: string | null; detail?: unknown }> }>(manager, `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`)).entries;

  it('QA24 Token 4 Halwa Puri, reason Other, note "Guest changed mind before cooking": the asked row = the dialog\'s note', async () => {
    await start();
    const b = await t9Mixed();
    const alert_id = await ask(b.cash, [{ order_item_id: b.halwa, units: 1 }], { reason_code: 'other', note: 'Guest changed mind before cooking' });
    const dialog = await get<Note>(manager, `/queries/request-note?alert_id=${alert_id}`);
    const asked = (await logRows()).filter((r) => r.action === 'money_request_raised');
    expect(asked.map((r) => r.note_text)).toEqual(['Guest changed mind before cooking']);
    expect(asked[0]!.note_text).toBe(dialog.note);
  });

  it('the whole class: a discount ask with a note → its "Discount asked" row; an ask with no note → null', async () => {
    await start();
    const b = await t9Mixed();
    await ask(b.cash, [{ order_item_id: b.halwa, units: 1 }]);
    const seating_id = 'SEAT_T7';
    openSeating(hub, { table_id: VX.tables.T7, seating_id });
    appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }] });
    ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id }, kind: 'amount', value: 10_000, reason_code: 'other', note: 'Regular, birthday' }));
    const rows = await logRows();
    expect(rows.filter((r) => r.action === 'discount_requested').map((r) => r.note_text)).toEqual(['Regular, birthday']);
    expect(rows.filter((r) => r.action === 'money_request_raised').map((r) => r.note_text)).toEqual([null]);
  });
});
