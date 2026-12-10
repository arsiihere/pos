// ⚠️ 05 v1.0.47 DESK QA round 1 (lead + owner 2026-11-29; report docs/reviews/05-desk-qa1.md), the hub money rows:
// R-Q1 (F2, F53, F11) every payment method's total is whole rupees; QA-1 (F8, F11) the report's cash line is net of
// change once; QA-2 (F37) a reopened bill at due 0 closes with CloseSplit; QA-3 (F39) the day close counts open
// shifts; QA-4 (F53, F40) card settlement whole rupees and named machines; QA-9 (F9) one drawer, one open shift, the
// drawer named by its own device; QA-13 (F42) one fiscal status; QA-16 (F52) Paid today lists a split's invoice.
// The QA kit's billing (qa-local setup): Cash 16 %, Card 5 % (two machines), Easypaisa 5 %, rounding Rs 1 nearest
// with `applies_to: 'cash'`. Real commands over HTTP through the hub's writer and the real folds. PKR minor units.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

// ------------------------------------------------------------------------------------------------ config

const ITEMS = { chai: 'I_CHAI_SET', karahi2: 'I_KARAHI_T2', karahi7: 'I_KARAHI_TOKEN7', grill: 'I_GRILL', drink: 'I_SOFT_DRINK', karahi13: 'I_KARAHI_T13' } as const;

/** The QA kit: Cash 16 %, Card 5 % on two machines, Easypaisa 5 %; Rs 1 nearest, applies_to 'cash'. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    // ⚠️ 05 v1.0.50 S1: two card METHODS (was: one card mode on two card machines M1 / M2)
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card, { ...card, mode_id: 'card_meezan', name: 'Card · Meezan', sort_order: 2 }],
    service_charge_bp: 0, // ⚠️ 05 v1.0.50 S7: one rate (the setting off)
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, invoice_prefix: 'QA' },
    jurisdiction: {
      ...pk.jurisdiction,
      rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })),
    },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  const food = (item_id: string, name: string, price_minor: number, sort_order: number) => ({ ...naan, item_id, name, price_minor, sort_order, tax_class_id: 'tc-food' });
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [
      ...m.items,
      food(ITEMS.chai, 'Chai set', 67_000, 30), // T9: 670
      food(ITEMS.karahi2, 'Karahi', 363_000, 31), // T2: 3,630
      food(ITEMS.karahi7, 'Karahi half', 126_000, 32), // Token 7: 1,260
      food(ITEMS.grill, 'Grill platter', 204_000, 33), // 2,040 → card 2,142
      food(ITEMS.drink, 'Soft drink', 15_000, 34), // T13: 4 × 150
      food(ITEMS.karahi13, 'Karahi full', 294_000, 35), // T13: 2,940
    ],
    billing: billingDoc(),
    day_min_gap_hours: 0, // 01a opened_recently is not under test here
  };
}

// ------------------------------------------------------------------------------------------------ harness

let cashier: Who;
let manager: Who;
let counter1: { deviceId: string; token: string };
let counter2: { deviceId: string; token: string };
const TABLES = [VX.tables.T4, VX.tables.T5, VX.tables.T6, VX.tables.T7, VX.tables.T8, VX.tables.T12];
let seatNo = 0;

async function start(o: { managerShift?: boolean } = {}): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  counter1 = drawerDevice(hub, 'Counter 1');
  counter2 = drawerDevice(hub, 'Counter 2');
  cashier = signInOn(hub, STAFF.cashier, counter1);
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  if (o.managerShift !== false) ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }));
}

const db = () => hub.deps.db;
const one = (sql: string, ...args: unknown[]) => db().prepare(sql).pluck().get(...args);
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);

/** A dine-in seating with the given lines ([item, quantity]). */
function seat(lines: Array<[string, number]>): { seating_id: string; ids: string[] } {
  seatNo += 1;
  const seating_id = `SEAT_QA_${seatNo}`;
  openSeating(hub, { table_id: TABLES[seatNo % TABLES.length]!, seating_id });
  const ids = lines.map((_, i) => `Q${seatNo}_${i}`);
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: lines.map(([item_id, quantity], i) => ({ order_item_id: ids[i]!, item_id, quantity })) });
  return { seating_id, ids };
}

async function get<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
const view = (ref: Record<string, string>, who: Who = cashier) => get<BillView>(who, `/queries/bill?${new URLSearchParams(ref).toString()}`);
const pay = (ref: Record<string, string>, payload: Record<string, unknown>, who: Who = cashier) => post(hub, who, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, direction: 'in', ...payload });
const close = (ref: Record<string, string>, expected_total_minor: number, split_no = 1) => post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor });

