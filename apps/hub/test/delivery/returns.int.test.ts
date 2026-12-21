// ⚠️ 12 v1.5 §3.5 D-6, CH-5 (05 v1.0.99 row BL-3, 04 v1.0.13 row V-1 return-voids); §10 tests 19, 19b, 43 (return /
// reopen parts), 54 (return part); §11 task 9. A paid delivery cancel = one ReturnFromInvoice per live sale invoice with a
// delivery reason and a disposition; every refund in cash, owed until recorded (12-Q27, 12-Q31); unserved units get 04
// return-voids (refund 0), no OrderCancelled (D3-m7); the key is CANCELLED by the invoice rule.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { PIN } from '../helpers/fixtures';
import type { EngineState } from '@pos/engine';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import { paperProblems, renderText, type Doc, type ReportDocInput } from '@pos/domain';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 25_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1, // a second seed over startCustomers' own
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('apply-discount'), grant('apply-comp'), grant('remove-comp'), grant('close-without-buyer-id')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_RIDER2', 'R_D_RIDER')],
  };
}

beforeEach(async () => {
  dispatcherWho = null;
  h = await startCustomers();
  await seedDirectory(h.hub, await directory());
  h.hub.deps.deliveryBillingReady = () => true;
  openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const db = () => h.hub.deps.db;
let dispatcherWho: Who | null = null;
// a drawer counter open to everyone (a cashier kiosk pairs `listed` by default, 05a R-1)
const dispatcher = (): Who =>
  (dispatcherWho ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who);
let seq = 0;

async function placed(o: { pay_plan?: 'cod' | 'prepaid'; adds_to?: string } = {}): Promise<{ order_id: string; line: string }> {
  seq += 1;
  const order_id = ulid();
  const line = `DSP${seq}`;
  const payload =
    o.adds_to === undefined
      ? { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'cod', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] }
      : { order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] };
  ok(await h.call(dispatcher(), 'SubmitOrder', payload));
  return { order_id, line };
}

/** 03b's Ready at every point holding a live line of the order (the fold writes pass_orders.ready_at). */
function ready(order_id: string): void {
  const state = h.hub.deps.state.get();
  const byPoint = new Map<string, string[]>();
  for (const l of Object.values(state.lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append(
      [...byPoint].map(([point_id, ids]) => ({
        stream_type: 'order',
        stream_id: order_id,
        event_type: 'ReadyToServe',
        schema_version: 2,
        payload: { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: null },
        occurred_at: now,
        actor_id: 'S_D_DISP',
        device_id: 'D_FIXTURE',
      })),
    ),
  );
}

// ⚠️ 12 v1.5 R-1 (owner 12-Q45): a rider is marked in (DR-15 #15) before he is dispatched
const RIDERS = ['S_D_RIDER', 'S_D_RIDER2'];
const markIn = async (rider: string) => {
  if (RIDERS.includes(rider)) ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: rider, present: true }));
};
const dispatch = async (order_ids: string[], o: { rider?: string; float_minor?: number; trip_id?: string } = {}) => {
  await markIn(o.rider ?? 'S_D_RIDER');
  return h.call(dispatcher(), 'DispatchTrip', { trip_id: o.trip_id ?? ulid(), rider_staff_id: o.rider ?? 'S_D_RIDER', order_ids, ...(o.float_minor === undefined ? {} : { float_minor: o.float_minor }) });
};


const frozen = (order_id: string, state: string) => ({ code: 'DELIVERY_BILL_FROZEN', details: { order_id, state } });
const shift = async () => ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
const due = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)?.cash_due_minor ?? 0;
const answerAs = (alert_id: string, decision: 'approve' | 'reject') => h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision, method: 'pin', pin: PIN.b });

/** A prepaid delivery paid in cash at the desk and closed: its one sale invoice. */
async function paidClosed(o: { adds?: boolean } = {}): Promise<{ order_id: string; line: string; invoice_id: string; add?: { order_id: string; line: string } }> {
  const d = await placed({ pay_plan: 'prepaid' });
  const add = o.adds === true ? await placed({ adds_to: d.order_id }) : undefined;
  await shift();
  const total = due(d.order_id);
  ok(await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id: d.order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total }));
  const closed = ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id: d.order_id }, split_no: 1, expected_total_minor: total }));
  return { ...d, invoice_id: (closed.result as { invoice_id: string }).invoice_id, ...(add === undefined ? {} : { add }) };
}
const returnAll = (invoice_id: string, reason_code: string, disposition?: string) =>
  h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id, lines: 'all', reason_code, ...(disposition === undefined ? {} : { disposition }) });
