// ⚠️ 05 v1.0.61 DESK QA round 8 (docs/reviews/05-desk-qa8.md, "Lead rulings" and "Process" binding): the hub rows of
// the findings, each replayed through the hub's real commands and queries (the golden day e2e plays the whole day).
//   QA8-1 (R8-1 BLOCKER) a cash refund out of a card-paid bill never breaks the reopen (was a 500)
//   QA8-2 (R8-2 BLOCKER) a card bill's credit is whole rupees from the one rounding step (was Rs 44.10)
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, post, signInOn, STAFF, type Reply, type Who } from './fixtures';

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

const NAAN42 = 'I_NAAN42';

/** The QA kit (qa-local RUSH): Cash 16 %, Card · HBL 5 %; Rs 1 nearest on CASH only (`applies_to: 'cash'`). */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    service_charge_bp: 0,
    service_charge_tax_profile_id: null,
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

/** voidsMenu + a Rs 42 naan ('tc-food'): at card 5 % one is Rs 44.10 before rounding — QA8's Rs 44.10 credit. */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [...m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })), { ...naan, item_id: NAAN42, name: 'Naan', price_minor: 4_200, sort_order: 40, tax_class_id: 'tc-food' }],
    billing: billingDoc(),
    day_min_gap_hours: 0,
  };
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 1'));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);
async function view(order_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}
const asPaid = (v: BillView) => (v.splits[0] as unknown as { totals: { as_paid: { total_minor: number } } }).totals.as_paid.total_minor;

/** Token 7 on a card: 10 naan (Rs 420 + 5 % = Rs 441), paid by Card · HBL and closed. */
async function cardBill(): Promise<{ order_id: string; invoice_id: string; bill_id: string; naan: string }> {
  const naan = 'QA8_T7_NAAN';
  const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: naan, item_id: NAAN42, quantity: 10 }] });
  const due = (await view(order_id)).totals_by_mode.find((t) => t.mode_id === 'card')!.total_minor!;
  ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: due }));
  const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due }));
  const v = await view(order_id);
  return { order_id, invoice_id: closed.result!['invoice_id'] as string, bill_id: v.bill_id!, naan };
}

/** 1 naan returned: asked by the cashier, approved by the manager, the cash given back from the drawer */
async function returnOne(invoice_id: string, naan: string): Promise<{ credit: number; out: number }> {
  const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: naan, units: 1 }], reason_code: 'cold' }));
  const approve = ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  const credit = ofType(approve, 'ItemsReturned')[0]!.payload['credit_minor'] as number;
  const refund = ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] as string }));
  return { credit, out: ofType(refund, 'PaymentAdded').reduce((a, e) => a + (e.payload['amount_minor'] as number), 0) };
}

describe('[05 v1.0.61 QA8-2 R8-2] a card bill\'s credit is whole rupees from the one rounding step', () => {
  it('1 naan returned twice off a card bill: each credit Rs 44 (never Rs 44.10), the cash given back Rs 44', async () => {
    await start();
    const b = await cardBill();
    for (let i = 0; i < 2; i += 1) {
      const r = await returnOne(b.invoice_id, b.naan);
      expect(r.credit, 'QA8-2: the credit from the one rounding step').toBe(4_400);
      expect(r.out, 'the cash given back is the credit').toBe(4_400);
    }
  });
});

describe('[05 v1.0.61 QA8-NIT] every return names its own lines', () => {
  it('two returns of 1 naan: the bill view\'s returns[] each carry their lines (the second credit note\'s "Why?" names the item)', async () => {
    await start();
    const b = await cardBill();
    for (let i = 0; i < 2; i += 1) await returnOne(b.invoice_id, b.naan);
    const v = await view(b.order_id);
    expect(v.returns.map((r) => r.lines)).toEqual([[{ order_item_id: b.naan, units: 1 }], [{ order_item_id: b.naan, units: 1 }]]);
  });
});