interface XReport {
  report: {
    sales: { count: number; total_minor: number };
    net_after_credits_minor: number;
    payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number; change_minor: number }>;
    fiscal: { pending: number; acked: number; rejected: number; not_required: number };
  };
  staff_names: Record<string, string>;
  open_shifts?: Array<Record<string, unknown>>;
  day_opened_at?: number;
}
const xReport = () => get<XReport>(manager, '/queries/x-report');

// ================================================================================================= R-Q1

describe('[05 v1.0.47 R-Q1, F2, F11] every payment method’s total is whole rupees (the bill’s frozen rule, applies_to cash too)', () => {
  it('T9 (670): card 703.50 → 704 in totals_by_mode and the split’s card due; AddPayment takes 704 and closes; tax on the exact amount, +0.50 untaxed rounding', async () => {
    await start();
    const t9 = seat([[ITEMS.chai, 1]]);
    const ref = { seating_id: t9.seating_id };
    const v = await view(ref);
    expect(v.totals_by_mode.map((m) => [m.mode_id, m.total_minor])).toEqual([
      ['cash', 77_700],
      ['card', 70_400],
      ['card_meezan', 70_400], // ⚠️ 05 v1.0.50 S1: the fixture's second card method
    ]);
    expect(v.splits[0]!.dues_by_mode.map((d) => [d.mode_id, d.due_minor])).toEqual([
      ['cash', 77_700],
      ['card', 70_400],
      ['card_meezan', 70_400], // ⚠️ 05 v1.0.50 S1: the fixture's second card method (its own rounding, the same rule)
    ]);
    const r = ok(await pay(ref, { mode_id: 'card', amount_minor: 70_400 }));
    expect(r.result!['balance_minor']).toBe(0);
    const closed = ok(await close(ref, 70_400));
    const inv = ofType(closed, 'InvoiceIssued')[0]!.payload as { total_minor: number; rounding_minor: number; taxes: Array<{ rate_bp: number; base_minor: number; tax_minor: number }> };
    expect(inv.total_minor).toBe(70_400);
    expect(inv.rounding_minor).toBe(50);
    expect(inv.taxes.map((t) => [t.rate_bp, t.base_minor, t.tax_minor])).toEqual([[500, 67_000, 3_350]]);
  });

  it('T2 (3,630): card 3,811.50 → 3,812; the paisa amount the old screens sent (3,811.50) is no longer the due', async () => {
    await start();
    const t2 = seat([[ITEMS.karahi2, 1]]);
    const ref = { seating_id: t2.seating_id };
    expect((await view(ref)).totals_by_mode.find((m) => m.mode_id === 'card')!.total_minor).toBe(381_200);
    const stale = await pay(ref, { mode_id: 'card', amount_minor: 381_150, expected_due_minor: 381_150 });
    expect(stale.error).toEqual({ code: 'BILL_DUE_CHANGED', details: { split_no: 1, expected_minor: 381_150, due_minor: 381_200 } });
    ok(await pay(ref, { mode_id: 'card', amount_minor: 381_200 }));
    ok(await close(ref, 381_200));
  });

  it('an equal split of T9 by card: each split’s card due is whole rupees and Σ = 704', async () => {
    await start();
    const t9 = seat([[ITEMS.chai, 1]]);
    const ref = { seating_id: t9.seating_id };
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    const dues = (await view(ref)).splits.map((s) => s.dues_by_mode.find((d) => d.mode_id === 'card')!.due_minor);
    expect(dues).toEqual([35_200, 35_200]);
  });
});

// ================================================================================================= QA-1

describe('[05 v1.0.47 QA-1, F8, F11] the X / Z cash line is cash received net of change once', () => {
  it('1,462 with 2,000 given → the cash line +1,462 (change 538 shown, never subtracted again); Σ method lines = the sales total', async () => {
    await start();
    const before = (await xReport()).report.payments_by_mode.find((p) => p.mode_name === 'Cash') ?? { in_minor: 0, out_minor: 0, change_minor: 0 };
    const token7 = seat([[ITEMS.karahi7, 1]]);
    const ref = { seating_id: token7.seating_id };
    ok(await pay(ref, { mode_id: 'cash', amount_minor: 146_200, tendered_minor: 200_000 }));
    ok(await close(ref, 146_200));
    const t9 = seat([[ITEMS.chai, 1]]);
    ok(await pay({ seating_id: t9.seating_id }, { mode_id: 'card', amount_minor: 70_400 }));
    ok(await close({ seating_id: t9.seating_id }, 70_400));

    const x = (await xReport()).report;
    const cashLine = x.payments_by_mode.find((p) => p.mode_name === 'Cash')!;
    expect(cashLine.in_minor - cashLine.out_minor - (before.in_minor - before.out_minor)).toBe(146_200);
    expect(cashLine.change_minor - before.change_minor).toBe(53_800);
    // F11: Σ (in − out) over the method lines = the day's sales total, to the rupee
    expect(x.payments_by_mode.reduce((a, p) => a + p.in_minor - p.out_minor, 0)).toBe(x.net_after_credits_minor);
    expect(x.net_after_credits_minor).toBe(146_200 + 70_400);
    // the drawer: float + 1,462 (the tendered 2,000 and the 538 change cancel)
    expect(one(`SELECT expected_cash_minor FROM shifts WHERE staff_id = ? AND state = 'open'`, STAFF.cashier)).toBe(500_000 + 146_200);
  });
});

