// ⚠️ 05 v1.0.41 DB-19 (G-37 (2), R2-4; #65am): the bill view's `payments[].undo_until` = `added_at +
// REMOVE_PAYMENT_UNDO_MS` while the DG-5 direct undo holds for the reader — the same function RemovePayment uses
// (payment-undo.ts `undoUntil`, hub clock) — else null; 0 extra statements. ⚠️ DB-8 (R6, R2-6; #65s): no tips feature —
// `AddPayment` has no tip field (`.strict()` refuses one).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { AddPaymentPayload } from '../../src/billing/commands/payments';
import { REMOVE_PAYMENT_UNDO_MS, undoUntil } from '../../src/billing/commands/payment-undo';
import { hubBilling } from '../../src/billing/defaults';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { dineInTwoRounds, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

/** The PK built-in document (cash) with a card mode (digital), no tax, no service charge. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({
    ...pk.settings,
    payment_modes: [cash, { ...cash, mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: false, sort_order: 1 }],
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}

const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function drawer(staffId: string, name: string): Promise<Who> {
  const who = signInOn(hub, staffId, drawerDevice(hub, name));
  const r = await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return who;
}

const pay = (who: Who, seating_id: string, mode_id: string, amount_minor: number): Promise<Reply> =>
  post(hub, who, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id, direction: 'in', amount_minor });

async function view(who: Who, seating_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

const undoOf = (v: BillView, payment_id: unknown) => v.splits.flatMap((s) => s.payments).find((p) => p.payment_id === payment_id)!.undo_until;

describe('[05 v1.0.41 DB-19 #65am] payments[].undo_until — the undo countdown', () => {
  it('own cash in: added_at + 120 000 for the taker; null for another reader, for a card payment, and once the window is over', async () => {
    await start();
    const cashier = await drawer(STAFF.cashier, 'Kiosk A');
    const manager = signIn(hub, STAFF.manager);
    const { seating_id } = dineInTwoRounds(hub);
    const cash = await pay(cashier, seating_id, 'cash', 10_000);
    expect(cash.status, JSON.stringify(cash.error)).toBe(200);
    const card = await pay(cashier, seating_id, 'card', 10_000);
    expect(card.status, JSON.stringify(card.error)).toBe(200);
    const added_at = hub.deps.db.prepare('SELECT added_at FROM bill_payments WHERE payment_id = ?').pluck().get(cash.result!['payment_id']) as number;

    const mine = await view(cashier, seating_id);
    expect(undoOf(mine, cash.result!['payment_id'])).toBe(added_at + REMOVE_PAYMENT_UNDO_MS);
    expect(undoOf(mine, card.result!['payment_id'])).toBeNull();
    // another reader (the Manager holds take-payment too): not their undo
    expect(undoOf(await view(manager, seating_id), cash.result!['payment_id'])).toBeNull();
    // the last millisecond of the window still shows it; one past, null (the hub clock)
    hub.clock.advance(added_at + REMOVE_PAYMENT_UNDO_MS - hub.clock.branchNow());
    expect(undoOf(await view(cashier, seating_id), cash.result!['payment_id'])).toBe(added_at + REMOVE_PAYMENT_UNDO_MS);
    hub.clock.advance(1);
    expect(undoOf(await view(cashier, seating_id), cash.result!['payment_id'])).toBeNull();
  });

  it('the countdown is exactly what RemovePayment accepts: inside it a direct PaymentRemoved, after it a request', async () => {
    await start();
    const cashier = await drawer(STAFF.cashier, 'Kiosk A');
    const { seating_id } = dineInTwoRounds(hub);
    const a = await pay(cashier, seating_id, 'cash', 10_000);
    const b = await pay(cashier, seating_id, 'cash', 10_000);
    const until = undoOf(await view(cashier, seating_id), b.result!['payment_id'])!;
    expect(until).not.toBeNull();
    hub.clock.advance(until - hub.clock.branchNow());
    const direct = await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: b.result!['payment_id'], reason_code: 'wrong_amount' });
    expect(direct.events.map((e) => e.event_type)).toEqual(['PaymentRemoved']);
    hub.clock.advance(1);
    expect(undoOf(await view(cashier, seating_id), a.result!['payment_id'])).toBeNull();
    const asked = await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: a.result!['payment_id'], reason_code: 'wrong_amount' });
    expect(asked.result!['pending']).toBeDefined();
  });

  it('the one rule (pure): cash in, taken by the reader, bill never closed, within the window', () => {
    const p = { payment_class: 'cash' as const, direction: 'in' as const, taken_by_staff_id: 'S1', added_at: 1_000 };
    const open = { reopen_count: 0, state: 'open' as const };
    expect(undoUntil(p, open, 'S1', 1_000 + REMOVE_PAYMENT_UNDO_MS)).toBe(1_000 + REMOVE_PAYMENT_UNDO_MS);
    expect(undoUntil(p, { reopen_count: 0, state: 'partly_paid' }, 'S1', 1_000)).toBe(1_000 + REMOVE_PAYMENT_UNDO_MS);
    expect(undoUntil(p, open, 'S1', 1_001 + REMOVE_PAYMENT_UNDO_MS)).toBeNull();
    expect(undoUntil(p, open, 'S2', 1_000)).toBeNull();
    expect(undoUntil(p, open, null, 1_000)).toBeNull();
    expect(undoUntil({ ...p, payment_class: 'digital' }, open, 'S1', 1_000)).toBeNull();
    expect(undoUntil({ ...p, direction: 'out' }, open, 'S1', 1_000)).toBeNull();
    expect(undoUntil(p, { reopen_count: 1, state: 'open' }, 'S1', 1_000)).toBeNull();
    expect(undoUntil(p, { reopen_count: 0, state: 'closed' }, 'S1', 1_000)).toBeNull();
  });

  it('0 extra statements: the opened bill view reads the same count with one payment or three (within the undo or not)', async () => {
    await start();
    const cashier = await drawer(STAFF.cashier, 'Kiosk A');
    const { seating_id } = dineInTwoRounds(hub);
    await pay(cashier, seating_id, 'cash', 10_000); // opens the bill
    const counter = statementCounter(hub.deps.readDb); // queries read through readDb (bill-query pattern)
    await view(cashier, seating_id);
    const withOne = counter.count;
    await pay(cashier, seating_id, 'cash', 10_000);
    hub.clock.advance(REMOVE_PAYMENT_UNDO_MS + 1);
    await pay(cashier, seating_id, 'cash', 10_000);
    counter.reset();
    const v = await view(cashier, seating_id);
    expect(v.splits[0]!.payments.map((p) => p.undo_until === null)).toEqual([true, true, false]);
    expect(withOne).toBeGreaterThan(0);
    expect(counter.count).toBe(withOne);
  });
});

describe('[05 v1.0.41 DB-8 #65s] no tips feature', () => {
  it('AddPayment has no tip field: .strict() refuses one; "round the change" is only a bigger tendered_minor', () => {
    const base = { bill_ref: { seating_id: 'S1' }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000, expected_due_minor: 10_000 };
    expect(AddPaymentPayload.safeParse(base).success).toBe(true);
    expect(AddPaymentPayload.safeParse({ ...base, tendered_minor: 20_000 }).success).toBe(true);
    for (const tip of ['tip_minor', 'tip', 'gratuity_minor']) expect(AddPaymentPayload.safeParse({ ...base, [tip]: 500 }).success, tip).toBe(false);
    expect(Object.keys(AddPaymentPayload.shape).filter((k) => /tip|gratuity/.test(k))).toEqual([]);
  });
});
