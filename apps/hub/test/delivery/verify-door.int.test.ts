// 12r v0.10 §3.7 DP-12, DP-12b (P-20), §6.4 `VerifyPayment`; 05 v1.0.116 B-1 (b) – (f), 07 v0.9.17 O-2; §10.1 test R9b: who
// carries a payment that never came, every correction of it, and what each reader says of it. Real commands only (the
// rider's repayment too). Every test ends with a rebuild from the events = live, delivery and billing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DoorPaymentReturned, DoorPaymentReturnedPayload, draftOf } from '@pos/events';
import type { Reply } from '../customers/fixtures';
import { deskReport } from '../../src/billing/queries/desk-money';
import { boardFrameKeys } from '../../src/delivery/board-frames';
import { DELIVERY_TABLES } from '../../src/delivery/projection';
import { branchConfig } from '../../src/sync/branch-config-holder';
import { meterCommand } from '../inventory/fixtures/meters';
import { BILAL, CARD, JC, MANAGER, ok, OWAIS, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
  await d.shift();
  d.h.who(MANAGER); // his sign-in is an event of its own
});
afterEach(async () => {
  const dump = () =>
    JSON.stringify([
      ...DELIVERY_TABLES.map((t) => [t, d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]),
      ['payment_verifications', d.db().prepare('SELECT * FROM payment_verifications ORDER BY 1').all()],
    ]);
  const live = dump();
  d.db().prepare("DELETE FROM projection_checkpoints WHERE projection IN ('delivery', 'billing')").run();
  d.h.hub.deps.projections.catchUp(d.db(), 'branch-1');
  const rebuilt = dump();
  await d.stop();
  expect(rebuilt).toBe(live);
});

let n = 0;
interface Ticked extends Bag {
  id: string;
  payment_id: string;
  due: number;
  cash: number;
  reference: string;
}
/** delivered, tapped and ticked with a number nobody checked */
async function ticked(o: { mode_id?: string; more?: number; settle?: Record<string, unknown>; given?: number; rider?: string } = {}): Promise<Ticked> {
  const mode_id = o.mode_id ?? JC;
  const rider = o.rider ?? OWAIS;
  const b = await d.out(rider);
  const id = ulid();
  const [due, cash] = [d.price(b.order_id, mode_id), d.price(b.order_id, 'cash')];
  ok(await d.tap(b, { id, mode_id, who: d.phone(rider) }));
  ok(await d.done(b, d.phone(rider)));
  const reference = mode_id === CARD ? `AB${String((n += 1)).padStart(4, '0')}` : `FALSE${(n += 1)}`;
  ok(await d.settle([b.order_id], o.given ?? 0, { door_paid: [{ order_id: b.order_id, door_payment_id: id, mode_id, reference, seen_minor: due + (o.more ?? 0) }], door_payments_seen: [id], ...o.settle }, { rider }));
  return { ...b, id, due, cash, reference, payment_id: d.door(id)!['payment_id'] as string };
}
const verify = (payment_id: string, p: Record<string, unknown>, who = d.h.who(MANAGER)): Promise<Reply> => d.h.call(who, 'VerifyPayment', { payment_id, ...p });
const lost = (payment_id: string, charge?: string) => verify(payment_id, { outcome: 'not_received', reason_code: 'not_in_account', ...(charge === undefined ? {} : { charge }) });
const received = (payment_id: string, found?: Record<string, unknown>) => verify(payment_id, { outcome: 'verified', ...(found === undefined ? {} : { found }) });
const refusal = (r: Reply) => [r.error?.code, r.error?.details['reason']];
const NOT = 'PAYMENT_NOT_VERIFIABLE';
const eventsNow = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
const debts = (rider = OWAIS) =>
  d.db().prepare("SELECT kind, amount_minor, repaid_minor, covered_minor, lifted_at IS NOT NULL AS lifted, amount_minor - repaid_minor - written_off_minor - covered_minor AS open_minor FROM rider_receivables WHERE rider_staff_id = ? ORDER BY rowid").all(rider) as Array<Record<string, number | string>>;