const keyState = (order_id: string) => db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(order_id) as string;
const pendingOf = (r: { result?: unknown }) => (r.result as { pending: { alert_id: string } }).pending.alert_id;
/** 03a: the cook taps Start on a line (it is past stage 1: cooking). */
function started(order_item_id: string): void {
  const order_id = h.hub.deps.state.get().lines[order_item_id]!.order_id;
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id, started_at: now, source: 'tap' }, occurred_at: now, actor_id: 'S_D_DISP', device_id: 'D_FIXTURE' }]),
  );
}
const chargeLineOf = (order_id: string) => db().prepare('SELECT charge_line_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(order_id) as string;

describe('[12 D-6, test 19b] paid WAITING cancel: returns + return-voids of unserved units', () => {
  it('delivery_cancelled + wastage: one cash refund row, owed; every unserved unit voided (refund 0, a cooking line wastage, the never-started charge line null); no OrderCancelled; no refunded close; key CANCELLED', async () => {
    const d = await paidClosed();
    started(d.line);
    const asked = ok(await returnAll(d.invoice_id, 'delivery_cancelled', 'wastage'));
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    const types = approved.events.map((e) => e.event_type);
    const returned = approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { refunds: Array<{ mode_id: string; amount_minor: number }>; reason_code: string };
    expect(returned.reason_code).toBe('delivery_cancelled');
    expect(returned.refunds).toHaveLength(1);
    expect(returned.refunds[0]!.mode_id).toBe('cash');
    const voids = approved.events.filter((e) => e.event_type === 'ItemVoided').map((e) => e.payload as { order_item_id: string; refund_minor?: number; disposition?: string | null; alert_id?: string | null });
    expect(voids.map((v) => v.order_item_id).sort()).toEqual([d.line, chargeLineOf(d.order_id)].sort());
    for (const v of voids) expect(v.refund_minor).toBe(0);
    expect(voids.find((v) => v.order_item_id === d.line)!.disposition).toBe('wastage');
    // the charge line is never started: 04's planner gives a not-started line no disposition (null), on every path
    expect(voids.find((v) => v.order_item_id === chargeLineOf(d.order_id))!.disposition).toBeNull();
    expect(types).not.toContain('OrderCancelled');
    expect(approved.events.some((e) => e.event_type === 'ItemServed' && (e.payload as { reason?: string }).reason === 'refunded')).toBe(false);
    expect(keyState(d.order_id)).toBe('cancelled');
    // owed until the cashier records it (12-Q27): the return is not refunded yet
    expect(db().prepare('SELECT refunded_at FROM bill_returns WHERE invoice_id = ?').pluck().get(d.invoice_id)).toBeNull();
  });

  it('disposition defaults to wastage on a started line; a not-started line takes none of 04\'s dispositions (null, nothing cooked); an addition is returned and voided with the root (one invoice)', async () => {
    const d = await paidClosed({ adds: true });
    started(d.line);
    const asked = ok(await returnAll(d.invoice_id, 'delivery_cancelled'));
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    const voids = approved.events.filter((e) => e.event_type === 'ItemVoided').map((e) => e.payload as { order_item_id: string; disposition?: string | null });
    expect(voids.find((v) => v.order_item_id === d.line)!.disposition).toBe('wastage');
    expect(voids.find((v) => v.order_item_id === d.add!.line)!.disposition).toBeNull();
    expect(approved.events.some((e) => e.event_type === 'OrderCancelled')).toBe(false);
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('a one-line return never cancels the key', async () => {
    const d = await paidClosed({ adds: true });
    const asked = ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: d.invoice_id, lines: [{ order_item_id: d.add!.line, units: 1 }], reason_code: 'delivery_cancelled' }));
    ok(await answerAs(pendingOf(asked), 'approve'));
    expect(keyState(d.order_id)).toBe('waiting');
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21, R3-24): D4 (one food line + the charge, paid) — its only food line returned → the key is
  // CANCELLED and leaves the board and the customer's open deliveries, as a whole-bill refund (D5) does.
  // ⚠️ owner D-22 (2026-12-21 20:03): the last food line's return also returns the delivery charge — the same credit
  // note, the same give-back (the cashier's mode, D-10) — so the bill's net paid reaches 0 (no "money held")
  it('[R3-24, D-22] the last food line returned: the charge line comes back in the same return (preview, credit, give-back); CANCELLED, off the board and the customer card; net paid 0, no money held', async () => {
    const d = await paidClosed();
    const charge = chargeLineOf(d.order_id);
    const total = db().prepare('SELECT total_minor FROM invoices WHERE invoice_id = ?').pluck().get(d.invoice_id) as number;
    const lines = [{ order_item_id: d.line, units: 1 }];
    const pv = await h.query(dispatcher(), 'return-preview', { invoice_id: d.invoice_id, lines: JSON.stringify(lines) });
    expect(pv.status, pv.raw).toBe(200);
    expect(pv.body.data).toEqual({ credit_minor: total, delivery_charge_minor: 10_000 });
    const asked = ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: d.invoice_id, lines, reason_code: 'cold' }));
    expect((asked.result as { credit_minor: number }).credit_minor).toBe(total);
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    // the food and the charge line are voided off the kitchen (return-voids)
    expect(approved.events.filter((e) => e.event_type === 'ItemVoided').map((e) => (e.payload as { order_item_id: string }).order_item_id).sort()).toEqual([d.line, charge].sort());
    const credit = approved.events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { lines: Array<{ order_item_id: string }>; total_minor: number };
    expect(credit.lines.map((l) => l.order_item_id).sort()).toEqual([d.line, charge].sort());
    expect(credit.total_minor).toBe(total);
    expect(keyState(d.order_id)).toBe('cancelled');
    const board = await h.query(dispatcher(), 'delivery-board', {});
    expect(board.status, board.raw).toBe(200);
    expect((board.body.data as { deliveries: Array<{ order_id: string }> }).deliveries.map((x) => x.order_id)).not.toContain(d.order_id);
    const card = await h.query(dispatcher(), 'customer-by-phone', { phone: '03001234567' });
    expect(card.status, card.raw).toBe(200);
    expect((card.body.data as { customer: { open_deliveries: unknown[] } }).customer.open_deliveries).toEqual([]);
    // the give-back (D-10: the cashier's mode, cash here) is the whole credit; then the bill's net paid is 0
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    const paid = ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id, mode_id: 'cash' }));
    expect((paid.result as { payments: Array<{ amount_minor: number }> }).payments.reduce((a, p) => a + p.amount_minor, 0)).toBe(total);
    const net = db().prepare("SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END), 0) FROM bill_payments WHERE bill_id = (SELECT bill_id FROM invoices WHERE invoice_id = ?) AND removed_at IS NULL").pluck().get(d.invoice_id) as number;
    expect(net).toBe(0);
    const x = await h.query(h.who('S_MGR'), 'x-report', {});
    expect(x.status, x.raw).toBe(200);
    expect((x.body.data as { delivery_open?: { money_held: { count: number } } }).delivery_open?.money_held.count ?? 0).toBe(0);
  });

  it('[D-22] a partial food return leaves the charge alone (preview, credit)', async () => {
    const d = await paidClosed({ adds: true });
    const lines = [{ order_item_id: d.add!.line, units: 1 }];
    const pv = await h.query(dispatcher(), 'return-preview', { invoice_id: d.invoice_id, lines: JSON.stringify(lines) });
    expect(pv.status, pv.raw).toBe(200);
    expect('delivery_charge_minor' in (pv.body.data as object)).toBe(false);
    const approved = ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: d.invoice_id, lines, reason_code: 'cold' }))), 'approve'));
    const credit = approved.events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { lines: Array<{ order_item_id: string }> };
    expect(credit.lines.map((l) => l.order_item_id)).toEqual([d.add!.line]);
    expect(keyState(d.order_id)).toBe('waiting');
  });

  // ⚠️ owner D-22 edge (money): "no food unit left anywhere on the bill" counts each food line's units summed over its
  // entries, never per entry — a line listed twice on the other receipt with part still left keeps the charge on the bill
  it('[D-22] another receipt lists a food line twice with part of it left: the last food line of this receipt takes no charge (preview, credit), the delivery stays open', async () => {
    seq += 1;
    const order_id = ulid();
    const [F, G] = [`DSF${seq}`, `DSG${seq}`];
    ok(await h.call(dispatcher(), 'SubmitOrder', { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'prepaid', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: F, item_id: FX.naan, quantity: 1 }, { order_item_id: G, item_id: FX.naan, quantity: 1 }] }));
    const charge = chargeLineOf(order_id);
    await shift();
    ok(await h.call(dispatcher(), 'SetSplits', { bill_ref: { order_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: G, units: 1 }, { order_item_id: charge, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: F, units: 1 }] }] }));
    const invoiceOf: string[] = [];
    for (const split_no of [1, 2]) {
      const v = await h.query(dispatcher(), 'bill', { order_id });
      expect(v.status, v.raw).toBe(200);
      const sp = (v.body.data as { splits: Array<{ balance_minor: number; totals: { as_paid: { total_minor: number } } }> }).splits[split_no - 1]!;
      const total = sp.totals.as_paid.total_minor;
      ok(await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: sp.balance_minor, expected_due_minor: sp.balance_minor }));
      invoiceOf.push((ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: total })).result as { invoice_id: string }).invoice_id);
    }
    const [inv1, inv2] = invoiceOf as [string, string];
    // receipt 2: F's unit back; then its doc lists F twice (1 + 1 = 2 units sold there, 1 returned: 1 still left)
    ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: inv2, lines: [{ order_item_id: F, units: 1 }], reason_code: 'cold' }))), 'approve'));
    const doc = JSON.parse(db().prepare('SELECT doc_json FROM invoices WHERE invoice_id = ?').pluck().get(inv2) as string) as { lines: Array<{ order_item_id: string; units: number }> };
    doc.lines = doc.lines.flatMap((l) => (l.order_item_id === F ? [l, { ...l }] : [l]));
    db().prepare('UPDATE invoices SET doc_json = ? WHERE invoice_id = ?').run(JSON.stringify(doc), inv2);
    // the delivery projection's own count of that receipt, the same 2 units sold (its fold reads InvoiceIssued's lines)
    db().prepare('UPDATE delivery_invoices SET units_total = units_total + 1 WHERE invoice_id = ?').run(inv2);
    // receipt 1: its only food line back — F still has a unit on receipt 2, so the charge stays
    const lines = [{ order_item_id: G, units: 1 }];
    const pv = await h.query(dispatcher(), 'return-preview', { invoice_id: inv1, lines: JSON.stringify(lines) });
    expect(pv.status, pv.raw).toBe(200);
    expect('delivery_charge_minor' in (pv.body.data as object)).toBe(false);
    const approved = ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: inv1, lines, reason_code: 'cold' }))), 'approve'));
    const credit = approved.events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { lines: Array<{ order_item_id: string }> };
    expect(credit.lines.map((l) => l.order_item_id)).toEqual([G]);
    expect(keyState(order_id)).toBe('waiting');
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21 21:02, R3-24 follow-up): QA's old D4 — its food returned on an older build (the charge line
  // not returned, its unit counted), so its projection row says 1 of 2 units back and the key stayed WAITING ("In the
  // kitchen", Late 766 min). The delivery projection's after-catch-up recount (each hub start) heals it from 05's rows:
  // CANCELLED, off the board; its money untouched — "cancelled with money held" for the charge
  it('[R3-24 ghost] a key whose food was all returned under the old count leaves the board at the next start; the charge is money held', async () => {
    const d = await paidClosed();
    const charge = chargeLineOf(d.order_id);
    // the older build's return: the food only (no D-22 charge — the snapshot without a charge item stands in for it)
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, delivery: { ...entry.config.delivery!, charge_item: undefined } } as unknown as BranchConfig });
    const approved = ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: d.invoice_id, lines: [{ order_item_id: d.line, units: 1 }], reason_code: 'cold' }))), 'approve'));
    swapBranchConfig(entry);
    const credit = approved.events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { lines: Array<{ order_item_id: string }> };
    expect(credit.lines.map((l) => l.order_item_id)).toEqual([d.line]);
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id, mode_id: 'cash' }));
    // the older build's fold: the charge unit counted (1 of 2 back), the key still WAITING
    db().prepare('UPDATE delivery_invoices SET units_total = units_total + 1 WHERE invoice_id = ?').run(d.invoice_id);
    db().prepare("UPDATE delivery_keys SET state = 'waiting' WHERE root_order_id = ?").run(d.order_id);
    const onBoard = async () => {
      const b = await h.query(dispatcher(), 'delivery-board', {});
      expect(b.status, b.raw).toBe(200);
      return (b.body.data as { deliveries: Array<{ order_id: string }> }).deliveries.some((x) => x.order_id === d.order_id);
    };
    expect(await onBoard()).toBe(true);
    // the next hub start: catch-up, then its after-catch-up steps
    h.hub.deps.projections.catchUp(db(), h.hub.deps.config.provisioned!.branch_id);
    expect(keyState(d.order_id)).toBe('cancelled');
    expect(await onBoard()).toBe(false);
    expect(db().prepare('SELECT units_total, units_returned FROM delivery_invoices WHERE invoice_id = ?').get(d.invoice_id)).toEqual({ units_total: 1, units_returned: 1 });
    // the money is untouched: the charge stays live and paid → the day close's "Cancelled with money held · 1 · Rs 100"
    expect(db().prepare('SELECT units - removed_units - voided_units FROM order_lines WHERE order_item_id = ?').pluck().get(charge)).toBe(1);
    const x = await h.query(h.who('S_MGR'), 'x-report', {});
    expect(x.status, x.raw).toBe(200);
    expect((x.body.data as { delivery_open?: { money_held: { count: number; amount_minor: number } } }).delivery_open?.money_held).toEqual({ count: 1, amount_minor: 10_000 });
    // a second start changes nothing
    h.hub.deps.projections.catchUp(db(), h.hub.deps.config.provisioned!.branch_id);
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  // ⚠️ owner D-26 (2026-12-21 21:21, "D-26: B."): the last food line returned on receipt 2 while the delivery charge sits on
  // receipt 1 — the return cannot carry it (one credit note per receipt): the preview names receipt 1, money unchanged
  it('[D-26] the last food line on receipt 2, the charge on receipt 1: the preview names receipt 1 (delivery_charge_elsewhere), no charge in this return; with food left elsewhere, nothing', async () => {
    seq += 1;
    const order_id = ulid();
    const [F, G] = [`DSF${seq}`, `DSG${seq}`];
    ok(await h.call(dispatcher(), 'SubmitOrder', { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'prepaid', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: F, item_id: FX.naan, quantity: 1 }, { order_item_id: G, item_id: FX.naan, quantity: 1 }] }));
    const charge = chargeLineOf(order_id);
    await shift();
    ok(await h.call(dispatcher(), 'SetSplits', { bill_ref: { order_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: G, units: 1 }, { order_item_id: charge, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: F, units: 1 }] }] }));
    const invoiceOf: string[] = [];
    for (const split_no of [1, 2]) {
      const v = await h.query(dispatcher(), 'bill', { order_id });
      expect(v.status, v.raw).toBe(200);
      const sp = (v.body.data as { splits: Array<{ balance_minor: number; totals: { as_paid: { total_minor: number } } }> }).splits[split_no - 1]!;
      ok(await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: sp.balance_minor, expected_due_minor: sp.balance_minor }));
      invoiceOf.push((ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: sp.totals.as_paid.total_minor })).result as { invoice_id: string }).invoice_id);
    }
    const [inv1, inv2] = invoiceOf as [string, string];
    const ref1 = db().prepare('SELECT invoice_ref FROM invoices WHERE invoice_id = ?').pluck().get(inv1) as string;
    const preview = async (invoice_id: string, order_item_id: string) => {
      const r = await h.query(dispatcher(), 'return-preview', { invoice_id, lines: JSON.stringify([{ order_item_id, units: 1 }]) });
      expect(r.status, r.raw).toBe(200);
      return r.body.data as { credit_minor: number; delivery_charge_minor?: number; delivery_charge_elsewhere?: { invoice_ref: string } };
    };
    // F still on receipt 2: receipt 1's food back names nothing
    const first = await preview(inv1, G);
    expect('delivery_charge_elsewhere' in first).toBe(false);
    expect('delivery_charge_minor' in first).toBe(false);
    ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: inv1, lines: [{ order_item_id: G, units: 1 }], reason_code: 'cold' }))), 'approve'));
    // receipt 2's F is the last food line: the charge is on receipt 1 — named, not added
    const last = await preview(inv2, F);
    expect(last.delivery_charge_elsewhere).toEqual({ invoice_ref: ref1 });
    expect('delivery_charge_minor' in last).toBe(false);
    const approved = ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: inv2, lines: [{ order_item_id: F, units: 1 }], reason_code: 'cold' }))), 'approve'));
    const credit = approved.events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { lines: Array<{ order_item_id: string }> };
    expect(credit.lines.map((l) => l.order_item_id)).toEqual([F]);
    // the manager returns it there: an item return of the charge line on receipt 1
    const there = await preview(inv1, charge);
    expect('delivery_charge_elsewhere' in there).toBe(false);
  });

  it('a desk return on a non-delivery reason keeps 05\'s own close (no return-voids)', async () => {
    const d = await paidClosed();
    const asked = ok(await returnAll(d.invoice_id, 'cold'));
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    // a delivery bill: the unserved units still get return-voids whatever the reason (BL-3: "for unserved units of a delivery")
    expect(approved.events.some((e) => e.event_type === 'ItemVoided')).toBe(true);
    expect(approved.events.some((e) => e.event_type === 'ItemServed' && (e.payload as { reason?: string }).reason === 'refunded')).toBe(false);
  });

  it('a bad disposition → 400', async () => {
    const d = await paidClosed();
    expect((await returnAll(d.invoice_id, 'delivery_cancelled', 'none')).status).toBe(400);
  });
});

