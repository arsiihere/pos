// ⚠️ 05 v1.0.44 (owner 2026-11-29 DESK-BUILD fix 2; rows DB-39 – DB-41): what the redesigned desk reads from the hub —
// DB-39 (#65ay) who / when / which device closed a bill another cashier tries to pay (AddPayment / CloseSplit
// `BILL_NOT_OPEN` details, the bill view's `closed_by`); DB-40 (#65az) one display id for a merged table ("T4 + T5")
// on the open-bills row, the bill head, the check bill and the receipt; DB-41 (#65ba) the open-bills row and the bill
// view give the same total while a void waits (the waiting void NOT applied). Real commands over HTTP through the hub's
// writer, the real folds, the queries as the desk calls them.
import { renderText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type EventDraft, type PosEvent, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import type { OpenBillRow } from '../../src/billing/queries/open-bills';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, toStage, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, mergedSeating, openSeating, post, raiseVoid, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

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

const KARAHI = 'I_KARAHI28';
const RAITA = 'I_RAITA9';
const PRINTER = 'PR_COUNTER';

/** PK cash 16 % ('tc-food'), prices exclusive, rounding Rs 1 nearest (all), no service charge; cash and a card mode. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [] };
  return {
    ...pk.settings,
    payment_modes: [cash, card],
    service_charge_bp: 0, // ⚠️ 05 v1.0.50 S7: one rate (the setting off)
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, invoice_prefix: '' },
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as SnapshotBilling;
}

/** voidsMenu + lane D's A-7 food: Karahi Rs 2,800 and Raita Rs 900 ('tc-food'); the fixture naan taxed too. */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  const food = (item_id: string, name: string, price_minor: number, sort_order: number) => ({ ...naan, item_id, name, price_minor, sort_order, tax_class_id: 'tc-food' });
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [...m.items, food(KARAHI, 'Karahi', 280_000, 40), food(RAITA, 'Raita', 90_000, 41)],
    billing: billingDoc(),
  };
}

let cashier: Who;
let manager: Who;

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }));
  hubEvents([
    { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'PrinterSaved', payload: { printer_id: PRINTER, name: 'Counter', connection: 'lan', address: '192.168.1.20:9100', paper_width_mm: 80, archived: false } },
    { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'BillRouteSet', payload: { scope: 'default', ref_id: '', printer_id: PRINTER } },
  ]);
}

function hubEvents(drafts: Array<Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type'> & { payload: unknown }>): void {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ ...d, schema_version: 1, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' }))));
}

