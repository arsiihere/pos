// 05 v1.0.47 (lead + owner 2026-11-29 DESK QA round 1): R-Q4 / row QA-6 (F27, F28, F33, F48) "Not received" and R-Q3 /
// row QA-8 (F26) one wallet reference per mode per business day. The PK built-in document of desk-build-a1 (cash, card,
// Easypaisa and JazzCash static QR, 'tc-food' cash 16 % / digital 5 %); four karahis = 4,800.00 net, 5,040.00 by a
// digital mode. Real commands over HTTP through the hub's writer and the real `billing` / `shifts` / `audit` folds.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { append } from '../kds/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, PIN, post, sendToKitchen, signIn, signInOn, STAFF, startBilling, takeawayOrder, VX, type Reply, type Who } from './fixtures';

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

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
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

async function drawer(staffId: string, name: string): Promise<{ who: Who; shift_id: string }> {
  const who = signInOn(hub, staffId, drawerDevice(hub, name));
  const r = ok(await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  return { who, shift_id: r.result!['shift_id'] as string };
}

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode. */
function fourKarahi(table_id: string = VX.tables.T4): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA1_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ1_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const verify = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'verify-payment', 'VerifyPayment', payload);
const db = () => hub.deps.db;
const billOf = (payment_id: string) => db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;

// ================================================================================================= S5 (was R-Q4 / QA-6)