describe('[12 D-6, test 19] paid CAME_BACK cancel: the food went out (served at dispatch), nothing to void; the refund is cash, owed', () => {
  it('delivery_came_back: credit + one cash refund row, no ItemVoided; CANCELLED once every unit is returned; RecordReturnRefund pays it from the drawer', async () => {
    const d = await paidClosed();
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found' }));
    const asked = ok(await returnAll(d.invoice_id, 'delivery_came_back', 'wastage'));
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    expect(approved.events.some((e) => e.event_type === 'ItemVoided')).toBe(false);
    expect(keyState(d.order_id)).toBe('cancelled');
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    const paid = ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id }));
    expect((paid.result as { payments: Array<{ mode_id: string }> }).payments.every((p) => p.mode_id === 'cash')).toBe(true);
  });
});

describe('[12 CH-5, test 43] the return and reopen freeze while OUT / DELIVERED', () => {
  it('OUT: ReturnFromInvoice and ReopenBill refuse DELIVERY_BILL_FROZEN; a return approved during the freeze is refused at apply and stays open; after CAME_BACK allowed', async () => {
    const d = await paidClosed();
    const asked = ok(await returnAll(d.invoice_id, 'delivery_cancelled'));
    const alert_id = pendingOf(asked);
    // the key goes OUT with the request open (R-2 refuses a dispatch on an open return: set directly)
    db().prepare("UPDATE delivery_keys SET state = 'out' WHERE root_order_id = ?").run(d.order_id);
    expect((await answerAs(alert_id, 'approve')).error).toMatchObject(frozen(d.order_id, 'out'));
    expect(db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(alert_id)).toBe('open');
    ok(await h.call(dispatcher(), 'WithdrawRequest', { alert_id }));
    expect((await returnAll(d.invoice_id, 'delivery_cancelled')).error).toMatchObject(frozen(d.order_id, 'out'));
    const bill_id = db().prepare('SELECT bill_id FROM invoices WHERE invoice_id = ?').pluck().get(d.invoice_id) as string;
    expect((await h.call(h.who('S_MGR'), 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' })).error).toMatchObject(frozen(d.order_id, 'out'));
    db().prepare("UPDATE delivery_keys SET state = 'delivered' WHERE root_order_id = ?").run(d.order_id);
    expect((await returnAll(d.invoice_id, 'delivery_cancelled')).error).toMatchObject(frozen(d.order_id, 'delivered'));
    db().prepare("UPDATE delivery_keys SET state = 'came_back' WHERE root_order_id = ?").run(d.order_id);
    ok(await returnAll(d.invoice_id, 'delivery_came_back'));
  });
});

describe('[12 test 54, return part] an open delivery return blocks the day close through 05\'s own guard', () => {
  it('the billing day-close guard with an open delivery return → DAY_CLOSE_BLOCKED requests_open (return_items)', async () => {
    const d = await paidClosed();
    const alert_id = pendingOf(ok(await returnAll(d.invoice_id, 'delivery_cancelled')));
    // the guard stops at its first hit: the paying shift is taken as closed here (its own close is 05's, tested there)
    db().prepare("UPDATE shifts SET state = 'closed' WHERE state = 'open'").run();
    expect(billingDayCloseGuard(db(), h.hub.deps.state.get() as EngineState)).toMatchObject({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'requests_open', requests: [expect.objectContaining({ alert_id, kind: 'return_items' })] } });
  });
});

describe('[05 v1.0.97 B-1, lead 2026-12-20] a delivery credit takes its number through nextInvoiceNumber: never below the floor', () => {
  /** lane-10's AdvanceInvoiceNumbers (restore), folded into invoice_number_floors */
  function floorAt(sale: number, credit: number): void {
    h.hub.clock.advance(1_000);
    const now = h.hub.clock.branchNow();
    h.hub.deps.writer.run((tx) =>
      tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type: 'AdvanceInvoiceNumbers', schema_version: 1, payload: { reason: 'restore', floors: { sale, credit } }, occurred_at: now, actor_id: 'S_ADMIN', device_id: 'hub' }]),
    );
  }
  const creditNumber = (events: Array<{ event_type: string; payload: unknown }>) => (events.find((e) => e.event_type === 'InvoiceCredited')!.payload as { number: number }).number;

  it('a paid delivery cancel (return of every unit) after a restore floor of 500 → credit number 501', async () => {
    const d = await paidClosed();
    floorAt(1_000, 500);
    const approved = ok(await answerAs(pendingOf(ok(await returnAll(d.invoice_id, 'delivery_cancelled'))), 'approve'));
    expect(creditNumber(approved.events)).toBe(501);
  });

  it('a reopen of a came-back delivery bill after a floor of 700 → credit number 701', async () => {
    const d = await paidClosed();
    floorAt(1_000, 700);
    db().prepare("UPDATE delivery_keys SET state = 'came_back' WHERE root_order_id = ?").run(d.order_id);
    const bill_id = db().prepare('SELECT bill_id FROM invoices WHERE invoice_id = ?').pluck().get(d.invoice_id) as string;
    const r = ok(await h.call(h.who('S_MGR'), 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' }));
    expect(creditNumber(r.events)).toBe(701);
  });
});

// ⚠️ 05 v1.0.103 row D-10 (owner D-10, 2026-12-21; 12 v1.6 D-10 note; QA R3-08): a card-paid delivery cancelled after
// payment is refunded by the mode the cashier picks — by card it is the card mode's out (the machine code asked), the
// drawer untouched and the card takings reduced; the credit note keeps the existing numbering.
describe('[05 v1.0.103 D-10, 12 D-6; QA R3-08] a card-paid delivery cancel is refunded by card, never from the drawer', () => {
  it('prepaid by card, cancelled (WAITING) → approved → RecordReturnRefund { mode_id: card, reference } → card out, the drawer unchanged, the card mode\'s out = the refund', async () => {
    const c = branchConfig()!;
    const card = { mode_id: 'card', name: 'Card', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: c.billing!.payment_modes[0]!.tax_rate_bp ?? 0 };
    swapBranchConfig({ config: { ...c, billing: { ...c.billing!, payment_modes: [...c.billing!.payment_modes, card] } }, snapshotHash: 'f'.repeat(64), configVersion: c.config_version, snapshotSchemaVersion: 4, appliedAt: h.hub.clock.branchNow() });
    const d = await placed({ pay_plan: 'prepaid' });
    await shift();
    const total = due(d.order_id);
    ok(await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id: d.order_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: total, expected_due_minor: total, reference: 'AB12CD' }));
    const closed = ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id: d.order_id }, split_no: 1, expected_total_minor: total }));
    const invoice_id = (closed.result as { invoice_id: string }).invoice_id;
    const approved = ok(await answerAs(pendingOf(ok(await returnAll(invoice_id, 'delivery_cancelled', 'wastage'))), 'approve'));
    expect(keyState(d.order_id)).toBe('cancelled');
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    const drawer = () => db().prepare("SELECT expected_cash_minor FROM shifts WHERE staff_id = 'S_D_DISP' AND state = 'open'").pluck().get() as number;
    const before = drawer();
    // the card machine's code, as a card payment (DB-3's card pattern)
    expect((await h.call(dispatcher(), 'RecordReturnRefund', { return_id, mode_id: 'card', reference: 'AB' })).error).toMatchObject({ code: 'PAYMENT_REFERENCE_INVALID' });
    const paid = ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id, mode_id: 'card', reference: 'zx34cv' }));
    const outs = paid.events.filter((e) => e.event_type === 'PaymentAdded').map((e) => e.payload as { mode_id: string; payment_class: string; direction: string; amount_minor: number; has_reference: boolean });
    expect(outs.map((o) => [o.mode_id, o.payment_class, o.direction, o.has_reference])).toEqual([['card', 'digital', 'out', true]]);
    expect(outs.reduce((a, o) => a + o.amount_minor, 0)).toBe(total);
    expect(drawer(), 'a card refund takes no cash from the drawer').toBe(before);
    const card_out = db().prepare("SELECT COALESCE(SUM(amount_minor), 0) FROM bill_payments WHERE mode_id = 'card' AND direction = 'out' AND removed_at IS NULL").pluck().get() as number;
    expect(card_out).toBe(total);
    expect(db().prepare('SELECT refunded_at FROM bill_returns WHERE return_id = ?').pluck().get(return_id)).not.toBeNull();
  });
});