// ================================================================================================= QA-2

describe('[05 v1.0.47 QA-2, F37] T13 return then reopen then close', () => {
  it('return 1 Soft drink (174, approved) → reopen (approved) → due 0 → CloseSplit closes with no payment; AddPayment 0 stays refused; sales = original − 174', async () => {
    await start();
    const t13 = seat([
      [ITEMS.karahi13, 1],
      [ITEMS.drink, 4],
    ]);
    const ref = { seating_id: t13.seating_id };
    const drink = t13.ids[1]!;
    ok(await pay(ref, { mode_id: 'cash', amount_minor: 410_600 }));
    const sale = ok(await close(ref, 410_600));
    const invoice_id = sale.result!['invoice_id'] as string;
    const bill_id = one('SELECT bill_id FROM bills WHERE seating_id = ?', t13.seating_id) as string;
    const salesBefore = (await xReport()).report.net_after_credits_minor;

    const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: drink, units: 1 }], reason_code: 'cold' }));
    expect(asked.result).toMatchObject({ credit_minor: 17_400 });
    ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] }));

    const reopen = ok(await post(hub, cashier, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' }));
    ok(await answer(hub, manager, (reopen.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const v = await view(ref);
    expect(v.state).toBe('open');
    expect(v.splits.map((s) => [s.split_no, s.state, s.balance_minor])).toEqual([[1, 'open', 0]]);

    // the screen used to send AddPayment 0: still refused (amount ≥ 1), nothing written
    const zero = await pay(ref, { mode_id: 'cash', amount_minor: 0, expected_due_minor: 0 });
    expect(zero.status).toBe(400);
    // CloseSplit at due 0 closes it: the re-issued invoice of the live Rs 3,932
    const closed = ok(await close(ref, 393_200));
    expect(ofType(closed, 'InvoiceIssued')[0]!.payload).toMatchObject({ total_minor: 393_200 });
    expect(one('SELECT state FROM bills WHERE bill_id = ?', bill_id)).toBe('closed');
    expect((await xReport()).report.net_after_credits_minor).toBe(salesBefore - 17_400);
  });
});

// ================================================================================================= QA-3

describe('[05 v1.0.47 QA-3, F39] two open shifts block', () => {
  it('Cashier on Counter 1’s drawer and Manager on Counter 2’s: the X lists both open shifts with person and drawer; CloseBusinessDay refuses with both', async () => {
    await start({ managerShift: false });
    const m2 = signInOn(hub, STAFF.manager, counter2);
    ok(await post(hub, m2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
    const x = await get<XReport>(m2, '/queries/x-report');
    expect(x.open_shifts!.map((s) => [s['staff_name'], s['is_drawer'], s['drawer_name']])).toEqual([
      ['Cashier', true, 'Counter 1'],
      ['Manager', true, 'Counter 2'],
    ]);
    // ⚠️ 05 v1.0.62 QA9-11 (R9-11): the X names when the business day opened (the Money trail's "today")
    expect(x.day_opened_at).toBe((hub.deps.db.prepare('SELECT opened_at FROM billing_day').pluck().get() as number));
    const blocked = await post(hub, m2, 'close-business-day', 'CloseBusinessDay', {});
    expect(blocked.status, JSON.stringify(blocked.result)).toBe(409);
    expect(blocked.error!.details).toMatchObject({ reason: 'shift_open', count: 2 });
    expect((blocked.error!.details['shifts'] as Array<Record<string, unknown>>).map((s) => [s['staff_name'], s['drawer_name']])).toEqual([
      ['Cashier', 'Counter 1'],
      ['Manager', 'Counter 2'],
    ]);
  });
});

// ================================================================================================= QA-4

// ⚠️ 05 v1.0.50 S1: the rows name their card METHOD (was: their machine)
describe('[05 v1.0.47 QA-4, F53, F40; 05 v1.0.50 S1] card settlement: whole rupees, named card methods', () => {
  it('[05 v1.0.50 S1] POS 2,846 typed 2,846 = match (T9 704 + 2,142 on one card method, no "Extra Rs 1"); rows name their card method', async () => {
    await start();
    for (const [item, total] of [
      [ITEMS.chai, 70_400],
      [ITEMS.grill, 214_200],
    ] as const) {
      const s = seat([[item, 1]]);
      ok(await pay({ seating_id: s.seating_id }, { mode_id: 'card', amount_minor: total }));
      ok(await close({ seating_id: s.seating_id }, total));
    }
    const rows = await get<Array<Record<string, unknown>>>(manager, '/queries/card-settlement');
    // ⚠️ 05 v1.0.80 QA19-31: Card · Meezan took no card money — the day close does not ask it (no Rs 0 row)
    expect(rows.map((r) => [r['mode_id'], r['name'], r['pos_total_minor']])).toEqual([['card', 'Card', 284_600]]);
    const typed = ok(await post(hub, manager, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 284_600 }));
    expect(typed.result).toMatchObject({ pos_total_minor: 284_600, typed_total_minor: 284_600, difference_minor: 0, flagged: false });
  });
});

// ================================================================================================= QA-9

describe('[05 v1.0.47 QA-9, F9] one drawer, one open shift; the drawer named by its own device', () => {
  it('Manager can’t open on the Cashier’s drawer (Counter 1) → 409 naming the holder and the drawer; on Counter 2 the shift view names "Counter 2"', async () => {
    await start({ managerShift: false });
    expect(await get<Record<string, unknown>>(cashier, '/queries/shift')).toMatchObject({ staff_name: 'Cashier', is_drawer: true, drawer_name: 'Counter 1' });
    // the Cashier leaves Counter 1 signed out (one staff session per device); the shift stays open on its drawer
    db().prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(counter1.deviceId);
    const onC1 = signInOn(hub, STAFF.manager, counter1);
    const taken = await post(hub, onC1, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true });
    expect(taken.status).toBe(409);
    expect(taken.error).toMatchObject({ code: 'DRAWER_IN_USE', details: { staff_name: 'Cashier', drawer_device_id: counter1.deviceId } });

    const onC2 = signInOn(hub, STAFF.manager, counter2);
    ok(await post(hub, onC2, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
    expect(await get<Record<string, unknown>>(onC2, '/queries/shift')).toMatchObject({ staff_name: 'Manager', is_drawer: true, drawer_name: 'Counter 2' });
  });
});

// ================================================================================================= QA-13

describe('[05 v1.0.47 QA-13, F42] not_required reads the same on the bill, the day close and the report', () => {
  it('a bill under adapter none: CloseSplit, the bill view and the X all say not_required (nothing pending, nothing sent)', async () => {
    await start();
    const t9 = seat([[ITEMS.chai, 1]]);
    const ref = { seating_id: t9.seating_id };
    ok(await pay(ref, { mode_id: 'cash', amount_minor: 77_700 }));
    const closed = ok(await close(ref, 77_700));
    expect(closed.result!['fiscal_state']).toBe('not_required');
    expect((await view(ref)).splits[0]!.invoice).toMatchObject({ fiscal_state: 'not_required' });
    expect((await xReport()).report.fiscal).toEqual({ pending: 0, acked: 0, rejected: 0, not_required: 1 });
  });
});

// ================================================================================================= QA-16

describe('[05 v1.0.47 QA-16, F52] Paid today lists every invoice', () => {
  it('T11 split 1 paid (QAS000001) while split 2 is open: the bill is in state=paid with that invoice', async () => {
    await start();
    const t11 = seat([[ITEMS.karahi7, 1]]);
    const ref = { seating_id: t11.seating_id };
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: 73_100 }));
    const closed = ok(await close(ref, 73_100, 1));
    const paid = await get<{ bills: Array<{ bill_id: string | null; state: string; invoices: Array<{ invoice_ref: string; split_no: number }> }> }>(cashier, '/queries/bills-today?state=paid');
    const row = paid.bills.find((b) => b.invoices.some((i) => i.invoice_ref === closed.result!['invoice_ref']));
    expect(row, JSON.stringify(paid.bills)).toBeDefined();
    expect(row!.invoices).toEqual([expect.objectContaining({ invoice_ref: 'QAS000001', split_no: 1 })]);
    expect(row!.state).toBe('open');
    // state=all lists the bill once (the open row with the same invoice)
    const all = await get<{ bills: Array<{ bill_id: string | null; invoices: unknown[] }> }>(cashier, '/queries/bills-today');
    expect(all.bills.filter((b) => b.bill_id === row!.bill_id)).toHaveLength(1);
  });
});
