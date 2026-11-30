// 05 v1.0.48 (lead 2026-11-30 DESK QA round 2, docs/reviews/05-desk-qa2.md): the hub rows of QB-1 – QB-10 and the hub
// minors, each replaying the QA steps. The PK built-in document of desk-qa1-payments (cash 16 %, card / Easypaisa /
// JazzCash 5 %); four karahis = 4,800.00 net, 5,040.00 by a digital mode, 5,568.00 cash. Two counters: Counter 1 (the
// Cashier's drawer) and Counter 2 (the Manager's drawer). Real commands over HTTP through the hub's writer and folds.
import type { EngineState } from '@pos/engine';
import { billCodeOf } from '@pos/domain';
import { BillRouteSet, PrinterSaved, rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { renderJob } from '../../src/print/render/jobs';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, sendToKitchen, signIn, signInOn, STAFF, startBilling, VX, voidsPost, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1 },
      { ...digital, mode_id: 'ep', name: 'Easypaisa', kind: 'static_qr', wallet: 'easypaisa', sort_order: 3 },
      { ...digital, mode_id: 'jc', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', sort_order: 2 },
    ],
    // a 5 % dine-in service charge the cashier adds with one tap (the branch default stays 'off')
    service_charge_bp: 500, // ⚠️ 05 v1.0.50 S7: one rate (the setting off)
    card_machines: [
      { machine_id: 'm1', name: 'Counter 1 machine', is_active: true },
      { machine_id: 'm2', name: 'Counter 2 machine', is_active: true },
    ],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
}

function menu(billing: SnapshotBilling): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing,
  };
}

let c1: Who;
let c2: Who;
let mgrPhone: Who;

/** Counter 1: the Cashier's drawer; Counter 2: the Manager's drawer; the Manager's phone (no shift) for answers. */
async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  mgrPhone = signIn(hub, STAFF.manager);
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode, 5,568.00 cash. */
function fourKarahi(table_id: string): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA2_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ2_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const CASH_TOTAL = 556_800;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const db = () => hub.deps.db;
const lastSeq = () => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
/** The engine's FireDispatched for `ids` at `station_id` (as its tick sends them, 03a §3.4). */
function sendLines(station_id: string, ids: string[]): void {
  const at = hub.clock.branchNow();
  hub.deps.writer.run((tx) => {
    tx.append([{ stream_type: 'station', stream_id: station_id, event_type: 'FireDispatched', schema_version: 1, payload: { station_id, order_item_ids: ids, load_id: null, due_at: at, reason: 'pulled' }, occurred_at: at, actor_id: null, device_id: 'D_FIXTURE' }]);
  });
}
const startCard = (who: Who, bill_ref: Record<string, unknown>, machine: string) => post(hub, who, 'start-card-payment', 'StartCardPayment', { bill_ref, card_machine_id: machine });

type CardTag = { device_id: string; device_name: string | null; by_staff_name: string | null; since: number; card_machine_id?: string } | null;
type OpenRow = { bill_id: string | null; seating_id: string | null; card_on_machine: CardTag; asked_at: number | null; due_minor: number };

// ================================================================================================= QB-1 / R2-Q1