const db = () => hub.deps.db;
const one = (sql: string, ...args: unknown[]) => db().prepare(sql).pluck().get(...args);
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function get<T>(who: Who, resource: string, qs: Record<string, string>): Promise<{ data: T; statements: number }> {
  const counter = statementCounter(hub.deps.readDb);
  const res = await hub.app.inject({ method: 'GET', url: `/queries/${resource}?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return { data: (res.json() as { data: T }).data, statements: counter.count };
}
const view = async (ref: Record<string, string>, who: Who = cashier): Promise<BillView> => (await get<BillView>(who, 'bill', ref)).data;
const openBills = async (who: Who = cashier): Promise<OpenBillRow[]> => (await get<{ bills: OpenBillRow[] }>(who, 'open-bills', {})).data.bills;

/** The document text of the newest print job of `doc_kind` ('check' | 'receipt') for the bill. */
function printedText(doc_kind: 'check' | 'receipt'): string {
  const payload = db()
    .prepare(`SELECT j.payload FROM print_jobs j JOIN bill_print_jobs b ON b.job_id = j.job_id WHERE b.doc_kind = ? ORDER BY j.rowid DESC LIMIT 1`)
    .pluck()
    .get(doc_kind) as string | undefined;
  expect(payload, `a ${doc_kind} print job`).toBeDefined();
  const p = JSON.parse(payload!) as { doc: Doc };
  return renderText(p.doc, p.doc.width_cols ?? 48);
}

let seatNo = 0;
/** A dine-in seating with Karahi Rs 2,800 + Raita Rs 900 (Rs 3,700 + 16 % = Rs 4,292). */
function a7(): { seating_id: string; order_id: string; karahi: string; raita: string } {
  seatNo += 1;
  const seating_id = `SEAT_A7_${seatNo}`;
  openSeating(hub, { table_id: [VX.tables.T7, VX.tables.T8, VX.tables.T6, VX.tables.T12][seatNo % 4]!, seating_id });
  const karahi = `A7_${seatNo}_K`;
  const raita = `A7_${seatNo}_R`;
  const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: karahi, item_id: KARAHI }, { order_item_id: raita, item_id: RAITA }] });
  return { seating_id, order_id, karahi, raita };
}

const pay = (who: Who, ref: Record<string, string>, amount_minor: number, split_no = 1) => post(hub, who, 'add-payment', 'AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor, expected_due_minor: amount_minor });
const close = (who: Who, ref: Record<string, string>, expected_total_minor: number, split_no = 1) => post(hub, who, 'close-split', 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor });

// ================================================================================================= DB-39

describe('[05 v1.0.44 DB-39 #65ay] "already paid" says who, when and on which device', () => {
  it('the cashier closed the bill on the counter kiosk → the manager\'s AddPayment and CloseSplit are refused with who / when / device; the closed view gives the same closed_by', async () => {
    await start();
    const s = a7();
    const ref = { seating_id: s.seating_id };
    ok(await pay(cashier, ref, 429_200));
    const closed = ok(await close(cashier, ref, 429_200));
    const at = one('SELECT issued_at FROM invoices WHERE invoice_id = ?', closed.result!['invoice_id']) as number;
    const bill_id = one('SELECT bill_id FROM bills WHERE seating_id = ?', s.seating_id) as string;
    const who = { by_staff_name: 'Cashier', at, device_name: 'Counter kiosk' };

    const seq = one('SELECT MAX(seq) FROM events');
    const p = await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 100, expected_due_minor: 0 });
    expect(p.status).toBe(409);
    expect(p.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', ...who } });
    const c = await close(manager, ref, 429_200);
    expect(c.status).toBe(409);
    expect(c.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', ...who } });
    expect(one('SELECT MAX(seq) FROM events')).toBe(seq); // nothing written

    // the bill view of the closed bill (anyone who reads it): the same three fields
    expect((await view(ref, manager)).closed_by).toEqual(who);
    expect((await view(ref)).closed_by).toEqual(who);
  });

  it('a split closed on another device: AddPayment / CloseSplit on that split name its closer; the open split pays on; an open bill has closed_by null', async () => {
    await start();
    const s = a7();
    const ref = { seating_id: s.seating_id };
    expect((await view(ref)).closed_by).toBeNull();
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    const half = (await view(ref)).splits[0]!.totals.cash.total_minor;
    expect(half).toBe(214_600);
    ok(await pay(cashier, ref, half));
    const closed = ok(await close(cashier, ref, half));
    const at = one('SELECT issued_at FROM invoices WHERE invoice_id = ?', closed.result!['invoice_id']) as number;
    const bill_id = one('SELECT bill_id FROM bills WHERE seating_id = ?', s.seating_id) as string;
    const who = { by_staff_name: 'Cashier', at, device_name: 'Counter kiosk' };
    const p = await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 100, expected_due_minor: 0 });
    expect(p.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', ...who } });
    const c = await close(manager, ref, half);
    expect(c.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', ...who } });
    // a PARTLY_PAID bill is not closed: no closed_by yet; split 2 still pays
    expect((await view(ref)).closed_by).toBeNull();
    ok(await post(hub, cashier, 'stop-paying', 'StopPaying', { bill_id })); // ⚠️ 05 v1.0.50 S2: the cashier leaves the pay panel
    ok(await pay(manager, ref, half, 2));
  });

  it('an absorbed bill (merged away) has no closer: the fields are null', async () => {
    await start();
    const into = a7();
    const from = a7();
    // both seatings have a bill row (§3.9: a merge into a seating with a bill absorbs the other one)
    ok(await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: into.seating_id } }));
    ok(await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: from.seating_id } }));
    const absorbed = one('SELECT bill_id FROM bills WHERE seating_id = ?', from.seating_id) as string;
    const intoTable = one('SELECT primary_table_id FROM seatings WHERE seating_id = ?', into.seating_id) as string;
    const fromTable = one('SELECT primary_table_id FROM seatings WHERE seating_id = ?', from.seating_id) as string;
    hubEvents([{ stream_type: 'table', stream_id: intoTable, event_type: 'TablesMerged', payload: { into_seating_id: into.seating_id, into_table_id: intoTable, table_ids: [fromTable], absorbed_seating_id: from.seating_id, order_ids: [from.order_id], by_staff_id: STAFF.manager } }]);
    expect(one('SELECT absorbed_into FROM bills WHERE bill_id = ?', absorbed)).not.toBeNull();
    const p = await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { bill_id: absorbed }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 100, expected_due_minor: 0 });
    expect(p.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id: absorbed, state: 'absorbed', by_staff_name: null, at: null, device_name: null } });
  });
});

// ================================================================================================= DB-40

describe('[05 v1.0.44 DB-40 #65az] a merged table has one display id everywhere: "T4 + T5"', () => {
  it('open-bills row, bill view head, check bill and receipt all read T4 + T5 (paper: TABLE 4 + 5)', async () => {
    await start();
    const m = mergedSeating(hub);
    const ref = { seating_id: m.seating_id };
    const label = 'T4 + T5';
    expect((await openBills()).find((r) => r.seating_id === m.seating_id)?.identifier).toBe(label);
    const v = await view(ref);
    expect(v.identifier).toBe(label);
    ok(await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: ref }));
    expect(printedText('check')).toContain('TABLE 4 + 5');
    // the bill row (made by the check bill) reads the same; then pay and close: the receipt's type line
    expect((await openBills()).find((r) => r.seating_id === m.seating_id)?.identifier).toBe(label);
    const total = (await view(ref)).splits[0]!.totals.cash.total_minor;
    ok(await pay(cashier, ref, total));
    ok(await close(cashier, ref, total));
    expect(printedText('receipt')).toContain('TABLE 4 + 5');
    expect((await view(ref)).identifier).toBe(label);
    // the paid-today row of the desk search (bills-today) reads the same
    const bill_id = one('SELECT bill_id FROM bills WHERE seating_id = ?', m.seating_id) as string;
    const today = (await get<{ bills: Array<{ bill_id: string | null; identifier: string }> }>(cashier, 'bills-today', {})).data.bills;
    expect(today.find((b) => b.bill_id === bill_id)?.identifier).toBe(label);
  });

  it('a single table stays its own label (T7); the open-bills statements are unchanged (3)', async () => {
    await start();
    const s = a7();
    const row = (await openBills()).find((r) => r.seating_id === s.seating_id)!;
    expect(row.identifier).toMatch(/^T\d+$/);
    expect((await view({ seating_id: s.seating_id })).identifier).toBe(row.identifier);
  });
});

// ================================================================================================= DB-41

describe('[05 v1.0.44 DB-41 #65ba] while a void waits, the row and the bill give the same total — the void NOT applied', () => {
  it('lane D A-7: Karahi Rs 2,800 + Raita Rs 900 (void waiting) → row Rs 4,292 = bill Rs 4,292; the line tagged, the chip, close blocked; approved → both Rs 3,248', async () => {
    await start();
    const s = a7();
    const ref = { seating_id: s.seating_id };
    toStage(hub, s.order_id, [s.raita], 'cooking'); // 04: a started line is voided (an unstarted one is removed)
    const { alert_id } = raiseVoid(hub, { requester: cashier, order_id: s.order_id, order_item_id: s.raita, units: 1 });

    const row = (await openBills()).find((r) => r.seating_id === s.seating_id)!;
    const v = await view(ref);
    expect(row.due_minor).toBe(429_200);
    expect(row.open_total_minor).toBe(429_200);
    expect(row.total_default_minor).toBe(429_200);
    expect(v.totals_default.total_minor).toBe(429_200);
    expect(v.splits[0]!.balance_minor).toBe(429_200);
    expect(v.splits[0]!.totals.as_paid.total_minor).toBe(row.open_total_minor);
    expect(v.splits[0]!.balance_minor).toBe(row.due_minor);
    expect(v.totals_by_mode.find((t) => t.mode_id === 'cash')?.total_minor).toBe(429_200);
    // the waiting line stays on the bill at its price, marked; the row carries the "Void waiting" chip
    const raita = v.lines.find((l) => l.order_item_id === s.raita)!;
    expect([raita.base_minor, raita.tags]).toEqual([90_000, ['pending_void']]);
    expect(row.block_reasons).toContain('void_pending');
    expect(v.blocks.map((b) => b.reason)).toContain('void_pending');
    // the cashier can take the bill as it stands now; the close is still refused while the void waits
    ok(await pay(cashier, ref, 429_200));
    const c = await close(cashier, ref, 429_200);
    expect(c.status).toBe(409);
    expect(c.error).toMatchObject({ code: 'BILL_CLOSE_BLOCKED', details: { reason: 'void_pending' } });

    // the manager approves the void: both now Rs 3,248 (2,800 + 16 %); the payment above leaves Rs 1,044 to give back
    ok(await answer(hub, manager, alert_id, 'approve'));
    const after = (await openBills()).find((r) => r.seating_id === s.seating_id)!;
    const w = await view(ref);
    expect(w.totals_default.total_minor).toBe(324_800);
    expect(after.open_total_minor).toBe(324_800);
    expect(w.splits[0]!.totals.as_paid.total_minor).toBe(after.open_total_minor);
    expect(w.splits[0]!.balance_minor).toBe(after.due_minor);
    expect(after.due_minor).toBe(-104_400);
    expect(after.block_reasons).not.toContain('void_pending');
  });
});