const standing = (rider = OWAIS) => debts(rider).filter((x) => x['lifted'] === 0);
const numberOf = (payment_id: string) => d.db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck().get(payment_id);
const receivable = (rider = OWAIS) => d.db().prepare('SELECT receivable_id FROM rider_receivables WHERE rider_staff_id = ? AND lifted_at IS NULL').pluck().get(rider) as string;
/** #17 gave the customer his "too much" back (its event; #17 has its own tests) */
async function givenBack(a: Ticked, cash_minor: number): Promise<void> {
  const shift_id = await d.shift();
  d.h.hub.deps.writer.run((tx) =>
    tx.append([
      draftOf(DoorPaymentReturned, {
        stream_type: 'delivery',
        stream_id: a.order_id,
        payload: DoorPaymentReturnedPayload.parse({ door_payment_id: a.id, order_id: a.order_id, to: 'customer', mode_id: JC, seen_minor: a.due + cash_minor, cash_minor, short_used_minor: 0, covered_minor: 0, state_after: 'settled', owed_after_minor: 0, cash_mode_id: 'cash', shift_id, alert_id: ulid(), business_date: day().business_date }),
        occurred_at: d.h.hub.clock.branchNow(),
        actor_id: MANAGER,
        device_id: 'D_FIXTURE',
      }),
    ]),
  );
}
const shiftView = async (): Promise<{ not_received_minor: number; after_close: Array<{ amount_minor: number; by_name: string | null }> }> => {
  const v = (await d.h.query(d.h.who(MANAGER), 'shift', { shift_id: await d.shift() })).body.data as { not_received_minor: number; after_close: Array<{ amount_minor: number; by_name: string | null }> };
  return v;
};
const figures = async () => {
  const v = await shiftView();
  return [v.not_received_minor, v.after_close.map((a) => a.amount_minor)];
};
const closeShift = async () => {
  const shift_id = await d.shift();
  d.h.hub.clock.advance(60_000);
  const counted = d.expected();
  ok(await d.h.call(d.counter(), 'CountShift', { shift_id, counted_minor: counted }));
  if (d.db().prepare('SELECT closed_at FROM shifts WHERE shift_id = ?').pluck().get(shift_id) === null) ok(await d.h.call(d.counter(), 'CloseShift', { shift_id }));
  d.h.hub.clock.advance(60_000);
};
const day = () => d.h.hub.deps.state.get().business_day!;
const report = () => deskReport(d.db(), branchConfig()!, { day: day().business_date, opened_at: day().opened_at });
const billRow = async (order_id: string) => {
  const rows = (await d.h.query(d.h.who(MANAGER), 'bills-today', { state: 'paid' })).body.data as { bills: Array<{ bill_id: string; not_received_minor: number }> };
  const bill_id = d.db().prepare('SELECT bill_id FROM bills WHERE table_key = ?').pluck().get(`delivery:${order_id}`);
  return rows.bills.find((b) => b.bill_id === bill_id)!.not_received_minor;
};