describe('[05 v1.0.48 QB-1, R2-1, R2-3, R2-12] one bill, one card machine, hub-enforced', () => {
  it('[05 v1.0.48 QB-1, R2-1] "card on Counter 2 → cash on Counter 1 refused": T7 card started on Counter 2 → Counter 1 cash AddPayment 409 CARD_ON_MACHINE { device_name, since }, nothing written; the card payment on Counter 2 passes and clears it', async () => {
    await start();
    const t7 = fourKarahi(VX.tables.T4);
    const started = ok(await startCard(c2, { seating_id: t7.seating_id }, 'm2'));
    const bill_id = started.result!['bill_id'] as string;
    const since = hub.clock.branchNow();
    sendToKitchen(hub);
    const seq = lastSeq();
    const cash = await pay(c1, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL });
    expect(cash.status).toBe(409);
    expect(cash.error).toEqual({ code: 'CARD_ON_MACHINE', details: { device_name: 'Counter 2', since } });
    // a wallet on Counter 1 too, and a card on Counter 1's own machine
    expect((await pay(c1, { bill_ref: { bill_id }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, expected_due_minor: DIGITAL_TOTAL, reference: 'TX1' })).error?.code).toBe('CARD_ON_MACHINE');
    expect((await pay(c1, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: DIGITAL_TOTAL, expected_due_minor: DIGITAL_TOTAL, reference: 'ABC123', card_machine_id: 'm1' })).error?.code).toBe('CARD_ON_MACHINE');
    // CloseSplit from Counter 1 is refused the same way
    expect((await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL })).error?.code).toBe('CARD_ON_MACHINE');
    expect(lastSeq()).toBe(seq);
    // Counter 2's card payment completes it; then Counter 2 closes
    ok(await pay(c2, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: DIGITAL_TOTAL, expected_due_minor: DIGITAL_TOTAL, reference: 'ABC123', card_machine_id: 'm2' }));
    ok(await post(hub, c2, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
  });

  it('[05 v1.0.48 QB-1, R2-1] T2 the other way round: card on Counter 1 → cash on Counter 2 refused naming Counter 1; Counter 1 itself may still take it in cash (and that clears the marker)', async () => {
    await start();
    const t2 = fourKarahi(VX.tables.T5);
    const bill_id = ok(await startCard(c1, { seating_id: t2.seating_id }, 'm1')).result!['bill_id'] as string;
    const refused = await pay(c2, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL });
    expect(refused.error).toMatchObject({ code: 'CARD_ON_MACHINE', details: { device_name: 'Counter 1' } });
    ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: 100_000, expected_due_minor: CASH_TOTAL }));
    // the cash payment on the marker's split cleared it: Counter 2 may now take the rest
    const due = (await read<{ bills: OpenRow[] }>(c2, '/queries/open-bills')).bills.find((b) => b.bill_id === bill_id)!;
    expect(due.card_on_machine).toBeNull();
    ok(await pay(c2, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL - 100_000, expected_due_minor: CASH_TOTAL - 100_000 }));
  });

  it('[05 v1.0.48 QB-1, R2-12] "the tag survives a reload on the other counter": open-bills rows carry card_on_machine { device_id, device_name, by_staff_name, since } | null; still 3 statements', async () => {
    await start();
    const t7 = fourKarahi(VX.tables.T4);
    const t2 = fourKarahi(VX.tables.T5);
    const started = ok(await startCard(c2, { seating_id: t7.seating_id }, 'm2'));
    const bill_id = started.result!['bill_id'] as string;
    const counter = statementCounter(hub.deps.readDb);
    const rows = (await read<{ bills: OpenRow[] }>(c1, '/queries/open-bills')).bills;
    expect(counter.count).toBe(3);
    // ⚠️ 05 v1.0.49 QC-3: + card_machine_id (additive), so Manager tools match a lock to its machine
    expect(rows.find((b) => b.bill_id === bill_id)!.card_on_machine).toEqual({ device_id: c2.deviceId, device_name: 'Counter 2', by_staff_name: 'Manager', since: hub.clock.branchNow(), card_machine_id: 'm2' });
    expect(rows.find((b) => b.seating_id === t2.seating_id)!.card_on_machine).toBeNull();
  });

  it('[05 v1.0.48 QB-1, R2-3] "the machine frees on close / cancel / manager release": a closed bill never carries the lock again (even reopened); the Cashier cannot cancel another device’s card; a close-shift-for-others holder releases it from any device', async () => {
    await start();
    const t7 = fourKarahi(VX.tables.T4);
    const bill_id = ok(await startCard(c1, { seating_id: t7.seating_id }, 'm1')).result!['bill_id'] as string;
    // the Cashier on another device (their phone) holds no close-shift-for-others: refused, naming the holding device
    const cashierPhone = signIn(hub, STAFF.cashier);
    const notMine = await post(hub, cashierPhone, 'cancel-card-payment', 'CancelCardPayment', { bill_ref: { bill_id } });
    expect(notMine.error).toMatchObject({ code: 'CARD_ON_MACHINE', details: { device_name: 'Counter 1' } });
    // the manager releases it from their phone (a stuck machine)
    expect(ok(await post(hub, mgrPhone, 'cancel-card-payment', 'CancelCardPayment', { bill_ref: { bill_id } })).result).toEqual({ bill_id, changed: true });
    ok(await pay(c2, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));

    // the lock ends at close and never comes back on a reopen
    const t2 = fourKarahi(VX.tables.T5);
    const b2 = ok(await startCard(c1, { seating_id: t2.seating_id }, 'm1')).result!['bill_id'] as string;
    ok(await pay(c1, { bill_ref: { bill_id: b2 }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, expected_due_minor: DIGITAL_TOTAL, reference: 'TX55' }));
    ok(await startCard(c1, { bill_id: b2 }, 'm1')); // a start on a paid split (the QA1 test's path), then the close
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id: b2 }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    // ⚠️ 05 v1.0.50 S5: a "Not received" no longer reopens; the reopen is the manager's ReopenBill
    const re = ok(await post(hub, mgrPhone, 'reopen-bill', 'ReopenBill', { bill_id: b2, reason_code: 'wrong_payment_mode' }));
    expect(re.events.map((e) => e.event_type)).toContain('BillReopened');
    const reopened = (await read<{ bills: OpenRow[] }>(c2, '/queries/open-bills')).bills.find((b) => b.bill_id === b2)!;
    expect(reopened.card_on_machine).toBeNull();
  });
});

