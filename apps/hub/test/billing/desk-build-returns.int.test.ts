// ⚠️ 05 v1.0.41 DB-12 (R10, R2-3, REFUND RULE; tests #65z – #65ad): a return / refund from a CLOSED bill —
// ReturnFromInvoice → the `return_items` request (01d v1.3.13 DN-5) → approve: a partial InvoiceCredited (`return_id`,
// the returned part) + ItemsReturned + the credit note print → RecordReturnRefund: PaymentAdded `out` per mode from the
// cashier's own shift; the bill view's `lines[].returned_units` and `returns[]`; a later return / a reopen on what is
// left. Real commands over HTTP through the hub's writer, the real billing / shifts / orders / tables folds and 01d's
// real AnswerRequest. Every PKR amount pinned (T7: Rs 6,624 → return 1 Paye → Rs 4,942 → credit Rs 1,682).
import { lineShareOf, renderText, returnLineText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type EventDraft, type PosEvent, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { applyReopenBill } from '../../src/billing/commands/reopen-bill';
import { applyReturnItems } from '../../src/billing/commands/return-items';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { registerBillKindApply, resetBillKindApplies } from '../../src/billing/kinds/seam';
import type { BillView } from '../../src/billing/queries/bill';
import { setRestoreHeld } from '../../src/billing/restore-hold';
import type { CommandCtx, CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { billingProjection } from '../../src/billing/projections/billing';
import { createProjectionRegistry } from '../../src/projections/registry';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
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

const PAYE = 'I_PAYE';
const KARAHI = 'I_KARAHI7';
const ROTI = 'I_ROTI';

/** PK cash 16 % / card 5 % ('tc-food'), prices exclusive, rounding Rs 1 nearest (all); cash and a card mode. */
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
    jurisdiction: {
      ...pk.jurisdiction,
      rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })),
    },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as SnapshotBilling;
}

/** voidsMenu + T7's food: Paye Rs 1,450, Karahi Rs 3,200, Roti Rs 265 (plain naan clones, 'tc-food'). */
function menu(billing: Partial<SnapshotBilling> = {}): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  const food = (item_id: string, name: string, price_minor: number, sort_order: number) => ({ ...naan, item_id, name, price_minor, sort_order, tax_class_id: 'tc-food' });
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [...m.items, food(PAYE, 'Paye', 145_000, 30), food(KARAHI, 'Karahi', 320_000, 31), food(ROTI, 'Roti', 26_500, 32)],
    billing: { ...billingDoc(), ...billing },
  };
}

// ------------------------------------------------------------------------------------------------ harness

const handled: Record<string, number> = {};

function countHandle(path: string): void {
  const def = commandRegistry(hub.app).byPath(path) as CommandDef | undefined;
  if (def === undefined) return;
  const counter = statementCounter(hub.deps.db);
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    let appendCost = 0;
    const tx = ctx.tx;
    const realAppend = tx.append.bind(tx);
    const counted = (drafts: Parameters<typeof tx.append>[0]) => {
      const before = counter.count;
      try {
        return realAppend(drafts);
      } finally {
        appendCost += counter.count - before;
      }
    };
    const wrapped = new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) });
    // 01d's raise is 01d's own (as ReopenBill's count): excluded
    const realRaise = alerts.raise;
    alerts.raise = (...args: Parameters<typeof alerts.raise>) => {
      const before = counter.count;
      try {
        return realRaise(...args);
      } finally {
        appendCost += counter.count - before;
      }
    };
    try {
      return original.call(def, { ...ctx, tx: wrapped } as CommandCtx, payload, cmd);
    } finally {
      alerts.raise = realRaise;
      handled[path] = counter.count - appendCost;
    }
  };
}

let cashier: Who;
let manager: Who;
let seatNo = 0;
const PRINTER = 'PR_COUNTER';

async function start(billing: Partial<SnapshotBilling> = {}): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(billing), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  for (const k of Object.keys(handled)) delete handled[k];
  for (const path of ['return-from-invoice', 'record-return-refund', 'reopen-bill']) countHandle(path);
  const device = drawerDevice(hub, 'Counter kiosk');
  cashier = signInOn(hub, STAFF.cashier, device);
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }));
  hubEvents([
    { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'PrinterSaved', payload: { printer_id: PRINTER, name: 'Counter', connection: 'lan', address: '192.168.1.20:9100', paper_width_mm: 80, archived: false } },
    { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'BillRouteSet', payload: { scope: 'device', ref_id: manager.deviceId, printer_id: PRINTER } },
    // ⚠️ 05 v1.0.73 QA15-19: the counter's own route — the give-back prints the return's credit note there
    { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'BillRouteSet', payload: { scope: 'device', ref_id: cashier.deviceId, printer_id: PRINTER } },
  ]);
}

function hubEvents(drafts: Array<Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type'> & { payload: unknown }>): PosEvent[] {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) =>
    tx.append(drafts.map((d) => ({ ...d, schema_version: 1, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' }))),
  ).appended;
}

const db = () => hub.deps.db;
const one = (sql: string, ...args: unknown[]) => db().prepare(sql).pluck().get(...args);
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const refused = (r: Reply, status: number, code: string, details?: Record<string, unknown>): void => {
  expect(r.status, JSON.stringify(r.error)).toBe(status);
  expect(r.error).toMatchObject({ code, ...(details === undefined ? {} : { details }) });
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);

/** T7: a dine-in seating with 1 Paye, 1 Karahi and 4 Roti — Rs 5,710 of food. */
function t7(): { seating_id: string; paye: string; karahi: string; roti: string } {
  seatNo += 1;
  const seating_id = `SEAT_T7_${seatNo}`;
  const tables = [VX.tables.T7, VX.tables.T8, VX.tables.T5, VX.tables.T6, VX.tables.T12];
  openSeating(hub, { table_id: tables[seatNo % tables.length]!, seating_id });
  const p = `R${seatNo}`;
  const lines = { paye: `${p}_PAYE`, karahi: `${p}_KARAHI`, roti: `${p}_ROTI` };
  appendOrder(hub, {
    order_type: 'dine_in',
    seating_id,
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: lines.paye, item_id: PAYE },
      { order_item_id: lines.karahi, item_id: KARAHI },
      { order_item_id: lines.roti, item_id: ROTI, quantity: 4 },
    ],
  });
  return { seating_id, ...lines };
}

const pay = (ref: Record<string, string>, mode_id: string, amount_minor: number) => post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id, direction: 'in', amount_minor });

/** T7 paid (cash Rs 6,624 by default) and closed: the sale invoice. */
async function closedT7(payments: Array<[string, number]> = [['cash', 662_400]]): Promise<{ invoice_id: string; bill_id: string; ref: { seating_id: string }; lines: ReturnType<typeof t7>; total: number }> {
  const lines = t7();
  const ref = { seating_id: lines.seating_id };
  for (const [mode, amount] of payments) ok(await pay(ref, mode, amount));
  const total = payments.reduce((a, [, x]) => a + x, 0);
  const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: total }));
  return { invoice_id: closed.result!['invoice_id'] as string, bill_id: one('SELECT bill_id FROM bills WHERE seating_id = ?', lines.seating_id) as string, ref, lines, total };
}

const returnFrom = (who: Who, payload: Record<string, unknown>) => post(hub, who, 'return-from-invoice', 'ReturnFromInvoice', payload);
const refund = (payload: Record<string, unknown>, who: Who = cashier) => post(hub, who, 'record-return-refund', 'RecordReturnRefund', payload);

/** The cashier asks, the manager approves with the PIN: the approve's reply. */
async function approvedReturn(invoice_id: string, lines: unknown, reason_code = 'cold'): Promise<{ alert_id: string; return_id: string; approve: Reply }> {
  const asked = ok(await returnFrom(cashier, { invoice_id, lines, reason_code }));
  const { alert_id } = asked.result!['pending'] as { alert_id: string };
  const approve = ok(await answer(hub, manager, alert_id, 'approve'));
  return { alert_id, return_id: asked.result!['return_id'] as string, approve };
}