// ⚠️ 05 v1.0.103 D-15 (owner D-15 2026-12-21, 12 v1.6 CH-1; QA R3-07 (5)): paid bill S000001 printed "Items Rs 1,520" with
// the Rs 150 delivery charge inside. The close's receipt and its reprint print the charge on its own row under Items.
describe('[05 v1.0.103 D-15, owner D-15; QA R3-07 (5)] the paid delivery receipt prints "Delivery charge" under Items', () => {
  it('the close and the reprint: Items (the food), then Delivery charge 100 (the A1 default); the paper guard is clean', async () => {
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
    const docs = () => (db().prepare("SELECT payload FROM print_jobs WHERE kind = 'document' ORDER BY rowid").pluck().all() as string[]).map((p) => (JSON.parse(p) as { doc: Doc }).doc);
    const c = await paidClosed();
    const receipts = () => docs().filter((d) => renderText(d, 48).includes('Bill '));
    ok(await h.call(dispatcher(), 'PrintBillDocument', { doc: 'receipt', ref_id: c.invoice_id }));
    const [first, again] = receipts();
    for (const doc of [first!, again!]) {
      const text = renderText(doc, 48);
      const items = /\nItems +([\d,]+)\nDelivery charge +100\n/.exec(text);
      expect(items, text).not.toBeNull();
      expect(text).toMatch(/\n 1 Delivery charge +100\n/);
      expect(paperProblems('receipt', doc)).toEqual([]);
    }
  });
});

// ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21, option B; QA R3-08 (c)): a return's return-voids stay out of the Voids line;
// the return is on its own Returns line — count, amount refunded, approving manager — on the X and the shift view.
describe('[05 v1.0.103 D-19, owner D-19] return-voids out of Voids; a Returns line on the X and the shift', () => {
  it('a paid WAITING cancel: the X has no void for it (was the cooking line and the charge line, refund 0), and once refunded Returns 1 · the credit · approved by the manager; the shift view names it after the count', async () => {
    const d = await paidClosed();
    started(d.line);
    const asked = ok(await returnAll(d.invoice_id, 'delivery_cancelled', 'wastage'));
    const approved = ok(await answerAs(pendingOf(asked), 'approve'));
    expect(approved.events.filter((e) => e.event_type === 'ItemVoided')).toHaveLength(2);
    const xr = async () => {
      const r = await h.query(h.who('S_MGR'), 'x-report', {});
      expect(r.status).toBe(200);
      return r.body.data as { report: ReportDocInput; staff_names: Record<string, string> };
    };
    const owed = await xr();
    expect(owed.report.voids).toEqual([]);
    expect('returns' in owed.report).toBe(false); // the X counts a return once its money went back (R2-Q2)
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id }));
    const credit = db().prepare("SELECT total_minor FROM invoices WHERE series = 'credit' AND bill_id = (SELECT bill_id FROM invoices WHERE invoice_id = ?)").pluck().get(d.invoice_id) as number;
    expect(credit).toBeGreaterThan(0);
    const paid = await xr();
    expect(paid.report.voids).toEqual([]);
    expect(paid.report.returns).toEqual({ count: 1, value_minor: credit, approvers: [{ approver_staff_id: 'S_MGR', count: 1, value_minor: credit }] });
    expect(paid.staff_names['S_MGR']).toBeDefined();
    // the shift: hidden before the count (B23), then its own field
    const sid = db().prepare("SELECT shift_id FROM shifts WHERE staff_id = 'S_D_DISP' AND state = 'open'").pluck().get() as string;
    const before = await h.query(dispatcher(), 'shift', { shift_id: sid });
    expect((before.body.data as { returns?: unknown }).returns).toBeUndefined();
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    const after = await h.query(dispatcher(), 'shift', { shift_id: sid });
    expect((after.body.data as { returns?: unknown }).returns).toEqual({ count: 1, amount_minor: credit, approvers: [{ staff_id: 'S_MGR', name: paid.staff_names['S_MGR'] }] });
  });
});