describe('[05 v1.0.48 QB-1, R2-1] "charged on a paid bill → recorded + urgent alert": RecordStrayCardCharge', () => {
  it('[05 v1.0.48 QB-1, R2-1] T2: card started on Counter 1, the bill paid in cash on Counter 2 and closed; "Yes, it was charged" on Counter 1 → StrayCardChargeRecorded, the shift card line and the machine POS total +3,812, an urgent stray_card_charge to the managers, one trail row; the reference never leaves the hub', async () => {
    await start();
    const t2 = fourKarahi(VX.tables.T5);
    const bill_id = ok(await startCard(c1, { seating_id: t2.seating_id }, 'm1')).result!['bill_id'] as string;
    // the manager releases the stuck machine; Counter 2 takes the bill in cash and closes it
    ok(await post(hub, mgrPhone, 'cancel-card-payment', 'CancelCardPayment', { bill_ref: { bill_id } }));
    ok(await pay(c2, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
    ok(await post(hub, c2, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
    // Counter 1's "Yes, it was charged": the card payment is refused (closed), so the desk records the stray charge
    expect((await pay(c1, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: DIGITAL_TOTAL, expected_due_minor: DIGITAL_TOTAL, reference: '48K291', card_machine_id: 'm1' })).error?.code).toBe('BILL_NOT_OPEN');
    const r = ok(await post(hub, c1, 'record-stray-card-charge', 'RecordStrayCardCharge', { bill_ref: { bill_id }, amount_minor: 381_200, card_machine_id: 'm1', reference: '48k291' }));
    const alert_id = r.result!['alert_id'] as string;
    expect(r.result).toEqual({ bill_id, alert_id });
    const ev = r.events.find((e) => e.event_type === 'StrayCardChargeRecorded')!;
    expect(ev.payload).toEqual({
      charge_id: expect.any(String),
      bill_id,
      mode_id: 'card',
      amount_minor: 381_200,
      card_machine_id: 'm1',
      has_reference: true,
      shift_id: expect.any(String),
      by_staff_id: STAFF.cashier,
      device_id: c1.deviceId,
      alert_id,
    });
    expect(JSON.stringify(r.events)).not.toContain('48K291');
    expect(db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck().get((ev.payload as { charge_id: string }).charge_id)).toBe('48K291');

    // the alert: urgent, kind stray_card_charge, to the close-shift-for-others holders (the Manager), amount + bill
    const alert = db().prepare('SELECT kind, family, details_json, state FROM alerts WHERE alert_id = ?').get(alert_id) as { kind: string; family: string; details_json: string; state: string };
    expect(alert).toMatchObject({ kind: 'stray_card_charge', family: 'urgent', state: 'open' });
    expect(JSON.parse(alert.details_json)).toMatchObject({ amount: 381_200, identifier: 'T5' });
    const to = db().prepare(`SELECT DISTINCT staff_id FROM alert_recipients WHERE alert_id = ? AND staff_id IS NOT NULL`).pluck().all(alert_id);
    expect(to).toEqual([STAFF.manager, 'S_OWNER']); // both hold close-shift-for-others; never the Cashier

    // the shift's card line and the machine's settlement POS total count it
    const shift = await read<{ takings: Array<{ mode_id: string; in_minor: number | null }> }>(c1, '/queries/shift');
    expect(shift.takings.find((t) => t.mode_id === 'card')?.in_minor).toBe(381_200);
    const settle = await read<Array<{ machine_id: string; pos_total_minor: number }>>(mgrPhone, '/queries/card-settlement');
    expect(settle.find((m) => m.machine_id === 'm1')?.pos_total_minor).toBe(381_200);

    // one trail row
    const trail = db().prepare(`SELECT action, subject_type, subject_id, amount_minor, actor_staff_id FROM audit_entries WHERE action = 'stray_card_charge'`).all();
    expect(trail).toEqual([{ action: 'stray_card_charge', subject_type: 'bill', subject_id: bill_id, amount_minor: 381_200, actor_staff_id: STAFF.cashier }]);
  });

  it('[05 v1.0.48 QB-1] an unknown machine → 422 CONFIG_REFERENCE_INVALID; a code that is not a card approval code → 422 PAYMENT_REFERENCE_INVALID; nothing written', async () => {
    await start();
    const t2 = fourKarahi(VX.tables.T5);
    ok(await pay(c2, { bill_ref: { seating_id: t2.seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
    const bill_id = db().prepare('SELECT bill_id FROM bills').pluck().get() as string;
    const seq = lastSeq();
    const bad = await post(hub, c1, 'record-stray-card-charge', 'RecordStrayCardCharge', { bill_ref: { bill_id }, amount_minor: 381_200, card_machine_id: 'nope', reference: '48K291' });
    expect(bad.error).toEqual({ code: 'CONFIG_REFERENCE_INVALID', details: { field: 'card_machine_id' } });
    const badRef = await post(hub, c1, 'record-stray-card-charge', 'RecordStrayCardCharge', { bill_ref: { bill_id }, amount_minor: 381_200, card_machine_id: 'm1', reference: 'not a code' });
    expect(badRef.error?.code).toBe('PAYMENT_REFERENCE_INVALID');
    expect(lastSeq()).toBe(seq);
  });
});

// ================================================================================================= QB-3 / R2-Q3

describe('[05 v1.0.48 QB-3, R2-5] wallet references are normalised before the duplicate check', () => {
  it('[05 v1.0.48 QB-3, R2-5] "tx-10007 and tx10007 after TX10007 → 409": upper-case, spaces and separators removed; the stored reference keeps what was typed', async () => {
    await start();
    const t = fourKarahi(VX.tables.T4);
    const first = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 100_000, expected_due_minor: DIGITAL_TOTAL, reference: 'TX10007' }));
    const t7 = fourKarahi(VX.tables.T5);
    for (const typed of ['tx-10007', 'tx10007', 'tx 10007', 'Tx.100/07']) {
      const dup = await pay(c1, { bill_ref: { seating_id: t7.seating_id }, mode_id: 'ep', amount_minor: 1_000, expected_due_minor: DIGITAL_TOTAL, reference: typed });
      expect(dup.status, typed).toBe(409);
      expect(dup.error, typed).toEqual({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: 'ep', identifier: 'T4' } });
    }
    // a different reference passes and is stored as typed
    const other = ok(await pay(c1, { bill_ref: { seating_id: t7.seating_id }, mode_id: 'ep', amount_minor: 1_000, expected_due_minor: DIGITAL_TOTAL, reference: 'tx-10008' }));
    const stored = db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck();
    expect(stored.get(other.result!['payment_id'])).toBe('tx-10008');
    expect(stored.get(first.result!['payment_id'])).toBe('TX10007');
  });
});

// ================================================================================================= QB-6

// ⚠️ 05 v1.0.50 S5 supersedes QB-6's Not-received half (R2-6, R2-14): a Not-received bill stays closed and paid — it
// never leaves Bills paid, the average or Bills · my shift, and never goes back to Waiting to pay; the shortage is the
// shift's (not_received_minor). Rewritten to the new rule.
describe('[05 v1.0.50 S5; was QB-6, R2-6, R2-14] a Not-received bill stays paid: Bills paid, the average and Bills · my shift unchanged; never back in Waiting to pay', () => {
  it('[05 v1.0.50 S5, R2-6, R2-14] "#8 and #7 not received → Bills paid stays 3": the X bills count and average and the shift bills_count keep them; no open-bills row; the shift and the X carry the shortage', async () => {
    await start();
    const close = async (seating_id: string, mode_id: string, amount: number, reference?: string) => {
      const paid = ok(await pay(c1, { bill_ref: { seating_id }, mode_id, amount_minor: amount, expected_due_minor: amount, ...(reference === undefined ? {} : { reference }) }));
      const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(paid.result!['payment_id']) as string;
      ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: amount }));
      return { bill_id, payment_id: paid.result!['payment_id'] as string };
    };
    const t8 = await close(fourKarahi(VX.tables.T4).seating_id, 'ep', DIGITAL_TOTAL, 'TX8');
    const t7 = await close(fourKarahi(VX.tables.T6).seating_id, 'ep', DIGITAL_TOTAL, 'TX7');
    await close(fourKarahi(VX.tables.T7).seating_id, 'cash', CASH_TOTAL);
    type X = { report: { bills: { count: number; average_minor: number }; not_received?: { count: number; amount_minor: number } } };
    const x = async () => (await read<X>(mgrPhone, '/queries/x-report')).report;
    const mine = async () => read<{ bills_count: number; not_received_minor: number }>(c1, '/queries/shift');
    const three = { count: 3, average_minor: Math.round((2 * DIGITAL_TOTAL + CASH_TOTAL) / 3) };
    expect((await x()).bills).toEqual(three);
    expect((await mine()).bills_count).toBe(3);

    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t8.payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t7.payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    expect((await x()).bills).toEqual(three);
    expect((await x()).not_received).toEqual({ count: 2, amount_minor: 2 * DIGITAL_TOTAL });
    expect(await mine()).toMatchObject({ bills_count: 3, not_received_minor: 2 * DIGITAL_TOTAL });

    // never back in Waiting to pay: both bills stay closed
    const rows = (await read<{ bills: OpenRow[] }>(c1, '/queries/open-bills')).bills;
    for (const b of [t8.bill_id, t7.bill_id]) {
      expect(rows.find((r) => r.bill_id === b), b).toBeUndefined();
      expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(b), b).toBe('closed');
    }
  });
});