describe('[05 v1.0.61 QA8-16 R8-16] a return names the money it reverses', () => {
  it('the return request\'s note read carries `paid_by`: the card mode as the owner named it (the phone card says "Paid by Card · HBL")', async () => {
    await start();
    const b = await cardBill();
    const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: b.invoice_id, lines: [{ order_item_id: b.naan, units: 1 }], reason_code: 'cold' }));
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const res = await hub.app.inject({ method: 'GET', url: `/queries/request-note?alert_id=${alert_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(res.statusCode).toBe(200);
    const note = (res.json() as { data: { paid_by?: Array<{ mode_id: string; mode_kind: string | null }> } }).data;
    expect(note.paid_by).toEqual([expect.objectContaining({ mode_id: 'card', mode_kind: 'card' })]);
  });
});

describe('[05 v1.0.61 QA8-1 R8-1] a cash refund out of a card-paid bill never breaks the reopen', () => {
  it('2 returns given back in cash off a card bill, then a reopen approved → applied (never a 500), and the bill closes again', async () => {
    await start();
    const b = await cardBill();
    for (let i = 0; i < 2; i += 1) await returnOne(b.invoice_id, b.naan);
    const asked = ok(await post(hub, cashier, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_item_billed' }));
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const approved = await answer(hub, manager, alert_id, 'approve');
    expect(approved.status, `QA8-1: the reopen is applied, never a 500: ${JSON.stringify(approved.error)}`).toBe(200);
    const v = await view(b.order_id);
    expect(v.state).not.toBe('closed');
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id: b.order_id }, split_no: 1, expected_total_minor: asPaid(v) }));
    expect((await view(b.order_id)).state).toBe('closed');
  });
});

const openShiftId = (): string => hub.deps.db.prepare('SELECT shift_id FROM shifts WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1').pluck().get() as string;

describe('[05 v1.0.61 QA8-3 R8-3] "Don\'t know" is a reason only with a typed note — every path; the note is kept and shown', () => {
  it('CountShift: unknown without a note → 400 VALIDATION_FAILED { field: note }, nothing closed; with one → closed, the note stored, the request note and the log carry it', async () => {
    await start();
    const shift_id = openShiftId();
    for (const note of [undefined, '   ']) {
      const refused = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 506_200, reason_code: 'unknown', ...(note === undefined ? {} : { note }) });
      expect(refused.status).toBe(400);
      expect(refused.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'note' } });
    }
    expect(hub.deps.db.prepare('SELECT closed_at FROM shifts WHERE shift_id = ?').pluck().get(shift_id)).toBeNull();
    const closed = ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 506_200, reason_code: 'unknown', note: 'Recounted twice, still over' }));
    const alert_id = (closed.result!['sign_off'] as { alert_id: string }).alert_id;
    const res = await hub.app.inject({ method: 'GET', url: `/queries/request-note?alert_id=${alert_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect((res.json() as { data: unknown }).data).toMatchObject({ kind: 'shift_variance', reason_code: 'unknown', note: 'Recounted twice, still over' });
    const log = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(log.statusCode, log.body).toBe(200);
    const rows = (log.json() as { data: { entries: Array<{ action: string; reason: string | null; note_text: string | null }> } }).data.entries;
    expect(rows.filter((r) => r.action === 'shift_difference_explained').map((r) => [r.reason, r.note_text])).toEqual([['unknown', 'Recounted twice, still over']]);
  });

  it('HandoverCount: unknown without a note → 400 { field: note }; with one → the note is stored with the difference (was dropped)', async () => {
    await start();
    const shift_id = openShiftId();
    const base = { shift_id, counted_minor: 506_200, to_staff_id: STAFF.manager, reason_code: 'unknown' };
    const refused = await post(hub, cashier, 'handover-count', 'HandoverCount', base);
    expect(refused.status).toBe(400);
    expect(refused.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'note' } });
    const handed = ok(await post(hub, cashier, 'handover-count', 'HandoverCount', { ...base, note: 'Short change from the bank' }));
    const explained = ofType(handed, 'ShiftDifferenceExplained').map((e) => e.payload);
    expect(explained).toEqual([expect.objectContaining({ shift_id, reason_code: 'unknown', has_note: true })]);
    const note_id = explained[0]!['note_id'] as string;
    expect(hub.deps.db.prepare(`SELECT text FROM bill_texts WHERE subject_id = ? AND field = 'note'`).pluck().get(note_id)).toBe('Short change from the bank');
  });
});

// ⚠️ 05 v1.0.62 QA9-3 (R9-3, regression of R8-3): the sign-off itself carries the difference — Extra / Short, the amount,
// the reason and the note — wherever it is read after the answer (the activity log row the Money trail draws; the X / Z
// sign-off lines: the reason; the note text stays out of events, H3-5)
describe('[05 v1.0.62 QA9-3 R9-3] a signed-off cash difference names its amount, reason and note after the answer', () => {
  it('the activity log\'s shift_variance_signed_off row carries { variance_minor, reason_code, note_text }; the X sign-off line its reason', async () => {
    await start();
    const shift_id = openShiftId();
    const closed = ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 506_200, reason_code: 'unknown', note: 'Recounted twice, still over' }));
    const alert_id = (closed.result!['sign_off'] as { alert_id: string }).alert_id;
    ok(await answer(hub, manager, alert_id, 'approve'));
    const h = { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken };
    const log = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`, headers: h });
    expect(log.statusCode, log.body).toBe(200);
    const rows = (log.json() as { data: { entries: Array<{ action: string; difference?: unknown }> } }).data.entries;
    expect(rows.filter((r) => r.action === 'shift_variance_signed_off').map((r) => r.difference)).toEqual([{ variance_minor: 6_200, reason_code: 'unknown', note_text: 'Recounted twice, still over', counted_at: expect.any(Number) }]); // ⚠️ 05 v1.0.65 QA10-18: + counted_at (the trail's time)
    // every other row: no difference (additive, null)
    expect(rows.filter((r) => r.action !== 'shift_variance_signed_off').every((r) => r.difference === null)).toBe(true);
    const x = await hub.app.inject({ method: 'GET', url: '/queries/x-report', headers: h });
    const signoffs = (x.json() as { data: { report: { variance_signoffs: Array<{ amount_minor: number; reason_code?: string }> } } }).data.report.variance_signoffs;
    expect(signoffs.map((s) => [s.amount_minor, s.reason_code])).toEqual([[6_200, 'unknown']]);
  });
});