// ⚠️ 05 v1.0.50 S5 (owner 2026-11-30 DESK simplify) supersedes R-Q4 / QA-6 (F27, F33): "Not received" never reopens a
// bill — it marks the wallet payment and books a shortage on the shift that took it. The tests of the old rule
// (reopen + removal, the bill back in To pay, the totals dropping) are rewritten to the new rule.
describe('[05 v1.0.50 S5] "Not received" marks the wallet payment, books a shortage on the shift that took it, never reopens the bill', () => {
  /** Token 8 in the report: the cashier's drawer takes the whole bill by Easypaisa, the bill closes. */
  async function closedByEasypaisa() {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const paid = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, reference: 'TID888001' }));
    const payment_id = paid.result!['payment_id'] as string;
    const bill_id = billOf(payment_id);
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    return { a, m, payment_id, bill_id };
  }

  type ShiftRead = { takings: Array<{ mode_id: string; in_minor: number | null }>; not_received_minor: number; bills_count: number; unverified: { count: number } };
  type XRead = {
    report: {
      payments_by_mode: Array<{ mode_name: string; in_minor: number }>;
      unverified: { count: number; amount_minor: number };
      not_received?: { count: number; amount_minor: number };
      bills: { count: number; average_minor: number };
    };
  };

  it('[05 v1.0.50 S5, F27, F33, R2-6, R2-14] "Token 8 not received": one PaymentVerified v2 not_received; the bill stays closed (not in To pay); Bills paid / the average / Bills · my shift unchanged; the shift view not_received_minor and the X not_received line carry it; To verify moves it to not_received; one trail row, no reopen, no request', async () => {
    const { a, m, payment_id, bill_id } = await closedByEasypaisa();
    const x0 = await read<XRead>(m, '/queries/x-report');
    expect(x0.report.bills).toEqual({ count: 1, average_minor: DIGITAL_TOTAL });
    expect(x0.report.not_received).toEqual({ count: 0, amount_minor: 0 });

    const r = ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    expect(r.result).toEqual({ payment_id, outcome: 'not_received', changed: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['PaymentVerified']);
    expect(r.events[0]!.payload).toEqual({ payment_id, bill_id, outcome: 'not_received', reason_code: 'not_in_account', amount_minor: DIGITAL_TOTAL, by_staff_id: STAFF.manager, note_id: null });
    expect(db().prepare(`SELECT schema_version FROM events WHERE event_type = 'PaymentVerified'`).pluck().get()).toBe(3); // ⚠️ 12r v0.10 §6.3: the writer stores the latest version, now 3

    // the bill stays closed: not back in To pay, Bills paid and the average unchanged
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    const open = await read<{ bills: Array<{ bill_id: string | null }> }>(a.who, '/queries/open-bills');
    expect(open.bills.map((b) => b.bill_id)).not.toContain(bill_id);
    const x1 = await read<XRead>(m, '/queries/x-report');
    expect(x1.report.bills).toEqual({ count: 1, average_minor: DIGITAL_TOTAL });
    // the payment stays (the wallet line keeps it); it leaves the unverified count; the day report's not-received line
    expect(x1.report.payments_by_mode.find((p) => p.mode_name === 'Easypaisa')?.in_minor).toBe(DIGITAL_TOTAL);
    expect(x1.report.unverified).toMatchObject({ count: 0, amount_minor: 0 });
    expect(x1.report.not_received).toEqual({ count: 1, amount_minor: DIGITAL_TOTAL, marked_by: ['S_MGR'] }); // ⚠️ 05 v1.0.68 QA11-5: + who marked it (additive)

    // the shift that took it: a shortage (shown before the count — wallet money, not cash); Bills · my shift unchanged
    const shift = await read<ShiftRead>(a.who, '/queries/shift');
    expect(shift.not_received_minor).toBe(DIGITAL_TOTAL);
    expect(shift.bills_count).toBe(1);
    expect(shift.unverified.count).toBe(0);
    expect(shift.takings.find((t) => t.mode_id === 'ep')?.in_minor).toBe(DIGITAL_TOTAL);

    // To verify: no longer waiting; listed under not_received
    const waiting = await read<{ payments: Array<{ payment_id: string }> }>(m, '/queries/to-verify');
    expect(waiting.payments.map((p) => p.payment_id)).not.toContain(payment_id);
    const marked = await read<{ payments: Array<{ payment_id: string; state: string }> }>(m, '/queries/to-verify?state=not_received');
    expect(marked.payments).toEqual([expect.objectContaining({ payment_id, state: 'not_received' })]);

    // one trail row: payment_not_received, the verifier, the reason, the amount; no removal, no reopen, no request
    const rows = db().prepare(`SELECT action, actor_staff_id, reason, amount_minor FROM audit_entries WHERE action IN ('payment_not_received', 'payment_removed', 'payment_verified', 'bill_reopened') ORDER BY seq`).all();
    expect(rows).toEqual([{ action: 'payment_not_received', actor_staff_id: STAFF.manager, reason: 'not_in_account', amount_minor: DIGITAL_TOTAL }]);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type IN ('BillReopened', 'PaymentRemoved', 'AlertRaised')`).pluck().get()).toBe(0);
  });

  it('[05 v1.0.54 R5-39, S5 clarified] the shift close: expected cash counts CASH only — the not-received wallet money is its own line, never in the expected or the cash difference (no false cash shortage, no sign-off for it)', async () => {
    const { a, m, payment_id } = await closedByEasypaisa();
    ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    const counted = ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    expect(counted.result).toMatchObject({ expected_minor: 0, variance_minor: 0, not_received_minor: DIGITAL_TOTAL });
    expect(counted.result!['sign_off']).toBeNull();
    const shift = await read<ShiftRead & { expected_minor: number | null; variance_minor: number | null }>(m, `/queries/shift?shift_id=${a.shift_id}`);
    expect(shift).toMatchObject({ not_received_minor: DIGITAL_TOTAL, expected_minor: 0, variance_minor: 0 });
    // the day report: the shift's expected is cash only, its wallet not-received its own line
    const x = await read<{ report: { shifts: Array<{ expected_minor: number | null; variance_minor: number | null; not_received_minor?: number }> } }>(m, '/queries/x-report');
    expect(x.report.shifts[0]).toMatchObject({ expected_minor: 0, variance_minor: 0, not_received_minor: DIGITAL_TOTAL });
  });

  // ⚠️ 05 v1.0.55 QA5-44 (lead 2026-12-02): the preview is CountShift's own countFigures — R5-39 shows in it too
  it('[05 v1.0.55 QA5-44, R5-39] shift-count-preview with a wallet Not received: expected_minor excludes it (its own line), the same figures CountShift then returns; nothing written', async () => {
    const { a, m, payment_id } = await closedByEasypaisa();
    ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    const seq = db().prepare('SELECT MAX(seq) FROM events').pluck().get();
    const preview = await read<{ expected_minor: number; variance_minor: number; not_received_minor: number; sign_off: boolean }>(a.who, `/queries/shift-count-preview?shift_id=${a.shift_id}&counted_minor=0`);
    expect(preview).toMatchObject({ counted_minor: 0, expected_minor: 0, variance_minor: 0, not_received_minor: DIGITAL_TOTAL, sign_off: false });
    expect(db().prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(seq);
    const counted = ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    expect(counted.result).toMatchObject({ expected_minor: preview.expected_minor, variance_minor: preview.variance_minor, not_received_minor: preview.not_received_minor });
  });

  it('[05 v1.0.50 S5, F28] the reason is required (400 VALIDATION_FAILED, nothing written); other needs a note (in bill_texts under its note_id); the same answer again changes nothing; Matched later replaces it and the shortage goes', async () => {
    const { a, m, payment_id, bill_id } = await closedByEasypaisa();
    const seq = db().prepare('SELECT MAX(seq) FROM events').pluck().get();
    const bare = await verify(m, { payment_id, outcome: 'not_received' });
    expect(bare.status).toBe(400);
    expect(bare.error?.code).toBe('VALIDATION_FAILED');
    expect((await verify(m, { payment_id, outcome: 'not_received', reason_code: 'other' })).status).toBe(400);
    expect((await verify(m, { payment_id, outcome: 'verified', reason_code: 'other', note: 'x' })).status).toBe(400);
    expect(db().prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(seq);
    const r = ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'other', note: 'customer showed a fake screen' }));
    const note_id = (r.events[0]!.payload as { note_id: string }).note_id;
    expect(db().prepare('SELECT text FROM bill_texts WHERE subject_id = ?').pluck().get(note_id)).toBe('customer showed a fake screen');
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    expect(ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'wrong_amount' })).result).toMatchObject({ changed: false });
    ok(await verify(m, { payment_id, outcome: 'verified' }));
    expect((await read<ShiftRead>(a.who, '/queries/shift')).not_received_minor).toBe(0);
  });

  it('[05 v1.0.50 S5] on an open bill: the payment is marked, never removed (the due is unchanged); the taker still cannot answer their own payment', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const part = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 200_000, reference: 'TID888002' }));
    const payment_id = part.result!['payment_id'] as string;
    const due = async () => (await read<{ bills: Array<{ bill_id: string | null; due_minor: number }> }>(a.who, '/queries/open-bills')).bills.find((b) => b.bill_id === billOf(payment_id))?.due_minor;
    const before = await due();
    expect((await verify(a.who, { payment_id, outcome: 'not_received', reason_code: 'wrong_amount' })).status).toBe(403);
    const r = ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    expect(r.events.map((e) => e.event_type)).toEqual(['PaymentVerified']);
    expect(await due()).toBe(before);
    expect(db().prepare('SELECT removed_at FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id)).toBeNull();
    expect((await read<ShiftRead>(a.who, '/queries/shift')).not_received_minor).toBe(200_000);
  });
});

// ================================================================================================= R-Q3 / QA-8

describe('[05 v1.0.47 R-Q3, QA-8, F26] a wallet reference is unique per mode per business day', () => {
  it('[05 v1.0.47 QA-8, F26] "TID777001 twice → 409": Token 8 and LEA 4471 both by Easypaisa TID777001 → the second refused, naming the bill that holds it; nothing written', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const t = fourKarahi();
    ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 100_000, reference: 'TID777001' }));
    const token = takeawayOrder(hub, { token: 8 });
    sendToKitchen(hub); // ⚠️ 05 v1.0.48 QB-13: the food goes to the kitchen before the seq is read
    const seq = db().prepare('SELECT MAX(seq) FROM events').pluck().get();
    const second = await pay(a.who, { bill_ref: { order_id: token.order_id }, mode_id: 'ep', amount_minor: 1_000, reference: ' TID777001 ' });
    expect(second.status).toBe(409);
    expect(second.error).toEqual({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: 'ep', identifier: 'T4' } });
    expect(db().prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(seq);
    // another mode with the same text, and a card approval code, are not checked
    ok(await pay(a.who, { bill_ref: { order_id: token.order_id }, mode_id: 'jc', amount_minor: 1_000, reference: 'TID777001' }));
  });

  // ⚠️ 05 v1.0.50 S5: "Not received" no longer removes the payment (it keeps its reference); the removal is RemovePayment
  it('[05 v1.0.47 QA-8; 05 v1.0.50 S5] the refusal names a token bill as "#N"; a removed payment frees its reference, a Not received one keeps it; card codes may repeat', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const token = takeawayOrder(hub, { token: 8 });
    const first = ok(await pay(a.who, { bill_ref: { order_id: token.order_id }, mode_id: 'ep', amount_minor: 1_000, reference: 'TID777002' }));
    const t = fourKarahi();
    const dup = await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 10_000, reference: 'TID777002' });
    expect(dup.error).toEqual({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: 'ep', identifier: `#${token.token}` } });
    ok(await verify(m, { payment_id: first.result!['payment_id'], outcome: 'not_received', reason_code: 'not_in_account' }));
    expect((await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 10_000, reference: 'TID777002' })).status).toBe(409);
    // the removal (a manager request on another's payment, approved on the manager's own seat)
    const rm = ok(await post(hub, a.who, 'remove-payment', 'RemovePayment', { payment_id: first.result!['payment_id'], reason_code: 'wrong_amount' }));
    const alert_id = (rm.result!['pending'] as { alert_id: string } | undefined)?.alert_id;
    if (alert_id !== undefined) ok(await post(hub, m, 'answer-request', 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b }));
    ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 10_000, reference: 'TID777002' }));
    ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 10_000, reference: 'ABC123' }));
    ok(await pay(a.who, { bill_ref: { order_id: token.order_id }, mode_id: 'card', amount_minor: 500, reference: 'ABC123' }));
  });
});