// ================================================================================================= QB-2 / R2-Q2

// ⚠️ 05 v1.0.50 S8 supersedes QB-2's "refunded by the original modes" (R2-2 references asked per mode): the money always
// goes back as cash from the holder's drawer, one hub figure everywhere (R3-12, R3-37).
describe('[05 v1.0.50 S8, QB-12, R2-7, R3-12, R3-37] returns: one hub figure everywhere, given back in cash', () => {
  /** Family 2 in the report: part cash, the rest by card, closed on Counter 1. */
  async function family2() {
    await start();
    const t = fourKarahi(VX.tables.T4);
    const line = `KQ2_${seatNo}`;
    const cash = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 200_000, expected_due_minor: CASH_TOTAL }));
    const bill_id = cash.result!['bill_id'] as string;
    const cardDue = (cash.result!['dues_by_mode'] as Array<{ mode_id: string; due_minor: number }>).find((d) => d.mode_id === 'card')!.due_minor;
    const card = ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: cardDue, expected_due_minor: cardDue, reference: '48K291', card_machine_id: 'm1' }));
    const total = (card.result!['totals'] as { as_paid: { total_minor: number } }).as_paid.total_minor;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total }));
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    return { bill_id, invoice_id, line, cardDue, total };
  }
  type XR = { report: { credits: { count: number; value_minor: number }; net_after_credits_minor: number; payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }> } };
  type PaidRow = { bill_id: string; total_minor: number; returned_minor: number; net_minor: number };
  const paidRow = async (bill_id: string) => (await read<{ bills: PaidRow[] }>(c1, '/queries/bills-today?state=paid')).bills.find((r) => r.bill_id === bill_id)!;

  it('[05 v1.0.50 S8, R2-7, R3-37] "Family 2 return (cash + card bill): one figure — preview { credit_minor } = request = manager card = credit note = the cash given back = the paid row\'s change"; Today so far moves at the refund', async () => {
    const f = await family2();
    const lines = [{ order_item_id: f.line, units: 1 }];
    const counter = statementCounter(hub.deps.readDb);
    const preview = await read<Record<string, unknown>>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify(lines))}`);
    expect(counter.count).toBeLessThanOrEqual(2);
    expect(Object.keys(preview)).toEqual(['credit_minor']);
    const credit = preview['credit_minor'] as number;
    expect(credit).toBeGreaterThan(0);

    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: f.invoice_id, lines, reason_code: 'cold' }));
    expect(asked.result!['credit_minor']).toBe(credit);
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect(JSON.parse(db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string)).toMatchObject({ amount: credit });
    const x0 = (await read<XR>(mgrPhone, '/queries/x-report')).report;

    const approve = ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    expect(approve.events.find((e) => e.event_type === 'ItemsReturned')!.payload).toMatchObject({ credit_minor: credit, refunds: [{ mode_id: 'cash', amount_minor: credit }] });
    expect(approve.events.find((e) => e.event_type === 'InvoiceCredited')!.payload).toMatchObject({ total_minor: credit });
    // Today so far does not move until the money goes back
    const x1 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x1.credits).toEqual(x0.credits);

    // the give-back: { return_id } — one cash payment out of the drawer, no reference asked
    const return_id = asked.result!['return_id'] as string;
    const refunded = ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id }));
    const outs = refunded.events.filter((e) => e.event_type === 'PaymentAdded').map((e) => e.payload as { mode_id: string; amount_minor: number; direction: string; has_reference: boolean });
    expect(outs.every((o) => o.mode_id === 'cash' && o.direction === 'out' && !o.has_reference)).toBe(true);
    expect(outs.reduce((a, o) => a + o.amount_minor, 0)).toBe(credit);
    const x2 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x2.credits.value_minor - x0.credits.value_minor).toBe(credit);
    const cashOut = (r: XR['report']) => r.payments_by_mode.find((p) => p.mode_name === 'Cash')?.out_minor ?? 0;
    expect(cashOut(x2) - cashOut(x0)).toBe(credit);
    // the paid list: the same figure, taken off once
    expect((await paidRow(f.bill_id)).net_minor).toBe(f.total - credit);
  });

  it('[05 v1.0.50 S8, R3-12, F43] QA T13 "return 174 → reopen → Rs 0 → Paid": the paid row is the bill as it stands (its new sale invoice), never the return taken off twice', async () => {
    const f = await family2();
    const lines = [{ order_item_id: f.line, units: 1 }];
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: f.invoice_id, lines, reason_code: 'cold' }));
    const credit = asked.result!['credit_minor'] as number;
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] }));
    expect((await paidRow(f.bill_id)).net_minor).toBe(f.total - credit);

    // reopen (corrections): the sale invoice is credited whole; closed again → a new sale invoice without the returned unit
    ok(await post(hub, mgrPhone, 'reopen-bill', 'ReopenBill', { bill_id: f.bill_id, reason_code: 'wrong_payment_mode' }));
    const view = await read<{ splits: Array<{ split_no: number; state: string; totals: { as_paid: { total_minor: number } }; balance_minor: number }> }>(c1, `/queries/bill?bill_id=${f.bill_id}`);
    const open = view.splits.find((s) => s.state === 'open')!;
    // the money already taken covers the bill: the desk gives the difference back (QA: "Rs 0 → Paid")
    if (open.balance_minor < 0) ok(await pay(c1, { bill_ref: { bill_id: f.bill_id }, split_no: open.split_no, direction: 'out', mode_id: 'cash', amount_minor: -open.balance_minor, expected_due_minor: -open.balance_minor }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id: f.bill_id }, split_no: open.split_no, expected_total_minor: open.totals.as_paid.total_minor }));
    const live = db().prepare(`SELECT COALESCE(SUM(total_minor), 0) FROM invoices WHERE bill_id = ? AND series = 'sale' AND credited_by IS NULL`).pluck().get(f.bill_id) as number;
    const row = await paidRow(f.bill_id);
    expect(row.net_minor).toBe(live);
    expect(row.net_minor).not.toBe(live - credit);
  });

  it('[05 v1.0.48 QB-2] the preview refuses as ReturnFromInvoice does (units over what is left → 422; an unknown invoice → 404); all → the whole credit', async () => {
    const f = await family2();
    const over = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify([{ order_item_id: f.line, units: 9 }]))}`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(over.statusCode).toBe(422);
    expect((over.json() as { error: { code: string } }).error.code).toBe('RETURN_UNITS_EXCEEDED');
    const none = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=NOPE&lines=all`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(none.statusCode).toBe(404);
    const all = await read<{ credit_minor: number }>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=all`);
    expect(all).toEqual({ credit_minor: f.total });
  });
});