async function view(ref: Record<string, string>): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?${new URLSearchParams(ref).toString()}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

const expectedCash = () => one('SELECT expected_cash_minor FROM shifts WHERE staff_id = ? AND state = ?', STAFF.cashier, 'open') as number;

// ================================================================================================= T7

describe('[05 v1.0.47 QA-14, F44] the return card names what comes back', () => {
  it('[05 v1.0.47 QA-14, F44] "return card test": details.item = "1 × Paye"; two lines → "1 × Karahi, 2 × Roti"', async () => {
    await start();
    const b = await closedT7();
    const asked = ok(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold' }));
    expect((ofType(asked, 'AlertRaised')[0]!.payload as { details: Record<string, unknown> }).details).toEqual({ amount: 168_200, reason: 'cold', identifier: expect.any(String), item: '1 × Paye' });
    ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'reject'));
    const two = ok(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.karahi, units: 1 }, { order_item_id: b.lines.roti, units: 2 }], reason_code: 'cold' }));
    expect((ofType(two, 'AlertRaised')[0]!.payload as { details: Record<string, unknown> }).details).toMatchObject({ item: '1 × Karahi, 2 × Roti' });
  });
});

// ⚠️ 05 v1.0.84 QA22-13: the Money trail's Returns row named only the table ("Returns T7 Rs 1,682"); the audit row now
// carries its items by name and units (`return_items`, additive), as a void row carries `item_name`.
describe('[05 v1.0.84 QA22-13] an audit return row names its items and units', () => {
  it('return 1 Karahi + 2 Roti → return_items [{Karahi, 1}, {Roti, 2}]; every other row null', async () => {
    await start();
    const b = await closedT7();
    await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.karahi, units: 1 }, { order_item_id: b.lines.roti, units: 2 }]);
    const res = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const entries = (res.json() as { data: { entries: Array<{ action: string; return_items?: unknown }> } }).data.entries;
    // ⚠️ Changed by 05 v1.0.91 QA26-9: + share (null: an unsplit receipt's whole lines)
    expect(entries.find((e) => e.action === 'bill_items_returned')!.return_items).toEqual([
      { name: 'Karahi', units: 1, share: null, sale_unit: 'piece', quantity: 1 },
      { name: 'Roti', units: 2, share: null, sale_unit: 'piece', quantity: 4 },
    ]); // ⚠️ 05 v1.0.94 D7G-1: + the line's sale_unit / quantity (a piece line's text reads its units; a weighed one its weight)
    expect(entries.filter((e) => e.action !== 'bill_items_returned').every((e) => e.return_items === null)).toBe(true);
  });
});

