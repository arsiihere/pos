// ⚠️ 05 v1.0.88 QA24 desk rows (docs/reviews/00-qa24.md), each replayed through the hub's real commands and queries:
//   QA23-8 (counter) the bill view carries a return's and a discount's typed note (what the counter shows after approval)
//   QA24-16 an equal split's every receipt lists the comped dish as "Free" (was person 1 "Paye 0", person 2 nothing)
//   QA24-14 a token of counter items only (Kheer) is "Ready now" by one rule: open-orders' ready_now = the receipt's = the slip's
import { renderText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type EventDraft, type PosEvent, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { EngineState } from '@pos/engine';
import { counterOnlyInvoice } from '../../src/billing/print/ready-times';
import { counterOnlyOrders } from '../../src/print/render/ready-at';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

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
const KHEER = 'I_KHEER';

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
      // ⚠️ QA24-14: Kheer on the second station (the test marks it a counter: "Ready at once")
      { ...naan, item_id: KHEER, name: 'Kheer', price_minor: 30_000, sort_order: 42, tax_class_id: 'tc-food', station_id: FX.zoneStation },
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
type View = { bill_id: string; splits: Array<{ split_no: number; state: string; totals: { cash: { total_minor: number }; digital: { total_minor: number } } }> };

/** T7: Paye + Halwa Puri on a seated table */
function t7(seating_id = 'SEAT_T7', table_id: string = VX.tables.T7): { seating_id: string; paye: string; halwa: string } {
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }, { order_item_id: `${seating_id}_H`, item_id: HALWA }] });
  return { seating_id, paye: `${seating_id}_P`, halwa: `${seating_id}_H` };
}

// ------------------------------------------------------------------------------------------------ returns

/** a seating split by items (Paye on receipt 1, Halwa Puri on receipt 2), each paid in cash and closed */
async function t9Items(): Promise<{ seating_id: string; invoices: string[]; paye: string; halwa: string }> {
  const { seating_id, paye, halwa } = t7('SEAT_T9', VX.tables.T8);
  ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: paye, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: halwa, units: 1 }] }] }));
  const v = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
  const invoices: string[] = [];
  for (const sp of v.splits) {
    const total = sp.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    invoices.push(ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: sp.split_no, expected_total_minor: total })).result!['invoice_id'] as string);
  }
  return { seating_id, invoices, paye, halwa };
}
const ask = async (invoice_id: string, lines: unknown, extra: Record<string, unknown> = {}) => ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold', ...extra }));
const approveAndRefund = async (asked: Reply) => {
  ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] as string }));
};

describe('[05 v1.0.88 QA23-8] the bill view carries the typed note of a return and of a discount (the counter shows it after approval)', () => {
  type Returns = { returns: Array<{ reason_code: string; note: string | null }> };
  it('QA23 T9 Paye returned, reason Other, note "Guest changed mind before cooking": returns[].note after approval; a return with no note → null', async () => {
    await start();
    const b = await t9Items();
    await approveAndRefund(await ask(b.invoices[0]!, [{ order_item_id: b.paye, units: 1 }], { reason_code: 'other', note: 'Guest changed mind before cooking' }));
    await approveAndRefund(await ask(b.invoices[1]!, [{ order_item_id: b.halwa, units: 1 }]));
    const v = await get<Returns>(cashier, `/queries/bill?seating_id=${b.seating_id}`);
    expect(v.returns.map((r) => [r.reason_code, r.note])).toEqual([
      ['other', 'Guest changed mind before cooking'],
      ['cold', null],
    ]);
  });

  it('the whole class: an approved discount\'s note is on the bill view\'s discount; a replaced one shows the new note; none → null', async () => {
    await start();
    const { seating_id } = t7();
    const give = async (value: number, extra: Record<string, unknown>) => {
      const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id }, kind: 'amount', value, ...extra }));
      ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    };
    type D = { discount: { reason_code: string; note: string | null } | null };
    await give(10_000, { reason_code: 'other', note: 'Regular guest' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ reason_code: 'other', note: 'Regular guest' });
    await give(5_000, { reason_code: 'other', note: 'Owner said so' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ note: 'Owner said so' });
    await give(5_000, { reason_code: 'regular_customer' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ reason_code: 'regular_customer', note: null });
  });
});

// ------------------------------------------------------------------------------------------------ QA24-14

/** ⚠️ 01a v2.14 CS-1: mark one station of the applied config `is_counter: true` */
function markCounter(station_id: string): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === station_id ? { ...s, is_counter: true } : s)) } });
}