// ⚠️ 12 v1.6 (QA 2026-12-21, owner D-16 → R3-13): Today so far's "Delivery charges" is net, next to "Sales after returns":
// the X's sale-invoice charges less its counted credit notes' charges (`credits.delivery_charge_minor`). QA's D4 was
// counted twice after its reopen (S000015, then S000017) and D5's refunded charge stayed in.
describe('[12 v1.6 D-16; QA R3-13] the X carries the credit notes\' delivery charges', () => {
  const xr = async () => {
    const r = await h.query(h.who('S_MGR'), 'x-report', {});
    expect(r.status, r.raw).toBe(200);
    return (r.body.data as { report: ReportDocInput }).report;
  };
  const billOf = (invoice_id: string) => db().prepare('SELECT bill_id FROM invoices WHERE invoice_id = ?').pluck().get(invoice_id) as string;

  it('a reopen, then the new close: the charge on two sale invoices and one credit note — net once', async () => {
    const d = await paidClosed();
    const total = db().prepare('SELECT total_minor FROM invoices WHERE invoice_id = ?').pluck().get(d.invoice_id) as number;
    ok(await h.call(h.who('S_MGR'), 'ReopenBill', { bill_id: billOf(d.invoice_id), reason_code: 'wrong_item_billed' }));
    ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id: d.order_id }, split_no: 1, expected_total_minor: total }));
    const r = await xr();
    expect(r.sales.delivery_charge_minor).toBe(20_000); // the sales section stays over the sale invoices (R-83 (1))
    expect(r.credits.delivery_charge_minor).toBe(10_000);
  });

  it('a whole-bill refund: its credit note\'s charge is on the credits side once the refund is recorded (R2-Q2), none before', async () => {
    const d = await paidClosed();
    const approved = ok(await answerAs(pendingOf(ok(await returnAll(d.invoice_id, 'delivery_cancelled'))), 'approve'));
    const owed = await xr();
    expect(owed.sales.delivery_charge_minor).toBe(10_000);
    expect('delivery_charge_minor' in owed.credits).toBe(false);
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id }));
    const refunded = await xr();
    expect(refunded.credits.delivery_charge_minor).toBe(10_000);
  });

  it('a food-only return leaves the charge out of the credits side', async () => {
    const d = await paidClosed({ adds: true });
    const approved = ok(await answerAs(pendingOf(ok(await h.call(dispatcher(), 'ReturnFromInvoice', { invoice_id: d.invoice_id, lines: [{ order_item_id: d.add!.line, units: 1 }], reason_code: 'cold' }))), 'approve'));
    const return_id = (approved.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { return_id: string }).return_id;
    ok(await h.call(dispatcher(), 'RecordReturnRefund', { return_id }));
    const r = await xr();
    expect(r.credits.count).toBe(1);
    expect('delivery_charge_minor' in r.credits).toBe(false);
  });
});