// ================================================================================================= QB-7

describe('[05 v1.0.48 QB-7, R2-8] an advance names who its request went to, and an approved advance shows in Today so far', () => {
  it('[05 v1.0.48 QB-7, R2-8] "advance for the Order taker: sent to the Manager and the Owner (never the recipient); Today so far shows it": pending.sent_to = the answerers\' display names; the X petty line carries the approved advance', async () => {
    await start();
    const r = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 200_000, category_id: 'staff_advance', advance_staff_id: STAFF.orderTaker }));
    const pending = r.result!['pending'] as { alert_id: string; sent_to: string[] };
    expect(pending).toEqual({ alert_id: expect.any(String), sent_to: ['Manager', 'Owner'] }); // the close-shift-for-others holders
    // an advance to the Manager: never sent to the Manager (the recipient)
    const own = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 100_000, category_id: 'staff_advance', advance_staff_id: STAFF.manager }));
    expect((own.result!['pending'] as { sent_to: string[] }).sent_to).not.toContain('Manager');

    type XP = { report: { petty_cash: Array<{ kind: string; amount_minor: number }>; open_advances: Array<{ staff_id: string; amount_minor: number }> } };
    const before = (await read<XP>(mgrPhone, '/queries/x-report')).report;
    expect(before.petty_cash.filter((p) => p.kind === 'advance')).toEqual([]);
    ok(await answer(hub, mgrPhone, pending.alert_id, 'approve'));
    const after = (await read<XP>(mgrPhone, '/queries/x-report')).report;
    expect(after.petty_cash.filter((p) => p.kind === 'advance').reduce((a, p) => a + p.amount_minor, 0)).toBe(200_000);
    expect(after.open_advances).toEqual([{ staff_id: STAFF.orderTaker, amount_minor: 200_000, age_minutes: 0 }]);
  });
});

// ================================================================================================= QB-10