describe('[05 v1.0.41 DB-12 #65z] T7 cash: return 1 Paye → credit Rs 1,682 → cash back from the cashier\'s drawer', () => {
  it('Rs 6,624 cash; return 1 Paye (Rs 1,450) → new total Rs 4,942 → credit / give back Rs 1,682; the bill stays CLOSED', async () => {
    await start();
    const b = await closedT7();
    expect(b.total).toBe(662_400);

    // raise: always a return_items request (the cashier holds take-payment allowed); ≤ 8 statements
    const asked = ok(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold' }));
    expect(handled['return-from-invoice']).toBeLessThanOrEqual(8);
    expect(handled['return-from-invoice']).toBe(4);
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect(asked.result).toMatchObject({ credit_minor: 168_200 });
    const alert = db().prepare('SELECT kind, dedupe_key, values_json FROM alerts WHERE alert_id = ?').get(alert_id) as { kind: string; dedupe_key: string; values_json: string };
    expect(alert).toMatchObject({ kind: 'return_items', dedupe_key: `return_items:${b.invoice_id}` });
    expect(JSON.parse(alert.values_json)).toMatchObject({ invoice_id: b.invoice_id, bill_id: b.bill_id, lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold', has_note: false, note_id: null, credit_minor: 168_200 });
    const raised = ofType(asked, 'AlertRaised')[0]!.payload as { details: Record<string, unknown>; request: Record<string, unknown> };
    expect(raised.details).toMatchObject({ amount: 168_200, reason: 'cold' });
    expect(raised.request).toMatchObject({ right_mode: 'holders', base_permission: 'reopen-bill', needs_pin: 'always' });
    expect((await view(b.ref)).open_requests).toEqual([{ kind: 'return_items', alert_id }]);

    // a second while one is open → 409 RETURN_PENDING
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: 'all', reason_code: 'quality' }), 409, 'RETURN_PENDING', { alert_id });

    // approve (PIN): the partial credit and ItemsReturned, apply ≤ 10 statements
    const counter = statementCounter(db());
    let applyCount = -1;
    resetBillKindApplies();
    registerBillKindApply('return_items', {
      apply: (ctx, a) => {
        counter.reset();
        try {
          return applyReturnItems(ctx, a);
        } finally {
          applyCount = counter.count;
        }
      },
    });
    const approve = ok(await answer(hub, manager, alert_id, 'approve'));
    resetBillKindApplies();
    registerBillKindApply('return_items', { apply: applyReturnItems });
    registerBillKindApply('reopen_bill', { apply: applyReopenBill }); // the reset dropped it too (DB-25's reopen below)
    // ⚠️ 05 v1.0.84 QA22-1: every return reads the bill's live invoices (+1) and closes the Paye it returned in full, not
    // served yet (refund-cancel's read, +1): 2 → 4, ≤ 10 kept; ⚠️ 05 v1.0.97 B-1 (pin): + 1, the credit number's floor read → 5
    expect(applyCount).toBe(5);
    const [credited] = ofType(approve, 'InvoiceCredited').map((e) => e.payload);
    const [returned] = ofType(approve, 'ItemsReturned').map((e) => e.payload);
    const return_id = asked.result!['return_id'] as string;
    expect(credited).toMatchObject({
      series: 'credit',
      invoice_ref: 'C000001',
      ref_invoice_id: b.invoice_id,
      return_id,
      subtotal_minor: 145_000,
      discount_minor: 0,
      rounding_minor: 0,
      total_minor: 168_200,
      payment_class: 'cash',
      closed_by: STAFF.cashier,
      alert_id,
      change_minor: 0,
    });
    expect((credited!['lines'] as Array<Record<string, unknown>>).map((l) => [l['order_item_id'], l['units'], l['base_minor']])).toEqual([[b.lines.paye, 1, 145_000]]);
    expect((credited!['taxes'] as Array<Record<string, unknown>>).map((t) => [t['rate_bp'], t['base_minor'], t['tax_minor']])).toEqual([[1_600, 145_000, 23_200]]);
    expect(returned).toEqual({
      return_id,
      bill_id: b.bill_id,
      invoice_id: b.invoice_id,
      credit_invoice_id: credited!['invoice_id'],
      lines: [{ order_item_id: b.lines.paye, units: 1 }],
      credit_minor: 168_200,
      refunds: [{ mode_id: 'cash', amount_minor: 168_200 }],
      reason_code: 'cold',
      note_id: null,
      requester_staff_id: STAFF.cashier,
      approver_staff_id: STAFF.manager,
      alert_id,
    });
    // folds: the original stays a live sale invoice; the credit's outbox row behind it; the credit note printed; CLOSED
    expect(one('SELECT credited_by FROM invoices WHERE invoice_id = ?', b.invoice_id)).toBeNull();
    expect(db().prepare('SELECT ref_invoice_id, state FROM fiscal_outbox WHERE invoice_id = ?').get(credited!['invoice_id'])).toEqual({ ref_invoice_id: b.invoice_id, state: 'not_required' });
    // ⚠️ 05 v1.0.73 QA15-19 (MAJOR): a return's credit note is NOT printed at the approval — it prints once, at the
    // give-back, with its final wording (was: printed here, then again at the give-back)
    expect(one(`SELECT COUNT(*) FROM bill_print_jobs WHERE doc_kind = 'credit' AND ref_id = ?`, credited!['invoice_id'])).toBe(0);
    expect(one('SELECT state FROM bills WHERE bill_id = ?', b.bill_id)).toBe('closed');
    expect(one(`SELECT state FROM alerts WHERE alert_id = ?`, alert_id)).not.toBe('open');

    // the bill view of the closed bill: returned units and the return (not refunded yet)
    const v = await view(b.ref);
    expect(v.state).toBe('closed');
    expect(v.lines.map((l) => [l.order_item_id, l.returned_units])).toEqual([
      [b.lines.paye, 1],
      [b.lines.karahi, 0],
      [b.lines.roti, 0],
    ]);
    expect(v.returns).toEqual([{ return_id, credit_invoice_ref: 'C000001', credit_invoice_id: expect.any(String), credit_minor: 168_200, refunds: [{ mode_id: 'cash', amount_minor: 168_200 }], refunded: false, at: expect.any(Number), reason_code: 'cold', approved_by_name: expect.any(String), approved_at: expect.any(Number), approver_device_name: expect.any(String), lines: [{ order_item_id: expect.stringMatching(/_PAYE$/), units: 1 }], invoice_id: b.invoice_id, note: null }]); // ⚠️ 05 v1.0.88 QA23-8: + note (additive); + 05 v1.0.46 DB-45; ⚠️ 05 v1.0.50 QD-7: + credit_invoice_id (additive); ⚠️ 05 v1.0.61 QA8-NIT: + lines (additive); ⚠️ 05 v1.0.81 QA21-1: + invoice_id (additive)

    // the money out: one PaymentAdded out (cash, the cashier's own drawer shift); ≤ 5 statements
    const drawer = expectedCash();
    const r = ok(await refund({ return_id }));
    expect(handled['record-return-refund']).toBeLessThanOrEqual(5);
    const [out] = ofType(r, 'PaymentAdded').map((e) => e.payload);
    expect(out).toMatchObject({ bill_id: b.bill_id, split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'out', amount_minor: 168_200, tendered_minor: null, change_minor: null, has_reference: false, taken_by_staff_id: STAFF.cashier, return_id });
    expect(r.result).toEqual({ return_id, payments: [{ payment_id: out!['payment_id'], mode_id: 'cash', amount_minor: 168_200 }], credit_invoice_id: v.returns[0]!.credit_invoice_id }); // ⚠️ 05 v1.0.50 QD-7: + credit_invoice_id (additive)
    expect(expectedCash()).toBe(drawer - 168_200);
    expect(one('SELECT return_id FROM bill_payments WHERE payment_id = ?', out!['payment_id'])).toBe(return_id);
    expect((await view(b.ref)).returns[0]!.refunded).toBe(true);
    expect(one('SELECT state FROM bills WHERE bill_id = ?', b.bill_id)).toBe('closed');
    // ⚠️ 05 v1.0.73 QA15-19: the give-back prints the ONE credit note (at the giving counter), its wording final
    // ("Return by …, paid out by …"), never DUPLICATE; the desk's `once` after it → nothing; a real Reprint → DUPLICATE #1,
    // the same text
    const credit_id = credited!['invoice_id'] as string;
    const noteJobs = () => db().prepare(`SELECT b.job_id FROM bill_print_jobs b WHERE b.doc_kind = 'credit' AND b.ref_id = ?`).pluck().all(credit_id) as string[];
    const noteOf = (job_id: string) => {
      const d = (JSON.parse(one('SELECT payload FROM print_jobs WHERE job_id = ?', job_id) as string) as { doc: Doc }).doc;
      return renderText(d, d.width_cols ?? 48);
    };
    expect(noteJobs(), 'QA15-19: one return = one credit note').toHaveLength(1);
    const noteText = noteOf(noteJobs()[0]!);
    expect(noteText).toMatch(/paid out by /);
    expect(noteText).not.toContain('Given back in cash');
    expect(noteText).not.toContain('DUPLICATE');
    const printNote = (o: Record<string, unknown> = {}) => post(hub, cashier, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id: credit_id, ...o });
    expect(ok(await printNote({ once: true })).result).toMatchObject({ printed: false, already_printed: true });
    expect(noteJobs(), 'QA15-19: the desk\'s give-back print adds nothing').toHaveLength(1);
    const again = ok(await printNote());
    const againText = noteOf(again.result!['job_id'] as string);
    expect(againText).toContain('DUPLICATE #1');
    expect(againText.replace(/^[\s\S]*?CREDIT NOTE/, ''), 'QA15-19: a Reprint has the identical text').toBe(noteText.replace(/^[\s\S]*?CREDIT NOTE/, ''));
    // the money trail: the return and the refund are audit rows
    expect(one(`SELECT COUNT(*) FROM audit_entries WHERE action = 'bill_items_returned' AND subject_id = ?`, b.bill_id)).toBe(1);
    expect(one(`SELECT amount_minor FROM audit_entries WHERE action = 'bill_items_returned'`)).toBe(168_200);

    // the X report (manager): the partial credit under its return's reason; Z = sales − credits
    const xr = await hub.app.inject({ method: 'GET', url: '/queries/x-report', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(xr.statusCode, xr.body).toBe(200);
    const x = (xr.json() as { data: { report: Record<string, unknown> } }).data.report as { credits: unknown; net_after_credits_minor: number };
    expect(x.credits).toEqual({ count: 1, value_minor: 168_200, by_reason: [{ reason_code: 'cold', count: 1, value_minor: 168_200 }] });
    expect(x.net_after_credits_minor).toBe(494_200);

    // ⚠️ 05 v1.0.41 DB-15 (wired at merge): the refund is a money-trail flag (manager, view-reports)
    const mf = await hub.app.inject({ method: 'GET', url: '/queries/money-flags', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(mf.statusCode, mf.body).toBe(200);
    const flags = (mf.json() as { data: Array<{ flag: string; bill_id: string | null; amount_minor: number | null; detail: unknown; staff_id: string | null }> }).data;
    expect(flags.filter((f) => f.flag === 'refund')).toEqual([expect.objectContaining({ bill_id: b.bill_id, amount_minor: 168_200, detail: 'cash', staff_id: STAFF.cashier })]);

    // once only
    refused(await refund({ return_id }), 409, 'RETURN_REFUNDED', { return_id });
    refused(await refund({ return_id: 'NOPE' }), 404, 'RETURN_NOT_FOUND', { return_id: 'NOPE' });
  });
});

// ⚠️ 05 v1.0.80 QA19-21 (MINOR): Token 8 refunded with "Whole bill" read "Credits (1) 914" but "Full refunds (0) 0".
// A return that leaves every live sale invoice of its bill returned in full (by units) is a full refund: once per bill,
// valued at the bill's return credits (as BillClosedEmpty's credits are); a partial return never is.
describe('[05 v1.0.80 QA19-21] a whole-bill return counts under Full refunds', () => {
  const xOf = async () => {
    const xr = await hub.app.inject({ method: 'GET', url: '/queries/x-report', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(xr.statusCode, xr.body).toBe(200);
    return (xr.json() as { data: { report: { credits: { count: number; value_minor: number }; full_refunds: { count: number; value_minor: number } } } }).data.report;
  };

  it('"Whole bill" (\'all\') at once: Full refunds (1) = its credit; a partial return elsewhere is not counted', async () => {
    await start();
    const whole = await closedT7();
    const all = await approvedReturn(whole.invoice_id, 'all', 'quality');
    const credit = ofType(all.approve, 'ItemsReturned')[0]!.payload['credit_minor'] as number;
    // the X counts a return's credit once its money has gone back (R2-Q2): not yet → neither line counts it
    expect((await xOf()).full_refunds).toEqual({ count: 0, value_minor: 0 });
    ok(await refund({ return_id: all.return_id }));
    const part = await closedT7();
    ok(await refund({ return_id: (await approvedReturn(part.invoice_id, [{ order_item_id: part.lines.paye, units: 1 }])).return_id }));
    const x = await xOf();
    expect(x.credits.count, JSON.stringify(x.credits)).toBe(2);
    expect(x.full_refunds).toEqual({ count: 1, value_minor: credit });
  });

  // ⚠️ Changed by 05 v1.0.86 (QA23-7): a bill emptied in steps (item returns, then the rest) is no Full refund
  it('[05 v1.0.86 QA23-7] a bill returned in three steps (the last one "Whole bill"): never a Full refund — item returns came first', async () => {
    await start();
    const b = await closedT7();
    ok(await refund({ return_id: (await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.roti, units: 1 }])).return_id }));
    ok(await refund({ return_id: (await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }, { order_item_id: b.lines.roti, units: 1 }])).return_id }));
    expect((await xOf()).full_refunds).toEqual({ count: 0, value_minor: 0 });
    ok(await refund({ return_id: (await approvedReturn(b.invoice_id, 'all', 'quality')).return_id }));
    expect((await xOf()).full_refunds).toEqual({ count: 0, value_minor: 0 });
  });
});