// ================================================================================================= QA-12

describe('[05 v1.0.47 QA-12, F17] audit-log entries carry the bill and the device', () => {
  it('[05 v1.0.47 QA-12, F17] "trail rows carry the bill and the device": a bill subject names its bill (DB-40 form: T4, #8), every row its device; a non-bill subject null; 2 statements with bill rows', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi();
    ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 100_000, reference: 'TID12' }));
    const token = takeawayOrder(hub, { token: 8 });
    ok(await pay(a.who, { bill_ref: { order_id: token.order_id }, mode_id: 'jc', amount_minor: 1_000, reference: 'TID13' }));
    hub.clock.advance(1_000);
    const counter = statementCounter(hub.deps.readDb);
    const log = await read<{ entries: Array<{ action: string; subject_type: string; device_name: string | null; bill_identifier: string | null }> }>(
      m,
      `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`,
    );
    expect(counter.count).toBe(2);
    const paid = log.entries.filter((e) => e.action === 'payment_added');
    expect(paid.map((e) => [e.bill_identifier, e.device_name])).toEqual([
      ['#8', 'Counter 1'],
      ['T4', 'Counter 1'],
    ]);
    const shift = log.entries.find((e) => e.subject_type === 'shift')!;
    expect(shift).toMatchObject({ bill_identifier: null, device_name: 'Counter 1' });
  });
});