describe('[05 v1.0.48 QB-10, R2-13] trail rows: the requesting device, one row per service-charge tap, payment rows name their bill', () => {
  type Entry = { action: string; device_id: string; device_name: string | null; bill_identifier: string | null; detail_json: string };
  const log = async (from: number) => (await read<{ entries: Entry[] }>(mgrPhone, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries;

  it('[05 v1.0.48 QB-10, R2-13] "Family 2 discount asked on Counter 1 shows Counter 1": the approved act\'s row carries the requesting device (id and name), not the approver\'s phone', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T4);
    const asked = ok(await post(hub, c1, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id: t.seating_id }, kind: 'amount', value: 20_000, reason_code: 'regular_customer' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    hub.clock.advance(1_000);
    const row = (await log(from)).find((e) => e.action === 'discount_applied')!;
    expect([row.device_id, row.device_name]).toEqual([c1.deviceId, 'Counter 1']);
  });

  // ⚠️ 05 v1.0.50 S7 supersedes R2-20 ("two adds = two rows": the cashier's one-tap add / remove is removed); the
  // removal's one trail row is pinned in service-charge.int.test.ts. The payment half stays.
  it('[05 v1.0.48 QB-10, R2-13] "payment rows name the bill": payment added / not received rows carry bill_identifier, also once the bill is closed', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T12);
    ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const bill_id = db().prepare('SELECT bill_id FROM bills').pluck().get() as string;
    const view = await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?bill_id=${bill_id}`);
    const due = view.totals_by_mode.find((m) => m.mode_id === 'ep')!.total_minor;
    const paid = ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'ep', amount_minor: due, expected_due_minor: due, reference: 'TX12' }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: paid.result!['payment_id'], outcome: 'not_received', reason_code: 'not_in_account' }));
    hub.clock.advance(1_000);
    const payRows = (await log(from)).filter((e) => e.action === 'payment_added' || e.action === 'payment_not_received');
    expect(payRows.map((e) => [e.action, e.bill_identifier]).sort()).toEqual([
      ['payment_added', 'T12'],
      ['payment_not_received', 'T12'],
    ]);
  });
});

// ================================================================================================= R2-18, R2-19

describe('[05 v1.0.48 QB-11, R2-18, R2-19] the hub minors: a held drawer known before the panel; Paid · my shift', () => {
  it('[05 v1.0.48 QB-11, R2-18] Zain on Counter 1 (the Cashier\'s drawer): the shift view\'s 404 SHIFT_NOT_FOUND names who holds this drawer (staff_name, shift_id), this device\'s name and the drawer\'s last counted amount', async () => {
    await start();
    const holder = db().prepare(`SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open'`).pluck().get(STAFF.cashier) as string;
    // the Cashier leaves Counter 1 signed out (one staff session per device); the Owner signs in there with no shift
    db().prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(c1.deviceId);
    const owner = signInOn(hub, 'S_OWNER', { deviceId: c1.deviceId, token: c1.token });
    const res = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${owner.token}`, 'x-session-token': owner.sessionToken } });
    expect(res.statusCode).toBe(404);
    expect((res.json() as { error: unknown }).error).toMatchObject({
      code: 'SHIFT_NOT_FOUND',
      details: { shift_id: null, drawer_held_by: { staff_name: 'Cashier', shift_id: holder }, device_name: 'Counter 1', last_counted_minor: null },
    });
    // on a device with no drawer shift: drawer_held_by null
    const phone = signIn(hub, 'S_OWNER');
    const free = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${phone.token}`, 'x-session-token': phone.sessionToken } });
    expect((free.json() as { error: { details: Record<string, unknown> } }).error.details).toMatchObject({ drawer_held_by: null, last_counted_minor: null });
  });

  it('[05 v1.0.48 QB-11, R2-19] "Paid · my shift lists only my shift\'s bills": bills-today?state=paid&shift=mine keeps the rows whose payments were taken in the caller\'s open shift', async () => {
    await start();
    const t4 = fourKarahi(VX.tables.T4);
    const t5 = fourKarahi(VX.tables.T5);
    const closeOn = async (who: Who, seating_id: string) => {
      const paid = ok(await pay(who, { bill_ref: { seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
      const bill_id = paid.result!['bill_id'] as string;
      ok(await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
      return bill_id;
    };
    const mine = await closeOn(c1, t4.seating_id);
    const theirs = await closeOn(c2, t5.seating_id);
    type Rows = { bills: Array<{ bill_id: string }> };
    const all = await read<Rows>(c1, '/queries/bills-today?state=paid');
    expect(all.bills.map((b) => b.bill_id).sort()).toEqual([mine, theirs].sort());
    const own = await read<Rows>(c1, '/queries/bills-today?state=paid&shift=mine');
    expect(own.bills.map((b) => b.bill_id)).toEqual([mine]);
    expect((await read<Rows>(c2, '/queries/bills-today?state=paid&shift=mine')).bills.map((b) => b.bill_id)).toEqual([theirs]);
  });
});

// ================================================================================================= S6 (was QB-13)

// ⚠️ 05 v1.0.50 S6 (owner 2026-11-30 DESK simplify) supersedes QB-13 / R2-34's choice: Paid on a dine-in / parking bill
// fires every unsent line at once, in the closing transaction; the kitchen ticket says PAID. The tests of the old rule
// (the unsent_items block / refusal, send_now, pack with its PAID - PACK ticket and unsent_packed trail row) are
// rewritten to the new rule; the paid-first takeaway test is kept.
describe('[05 v1.0.50 S6] food before money: Paid on a dine-in bill fires every unsent line at once; the ticket says PAID', () => {
  /** 4 Karahi + 6 Naan; the engine plans the Karahi 10 min later (not sent yet). Dine-in (T2 in the report) or takeaway. */
  function order(kind: 'dine_in' | 'takeaway'): { seating_id: string | null; order_id: string; karahi: string; naan: string } {
    seatNo += 1;
    const karahi = `K13_${seatNo}`;
    const naan = `N13_${seatNo}`;
    const lines = [{ order_item_id: karahi, item_id: FX.piece, quantity: 4 }, { order_item_id: naan, item_id: FX.naan, quantity: 6 }];
    if (kind === 'takeaway') return { seating_id: null, order_id: appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines }).order_id, karahi, naan };
    const seating_id = `SEAT_QA2_${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T5, seating_id });
    return { seating_id, order_id: appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines }).order_id, karahi, naan };
  }
  type View = { bill_id: string | null; blocks: Array<{ reason: string; split_no: number | null; details: Record<string, unknown> }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
  const engineLine = (id: string) => (hub.deps.state.get() as EngineState).lines[id]!;
  const cashTotal = async (ref: string) => (await read<View>(c1, `/queries/bill?${ref}`)).totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
  /** The closing cash payment (raw: no test send-to-kitchen) and the close, each with `extra`. */
  const payAll = (bill_ref: Record<string, unknown>, total: number, extra: Record<string, unknown> = {}) =>
    voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total, ...extra });
  const closeAll = (bill_id: string, total: number, extra: Record<string, unknown> = {}) =>
    voidsPost(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total, ...extra });
  const ticketText = (order_id: string): string => {
    const ticket_id = db().prepare('SELECT ticket_id FROM tickets WHERE order_id = ? ORDER BY fired_at DESC LIMIT 1').pluck().get(order_id) as string;
    const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow(), utc_offset_ms: 0, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false })!;
    return doc.blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
  };

  it('[05 v1.0.50 S6, R2-34] "Paid fires everything" (QA: 2× Raita held on T14): the closing payment fires every unsent line — the planned Karahi and the held lines of an order added later — in the same transaction (FireDispatched paid: true); no unsent_items block anywhere; the tickets say PAID; the close passes', async () => {
    await start();
    const b = order('dine_in');
    // QA's held line: a second order on the table, its 2 lines held back by the engine (a sync partner of a slow item)
    seatNo += 1;
    const slow = `S13_${seatNo}`;
    const raita = `R13_${seatNo}`;
    const later = appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, lines: [{ order_item_id: slow, item_id: VX.slow, quantity: 1 }, { order_item_id: raita, item_id: FX.naan, quantity: 2 }] });
    for (const id of [b.karahi, slow, raita]) expect(engineLine(id).fired_at, id).toBeNull();
    const view = await read<View>(c1, `/queries/bill?seating_id=${b.seating_id}`);
    expect(view.blocks.map((x) => x.reason)).not.toContain('unsent_items');
    const row = (await read<{ bills: Array<OpenRow & { block_reasons: string[] }> }>(c1, '/queries/open-bills')).bills.find((r) => r.seating_id === b.seating_id)!;
    expect(row.block_reasons).not.toContain('unsent_items');

    const total = await cashTotal(`seating_id=${b.seating_id}`);
    const paid = ok(await payAll({ seating_id: b.seating_id }, total));
    const fired = paid.events.filter((e) => e.event_type === 'FireDispatched').map((e) => e.payload as { order_item_ids: string[]; reason: string; paid?: boolean });
    expect(fired.flatMap((f) => f.order_item_ids).sort()).toEqual([b.karahi, slow, raita].sort());
    expect(fired.every((f) => f.reason === 'pulled' && f.paid === true)).toBe(true);
    for (const id of [b.karahi, slow, raita]) expect(engineLine(id).fired_at, id).not.toBeNull();
    expect(ticketText(b.order_id)).toContain('PAID');
    expect(ticketText(later.order_id)).toContain('PAID');
    ok(await closeAll(paid.result!['bill_id'] as string, total));
  });

  it('[05 v1.0.50 S6] the choice is gone: `unsent` on AddPayment / CloseSplit is a 400 (strict payloads); a part payment fires nothing; the close of the paid split fires the rest', async () => {
    await start();
    const b = order('dine_in');
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    for (const unsent of ['send_now', 'pack']) {
      const r = await payAll({ seating_id: b.seating_id }, total, { unsent });
      expect([r.status, r.error?.code], unsent).toEqual([400, 'VALIDATION_FAILED']);
    }
    const part = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { seating_id: b.seating_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: 100_000, expected_due_minor: total }));
    expect(part.events.map((e) => e.event_type)).not.toContain('FireDispatched');
    expect(engineLine(b.karahi).fired_at).toBeNull();
    const bill_id = part.result!['bill_id'] as string;
    const bad = await closeAll(bill_id, total, { unsent: 'pack' });
    expect([bad.status, bad.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const rest = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total - 100_000, expected_due_minor: total - 100_000 }));
    expect(rest.events.filter((e) => e.event_type === 'FireDispatched')).toHaveLength(1);
    expect(engineLine(b.karahi).fired_at).not.toBeNull();
    ok(await closeAll(bill_id, total));
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'UnsentLinesPacked'`).pluck().get()).toBe(0);
  });

  it('[05 v1.0.48 QB-13, R2-34; 05 v1.0.50 S6] "a paid-first takeaway with lines still planned closes and its tickets print later": nothing fired by the payment; the ticket after the close is a plain one (no PAID)', async () => {
    await start();
    const b = order('takeaway');
    const view = await read<View>(c1, `/queries/bill?order_id=${b.order_id}`);
    expect(view.blocks.map((x) => x.reason)).not.toContain('unsent_items');
    const total = await cashTotal(`order_id=${b.order_id}`);
    const paid = ok(await payAll({ order_id: b.order_id }, total));
    expect(paid.events.map((e) => e.event_type)).not.toContain('FireDispatched');
    ok(await closeAll(paid.result!['bill_id'] as string, total));
    expect(engineLine(b.karahi).fired_at).toBeNull();
    sendLines(engineLine(b.karahi).station_id, [b.karahi]);
    const text = ticketText(b.order_id);
    expect(text).toContain('KARAHI');
    expect(text).not.toContain('PAID');
  });
});