describe('[05 v1.0.88 QA24-14] a token of counter items only is "Ready now" — open-orders, the receipt and the slip read one rule', () => {
  type Row = { order_id: string; token: number | null; promise_ms: number | null; ready_now: boolean };
  it('Kheer alone → ready_now true (its promise_ms still given); Kheer + Paye (kitchen) → false; before the station is a counter → false', async () => {
    await start();
    const kheer = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'TK_KHEER', item_id: KHEER }] });
    const mixed = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'TM_KHEER', item_id: KHEER }, { order_item_id: 'TM_PAYE', item_id: PAYE }] });
    const rows = async () => (await get<{ orders: Row[] }>(cashier, '/queries/open-orders?order_type=takeaway')).orders;
    const of = (rs: Row[], id: string) => rs.find((r) => r.order_id === id)!;
    expect(of(await rows(), kheer.order_id).ready_now, 'no counter station yet').toBe(false);

    markCounter(FX.zoneStation);
    const rs = await rows();
    expect(of(rs, kheer.order_id).ready_now, 'QA24-14: Kheer alone').toBe(true);
    expect(of(rs, kheer.order_id).promise_ms, 'the stored time stays (additive)').not.toBeNull();
    expect(of(rs, mixed.order_id).ready_now, 'a kitchen line keeps the time').toBe(false);

    // what is shown = what is printed: the receipt's rule and the slip's rule give the same answer for each token
    const state = hub.deps.state.get() as EngineState;
    const config = branchConfig()!;
    for (const [o, lines] of [[kheer, ['TK_KHEER']], [mixed, ['TM_KHEER', 'TM_PAYE']]] as const) {
      const shown = of(rs, o.order_id).ready_now;
      expect(counterOnlyInvoice(state, config, { lines: lines.map((order_item_id) => ({ order_item_id })) } as never), `receipt ${o.order_id}`).toBe(shown);
      expect(counterOnlyOrders(state, config, [o.order_id]), `slip ${o.order_id}`).toBe(shown);
    }
  });
});

// ------------------------------------------------------------------------------------------------ QA24-16

describe('[05 v1.0.88 QA24-16] a comped dish on an equal split prints "Free" on every share\'s receipt', () => {
  function routeReceipts(): void {
    const branch = hub.deps.config.provisioned!.branch_id;
    const drafts: Array<Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type'> & { payload: unknown }> = [
      { stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR_Q24', name: 'Counter', connection: 'lan', address: '192.168.1.20:9100', paper_width_mm: 80, archived: false } },
      { stream_type: 'hub', stream_id: branch, event_type: 'BillRouteSet', payload: { scope: 'default', ref_id: '', printer_id: 'PR_Q24' } },
    ];
    hub.clock.advance(1_000);
    const now = hub.clock.branchNow();
    hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ ...d, schema_version: 1, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' }))));
  }
  const receipts = () =>
    (hub.deps.db.prepare(`SELECT j.payload FROM print_jobs j JOIN bill_print_jobs b ON b.job_id = j.job_id WHERE b.doc_kind = 'receipt' ORDER BY j.rowid`).pluck().all() as string[]).map((x) => {
      const p = JSON.parse(x) as { doc: Doc };
      return renderText(p.doc, p.doc.width_cols ?? 48);
    });
  const itemLines = (text: string) => text.split('\n').filter((l) => /^ ?\d+ |^\d+\/\d+ of /.test(l));

  it('QA24 T1: Paye comped, Halwa Puri paid, 2 equal shares: both receipts list "1 Paye  Free" and the Halwa share; no bare "0"; totals unchanged', async () => {
    await start();
    routeReceipts();
    const { seating_id, paye } = t7('SEAT_T1Q', VX.tables.T5);
    const comp = ok(await post(hub, manager, 'comp-line', 'CompLine', { order_item_id: paye, units: 1, reason_code: 'quality' }));
    if ((comp.result as { pending?: unknown } | null)?.pending === true) ok(await answer(hub, manager, (comp.result as { alert_id: string }).alert_id, 'approve'));
    const before = (await get<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(cashier, `/queries/bill?seating_id=${seating_id}`)).totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'equal', n: 2 }));
    const v = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
    const totals: number[] = [];
    for (const sp of v.splits) {
      const total = sp.totals.cash.total_minor;
      totals.push(total);
      ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
      ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: sp.split_no, expected_total_minor: total }));
    }
    expect(totals.reduce((a, b) => a + b, 0), 'the money is unchanged').toBe(before);
    const papers = receipts();
    expect(papers).toHaveLength(2);
    for (const [i, text] of papers.entries()) {
      const lines = itemLines(text);
      expect(lines.find((l) => l.includes('Paye')), `receipt ${i + 1}: the comped Paye`).toMatch(/^ ?1 Paye\s+Free$/);
      expect(lines.some((l) => /Halwa Puri/.test(l)), `receipt ${i + 1}: its Halwa share`).toBe(true);
      expect(lines.filter((l) => /\s0$/.test(l)), `receipt ${i + 1}: no bare 0`).toEqual([]);
    }
  });
});