describe('[12r DP-12, R9b] who carries it', () => {
  it('[QA R-76] a corrected answer changes what is to be given back: the counters hear it, so an open list reads again; a payment of no delivery does not', async () => {
    const a = await ticked();
    ok(await received(a.payment_id, { reference: 'MUCH1', seen_minor: a.due + 1_500_000 }));
    const last = d.db().prepare('SELECT event_type, stream_type, stream_id, payload FROM events ORDER BY seq DESC LIMIT 1').get() as { event_type: string; stream_type: string; stream_id: string; payload: string };
    const e = { ...last, payload: JSON.parse(last.payload) as { door_owed_minor?: number } };
    expect([e.event_type, e.payload.door_owed_minor]).toEqual(['PaymentVerified', 1_500_000]);
    const state = d.h.hub.deps.state.get() as never;
    expect(boardFrameKeys([e] as never, state, d.db())).toEqual([`delivery:${a.order_id}`]);
    expect(boardFrameKeys([{ ...e, payload: {} }] as never, state, d.db())).toBeNull();
    expect(boardFrameKeys([{ ...e, event_type: 'PaymentRemoved', stream_id: 'B-OTHER' }] as never, state, d.db())).toBeNull();
  });

  it('every kind is on To verify with its rider; not received without a choice → 400; found with not received, and either on a payment that is not of the door → 400; nothing written', async () => {
    const [w, c] = [await ticked(), await ticked({ mode_id: CARD })];
    const list = (await d.h.query(d.h.who(MANAGER), 'to-verify', {})).body.data as { payments: Array<Record<string, unknown>> };
    expect(list.payments.map((x) => [x['payment_id'], x['mode_id'], x['door']])).toEqual([
      [w.payment_id, JC, { door_payment_id: w.id, order_id: w.order_id, rider_staff_id: OWAIS, rider_name: 'Owais', seen_minor: w.due, has_photo: false, charge: null, rider_owes_minor: w.cash, given_back_minor: 0, customer_name: 'Omar' }],
      [c.payment_id, CARD, { door_payment_id: c.id, order_id: c.order_id, rider_staff_id: OWAIS, rider_name: 'Owais', seen_minor: c.due, has_photo: false, charge: null, rider_owes_minor: c.cash, given_back_minor: 0, customer_name: 'Omar' }],
    ]);
    const before = eventsNow();
    expect((await lost(w.payment_id)).error?.code).toBe('VALIDATION_FAILED');
    expect((await verify(w.payment_id, { outcome: 'verified', charge: 'rider' })).error?.code).toBe('VALIDATION_FAILED');
    expect((await verify(w.payment_id, { outcome: 'not_received', reason_code: 'not_in_account', charge: 'rider', found: { reference: 'N', seen_minor: 1 } })).error?.code).toBe('VALIDATION_FAILED');
    expect(eventsNow()).toBe(before);
  });

  it('a payment that is not of the door keeps today\'s rules: no choice, no other number; not received without one is the cashier\'s', async () => {
    d.modes((m) => (m.mode_id === JC ? { ...m, kind: 'static_qr' as const } : m));
    const p = await d.placed({ pay_plan: 'prepaid' });
    const due = d.price(p.order_id, JC);
    const payment_id = ok(await d.h.call(d.counter(), 'AddPayment', { bill_ref: { order_id: p.order_id }, split_no: 1, mode_id: JC, direction: 'in', amount_minor: due, expected_due_minor: due, reference: 'COUNTER1' })).result!['payment_id'] as string;
    expect((await lost(payment_id, 'cashier')).error?.code).toBe('VALIDATION_FAILED');
    expect((await received(payment_id, { reference: 'N', seen_minor: due })).error?.code).toBe('VALIDATION_FAILED');
    const r = ok(await lost(payment_id));
    expect(r.events.map((e) => [e.event_type, 'charge' in (e.payload as object)])).toEqual([['PaymentVerified', false]]);
    expect(await figures()).toEqual([due, []]);
    ok(await received(payment_id));
    expect(await figures()).toEqual([0, []]);
  });

  it('the one who ticked it may not judge it → 403', async () => {
    const a = await ticked();
    d.db().prepare('UPDATE bill_payments SET taken_by_staff_id = ? WHERE payment_id = ?').run(MANAGER, a.payment_id);
    expect(refusal(await lost(a.payment_id, 'rider'))).toEqual(['PERMISSION_DENIED', 'own_payment']);
    d.db().prepare('UPDATE bill_payments SET taken_by_staff_id = ? WHERE payment_id = ?').run(SANA, a.payment_id);
  });

  it('Cashier: her shift is short of it, as today; Rider: he owes the cash price (12-Q67) and "short today" does not move; Restaurant: a loss, and nobody is named', async () => {
    const a = await ticked();
    ok(await lost(a.payment_id, 'cashier'));
    expect([await figures(), standing(), await billRow(a.order_id)]).toEqual([[a.due, []], [], a.due]);

    const r = ok(await lost(a.payment_id, 'rider'));
    expect(r.events.map((e) => e.event_type)).toEqual(['PaymentVerified', 'DoorPaymentChargedToRider']);
    expect(standing()).toMatchObject([{ kind: 'door_payment', amount_minor: a.cash, open_minor: a.cash }]);
    expect(a.cash).toBeGreaterThan(a.due);
    expect([await figures(), await billRow(a.order_id)]).toEqual([[0, []], 0]);
    const riders = (await d.h.query(d.counter(), 'rider-cash', {})).body.data as { riders: Array<{ staff_id: string; short_today_minor: number }> };
    expect(riders.riders.find((x) => x.staff_id === OWAIS)!.short_today_minor).toBe(0);

    ok(await lost(a.payment_id, 'restaurant'));
    expect([await figures(), standing(), await billRow(a.order_id)]).toEqual([[0, []], [], 0]);
    expect(report().not_received).toEqual({ count: 1, amount_minor: a.due, marked_by: [MANAGER], by_charge: [{ charge: 'restaurant', count: 1, amount_minor: a.due }] }); // the day's loss stays, with who carries it (05 v1.0.116 B-1 (f))
    const before = eventsNow();
    expect(ok(await lost(a.payment_id, 'restaurant')).result).toMatchObject({ changed: false });
    expect(eventsNow()).toBe(before);
  });

  it('"too much" still owed to the customer is cancelled, and comes back with Received; what he already got is added to the debt', async () => {
    const a = await ticked({ more: 20_000 });
    ok(await lost(a.payment_id, 'rider'));
    expect([d.door(a.id)!['owed_minor'], standing()[0]!['amount_minor']]).toEqual([0, a.cash]);
    ok(await received(a.payment_id));
    expect([d.door(a.id)!['owed_minor'], d.door(a.id)!['owed_to'], standing()]).toEqual([20_000, 'customer', []]);
    await givenBack(a, 20_000);
    // QA R-36: the window can say it before he answers
    const list = (await d.h.query(d.h.who(MANAGER), 'to-verify', { state: 'all' })).body.data as { payments: Array<{ door?: unknown }> };
    expect(list.payments[0]!.door).toMatchObject({ rider_owes_minor: a.cash + 20_000, given_back_minor: 20_000, customer_name: 'Omar' });
    ok(await lost(a.payment_id, 'rider'));
    expect(standing()[0]!['amount_minor']).toBe(a.cash + 20_000);
    ok(await received(a.payment_id));
    expect(d.door(a.id)!['owed_minor']).toBe(0);
  });

  it('DP-16: cash he had already brought for that order is taken off the debt, and is free again when the charge is lifted', async () => {
    const b = await d.out();
    const [due, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
    ok(await d.done(b, d.phone()));
    const brought = cash - 10_000;
    ok(await d.settle([b.order_id], brought, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'FALSE9', seen_minor: due }], extra_for: [{ order_id: b.order_id, amount_minor: brought }] }));
    const payment_id = d.db().prepare('SELECT payment_id FROM delivery_door_payments WHERE root_order_id = ?').pluck().get(b.order_id) as string;
    const used = () => d.db().prepare('SELECT used_minor FROM delivery_extra_cash').pluck().get();
    ok(await lost(payment_id, 'rider'));
    expect([standing(), used()]).toMatchObject([[{ amount_minor: cash, covered_minor: brought, open_minor: 10_000 }], brought]);
    const r = ok(await lost(payment_id, 'restaurant'));
    expect(r.events[1]).toMatchObject({ event_type: 'DoorPaymentChargeLifted', payload: { repaid_minor: 0, extra_released: [{ amount_minor: brought }] } });
    expect([standing(), used()]).toEqual([[], 0]);
  });
});