// ================================================================================================= QB-14

// ⚠️ 05 v1.0.50 S9 supersedes QB-14's scan read (bill-by-code `check_bill`): removed; the bill view carries the last
// printed check bill instead (the desk's "Print the new check bill").
describe('[05 v1.0.50 S9, R2-27] the bill view names the last printed check bill; the scan read does not', () => {
  it('[05 v1.0.50 S9] "the T12 bill changed after its check bill": the bill view\'s check_bill { total_minor, printed_at } is the print\'s; the total now differs; bill-by-code has no check_bill; null before any print', async () => {
    await start();
    defaultPrinter(); // a print needs a printer (none = nothing printed)
    const t = fourKarahi(VX.tables.T12);
    type V = { bill_id: string | null; check_bill: { total_minor: number; printed_at: number } | null; totals_default: { total_minor: number } };
    const viewOf = (seating_id: string) => read<V>(c1, `/queries/bill?seating_id=${seating_id}`);
    expect((await viewOf(t.seating_id)).check_bill).toBeNull();
    const printed = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const at = hub.clock.branchNow();
    const total = (printed.events.find((e) => e.event_type === 'CheckBillPrinted')!.payload as { total_default_minor: number }).total_default_minor;
    expect((await viewOf(t.seating_id)).check_bill).toEqual({ total_minor: total, printed_at: at });
    appendOrder(hub, { order_type: 'dine_in', seating_id: t.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ2_more_${seatNo}`, item_id: FX.piece, quantity: 1 }] });
    hub.clock.advance(60_000);
    const after = await viewOf(t.seating_id);
    expect(after.check_bill).toEqual({ total_minor: total, printed_at: at });
    expect(after.totals_default.total_minor).not.toBe(total);
    const scan = await read<Record<string, unknown>>(c1, `/queries/bill-by-code?code=${encodeURIComponent(billCodeOf({ seating_id: t.seating_id }))}`);
    expect('check_bill' in scan).toBe(false);
  });
});

// ================================================================================================= v1.0.49 (QC-3, QC-5)

/** 03c's printer and the P-1 default bill route, by their real events (the print-check-bill tests' way). */
function defaultPrinter(): void {
  hub.clock.advance(1_000);
  const at = hub.clock.branchNow();
  const branch = hub.deps.config.provisioned!.branch_id;
  const env = { stream_type: 'hub' as const, stream_id: branch, occurred_at: at, actor_id: STAFF.manager, device_id: 'D_FIXTURE' };
  hub.deps.writer.run((tx) =>
    tx.append([
      { ...env, event_type: PrinterSaved.eventType, schema_version: PrinterSaved.version, payload: PrinterSaved.payload.parse({ printer_id: 'P_BILL', name: 'Bill printer', connection: 'lan', address: '192.168.1.40:9100', paper_width_mm: 80, archived: false }) },
      { ...env, event_type: BillRouteSet.eventType, schema_version: BillRouteSet.version, payload: BillRouteSet.payload.parse({ scope: 'default', ref_id: '', printer_id: 'P_BILL' }) },
    ]),
  );
}

// ⚠️ 05 v1.0.50 S9: the last check bill is read from the bill view (the scan read no longer carries it)
type CheckBillRead = { bill_id: string | null; state: string; check_bill: { total_minor: number; printed_at: number } | null };
const scanOf = (seating_id: string) => read<CheckBillRead>(c1, `/queries/bill?seating_id=${seating_id}`);

describe('[05 v1.0.49 QC-5] every check bill print is recorded with the total it printed', () => {
  it('[05 v1.0.49 QC-5; 05 v1.0.50 S9] tablet RequestBill auto-print → the bill view\'s check_bill = its total (the projected bill: its seating\'s print row; the bill_print_jobs row carries total_minor)', async () => {
    await start();
    defaultPrinter();
    const t = fourKarahi(VX.tables.T7);
    const waiter = signIn(hub, STAFF.orderTaker);
    const asked = ok(await post(hub, waiter, 'request-bill', 'RequestBill', { table_id: VX.tables.T7, seating_id: t.seating_id }));
    expect(asked.events.map((e) => e.event_type)).toEqual(['BillRequested']); // the fold prints; no CheckBillPrinted
    const at = hub.clock.branchNow();
    const view = await read<{ totals_default: { total_minor: number } }>(c1, `/queries/bill?seating_id=${t.seating_id}`);
    expect(db().prepare(`SELECT bill_id, doc_kind, ref_id, total_minor FROM bill_print_jobs`).all()).toEqual([
      { bill_id: null, doc_kind: 'check', ref_id: t.seating_id, total_minor: view.totals_default.total_minor },
    ]);
    hub.clock.advance(60_000);
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id: null, check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
    // the bill opens later (a card started on it): the seating's print still names the check bill
    const bill_id = ok(await startCard(c1, { seating_id: t.seating_id }, 'm1')).result!['bill_id'] as string;
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id, check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
  });

  it('[05 v1.0.49 QC-5] desk print and reprint: desk print, then a removal, then a reprint → check_bill is the newest print\'s total; one bill_print_jobs row per print, each with its total', async () => {
    await start();
    defaultPrinter();
    seatNo += 1;
    const seating_id = `SEAT_QC5_${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T8, seating_id });
    const line = `KQC5_${seatNo}`;
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.piece, quantity: 4 }] });
    const printTotal = (r: Reply) => (r.events.find((e) => e.event_type === 'CheckBillPrinted')!.payload as { total_default_minor: number }).total_default_minor;

    const first = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } }));
    expect(first.result!['printed']).toBe(true);
    const firstAt = hub.clock.branchNow();
    expect(await scanOf(seating_id)).toMatchObject({ check_bill: { total_minor: printTotal(first), printed_at: firstAt } });

    hub.clock.advance(60_000);
    ok(await post(hub, mgrPhone, 'remove-items', 'RemoveItems', { order_id, seating_id, lines: [{ order_item_id: line, units: 1 }] }));
    hub.clock.advance(60_000);
    const again = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } }));
    const againAt = hub.clock.branchNow();
    expect(printTotal(again)).toBeLessThan(printTotal(first));
    expect(await scanOf(seating_id)).toMatchObject({ check_bill: { total_minor: printTotal(again), printed_at: againAt } });
    expect(db().prepare(`SELECT doc_kind, total_minor, created_at FROM bill_print_jobs ORDER BY created_at`).all()).toEqual([
      { doc_kind: 'check', total_minor: printTotal(first), created_at: firstAt },
      { doc_kind: 'check', total_minor: printTotal(again), created_at: againAt },
    ]);
  });
});