// ================================================================================================= QA-10 → S1

// ⚠️ 05 v1.0.50 S1 (replaces QA-10's "the card on the machine lives on the hub": StartCardPayment / CancelCardPayment,
// the bill view's `card_on_machine`): card machines are not a product concept. The commands are gone; the old events
// stay readable and replay without effect — except an old stray card charge, which stays a payment in its shift.
describe('[05 v1.0.50 S1] no card machines on the hub; old card events replay without effect', () => {
  it('[05 v1.0.50 S1] StartCardPayment, CancelCardPayment and RecordStrayCardCharge are gone (404 COMMAND_NOT_FOUND / unknown route)', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const t = fourKarahi();
    for (const [path, type, payload] of [
      ['start-card-payment', 'StartCardPayment', { bill_ref: { seating_id: t.seating_id }, card_machine_id: 'card' }],
      ['cancel-card-payment', 'CancelCardPayment', { bill_ref: { seating_id: t.seating_id } }],
      ['record-stray-card-charge', 'RecordStrayCardCharge', { bill_ref: { seating_id: t.seating_id }, amount_minor: 1, card_machine_id: 'card', reference: 'ABC123' }],
    ] as const) {
      const r = await post(hub, a.who, path, type, payload);
      expect(r.status, type).toBe(404);
    }
  });

  it('[05 v1.0.50 S1] old CardPaymentStarted / CardMachineReleased / CardPaymentCleared / StrayCardChargeRecorded / CardSettlementRecorded replay: no card_on_machine anywhere, another device pays, no audit row or alert; the old stray charge stays a card `in` of its shift', async () => {
    await start();
    const c1 = await drawer(STAFF.cashier, 'Counter 1');
    const c2 = await drawer(STAFF.manager, 'Counter 2');
    const t = fourKarahi();
    const opened = ok(await pay(c1.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 100 }));
    const bill_id = opened.events.find((e) => e.event_type === 'PaymentAdded')!.stream_id;
    const onBill = (event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'bill' as const, stream_id: bill_id, event_type, payload });
    append(hub, [
      onBill('CardPaymentStarted', { bill_id, split_no: 1, card_machine_id: 'card', by_staff_id: STAFF.cashier, device_id: c1.who.deviceId }),
      onBill('CardMachineReleased', { bill_id, split_no: 1, card_machine_id: 'card', holder_device_id: c1.who.deviceId, holder_staff_id: STAFF.cashier, since: hub.clock.branchNow(), by_staff_id: STAFF.manager }),
      onBill('CardPaymentStarted', { bill_id, split_no: 1, card_machine_id: 'card', by_staff_id: STAFF.cashier, device_id: c1.who.deviceId }),
      onBill('StrayCardChargeRecorded', { charge_id: 'CHG_OLD_1', bill_id, mode_id: 'card', amount_minor: 7_700, card_machine_id: 'card', has_reference: true, shift_id: c1.shift_id, by_staff_id: STAFF.cashier, device_id: c1.who.deviceId, alert_id: 'AL_OLD_1' }),
      { stream_type: 'hub' as const, stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'CardSettlementRecorded', payload: { business_date: hub.deps.state.get().business_day!.business_date, machine_id: 'card', pos_total_minor: 0, machine_total_minor: 0, difference_minor: 0, by_staff_id: STAFF.manager, note_id: null } },
    ]);
    const view = await read<Record<string, unknown>>(c2.who, `/queries/bill?bill_id=${bill_id}`);

    expect(view).not.toHaveProperty('card_on_machine');
    const rows = await read<{ bills: Array<Record<string, unknown>> }>(c2.who, '/queries/open-bills');
    const row = rows.bills.find((b) => b['bill_id'] === bill_id)!;
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty('card_on_machine');
    // the "card on Counter 1's machine" no longer refuses Counter 2's payment (⚠️ 05 v1.0.50 S2: once Counter 1 leaves
    // its pay panel — its own AddPayment's hold is the only thing that holds the bill)
    ok(await post(hub, c1.who, 'stop-paying', 'StopPaying', { bill_id }));
    ok(await pay(c2.who, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: 10_000, reference: 'ABC123' }));
    // audit / alerts: none for the old card-machine events
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action IN ('stray_card_charge', 'card_machine_released')").pluck().get()).toBe(0);
    expect(db().prepare("SELECT COUNT(*) FROM alerts WHERE kind = 'stray_card_charge'").pluck().get()).toBe(0);
    // the machine-keyed settlement is folded nowhere: the card method is still "Not entered"
    const m = signIn(hub, STAFF.manager);
    const list = await read<Array<Record<string, unknown>>>(m, '/queries/card-settlement');
    expect(list.find((r) => r['mode_id'] === 'card')).toMatchObject({ typed_total_minor: null });
    // an old stray charge stays a payment in its shift (the shift's card line)
    expect(db().prepare("SELECT in_minor FROM shift_takings WHERE shift_id = ? AND mode_id = 'card'").pluck().get(c1.shift_id)).toBe(7_700);
  });
});