// ================================================================================================= refusals

describe('[05 v1.0.41 DB-12 #65aa] raise / apply checks', () => {
  it('RETURN_UNITS_EXCEEDED, a line not on the invoice, other without a note, an open bill, a credited invoice; reject → nothing', async () => {
    await start();
    const b = await closedT7();
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.roti, units: 5 }], reason_code: 'cold' }), 422, 'RETURN_UNITS_EXCEEDED', { order_item_id: b.lines.roti, returnable_units: 4 });
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: 'NOT_ON_IT', units: 1 }], reason_code: 'cold' }), 422, 'RETURN_UNITS_EXCEEDED', { order_item_id: 'NOT_ON_IT', returnable_units: 0 });
    // DB-12 `{ field: 'note' }`; VALIDATION_FAILED keeps its F §6.2 status (400)
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: 'all', reason_code: 'other' }), 400, 'VALIDATION_FAILED', { field: 'note' });
    refused(await returnFrom(cashier, { invoice_id: 'NOPE', lines: 'all', reason_code: 'cold' }), 404, 'INVOICE_NOT_FOUND');
    expect(one(`SELECT COUNT(*) FROM alerts WHERE kind = 'return_items'`)).toBe(0);

    // reject → no credit, no return
    const asked = ok(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.roti, units: 2 }], reason_code: 'other', note: 'Too salty' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect(one(`SELECT text FROM bill_texts WHERE subject_id = ?`, JSON.parse(one('SELECT values_json FROM alerts WHERE alert_id = ?', alert_id) as string).note_id)).toBe('Too salty');
    const rejected = ok(await answer(hub, manager, alert_id, 'reject'));
    expect(ofType(rejected, 'InvoiceCredited')).toHaveLength(0);
    expect(one(`SELECT COUNT(*) FROM bill_returns`)).toBe(0);

    // a reopen credits the invoice → INVOICE_NOT_RETURNABLE credited; the reopened bill → bill_open
    ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'price_error' }));
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: 'all', reason_code: 'cold' }), 409, 'INVOICE_NOT_RETURNABLE', { reason: 'credited' });
  });

  it('a sale invoice of a PARTLY_PAID bill → INVOICE_NOT_RETURNABLE bill_open; the requester never answers their own request', async () => {
    await start();
    const lines = t7();
    const ref = { seating_id: lines.seating_id };
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    ok(await pay(ref, 'cash', 331_200));
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: 331_200 }));
    refused(await returnFrom(cashier, { invoice_id: closed.result!['invoice_id'], lines: 'all', reason_code: 'cold' }), 409, 'INVOICE_NOT_RETURNABLE', { reason: 'bill_open' });

    // a manager's own request: the manager (requester) cannot answer it
    const b = await closedT7();
    const asked = ok(await returnFrom(manager, { invoice_id: b.invoice_id, lines: 'all', reason_code: 'late' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    const own = await answer(hub, manager, alert_id, 'approve');
    expect(own.status).toBe(403);
    expect(one(`SELECT COUNT(*) FROM bill_returns`)).toBe(0);
  });
});

// ================================================================================================= cash back (was refunds by mode)

// ⚠️ 05 v1.0.50 S8 supersedes DB-12's REFUND RULE (#65ab: a card bill refunded by card with a reference; a mixed bill per
// mode): the money always goes back as cash from the holder's drawer; RecordReturnRefund { return_id } only. The credit
// note still mirrors the original invoice's tax by method (the DB-12 recompute — kept below); DB-34's rate rule stays.
describe('[05 v1.0.50 S8, #65ab] every return goes back as cash from the drawer; the credit note mirrors the invoice\'s tax by method', () => {
  it('[05 v1.0.50 S8] card Rs 5,996: return 1 Paye → credit Rs 1,523 (the credit note digital, as the invoice) → one CASH payment out of Rs 1,523, no reference; the drawer gives it', async () => {
    await start();
    const b = await closedT7([['card', 599_600]]);
    const { return_id, approve } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    expect(ofType(approve, 'ItemsReturned')[0]!.payload).toMatchObject({ credit_minor: 152_300, refunds: [{ mode_id: 'cash', amount_minor: 152_300 }] });
    expect(ofType(approve, 'InvoiceCredited')[0]!.payload).toMatchObject({ payment_class: 'digital', total_minor: 152_300 });
    // the old fields are gone (strict payload)
    refused(await refund({ return_id, refs: [{ mode_id: 'card', reference: 'AB12CD' }] }), 400, 'VALIDATION_FAILED');
    refused(await refund({ return_id, references: { card: 'AB12CD' } }), 400, 'VALIDATION_FAILED');
    const drawer = expectedCash();
    const r = ok(await refund({ return_id }));
    const outs = ofType(r, 'PaymentAdded').map((e) => e.payload);
    expect(outs.map((o) => [o['mode_id'], o['payment_class'], o['direction'], o['has_reference'], o['return_id']])).toEqual([['cash', 'cash', 'out', false, return_id]]);
    expect(outs.reduce((a, o) => a + (o['amount_minor'] as number), 0)).toBe(152_300);
    expect(expectedCash()).toBe(drawer - 152_300);
    expect(one('SELECT COUNT(*) FROM payment_references WHERE payment_id = ?', outs[0]!['payment_id'])).toBe(0);
  });

  it('[05 v1.0.50 S8] card Rs 2,000 + cash Rs 4,415 (mixed, DB-2 (3)): the credit from the invoice\'s own group weights (Rs 1,629, DB-12 recompute unchanged) — all of it back in cash, one figure', async () => {
    await start();
    const b = await closedT7([['card', 200_000], ['cash', 441_500]]);
    const w = new Map((hub.deps.db.prepare('SELECT payment_class, base_minor FROM invoice_taxes WHERE invoice_id = ?').all(b.invoice_id) as Array<{ payment_class: string; base_minor: number }>).map((r) => [r.payment_class, r.base_minor]));
    expect([w.get('digital'), w.get('cash')]).toEqual([190_447, 380_553]);
    const credit = 162_900;
    const { return_id, approve } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    expect(ofType(approve, 'ItemsReturned')[0]!.payload).toMatchObject({ credit_minor: credit, refunds: [{ mode_id: 'cash', amount_minor: credit }] });
    const drawer = expectedCash();
    const r = ok(await refund({ return_id }));
    const outs = ofType(r, 'PaymentAdded');
    expect(outs.every((e) => e.payload['mode_id'] === 'cash' && e.payload['direction'] === 'out')).toBe(true);
    expect(outs.reduce((a, e) => a + (e.payload['amount_minor'] as number), 0)).toBe(credit);
    expect(expectedCash()).toBe(drawer - credit);
  });
});

// ================================================================================================= what is left

