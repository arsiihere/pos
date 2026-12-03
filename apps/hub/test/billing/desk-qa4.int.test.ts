// ⚠️ 05 v1.0.52 QA4 (docs/reviews/05-desk-qa4.md, lead triage binding): the hub side of QA round 4, each test replaying
// QA's steps and Rs amounts. R4-1: a hold taken implicitly by AddPayment / CloseSplit is pushed live like StartPaying's;
// R4-2: cash to the safe never exceeds the drawer's expected cash (record and approval), its card shows the drawer
// amount; R4-3: the holder removes its own part payment with one tap (trail row, the bill back to that amount due).
// PKR amounts (exponent 2: Rs 1 = 100 minor).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { bindHoldFrames } from '../../src/billing/hold';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, dineInTwoRounds, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({
    ...pk.settings,
    payment_modes: [cash, { ...cash, mode_id: 'card-hbl', name: 'HBL', kind: 'card', payment_class: 'digital', reference_required: false, sort_order: 1 }],
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

let c1: Who;
let c2: Who;
let manager: Who;
let c1Shift: string;

async function start(float_minor = 0): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  c1Shift = ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor, as_drawer: true })).result!['shift_id'] as string;
  c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
}

afterEach(async () => {
  bindHoldFrames(null);
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
const view = (who: Who, bill_id: string) => read<BillView>(who, `/queries/bill?bill_id=${bill_id}`);
const db = () => hub.deps.db;
const expectedOf = (shift_id: string) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;
const drop = (who: Who, amount_minor: number) => post(hub, who, 'record-petty-cash', 'RecordPettyCash', { kind: 'drop', amount_minor });
const pay = (who: Who, bill_id: string, mode_id: string, amount_minor: number) => post(hub, who, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id, direction: 'in', amount_minor });

/** A dine-in bill on the floor, opened (no hold) by a view-free StartPaying + StopPaying on Counter 1. */
async function openBill(): Promise<string> {
  const { seating_id } = dineInTwoRounds(hub);
  const bill_id = ok(await post(hub, c1, 'start-paying', 'StartPaying', { bill_ref: { seating_id } })).result!['bill_id'] as string;
  ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
  return bill_id;
}

describe('[05 v1.0.52 QA4-1 R4-1] the hold is pushed live whenever a counter takes it', () => {
  it('[QA4-1] AddPayment from a counter with no hold yet (the implicit start) pushes the bill_hold frame; the holder\'s next payment pushes none', async () => {
    await start();
    const bill_id = await openBill();
    const frames: string[] = [];
    bindHoldFrames((ids) => void frames.push(...ids));
    ok(await pay(c1, bill_id, 'cash', 10_000));
    expect(frames).toEqual([bill_id]);
    expect((await view(c2, bill_id)).hold!.device_name).toBe('Counter 1');
    ok(await pay(c1, bill_id, 'cash', 10_000));
    expect(frames).toEqual([bill_id]);
    // Counter 2 can't start, pay or take its own path to the bill: 409 BILL_HELD_ELSEWHERE naming Counter 1
    for (const r of [await post(hub, c2, 'start-paying', 'StartPaying', { bill_ref: { bill_id } }), await pay(c2, bill_id, 'cash', 100)]) {
      expect(r.status).toBe(409);
      expect(r.error!.code).toBe('BILL_HELD_ELSEWHERE');
      expect(r.error!.details).toMatchObject({ device_name: 'Counter 1' });
    }
  });
});

describe('[05 v1.0.52 QA4-2 R4-2] cash to the safe never exceeds the drawer', () => {
  // ⚠️ 05 v1.0.59 QA7-5 (R7-5): a drop is NEVER refused at the ask, whatever the amount — it always goes to a manager;
  // the approval refuses 409 DROP_OVER_DRAWER {} (no figure) when it is more than the drawer's expected cash then
  it('[QA4-2; ⚠️ 05 v1.0.59 QA7-5] QA: the drawer holds Rs 20,550 — a Rs 50,000 drop is accepted at the ask, refused at the approval 409 DROP_OVER_DRAWER (no figure, the card stays open); Rs 20,000 goes to a manager with the drawer amount on the card; approved → the drawer expects Rs 550', async () => {
    await start(2_055_000);
    const big = ok(await drop(c1, 5_000_000));
    const bigId = (big.result!['pending'] as { alert_id: string }).alert_id;
    const refused = await answer(hub, manager, bigId, 'approve');
    expect(refused.status).toBe(409);
    expect(refused.error).toEqual(expect.objectContaining({ code: 'DROP_OVER_DRAWER', details: {} }));
    expect(JSON.stringify(refused.error)).not.toContain('2055000');
    expect(db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(bigId)).toBe('open');
    expect(expectedOf(c1Shift)).toBe(2_055_000);
    ok(await answer(hub, manager, bigId, 'reject'));

    const r = ok(await drop(c1, 2_000_000));
    const alert_id = (r.result!['pending'] as { alert_id: string }).alert_id;
    const raised = db().prepare('SELECT details_json, display_json FROM alerts WHERE alert_id = ?').get(alert_id) as { details_json: string; display_json: string };
    expect(JSON.parse(raised.details_json)).toEqual({ amount: 2_000_000, reason: 'drop', expected_minor: 2_055_000 });
    expect(JSON.parse(raised.display_json)).toMatchObject({ requester_name: expect.any(String) });
    ok(await answer(hub, manager, alert_id, 'approve'));
    expect(expectedOf(c1Shift)).toBe(55_000);
  });

  // ⚠️ 05 v1.0.55 QA5-22 (R5-22; docs/reviews/05-desk-qa5.md): the approver could not see the bag number
  it('[05 v1.0.55 QA5-22 R5-22] a drop with a bag number: the approver\'s card carries it (`identifier`), with the amount and the drawer', async () => {
    await start(2_055_000);
    const r = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'drop', amount_minor: 2_000_000, bag_no: ' B-12 ' }));
    const alert_id = (r.result!['pending'] as { alert_id: string }).alert_id;
    const raised = db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').get(alert_id) as { details_json: string };
    expect(JSON.parse(raised.details_json)).toEqual({ amount: 2_000_000, reason: 'drop', expected_minor: 2_055_000, identifier: 'B-12' });
  });

  // ⚠️ 05 v1.0.59 QA7-5 (R7-5): drops waiting are NOT counted at the ask (both go to a manager); the approval checks
  // against the expected cash at that moment (approved drops already out)
  it('[QA4-2; ⚠️ 05 v1.0.59 QA7-5] two Rs 15,000 drops against Rs 20,550 → both accepted at the ask; the first approved, the second refused at its approval DROP_OVER_DRAWER with no figure', async () => {
    await start(2_055_000);
    const a = (ok(await drop(c1, 1_500_000)).result!['pending'] as { alert_id: string }).alert_id;
    const second = (ok(await drop(c1, 1_500_000)).result!['pending'] as { alert_id: string }).alert_id;
    ok(await answer(hub, manager, a, 'approve'));
    expect(expectedOf(c1Shift)).toBe(555_000);
    const refused = await answer(hub, manager, second, 'approve');
    expect(refused.status).toBe(409);
    expect(refused.error).toEqual(expect.objectContaining({ code: 'DROP_OVER_DRAWER', details: {} }));
    expect(db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(second)).toBe('open');
    // what is left goes
    const b = (ok(await drop(c1, 555_000)).result!['pending'] as { alert_id: string }).alert_id;
    ok(await answer(hub, manager, b, 'approve'));
    expect(expectedOf(c1Shift)).toBe(0);
  });
});

