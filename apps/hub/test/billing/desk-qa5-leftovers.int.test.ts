// ⚠️ 05 v1.0.56 (lead 2026-12-02, lane qa5-leftovers; docs/reviews/05-desk-qa5.md triage binding): the hub side of
// L3 (R5-45: the approver's card shows the cashier's reason and note — `GET /queries/request-note`) and L4 (S3
// restored: one's OWN part payment on an open bill goes with one tap, no reason; PaymentRemoved v3 `own_payment`).
// PKR amounts (exponent 2: Rs 1 = 100 minor).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { bindHoldFrames } from '../../src/billing/hold';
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
    payment_modes: [cash, { ...cash, mode_id: 'card-hbl', name: 'Card · HBL', kind: 'card', payment_class: 'digital', reference_required: false, sort_order: 1 }],
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

let c1: Who;
let c2: Who;
let manager: Who;
let waiter: Who;

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  // Counter 1 is the manager's drawer, Counter 2 the cashier's: the cashier asks, the manager (not the asker) answers
  c1 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  c2 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  waiter = signIn(hub, STAFF.orderTaker);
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
const db = () => hub.deps.db;
const pay = (who: Who, bill_id: string, mode_id: string, amount_minor: number) => post(hub, who, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id, direction: 'in', amount_minor });
async function get(who: Who, url: string): Promise<{ status: number; data: unknown; error?: { code: string } }> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data?: unknown; error?: { code: string } };
  return { status: res.statusCode, data: body.data, ...(body.error === undefined ? {} : { error: body.error }) };
}

async function openBill(): Promise<string> {
  const { seating_id } = dineInTwoRounds(hub);
  const bill_id = ok(await post(hub, c1, 'start-paying', 'StartPaying', { bill_ref: { seating_id } })).result!['bill_id'] as string;
  ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
  return bill_id;
}

/** Counter 2 asks to remove Counter 1's Rs 1,000 part (QA: T4+T5, R5-7 / R5-45). */
async function askOthers(o: { reason_code: string; note?: string }): Promise<{ bill_id: string; payment_id: string; alert_id: string }> {
  const bill_id = await openBill();
  const payment_id = ok(await pay(c1, bill_id, 'cash', 100_000)).result!['payment_id'] as string;
  ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
  ok(await post(hub, c2, 'start-paying', 'StartPaying', { bill_ref: { bill_id } }));
  const r = ok(await post(hub, c2, 'remove-payment', 'RemovePayment', { payment_id, ...o }));
  return { bill_id, payment_id, alert_id: (r.result!['pending'] as { alert_id: string }).alert_id };
}

describe('[05 v1.0.56 L4, S3 restored] one\'s own part payment: one tap, no reason, "own payment" on the trail', () => {
  it('[L4] Counter 1 removes its own Rs 500 cash part with NO reason → PaymentRemoved v3 reason_code own_payment, no approver; one trail row with reason own_payment; the bill back to its full amount', async () => {
    await start();
    const bill_id = await openBill();
    const before = db().prepare('SELECT COUNT(*) FROM bill_payments WHERE bill_id = ? AND removed_at IS NULL').pluck().get(bill_id) as number;
    const payment_id = ok(await pay(c1, bill_id, 'cash', 50_000)).result!['payment_id'] as string;
    const r = ok(await post(hub, c1, 'remove-payment', 'RemovePayment', { payment_id }));
    expect(r.events.map((e) => e.event_type)).toEqual(['PaymentRemoved']);
    expect(r.result!['pending']).toBeUndefined();
    expect(r.events[0]!.payload).toMatchObject({ reason_code: 'own_payment', has_note: false, approver_staff_id: null });
    const stored = db().prepare(`SELECT schema_version FROM events WHERE event_type = 'PaymentRemoved' ORDER BY seq DESC LIMIT 1`).pluck().get();
    expect(stored).toBe(3);
    const rows = db().prepare(`SELECT reason, actor_staff_id FROM audit_entries WHERE action = 'payment_removed'`).all() as Array<{ reason: string; actor_staff_id: string }>;
    expect(rows).toEqual([{ reason: 'own_payment', actor_staff_id: STAFF.manager }]);
    expect(db().prepare('SELECT COUNT(*) FROM bill_payments WHERE bill_id = ? AND removed_at IS NULL').pluck().get(bill_id)).toBe(before);
  });

  it('[L4] someone else\'s payment with no reason → 400 VALIDATION_FAILED (reason_code); nothing raised', async () => {
    await start();
    const bill_id = await openBill();
    const payment_id = ok(await pay(c1, bill_id, 'cash', 100_000)).result!['payment_id'] as string;
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    ok(await post(hub, c2, 'start-paying', 'StartPaying', { bill_ref: { bill_id } }));
    const r = await post(hub, c2, 'remove-payment', 'RemovePayment', { payment_id });
    expect(r.status).toBe(400);
    expect(r.error!.code).toBe('VALIDATION_FAILED');
    expect(db().prepare(`SELECT COUNT(*) FROM alerts WHERE kind = 'remove_payment'`).pluck().get()).toBe(0);
  });

  it('[L4] an own removal that still sends a reason keeps it (the Bill screen\'s older client)', async () => {
    await start();
    const bill_id = await openBill();
    const payment_id = ok(await pay(c1, bill_id, 'cash', 50_000)).result!['payment_id'] as string;
    const r = ok(await post(hub, c1, 'remove-payment', 'RemovePayment', { payment_id, reason_code: 'wrong_amount' }));
    expect(r.events[0]!.payload).toMatchObject({ reason_code: 'wrong_amount' });
  });
});