describe('[12r DP-12b, R9b] every answer can be corrected', () => {
  it('rider → cashier → rider, and rider → restaurant → rider after he repaid: one open charge; what he repaid is owed back once', async () => {
    const a = await ticked();
    for (const charge of ['rider', 'cashier', 'rider']) ok(await lost(a.payment_id, charge));
    expect(standing()).toHaveLength(1);
    expect(await figures()).toEqual([0, []]);
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: receivable(), amount_minor: 50_000, mode_id: 'cash' }));
    const lifted = ok(await lost(a.payment_id, 'restaurant'));
    expect(lifted.events[1]).toMatchObject({ event_type: 'DoorPaymentChargeLifted', payload: { repaid_minor: 50_000, order_id: a.order_id, rider_staff_id: OWAIS } });
    ok(await lost(a.payment_id, 'rider'));
    ok(await received(a.payment_id));
    expect(standing()).toEqual([]);
    expect(debts().map((x) => x['repaid_minor'])).toEqual([0, 50_000, 0]); // owed back by #17, on that charge alone
  });

  // Omar sent JazzCash with too much and got that back in cash; then nothing of it was in the account (D138: 1,575 + 1,575)
  it('[12-Q70, QA R-36] what was handed back is gone too: booked whole at the cashier, the restaurant and in the day; changed round; Received takes all of it off', async () => {
    const a = await ticked({ more: 157_500 });
    await givenBack(a, 157_500);
    const whole = a.due + 157_500;
    const expected = d.expected();
    ok(await lost(a.payment_id, 'cashier'));
    expect([await figures(), await billRow(a.order_id), report().not_received]).toEqual([[whole, []], whole, { count: 1, amount_minor: whole, marked_by: [MANAGER], by_charge: [{ charge: 'cashier', count: 1, amount_minor: whole }] }]);
    ok(await lost(a.payment_id, 'restaurant'));
    expect([await figures(), report().not_received]).toMatchObject([[0, []], { amount_minor: whole, by_charge: [{ charge: 'restaurant', amount_minor: whole }] }]);
    ok(await lost(a.payment_id, 'rider'));
    expect([await figures(), standing()[0]!['amount_minor'], report().not_received.amount_minor]).toEqual([[0, []], a.cash + 157_500, whole]);
    ok(await lost(a.payment_id, 'cashier'));
    expect([await figures(), standing()]).toEqual([[whole, []], []]);
    const log = d.db().prepare("SELECT amount_minor, json_extract(detail_json, '$.given_back_minor') AS back FROM audit_entries WHERE action = 'payment_not_received' ORDER BY seq").all();
    expect(log).toEqual(Array(4).fill({ amount_minor: whole, back: 157_500 }));
    ok(await received(a.payment_id));
    expect([await figures(), await billRow(a.order_id), report().not_received]).toEqual([[0, []], 0, { count: 0, amount_minor: 0 }]);
    expect(d.expected()).toBe(expected); // never in the drawer's expected cash
  });

  it('[12-Q70, QA R-36] after the shift closed: the whole loss is its after-close line; a shift that closed with it keeps its figure, more handed back since is a line of its own', async () => {
    const [a, b, c] = [await ticked({ more: 50_000 }), await ticked({ more: 50_000 }), await ticked({ more: 20_000 })];
    const paid = await d.out(); // cash for the drawer that gives it back
    ok(await d.done(paid));
    ok(await d.settle([paid.order_id], d.price(paid.order_id, 'cash')));
    await givenBack(a, 50_000);
    await givenBack(b, 50_000);
    ok(await lost(b.payment_id, 'cashier'));
    ok(await lost(c.payment_id, 'cashier')); // nothing handed back yet: the payment alone, as before
    await closeShift();
    ok(await lost(a.payment_id, 'cashier'));
    const closed = b.due + 50_000 + c.due;
    expect(await figures()).toEqual([closed, [a.due + 50_000]]);
    ok(await lost(b.payment_id, 'restaurant'));
    expect(await figures()).toEqual([closed, expect.arrayContaining([a.due + 50_000, -(b.due + 50_000)])]);
    ok(await lost(b.payment_id, 'cashier'));
    expect(await figures()).toEqual([closed, [a.due + 50_000]]);
    ok(await received(c.payment_id));
    await givenBack(c, 20_000);
    ok(await lost(c.payment_id, 'cashier'));
    expect(await figures()).toEqual([closed, expect.arrayContaining([a.due + 50_000, 20_000])]);
  });

  it('[12r v0.12 DP-12, QA R-35] the log names who carries it, one answer stands, a charge taken off says how much and what is owed back', async () => {
    const [a, b] = [await ticked(), await ticked()];
    ok(await lost(a.payment_id, 'cashier'));
    ok(await lost(a.payment_id, 'rider'));
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: receivable(), amount_minor: 50_000, mode_id: 'cash' }));
    ok(await lost(a.payment_id, 'restaurant'));
    ok(await lost(b.payment_id, 'cashier'));
    ok(await received(b.payment_id));
    type Row = { action: string; amount_minor: number; carried_by: unknown; stands: boolean | null; owed_back_minor: number | null; advance_staff_name: string | null; bill_identifier: string | null };
    const log = async (action: string): Promise<Row[]> => {
      const now = d.db().prepare('SELECT MAX(recorded_at) FROM events').pluck().get() as number;
      const r = await d.h.query(d.h.who(MANAGER), 'audit-log', { from: String(now - 15 * 86_400_000), to: String(now + 15 * 86_400_000), action });
      return ((r.body.data as { entries: Row[] }).entries).slice().reverse();
    };
    expect((await log('payment_not_received')).map((r) => [r.amount_minor, r.carried_by, r.stands])).toEqual([
      [a.due, { charge: 'cashier', name: 'Sana' }, false],
      [a.due, { charge: 'rider', name: 'Owais' }, false],
      [a.due, { charge: 'restaurant', name: null }, true],
      [b.due, { charge: 'cashier', name: 'Sana' }, false], // received in the end
    ]);
    const charge = await log('door_payment_charged_to_rider,door_payment_charge_lifted');
    expect(charge.map((r) => [r.action, r.amount_minor, r.owed_back_minor, r.advance_staff_name])).toEqual([
      ['door_payment_charged_to_rider', a.cash, null, 'Owais'],
      ['door_payment_charge_lifted', a.cash, 50_000, 'Owais'],
    ]);
    expect((await log('payment_verified')).map((r) => [r.carried_by, r.stands])).toEqual([[null, null]]);
  });

  it('[QA R-35] the log names the rider who carries it, not the one who tapped it on an earlier trip; and still when the payment is taken off its bill', async () => {
    // Omar paid Owais, who marked Came back; Bilal brought it again: "he had already paid" (scenario 48)
    const first = await d.out();
    const id = ulid();
    const due = d.price(first.order_id, JC);
    ok(await d.tap(first, { id }));
    ok(await d.back(first));
    const again = { ...first, trip_id: await d.go([first.order_id], BILAL) };
    ok(await d.done(again, d.phone(BILAL)));
    ok(await d.settle([first.order_id], 0, { door_paid: [{ order_id: first.order_id, door_payment_id: id, mode_id: JC, reference: 'QA9501', seen_minor: due, rider_took_cash: false }], door_payments_seen: [id] }, { rider: BILAL }));
    const payment_id = d.door(id)!['payment_id'] as string;
    ok(await lost(payment_id, 'rider'));
    expect(standing(BILAL)).toHaveLength(1);
    const carried = async () => {
      const now = d.db().prepare('SELECT MAX(recorded_at) FROM events').pluck().get() as number;
      const r = await d.h.query(d.h.who(MANAGER), 'audit-log', { from: String(now - 15 * 86_400_000), to: String(now + 15 * 86_400_000), action: 'payment_not_received' });
      return (r.body.data as { entries: Array<{ carried_by: unknown; stands: boolean | null }> }).entries.map((x) => [x.carried_by, x.stands]);
    };
    expect(await carried()).toEqual([[{ charge: 'rider', name: 'Bilal' }, true]]);
    const bill_id = d.db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
    ok(await d.h.call(d.h.who(MANAGER), 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' }));
    const r = ok(await d.h.call(d.counter(), 'RemovePayment', { payment_id, reason_code: 'wrong_mode' }));
    const alert_id = (r.result?.['pending'] as { alert_id: string } | undefined)?.alert_id;
    if (alert_id !== undefined) ok(await d.answer(alert_id));
    expect(await carried()).toEqual([[{ charge: 'rider', name: 'Bilal' }, false]]);
  });

  it('cashier → restaurant while her shift is open: gone, as if never hers', async () => {
    const a = await ticked();
    ok(await lost(a.payment_id, 'cashier'));
    ok(await lost(a.payment_id, 'restaurant'));
    await closeShift();
    expect(await figures()).toEqual([0, []]);
  });

  it('a closed shift never changes: taken off it later is a minus after close; put on it later a plus; put on and off after the close is nothing', async () => {
    const [a, b, c] = [await ticked(), await ticked(), await ticked()];
    ok(await lost(a.payment_id, 'cashier'));
    await closeShift();
    expect(await figures()).toEqual([a.due, []]);
    ok(await lost(a.payment_id, 'restaurant'));
    expect(await figures()).toEqual([a.due, [-a.due]]);
    d.h.hub.clock.advance(60_000);
    ok(await received(a.payment_id));
    expect(await figures()).toEqual([a.due, [-a.due]]); // the first end stands
    ok(await lost(a.payment_id, 'cashier')); // hers again: as if nothing had happened
    ok(await lost(b.payment_id, 'cashier'));
    ok(await lost(c.payment_id, 'cashier'));
    ok(await lost(c.payment_id, 'rider'));
    expect(await figures()).toEqual([a.due, [b.due]]);
    expect((await shiftView()).after_close[0]!.by_name).toBe('Manager');
  });

  it('Received again asks the number: it counts elsewhere by now → number_used with the D-label; a card code of today too', async () => {
    const a = await ticked();
    ok(await lost(a.payment_id, 'rider'));
    const b = await ticked({ settle: {} });
    // the same number is ticked on another order in the meantime (DP-10: a false one is free)
    ok(await received(b.payment_id, { reference: a.reference, seen_minor: b.due }));
    const r = await received(a.payment_id);
    expect(refusal(r)).toEqual([NOT, 'number_used']);
    expect(r.error?.details['identifier']).toMatch(/^DELIVERY D\d+$/);
    expect(standing()).toHaveLength(1);
  });

  it('a payment taken off its bill is refused, as today', async () => {
    const a = await ticked();
    d.db().prepare('UPDATE bill_payments SET removed_at = 1 WHERE payment_id = ?').run(a.payment_id);
    expect(refusal(await lost(a.payment_id, 'rider'))).toEqual([NOT, 'removed']);
    d.db().prepare('UPDATE bill_payments SET removed_at = NULL WHERE payment_id = ?').run(a.payment_id);
  });
});