describe('[05 v1.0.41 DB-12 #65ac] \'all\', a second return on what is left, a return then a reopen', () => {
  it('a second return on what is left; then \'all\' returns everything left; then nothing_left', async () => {
    await start();
    const b = await closedT7();
    const first = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.roti, units: 1 }]);
    // ⚠️ 05 v1.0.54 R5-2: the credit is its own amount to the nearest rupee — 1 Roti Rs 265 + 16 % = 307.40 → Rs 307
    expect(ofType(first.approve, 'ItemsReturned')[0]!.payload['credit_minor']).toBe(30_700);
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.roti, units: 4 }], reason_code: 'cold' }), 422, 'RETURN_UNITS_EXCEEDED', { order_item_id: b.lines.roti, returnable_units: 3 });
    const second = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }, { order_item_id: b.lines.roti, units: 1 }]);
    // Paye 1,450 + Roti 265 = 1,715 + 16 % = 1,989.40 → Rs 1,989 (R5-2)
    expect(ofType(second.approve, 'ItemsReturned')[0]!.payload['credit_minor']).toBe(198_900);
    const all = await approvedReturn(b.invoice_id, 'all', 'quality');
    expect(ofType(all.approve, 'ItemsReturned')[0]!.payload).toMatchObject({ lines: [{ order_item_id: b.lines.karahi, units: 1 }, { order_item_id: b.lines.roti, units: 2 }], credit_minor: 432_700 });
    // R5-2: the last credit is capped at what is left (Rs 4,327); the credits never add up to more than was paid
    expect(30_700 + 198_900 + 432_700).toBeLessThanOrEqual(662_400);
    refused(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: 'all', reason_code: 'cold' }), 409, 'INVOICE_NOT_RETURNABLE', { reason: 'nothing_left' });
    const v = await view(b.ref);
    expect(v.lines.map((l) => l.returned_units)).toEqual([1, 1, 4]);
    expect(v.returns.map((r) => [r.credit_invoice_ref, r.credit_minor])).toEqual([
      ['C000001', 30_700],
      ['C000002', 198_900],
      ['C000003', 432_700],
    ]);
    ok(await refund({ return_id: first.return_id }));

    // the billing fold from seq 0 equals live (bill_returns, bill_return_lines, bill_payments.return_id, invoices)
    const dump = () => ({
      returns: db().prepare('SELECT * FROM bill_returns ORDER BY return_id').all(),
      lines: db().prepare('SELECT * FROM bill_return_lines ORDER BY return_id, order_item_id').all(),
      payments: db().prepare('SELECT * FROM bill_payments ORDER BY payment_id').all(),
      invoices: db().prepare('SELECT * FROM invoices ORDER BY invoice_id').all(),
    });
    const live = dump();
    db().prepare(`DELETE FROM projection_checkpoints WHERE projection = 'billing'`).run();
    const registry = createProjectionRegistry();
    registry.register(billingProjection());
    registry.catchUp(db(), hub.deps.config.provisioned!.branch_id);
    expect(dump()).toEqual(live);
    expect(live.returns).toHaveLength(3);
  });

  it('a return then a reopen: the reopen credits only the remaining live part (Rs 4,942), never the returned Paye again', async () => {
    await start();
    const b = await closedT7();
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    ok(await refund({ return_id }));
    const reopened = ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    expect(reopened.result).toEqual({ reopened: { mode: 'full', credits: [{ invoice_ref: 'C000002', total_minor: 494_200 }] } });
    const credit = ofType(reopened, 'InvoiceCredited')[0]!.payload;
    expect(credit).not.toHaveProperty('return_id');
    expect((credit['lines'] as Array<Record<string, unknown>>).map((l) => [l['order_item_id'], l['units']])).toEqual([
      [b.lines.karahi, 1],
      [b.lines.roti, 4],
    ]);
    expect(credit).toMatchObject({ subtotal_minor: 426_000, total_minor: 494_200 });
    // the original is now fully credited: Σ credits = the original total
    expect(one(`SELECT SUM(total_minor) FROM invoices WHERE series = 'credit' AND ref_invoice_id = ?`, b.invoice_id)).toBe(662_400);
    expect(one('SELECT credited_by FROM invoices WHERE invoice_id = ?', b.invoice_id)).toBe(credit['invoice_id']);
    expect(handled['reopen-bill']).toBe(7); // ⚠️ 05 v1.0.97 B-1 (pin): + 1, the credit number's floor read (was 6)
  });
});

// ================================================================================================= DB-25

describe('[05 v1.0.41 DB-25 #65ao] a reopen after a return: the returned units stay out', () => {
  async function openBills(): Promise<Array<{ bill_id: string | null; due_minor: number; open_total_minor: number }>> {
    const res = await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { data: { bills: Array<{ bill_id: string | null; due_minor: number; open_total_minor: number }> } }).data.bills;
  }

  it('return 1 Paye, refund, reopen (request amount = the live Rs 4,942): the Paye shows returned (base 0, not removable), due 0; close again → a new invoice of Rs 4,942', async () => {
    await start();
    const b = await closedT7();
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    ok(await refund({ return_id }));

    // the cashier asks: the reopen_bill request's amount is the live remainder of the invoice (DB-25), not Rs 6,624
    const asked = ok(await post(hub, cashier, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect((ofType(asked, 'AlertRaised')[0]!.payload as { details: Record<string, unknown> }).details).toMatchObject({ amount: 494_200 });
    const reopened = ok(await answer(hub, manager, alert_id, 'approve'));
    expect(ofType(reopened, 'InvoiceCredited')[0]!.payload).toMatchObject({ total_minor: 494_200 });

    // the reopened bill: the Paye struck (returned_units 1, base 0), the open part Rs 4,942, paid Rs 6,624 − 1,682 → due 0
    const v = await view(b.ref);
    expect(v.state).toBe('open');
    expect(v.lines.map((l) => [l.order_item_id, l.units, l.returned_units, l.base_minor])).toEqual([
      [b.lines.paye, 1, 1, 0],
      [b.lines.karahi, 1, 0, 320_000],
      [b.lines.roti, 4, 0, 106_000],
    ]);
    expect(v.totals_default).toMatchObject({ subtotal_minor: 426_000, total_minor: 494_200 });
    expect(v.splits.map((s) => [s.split_no, s.state, s.balance_minor])).toEqual([[1, 'open', 0]]);
    expect(v.blocks.map((x) => x.reason)).not.toContain('balance_due');
    const row = (await openBills()).find((r) => r.bill_id === b.bill_id)!;
    expect(row).toMatchObject({ due_minor: 0, open_total_minor: 494_200 });

    // a returned unit is not removable / voidable. ⚠️ Changed by 05 v1.0.84 QA22-1: the return closed the unserved Paye
    // (refunded, served), so 02b's stage guard refuses it first (409 ITEM_WRONG_STAGE; was 05's LINE_IN_CLOSED_SPLIT)
    const order_id = one('SELECT order_id FROM order_lines WHERE order_item_id = ?', b.lines.paye) as string;
    refused(
      await post(hub, manager, 'remove-items', 'RemoveItems', { order_id, seating_id: b.ref.seating_id, lines: [{ order_item_id: b.lines.paye, units: 1 }] }),
      409,
      'ITEM_WRONG_STAGE',
      { order_item_id: b.lines.paye },
    );

    // close again: the new invoice is Rs 4,942 without the Paye; the returned Paye stays returned, never invoiced again
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: b.ref, split_no: 1, expected_total_minor: 494_200 }));
    const [issued] = ofType(closed, 'InvoiceIssued').map((e) => e.payload);
    expect(issued).toMatchObject({ total_minor: 494_200, subtotal_minor: 426_000 });
    expect((issued!['lines'] as Array<Record<string, unknown>>).map((l) => [l['order_item_id'], l['units']])).toEqual([
      [b.lines.karahi, 1],
      [b.lines.roti, 4],
    ]);
    const after = await view(b.ref);
    expect(after.state).toBe('closed');
    expect(after.lines.map((l) => [l.order_item_id, l.returned_units, l.closed_units])).toEqual([
      [b.lines.paye, 1, 0],
      [b.lines.karahi, 0, 1],
      [b.lines.roti, 0, 4],
    ]);
    // the new invoice has nothing of the Paye left to return
    refused(await returnFrom(cashier, { invoice_id: closed.result!['invoice_id'], lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold' }), 422, 'RETURN_UNITS_EXCEEDED', { order_item_id: b.lines.paye, returnable_units: 0 });
  });

  it('a 2-unit line with 1 unit returned: the reopened line keeps 1 billable unit (half its base); removing the returned unit is refused, the 3 not returned can go', async () => {
    await start();
    const b = await closedT7();
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.roti, units: 1 }]);
    ok(await refund({ return_id }));
    ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    const v = await view(b.ref);
    const roti = v.lines.find((l) => l.order_item_id === b.lines.roti)!;
    expect([roti.units, roti.returned_units, roti.base_minor]).toEqual([4, 1, 79_500]);
    // Rs 5,445 + 16 % = 6,316.20 → Rs 6,316; paid 6,624 − 307 (⚠️ 05 v1.0.54 R5-2: the credit to the nearest rupee) =
    // 6,317. ⚠️ 05 v1.0.56 L5 (lead 2026-12-02): the Re 1 the per-credit rounding left goes into the bill's rounding
    // line — the reopened bill is Rs 6,317 and owes nothing either way (was: −Re 1, the customer owed the rounding)
    expect(v.totals_default.total_minor).toBe(631_700);
    expect(v.splits[0]!.balance_minor).toBe(0);
    const order_id = one('SELECT order_id FROM order_lines WHERE order_item_id = ?', b.lines.roti) as string;
    // 4 live, 1 returned: removing down to 0 is refused; removing 3 (leaving the returned one) is allowed
    refused(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id, seating_id: b.ref.seating_id, lines: [{ order_item_id: b.lines.roti, units: 4 }] }), 409, 'LINE_IN_CLOSED_SPLIT');
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id, seating_id: b.ref.seating_id, lines: [{ order_item_id: b.lines.roti, units: 3 }] }));
    const w = await view(b.ref);
    const left = w.lines.find((l) => l.order_item_id === b.lines.roti)!;
    expect([left.units, left.returned_units, left.base_minor]).toEqual([1, 1, 0]);
    // a discount on the reopened bill counts only what is billable: 10 % of Rs 1,450 + 3,200 = Rs 465 (never the returned Roti)
    const d = ok(await post(hub, manager, 'apply-discount', 'ApplyDiscount', { bill_ref: b.ref, kind: 'percent', value: 1_000, reason_code: 'regular_customer' }));
    expect(ofType(d, 'DiscountApplied')[0]!.payload).toMatchObject({ amount_minor: 46_500 });
  });
});