describe('[05 v1.0.56 L3, R5-45] the approver\'s card reads the cashier\'s reason and note', () => {
  it('[L3] QA T4+T5: Counter 2 asks to remove Counter 1\'s Rs 1,000 — "Other" + note → the manager reads { reason_code: other, note } by alert id; the requester too', async () => {
    await start();
    const { alert_id } = await askOthers({ reason_code: 'other', note: 'customer paid by card instead' });
    const raised = db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string;
    expect(JSON.parse(raised)).not.toHaveProperty('note'); // H3-5: the text never goes on the alert
    for (const who of [manager, c2]) {
      const r = await get(who, `/queries/request-note?alert_id=${alert_id}`);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      expect(r.data).toMatchObject({ alert_id, kind: 'remove_payment', reason_code: 'other', note: 'customer paid by card instead' }); // + QA6-12 `payment`
    }
  });

  it('[L3] no note → note null, the reason still there', async () => {
    await start();
    const { alert_id } = await askOthers({ reason_code: 'wrong_mode' });
    const r = await get(manager, `/queries/request-note?alert_id=${alert_id}`);
    expect(r.data).toMatchObject({ alert_id, kind: 'remove_payment', reason_code: 'wrong_mode', note: null }); // + QA6-12 `payment`
  });

  it('[L3] a person who can neither answer nor asked → 403 PERMISSION_DENIED; an unknown alert → 404 ALERT_NOT_FOUND', async () => {
    await start();
    const { alert_id } = await askOthers({ reason_code: 'other', note: 'x' });
    const denied = await get(waiter, `/queries/request-note?alert_id=${alert_id}`);
    expect(denied.status).toBe(403);
    expect(denied.error!.code).toBe('PERMISSION_DENIED');
    const missing = await get(manager, '/queries/request-note?alert_id=01NOPE0000000000000000000');
    expect(missing.status).toBe(404);
    expect(missing.error!.code).toBe('ALERT_NOT_FOUND');
  });

  it('[L3] answered → the card is gone but the note stays readable for the trail; approve removes the payment', async () => {
    await start();
    const { alert_id, payment_id } = await askOthers({ reason_code: 'other', note: 'double tap' });
    ok(await answer(hub, manager, alert_id, 'approve'));
    expect(db().prepare('SELECT removed_at IS NOT NULL FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id)).toBe(1);
    expect((await get(c2, `/queries/request-note?alert_id=${alert_id}`)).data).toMatchObject({ note: 'double tap' });
  });
});

describe('[05 v1.0.58 QA6-12, R6-12] a removal card names the bill, the method and who took it', () => {
  it('[QA6-12] the request-note of a removal adds { payment: method, payer, amount, time }; the card names the bill (table here)', async () => {
    await start();
    const { alert_id, payment_id } = await askOthers({ reason_code: 'other', note: 'customer paid twice' });
    const r = await get(manager, `/queries/request-note?alert_id=${alert_id}`);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const added = db().prepare('SELECT added_at FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as number;
    expect(r.data).toEqual({
      alert_id,
      kind: 'remove_payment',
      reason_code: 'other',
      note: 'customer paid twice',
      payment: { mode_id: 'cash', mode_name: expect.any(String) as string, mode_kind: 'cash', wallet: null, amount_minor: 100_000, taken_by_name: expect.any(String) as string, taken_at: added },
    });
    const payer = (r.data as { payment: { taken_by_name: string } }).payment.taken_by_name;
    expect(payer).toBe(db().prepare('SELECT display_name FROM staff WHERE staff_id = ?').pluck().get(STAFF.manager) ?? payer);
    const details = JSON.parse(db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string) as { identifier?: string };
    expect(details.identifier).toBeTruthy();
  });

  it('[QA6-12] another kind carries no `payment`', async () => {
    await start();
    const { alert_id } = await askOthers({ reason_code: 'wrong_mode' });
    db().prepare(`UPDATE alerts SET kind = 'discount' WHERE alert_id = ?`).run(alert_id);
    const r = await get(manager, `/queries/request-note?alert_id=${alert_id}`);
    expect(r.data).not.toHaveProperty('payment');
  });
});