describe('[12r DP-12b, P-20] received under another number', () => {
  it('a number typed wrong: the payment takes the right one and the amount seen, the old number is free; it never goes into an event or the command\'s hash', async () => {
    const a = await ticked();
    const before = eventsNow();
    expect(refusal(await received(a.payment_id, { reference: 'RIGHT 1', seen_minor: a.due - 1 }))).toEqual([NOT, 'door_payment_low']);
    expect(eventsNow()).toBe(before);
    const r = ok(await received(a.payment_id, { reference: ' RIGHT 1 ', seen_minor: a.due + 5_000 }));
    expect(numberOf(a.payment_id)).toBe('RIGHT 1');
    expect(d.db().prepare('SELECT reference, reference_key FROM door_payment_proofs WHERE door_payment_id = ?').get(a.id)).toEqual({ reference: 'RIGHT 1', reference_key: 'RIGHT1' });
    expect(d.door(a.id)).toMatchObject({ seen_minor: a.due + 5_000, owed_minor: 5_000, owed_to: 'customer' });
    expect(JSON.stringify(r.events)).not.toContain('RIGHT');
    const b = await ticked();
    expect(refusal(await received(b.payment_id, { reference: 'right-1', seen_minor: b.due }))).toEqual([NOT, 'number_used']);
    ok(await received(b.payment_id, { reference: a.reference, seen_minor: b.due }));
  });

  it('the number must fit the mode (DB-3)', async () => {
    const c = await ticked({ mode_id: CARD });
    expect((await received(c.payment_id, { reference: 'x', seen_minor: c.due })).error?.code).toBe('PAYMENT_REFERENCE_INVALID');
  });

  /** trip 1: Omar paid Owais, who marked Came back; trip 2: Bilal's false payment was ticked */
  async function twoTrips(o: { said?: 'cash' | 'already_paid'; recorded?: boolean } = {}) {
    const first = await d.out();
    const id1 = ulid();
    if (o.recorded !== false) ok(await d.tap(first, { id: id1 }));
    ok(await d.back(first));
    const trip_id = await d.go([first.order_id], BILAL);
    const second = { ...first, trip_id };
    const id2 = ulid();
    const [due, cash] = [d.price(first.order_id, JC), d.price(first.order_id, 'cash')];
    ok(await d.tap(second, { id: id2, who: d.phone(BILAL) }));
    ok(await d.done(second, d.phone(BILAL), o.said === undefined ? {} : { rider_said: o.said }));
    ok(await d.settle([first.order_id], 0, { door_paid: [{ order_id: first.order_id, door_payment_id: id2, mode_id: JC, reference: `FALSE${(n += 1)}`, seen_minor: due }], door_payments_seen: o.recorded === false ? [id2] : [id1, id2] }, { rider: BILAL }));
    return { order_id: first.order_id, id1, id2, due, cash, payment_id: d.door(id2)!['payment_id'] as string };
  }

  it("this order's other payment is picked: it is an earlier trip's, so the manager is asked whether Bilal took cash; only No is taken, and that row closes", async () => {
    const t = await twoTrips();
    const found = { reference: 'OMAR1', seen_minor: t.due, door_payment_id: t.id1 };
    const before = eventsNow();
    expect(refusal(await received(t.payment_id, found))).toEqual([NOT, 'rider_said_cash']);
    expect(refusal(await received(t.payment_id, { ...found, rider_took_cash: true }))).toEqual([NOT, 'rider_said_cash']);
    expect(eventsNow()).toBe(before);
    const r = ok(await received(t.payment_id, { ...found, rider_took_cash: false }));
    expect(r.events).toMatchObject([{ event_type: 'PaymentVerified', payload: { outcome: 'verified', door_seen_minor: t.due, found_door_payment_id: t.id1, door_owed_minor: 0 } }]);
    expect([d.door(t.id1)!['state'], numberOf(t.payment_id)]).toEqual(['closed', 'OMAR1']);
    expect(refusal(await received(t.payment_id, { ...found, reference: 'OMAR2', rider_took_cash: false }))).toEqual([NOT, 'door_payment_changed']); // already closed
  });

  it('a number nobody recorded, on an order that went out twice: asked too; he said cash himself: never', async () => {
    const t = await twoTrips({ recorded: false });
    expect(refusal(await received(t.payment_id, { reference: 'OMAR1', seen_minor: t.due }))).toEqual([NOT, 'rider_said_cash']);
    ok(await received(t.payment_id, { reference: 'OMAR1', seen_minor: t.due, rider_took_cash: false }));
    const c = await twoTrips({ said: 'cash' });
    expect(refusal(await received(c.payment_id, { reference: 'OMAR2', seen_minor: c.due, door_payment_id: c.id1, rider_took_cash: false }))).toEqual([NOT, 'rider_said_cash']);
    ok(await lost(c.payment_id, 'rider')); // then it is his debt
    expect(standing(BILAL)).toMatchObject([{ open_minor: c.cash }]);
    expect(standing(OWAIS)).toEqual([]);
  });

  it('a row of another order, or one that is not open → door_payment_changed', async () => {
    const [a, b] = [await ticked(), await ticked()];
    for (const door_payment_id of [b.id, a.id, ulid()]) expect(refusal(await received(a.payment_id, { reference: 'N9', seen_minor: a.due, door_payment_id, rider_took_cash: false }))).toEqual([NOT, 'door_payment_changed']);
  });
});