// ================================================================================================= QD-4

describe('[05 v1.0.50 QD-4, R3-9 F10] the shift view names each taking\'s kind: "Card" = card methods only, wallets their own line', () => {
  it('[05 v1.0.50 QD-4, R3-9] a card part and a wallet part on one shift: the takings carry mode_kind card / static_qr (both digital), so the desk never adds the wallet into "Card"', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    ok(await pay(a.who, { bill_ref, mode_id: 'card', amount_minor: 300_000, reference: 'ABC123' }));
    ok(await pay(a.who, { bill_ref, mode_id: 'ep', amount_minor: 100_000, reference: 'TID-QD4-1' }));
    const view = await read<{ takings: Array<{ mode_id: string; mode_kind: string | null; payment_class: string; in_minor: number | null }> }>(a.who, `/queries/shift?shift_id=${a.shift_id}`);
    const of = (id: string) => view.takings.find((x) => x.mode_id === id)!;
    expect([of('card').mode_kind, of('card').payment_class, of('card').in_minor]).toEqual(['card', 'digital', 300_000]);
    expect([of('ep').mode_kind, of('ep').payment_class, of('ep').in_minor]).toEqual(['static_qr', 'digital', 100_000]);
  });
});

// ⚠️ 05 v1.0.54 QA5-3 (R5-3): ONE hub-computed bill summary on the bill view — part payment (Family 2's steps: cash
// first, the rest by card) and the paid mixed bill; its rows add up to its total, whole rupees, never "Total in cash".
describe('[05 v1.0.54 QA5-3 R5-3] the bill view carries the summary every view renders', () => {
  type Sum = { rows: Array<{ kind: string; minor: number; key?: string; rate_bp?: number }>; total_minor: number; total_key: string; paid_minor: number; left_minor: number; left_key: string };
  type V = { bill_id: string | null; summary: Sum; summary_by_mode: Record<string, Sum>; splits: Array<{ dues_by_mode: Array<{ mode_id: string; due_minor: number }> }> };
  const adds = (s: Sum) => expect(s.rows.reduce((a, r) => a + r.minor, 0)).toBe(s.total_minor);

  it('cash Rs 2,000 paid, the rest by card: cash 16 % for the cash part, card 5 % for the rest; Total = 2,000 + the card due; then paid → "Total" (mixed)', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const t = fourKarahi();
    const first = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 200_000, tendered_minor: 200_000 }));
    const bill_id = first.result!['bill_id'] as string;
    const v = await read<V>(a.who, `/queries/bill?seating_id=${t.seating_id}`);
    const card = v.summary_by_mode['card']!;
    const cardDue = v.splits[0]!.dues_by_mode.find((d) => d.mode_id === 'card')!.due_minor;
    expect(card.paid_minor).toBe(200_000);
    expect(card.left_minor).toBe(cardDue);
    expect(card.left_key).toBe('card');
    expect(card.total_minor).toBe(200_000 + cardDue);
    expect(card.total_key).toBe('total');
    expect(card.rows.filter((r) => r.kind === 'tax').map((r) => [r.key, r.rate_bp])).toEqual([['cash', 1_600], ['card', 500]]);
    adds(card);
    for (const r of card.rows) expect(r.minor % 100).toBe(0);
    adds(v.summary_by_mode['cash']!);

    ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: cardDue, reference: 'QA1234' }));
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: 200_000 + cardDue }));
    const paid = await read<V>(a.who, `/queries/bill?bill_id=${bill_id}`);
    expect(paid.summary.total_key).toBe('total');
    expect(paid.summary.total_minor).toBe(200_000 + cardDue);
    expect(paid.summary.left_minor).toBe(0);
    adds(paid.summary);
  });
});