// ================================================================================================= L5

describe('[05 v1.0.56 L5, R5-2 follow-up] after a return, reopen → re-close never leaves the customer owed or owing Re 1', () => {
  it('QA\'s case (QAC000001: a return credit to the nearest rupee, 548.10 → 548): T7 Rs 6,624 cash, 1 Roti returned (307.40 → Rs 307 back) → reopen → the bill reads Rs 6,317, due 0 → re-close with no money: the new invoice is Rs 6,317 with the Re 1 in its rounding line', async () => {
    await start();
    const b = await closedT7();
    const { return_id, approve } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.roti, units: 1 }]);
    expect((ofType(approve, 'InvoiceCredited')[0]!.payload as { total_minor: number }).total_minor).toBe(30_700);
    ok(await refund({ return_id }));
    ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    const v = await view(b.ref);
    // the money already settled: Rs 6,624 in − Rs 307 back = Rs 6,317 — the reopened bill asks for exactly that
    expect(v.totals_default.total_minor).toBe(631_700);
    expect(v.splits[0]!.balance_minor).toBe(0);
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: b.ref, split_no: 1, expected_total_minor: 631_700 }));
    const row = hub.deps.db.prepare('SELECT total_minor, rounding_minor FROM invoices WHERE invoice_id = ?').get(closed.result!['invoice_id']) as { total_minor: number; rounding_minor: number };
    // 6,316.20 → 6,316 (−0.20) and + Re 1 carried = +0.80 on the rounding line; the total is what the customer paid net
    expect(row).toEqual({ total_minor: 631_700, rounding_minor: 80 });
    const after = await view(b.ref);
    expect(after.state).toBe('closed');
    expect(after.splits.every((sp) => sp.balance_minor === 0)).toBe(true);
  });

  it('a reopen with no return carries nothing (the credit is the whole invoice)', async () => {
    await start();
    const b = await closedT7();
    ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    const v = await view(b.ref);
    expect(v.totals_default.total_minor).toBe(662_400);
    expect(v.splits[0]!.balance_minor).toBe(0);
  });
});

// ================================================================================================= 05 v1.0.97 B-1

describe('[05 v1.0.97 B-1] the three numbering sites go through nextInvoiceNumber: a stored floor is honoured', () => {
  it('floors sale 10,130 / credit 10,007 (AdvanceInvoiceNumbers): close → S10131, return → C10008, reopen → C10009', async () => {
    await start();
    hubEvents([{ stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'AdvanceInvoiceNumbers', payload: { reason: 'restore', floors: { sale: 10_130, credit: 10_007 } } }]);
    const number = (invoice_id: string) => one('SELECT number FROM invoices WHERE invoice_id = ?', invoice_id) as number;
    const b = await closedT7();
    expect(number(b.invoice_id)).toBe(10_131); // close-split
    const { approve } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    const [returned] = ofType(approve, 'InvoiceCredited').map((e) => e.payload as { credit_invoice_id: string; number: number });
    expect(returned!.number).toBe(10_008); // return-items
    const reopened = ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }));
    expect(ofType(reopened, 'InvoiceCredited').map((e) => (e.payload as { number: number }).number)).toEqual([10_009]); // reopen-bill
  });
});

describe('[05 v1.0.97 B-1; 10 A24d] while the restore hold is on, sale, return and reopen are all refused 409 RESTORE_HOLD', () => {
  it('held: CloseSplit, the return\'s approve and ReopenBill → RESTORE_HOLD, no invoice written; released: the close goes through', async () => {
    await start();
    const b = await closedT7();
    const asked = ok(await returnFrom(cashier, { invoice_id: b.invoice_id, lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    const second = t7();
    ok(await pay({ seating_id: second.seating_id }, 'cash', 662_400));
    const invoices = () => one('SELECT COUNT(*) FROM invoices') as number;
    const before = invoices();
    setRestoreHeld(true);
    try {
      refused(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id: second.seating_id }, split_no: 1, expected_total_minor: 662_400 }), 409, 'RESTORE_HOLD');
      refused(await answer(hub, manager, alert_id, 'approve'), 409, 'RESTORE_HOLD');
      refused(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: b.bill_id, reason_code: 'wrong_payment_mode' }), 409, 'RESTORE_HOLD');
      expect(invoices()).toBe(before);
    } finally {
      setRestoreHeld(false);
    }
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id: second.seating_id }, split_no: 1, expected_total_minor: 662_400 }));
    expect(invoices()).toBe(before + 1);
  });
});

// ================================================================================================= DB-42

describe('[05 v1.0.44 DB-42 #65bb] a CLOSED bill with a return keeps every line\'s invoiced price', () => {
  it('T7 Rs 6,624 cash, 1 of 1 Paye returned: the closed view shows Paye Rs 1,450 with returned_units 1; the credit Rs 1,682 is the credit note\'s', async () => {
    await start();
    const b = await closedT7();
    const { return_id, approve } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    const v = await view(b.ref);
    expect(v.state).toBe('closed');
    // as invoiced (Paye 1 × Rs 1,450, Karahi Rs 3,200, Roti 4 × Rs 265), the returned units beside — never a zeroed line
    expect(v.lines.map((l) => [l.order_item_id, l.units, l.base_minor, l.returned_units])).toEqual([
      [b.lines.paye, 1, 145_000, 1],
      [b.lines.karahi, 1, 320_000, 0],
      [b.lines.roti, 4, 106_000, 0],
    ]);
    // the credit is the credit note's own figure (ItemsReturned = the partial InvoiceCredited's total)
    const credit = ofType(approve, 'InvoiceCredited')[0]!.payload as { total_minor: number };
    const returned = ofType(approve, 'ItemsReturned')[0]!.payload as { credit_minor: number };
    expect([credit.total_minor, returned.credit_minor]).toEqual([168_200, 168_200]);
    expect(v.returns).toEqual([expect.objectContaining({ return_id, credit_minor: 168_200 })]);
    // the closed split's invoice is the original Rs 6,624 (the credit note does not rewrite it)
    expect(v.splits[0]!.totals.as_paid.total_minor).toBe(662_400);
  });
});