describe('[05 v1.0.116 B-1 (f), R9b] the card total', () => {
  it('a card payment not received leaves the POS card total of the day, so it is not a card difference as well', async () => {
    const [a, b] = [await ticked({ mode_id: CARD }), await ticked({ mode_id: CARD })];
    const pos = () => report().card_methods.find((m) => m.mode_id === CARD)!.pos_total_minor;
    expect(pos()).toBe(a.due + b.due);
    ok(await lost(b.payment_id, 'restaurant'));
    expect([pos(), report().not_received.amount_minor]).toEqual([a.due, b.due]);
    const typed = ok(await d.h.call(d.h.who(MANAGER), 'RecordCardSettlement', { mode_id: CARD, typed_total_minor: a.due }));
    expect(typed.result).toMatchObject({ difference_minor: 0, flagged: false });
    ok(await received(b.payment_id));
    expect(pos()).toBe(a.due + b.due);
  });
});

it('[05 v1.0.116 B-1 (f)] the next day: a loss first marked now is on its report; one that day had already, with another choice now, is not counted again; that closed day\'s card total stays', async () => {
  const [a, b] = [await ticked({ mode_id: CARD }), await ticked({ mode_id: CARD })];
  ok(await lost(a.payment_id, 'cashier'));
  await closeShift();
  const issued_at = d.h.hub.clock.branchNow();
  const cols = (d.db().pragma('table_info(z_reports)') as Array<{ name: string; type: string; notnull: number }>).filter((c) => !['business_date', 'issued_at'].includes(c.name));
  d.db().prepare(`INSERT INTO z_reports (business_date, issued_at, ${cols.map((c) => c.name).join(', ')}) VALUES (?, ?, ${cols.map((c) => (c.type === 'INTEGER' ? '1' : "'{}'")).join(', ')})`).run(day().business_date, issued_at);
  d.h.hub.clock.advance(60_000);
  const next = { day: new Date(Date.parse(`${day().business_date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), opened_at: d.h.hub.clock.branchNow() };
  d.h.hub.clock.advance(60_000);
  ok(await lost(a.payment_id, 'restaurant'));
  expect(deskReport(d.db(), branchConfig()!, next).not_received).toEqual({ count: 0, amount_minor: 0 });
  ok(await lost(b.payment_id, 'restaurant'));
  expect(deskReport(d.db(), branchConfig()!, next).not_received).toMatchObject({ count: 1, amount_minor: b.due });
  expect(report().card_methods.find((m) => m.mode_id === CARD)!.pos_total_minor).toBe(a.due + b.due); // both marks are later than its report
  d.db().prepare('DELETE FROM z_reports').run();
});

it('[12r R9b] statements of VerifyPayment on a door payment', async () => {
  const meter = meterCommand(d.h.hub, 'verify-payment');
  const a = await ticked();
  ok(await verify(a.payment_id, { outcome: 'not_received', reason_code: 'other', note: 'asked JazzCash', charge: 'rider' }));
  expect(meter.handler).toBe(3); // the payment, the note, the free extra cash
  ok(await received(a.payment_id));
  expect(meter.handler).toBe(2); // the payment, the numbers
  ok(await received(a.payment_id, { reference: 'RIGHT', seen_minor: a.due }));
  expect(meter.handler).toBe(4); // + the number here and on the row's proof
});