describe('[05 v1.0.49 QC-3] releasing a stuck card machine writes a trail row naming who', () => {
  type Entry = { action: string; actor_staff_id: string | null; device_id: string; subject_type: string; subject_id: string; bill_identifier: string | null; detail_json: string };
  const log = async (from: number) => (await read<{ entries: Entry[] }>(mgrPhone, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries;

  it('[05 v1.0.49 QC-3] a release by another device writes card_machine_released with who (the releaser, the bill, the machine, the holding device and since); the holder\'s own cancel writes none', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    // the holder's own cancel: the lock goes, no release row
    const t2 = fourKarahi(VX.tables.T5);
    const own = ok(await startCard(c1, { seating_id: t2.seating_id }, 'm1')).result!['bill_id'] as string;
    const ownCancel = ok(await post(hub, c1, 'cancel-card-payment', 'CancelCardPayment', { bill_ref: { bill_id: own } }));
    expect(ownCancel.events.map((e) => e.event_type)).toEqual(['CardPaymentCleared']);

    // T7 on Counter 2's machine; the manager releases it from their phone
    const t7 = fourKarahi(VX.tables.T7);
    const bill_id = ok(await startCard(c2, { seating_id: t7.seating_id }, 'm2')).result!['bill_id'] as string;
    const since = hub.clock.branchNow();
    hub.clock.advance(5 * 60_000);
    const released = ok(await post(hub, mgrPhone, 'cancel-card-payment', 'CancelCardPayment', { bill_ref: { bill_id } }));
    expect(released.result).toEqual({ bill_id, changed: true });
    expect(released.events.map((e) => e.event_type)).toEqual(['CardPaymentCleared', 'CardMachineReleased']);
    // the lock is gone, the bill stays open
    const row = (await read<{ bills: OpenRow[] }>(c1, '/queries/open-bills')).bills.find((b) => b.bill_id === bill_id)!;
    expect(row.card_on_machine).toBeNull();
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('open');

    hub.clock.advance(1_000);
    const rows = (await log(from)).filter((e) => e.action === 'card_machine_released');
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect({ ...r, detail_json: JSON.parse(r.detail_json) as unknown }).toMatchObject({
      action: 'card_machine_released',
      actor_staff_id: STAFF.manager,
      device_id: mgrPhone.deviceId,
      subject_type: 'bill',
      subject_id: bill_id,
      bill_identifier: 'T7',
      detail_json: { card_machine_id: 'm2', split_no: 1, holder_device_id: c2.deviceId, holder_staff_id: STAFF.manager, since },
    });
  });
});