describe('[05 v1.0.46 DB-45 #65bc] a CLOSED bill view return names why and who approved it', () => {
  it('returns[] carries reason_code, approved_by_name, approved_at and approver_device_name (any desk, after a reload)', async () => {
    await start();
    const b = await closedT7();
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }], 'cold');
    const v = await view(b.ref);
    const managerName = (await billingDirectory()).staff.find((s) => s.staff_id === STAFF.manager)!.display_name;
    const device = one('SELECT device_name FROM devices WHERE device_id = ?', manager.deviceId) as string;
    const at = one('SELECT returned_at FROM bill_returns WHERE return_id = ?', return_id) as number;
    expect(v.returns).toEqual([
      expect.objectContaining({ return_id, reason_code: 'cold', approved_by_name: managerName, approved_at: at, approver_device_name: device }),
    ]);
  });
});

// ⚠️ 05 v1.0.70 QA12-3 (MAJOR): money owed back on an approved return is ALWAYS visible to whoever can pay it — the
// open-bills read lists it (`give_backs[]`, additive) for every take-payment session on the branch, found by the desk
// search (table / token / bill / credit note number), until RecordReturnRefund gives it back.
describe('[05 v1.0.70 QA12-3] an approved return\'s give-back is on the counter\'s To pay (open-bills give_backs)', () => {
  type GiveBack = { return_id: string; bill_id: string; identifier: string; order_type: string; invoice_ref: string; credit_invoice_id: string; credit_invoice_ref: string; refund_minor: number; returned_at: number; requester_name: string | null; approver_name: string | null };
  const openBills = async (q?: string): Promise<{ bills: unknown[]; give_backs?: GiveBack[] }> => {
    const res = await hub.app.inject({ method: 'GET', url: `/queries/open-bills${q === undefined ? '' : `?q=${encodeURIComponent(q)}`}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { data: { bills: unknown[]; give_backs?: GiveBack[] } }).data;
  };

  it('approved, not given back → one row "Give back Rs 1,682 · C000001" with its bill and table; searchable by the table, the bill number and the credit note number; gone once given back', async () => {
    await start();
    const b = await closedT7();
    expect((await openBills()).give_backs ?? []).toEqual([]);
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }], 'cold');
    const sale = one('SELECT invoice_ref FROM invoices WHERE invoice_id = ?', b.invoice_id) as string;
    const listed = (await openBills()).give_backs ?? [];
    expect(listed).toEqual([
      expect.objectContaining({ return_id, bill_id: b.bill_id, order_type: 'dine_in', invoice_ref: sale, credit_invoice_ref: 'C000001', refund_minor: 168_200, approver_name: expect.any(String) }),
    ]);
    const table = listed[0]!.identifier;
    expect(table).toMatch(/^T\d+$/);
    for (const q of [table, sale, 'C000001']) expect((await openBills(q)).give_backs?.map((x) => x.return_id), `q=${q}`).toEqual([return_id]);
    expect((await openBills('Token 99')).give_backs).toEqual([]);
    // a fixed number of statements: open-bills' 3 + the give-backs' 1 + the day DR's 1 (⚠️ 05 v1.0.76 QA17-8)
    expect(await handlerStatementsOf('open-bills')).toBe(5);
    ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id }));
    expect((await openBills()).give_backs).toEqual([]);
  });

  // ⚠️ 05 v1.0.72 QA14-8 (MAJOR): the COMPLETED credit note (given back, off the give-backs list) is still found by its
  // number — the desk search's paid rows carry the bill's credit note numbers (QAC000001 read "Nothing matches")
  it('[05 v1.0.72 QA14-8] given back → the credit note number still finds its bill in the paid search (bills-today q)', async () => {
    await start();
    const b = await closedT7();
    const { return_id } = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }], 'cold');
    ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id }));
    const found = async (q: string) => {
      const res = await hub.app.inject({ method: 'GET', url: `/queries/bills-today?state=paid&q=${encodeURIComponent(q)}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as { data: { bills: Array<{ bill_id: string | null }> } }).data.bills.map((x) => x.bill_id);
    };
    expect(await found('C000001')).toEqual([b.bill_id]);
    expect(await found('c000001')).toEqual([b.bill_id]);
    expect(await found('C000009')).toEqual([]);
  });
});

// ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): a split bill is many receipts — the bill view names each closed split's receipt lines
// (`splits[].invoice.lines`, what is left of each on THAT receipt) and each return its receipt (`returns[].invoice_id`),
// so the desk returns from the receipt the cashier tapped; an equal split's line stays returnable on the other receipt.
describe('[05 v1.0.81 QA21-1] split bill: each receipt has its own lines and returns', () => {
  async function splitT7(mode: 'equal' | 'items'): Promise<{ bill_id: string; ref: { seating_id: string }; lines: ReturnType<typeof t7>; inv: [string, string] }> {
    const lines = t7();
    const ref = { seating_id: lines.seating_id };
    if (mode === 'equal') ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    else
      ok(
        await post(hub, cashier, 'set-splits', 'SetSplits', {
          bill_ref: ref,
          mode: 'items',
          splits: [
            { split_no: 1, lines: [{ order_item_id: lines.paye, units: 1 }, { order_item_id: lines.roti, units: 4 }] },
            { split_no: 2, lines: [{ order_item_id: lines.karahi, units: 1 }] },
          ],
        }),
      );
    const inv: string[] = [];
    for (const split_no of [1, 2]) {
      const due = (await view(ref)).splits.find((s) => s.split_no === split_no)!.totals.cash.total_minor;
      ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due }));
      inv.push((ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor: due })).result!['invoice_id'] as string));
    }
    return { bill_id: one('SELECT bill_id FROM bills WHERE seating_id = ?', lines.seating_id) as string, ref, lines, inv: inv as [string, string] };
  }
  const linesOf = (v: BillView, split_no: number) => v.splits.find((s) => s.split_no === split_no)!.invoice!.lines!.map((l) => [l.order_item_id, l.units, l.returned_units]);

  it('[05 v1.0.81 QA21-1] by items: receipt 2 lists only its Karahi; its return is refunded from receipt 2 (never "nothing was taken")', async () => {
    await start();
    const b = await splitT7('items');
    const v = await view(b.ref);
    expect(linesOf(v, 1)).toEqual([[b.lines.paye, 1, 0], [b.lines.roti, 4, 0]]);
    expect(linesOf(v, 2)).toEqual([[b.lines.karahi, 1, 0]]);
    const r = await approvedReturn(b.inv[1], [{ order_item_id: b.lines.karahi, units: 1 }]);
    expect(ofType(r.approve, 'ItemsReturned')[0]!.payload['credit_minor']).toBeGreaterThan(0);
    const after = await view(b.ref);
    expect(after.returns.map((x) => x.invoice_id)).toEqual([b.inv[1]]);
    expect(linesOf(after, 2)).toEqual([[b.lines.karahi, 1, 1]]);
    expect(linesOf(after, 1)).toEqual([[b.lines.paye, 1, 0], [b.lines.roti, 4, 0]]);
  });

  it('[05 v1.0.81 QA21-1] equal split: 1 Paye back from receipt 1 is its half; receipt 2 still has its 1 Paye to return, and both halves add up to the line', async () => {
    await start();
    const b = await splitT7('equal');
    const v = await view(b.ref);
    expect(linesOf(v, 1)).toEqual(linesOf(v, 2));
    const first = await approvedReturn(b.inv[0], [{ order_item_id: b.lines.paye, units: 1 }]);
    const half1 = ofType(first.approve, 'ItemsReturned')[0]!.payload['credit_minor'] as number;
    const mid = await view(b.ref);
    expect(mid.returns.map((x) => x.invoice_id)).toEqual([b.inv[0]]);
    expect(linesOf(mid, 1).find((l) => l[0] === b.lines.paye)).toEqual([b.lines.paye, 1, 1]);
    expect(linesOf(mid, 2).find((l) => l[0] === b.lines.paye)).toEqual([b.lines.paye, 1, 0]);
    const second = await approvedReturn(b.inv[1], [{ order_item_id: b.lines.paye, units: 1 }]);
    const half2 = ofType(second.approve, 'ItemsReturned')[0]!.payload['credit_minor'] as number;
    // Paye Rs 1,450 + 16 % = Rs 1,682 in all (the unsplit bill's credit above), give or take the rupee rounding of each half
    expect(Math.abs(half1 + half2 - 168_200)).toBeLessThanOrEqual(100);
    const end = await view(b.ref);
    expect(end.returns.map((x) => x.invoice_id)).toEqual([b.inv[0], b.inv[1]]);
    expect(linesOf(end, 2).find((l) => l[0] === b.lines.paye)).toEqual([b.lines.paye, 1, 1]);
  });

  // ⚠️ 05 v1.0.91 QA26-9: one share of an equal split returned read "1 × Chicken Karahi — Half" (the whole dish)
  it('[05 v1.0.91 QA26-9] equal split: the return request of one share reads "½ of 1 × <item>"; the bill read\'s plan and the audit row give the same text (returnLineText); a by-items receipt stays "1 × <item>"', async () => {
    await start();
    const b = await splitT7('equal');
    const name = one('SELECT name FROM order_lines WHERE order_item_id = ?', b.lines.paye) as string;
    const asked = ok(await returnFrom(cashier, { invoice_id: b.inv[0], lines: [{ order_item_id: b.lines.paye, units: 1 }], reason_code: 'cold' }));
    const item = (ofType(asked, 'AlertRaised')[0]!.payload['details'] as { item: string }).item;
    expect(item).toBe(`½ of 1 × ${name}`);
    // what the desk shows (the bill read's split plan) and what the request says are one function's output
    const plan = (await view(b.ref)).splits.find((s) => s.split_no === 1)!.plan;
    expect(returnLineText(name, 1, lineShareOf(plan))).toBe(item);
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    ok(await answer(hub, manager, alert_id, 'approve'));
    const now = hub.clock.branchNow();
    const res = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${now - 3_600_000}&to=${now + 1}&action=bill_items_returned`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const row = (res.json() as { data: { entries: Array<{ return_items: Array<{ name: string; units: number; share: unknown }> | null }> } }).data.entries[0]!;
    expect(row.return_items).toEqual([{ name, units: 1, share: { kind: 'equal', n: 2 }, sale_unit: 'piece', quantity: 1 }]); // ⚠️ 05 v1.0.94 D7G-1: + sale_unit / quantity
    expect(row.return_items!.map((l) => returnLineText(l.name, l.units, l.share as ReturnType<typeof lineShareOf>))).toEqual([item]);

    const byItems = await splitT7('items');
    const karahi = one('SELECT name FROM order_lines WHERE order_item_id = ?', byItems.lines.karahi) as string;
    const whole = ok(await returnFrom(cashier, { invoice_id: byItems.inv[1], lines: [{ order_item_id: byItems.lines.karahi, units: 1 }], reason_code: 'cold' }));
    expect((ofType(whole, 'AlertRaised')[0]!.payload['details'] as { item: string }).item).toBe(`1 × ${karahi}`);
  });

  // ⚠️ 05 v1.0.81 QA21-35 (NIT): "Bills · my shift" counted a bill split in 2 as 2 bills; the day report counts 1
  it('[05 v1.0.81 QA21-35] a bill split in 2: the Paid tab has 2 rows (bills_count), "Bills · my shift" 1 bill (paid_bills_count)', async () => {
    await start();
    await splitT7('equal');
    const res = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { data: unknown }).data).toMatchObject({ bills_count: 2, paid_bills_count: 1 });
  });
});

// ⚠️ 05 v1.0.107 RT-1 (02q P4-31): the tax on the service charge stayed with the shop when the prices include the tax
describe('[05 v1.0.107 RT-1] prices with the tax inside and a service charge', () => {
  it('T7, 10 % service: the Paye, then all the rest: together what was paid; a reopen after the Paye credits the rest', async () => {
    const { jurisdiction } = billingDoc();
    await start({ jurisdiction: { ...jurisdiction, rules: jurisdiction.rules.map((r) => ({ ...r, prices_include_tax: true })) }, service_charge_on: true, service_charge_bp: 1_000, service_charge_tax_profile_id: 'tc-food' });
    // Rs 5,710 with 16 % inside = 4,922.41 net; service Rs 492 + 16 % = 570.72 → Rs 6,281
    const b = await closedT7([['cash', 628_100]]);
    const paye = await approvedReturn(b.invoice_id, [{ order_item_id: b.lines.paye, units: 1 }]);
    const credit = (r: Reply) => (ofType(r, 'InvoiceCredited')[0]!.payload as { total_minor: number }).total_minor;
    // net 1,250; service Rs 125 + 16 % = 145 → Rs 1,595; it was Rs 1,575
    expect(credit(paye.approve)).toBe(159_500);
    const rest = await approvedReturn(b.invoice_id, 'all');
    expect(credit(paye.approve) + credit(rest.approve)).toBe(628_100);

    const c = await closedT7([['cash', 628_100]]);
    const first = await approvedReturn(c.invoice_id, [{ order_item_id: c.lines.paye, units: 1 }]);
    ok(await refund({ return_id: first.return_id }));
    const asked = ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: c.bill_id, reason_code: 'wrong_payment_mode' }));
    expect(credit(asked) + credit(first.approve)).toBe(628_100);
  });
});

// ⚠️ 05 v1.0.81 QA21-5 (MAJOR): a receipt that did not print looked printed on the Paid list — each receipt row carries
// `receipt_not_printed` while its receipt is queued and no copy reached paper; once a copy prints it is gone
describe('[05 v1.0.81 QA21-5] the Paid list marks a receipt not printed until a copy prints', () => {
  it('queued, not acked → receipt_not_printed; acked → absent', async () => {
    await start();
    const b = await closedT7();
    const inv = async () => {
      const res = await hub.app.inject({ method: 'GET', url: '/queries/bills-today?state=paid', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as { data: { bills: Array<{ bill_id: string | null; invoices: Array<Record<string, unknown>> }> } }).data.bills.find((x) => x.bill_id === b.bill_id)!.invoices[0]!;
    };
    expect(one(`SELECT COUNT(*) FROM bill_print_jobs WHERE doc_kind = 'receipt' AND ref_id = ?`, b.invoice_id)).toBe(1);
    expect((await inv())['receipt_not_printed']).toBe(true);
    const job = one(`SELECT job_id FROM bill_print_jobs WHERE doc_kind = 'receipt' AND ref_id = ?`, b.invoice_id) as string;
    db().prepare('UPDATE print_jobs SET sent_at = ?, acked_at = ? WHERE job_id = ?').run(hub.clock.branchNow(), hub.clock.branchNow(), job);
    expect((await inv())['receipt_not_printed']).toBeUndefined();
  });
});

async function handlerStatementsOf(resource: string): Promise<number> {
  const counter = statementCounter(hub.deps.readDb);
  const headers = { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken };
  const before = counter.count;
  const probe = await hub.app.inject({ method: 'GET', url: `/queries/${resource}?__zod_fail=1`, headers });
  expect(probe.statusCode).toBe(400);
  const mid = counter.count;
  const real = await hub.app.inject({ method: 'GET', url: `/queries/${resource}`, headers });
  expect(real.statusCode, real.body).toBe(200);
  return counter.count - mid - (mid - before);
}