describe('[05 v1.0.52 QA4-21 R4-21, QD-2] the shift view says how much cash out went without a manager', () => {
  it('[QA4-21] Rs 100 out at once → limits.petty_used_minor 10,000; a drop (always asked) is not counted', async () => {
    await start(2_055_000);
    ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor: 10_000, category_id: 'other' }));
    ok(await drop(c1, 50_000));
    const v = await read<{ limits: { petty_used_minor: number } }>(c1, `/queries/shift?shift_id=${c1Shift}`);
    expect(v.limits.petty_used_minor).toBe(10_000);
  });
});

describe('[05 v1.0.52 QA4-23 R4-23] who can take the drawer over', () => {
  it('[QA4-23] handover_to lists drawer people — take-payment, manage-own-shift and open-cash-drawer (the Manager), never the order taker or the shift\'s own person', async () => {
    await start();
    const v = await read<{ handover_to: Array<{ staff_id: string }> }>(c1, `/queries/shift?shift_id=${c1Shift}`);
    const ids = v.handover_to.map((x) => x.staff_id);
    expect(ids).toContain(STAFF.manager);
    expect(ids).not.toContain(STAFF.orderTaker);
    expect(ids).not.toContain(STAFF.cashier);
  });
});

describe('[05 v1.0.52 QA4-3 R4-3, S3] the holder removes its own part payment', () => {
  it('[QA4-3] QA Family 2: a Rs 500 cash part of Rs 1,260 (QA: Family 2 Rs 5,000; the desk test replays that bill) → Remove (one tap, the desk\'s reason) → PaymentRemoved, one trail row, the bill back to its full amount due', async () => {
    await start();
    const bill_id = await openBill();
    const due = (await view(c1, bill_id)).splits[0]!.dues.cash_due_minor;
    const payment_id = ok(await pay(c1, bill_id, 'cash', 50_000)).result!['payment_id'];
    expect((await view(c1, bill_id)).splits[0]!.dues.cash_due_minor).toBe(due - 50_000);
    const r = ok(await post(hub, c1, 'remove-payment', 'RemovePayment', { payment_id, reason_code: 'wrong_amount' }));
    expect(r.events.map((e) => e.event_type)).toEqual(['PaymentRemoved']);
    expect(r.result!['pending']).toBeUndefined();
    expect((await view(c1, bill_id)).splits[0]!.dues.cash_due_minor).toBe(due);
    expect(db().prepare(`SELECT COUNT(*) FROM audit_entries WHERE action = 'payment_removed'`).pluck().get()).toBe(1);
  });

  it('[QA4-3] someone else\'s part (Counter 2 after Counter 1 let go) → a manager request, never a direct removal', async () => {
    await start();
    const bill_id = await openBill();
    const payment_id = ok(await pay(c1, bill_id, 'cash', 50_000)).result!['payment_id'];
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    ok(await post(hub, c2, 'start-paying', 'StartPaying', { bill_ref: { bill_id } }));
    const r = ok(await post(hub, c2, 'remove-payment', 'RemovePayment', { payment_id, reason_code: 'wrong_amount' }));
    expect(r.result!['pending']).toBeDefined();
  });
});
